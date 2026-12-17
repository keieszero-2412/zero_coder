import { splitTsqlBatchesWithMeta, tokenizeTsql } from './tsqlTokenizer.js';

const DEFAULT_SCHEMA_PREFIXES = ['dbo', 'saleslt'];

function isTrivia(tok) {
  return (
    tok.type === 'whitespace' ||
    tok.type === 'newline' ||
    tok.type === 'line_comment' ||
    tok.type === 'block_comment'
  );
}

function nextSigIdx(tokens, idx) {
  let j = idx + 1;
  while (j < tokens.length && isTrivia(tokens[j])) j += 1;
  return j;
}

function findMatchingParen(tokens, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type === 'punct' && t.value === '(') depth += 1;
    else if (t.type === 'punct' && t.value === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelCommaArgs(tokens, openIdx, closeIdx) {
  const args = [];
  let depth = 0;
  let cur = [];
  for (let i = openIdx + 1; i < closeIdx; i += 1) {
    const t = tokens[i];
    if (t.type === 'punct' && t.value === '(') depth += 1;
    else if (t.type === 'punct' && t.value === ')') depth -= 1;
    if (depth === 0 && t.type === 'punct' && t.value === ',') {
      args.push(cur);
      cur = [];
    } else {
      cur.push(t);
    }
  }
  if (cur.length > 0 || args.length > 0) args.push(cur);
  return args;
}

function renderTokens(tokens) {
  return tokens.map((t) => t.raw).join('');
}

function isStringLiteralArg(argTokens) {
  const sig = (argTokens || []).filter((x) => !isTrivia(x));
  return sig.length === 1 && (sig[0].type === 'string' || sig[0].type === 'nstring');
}

const EXPR_STOP_WORDS = new Set([
  'SELECT', 'DISTINCT', 'ALL', 'TOP', 'AS', 'FROM', 'WHERE', 'AND', 'OR', 'NOT',
  'ON', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'OUTER', 'USING',
  'WHEN', 'THEN', 'ELSE', 'CASE', 'IN', 'LIKE', 'ILIKE', 'IS', 'BETWEEN',
  'HAVING', 'GROUP', 'ORDER', 'BY', 'ASC', 'DESC', 'UNION', 'EXCEPT', 'INTERSECT',
  'INTO', 'VALUES', 'SET', 'RETURN', 'LIMIT', 'OFFSET', 'FETCH', 'OVER',
  'PARTITION', 'WITH', 'EXISTS', 'ANY', 'SOME', 'ROWS', 'ROW',
  'FIRST', 'NEXT', 'ONLY',
]);

function isAtomicValueToken(tok) {
  if (!tok) return false;
  if (tok.type === 'number' || tok.type === 'string' || tok.type === 'nstring' || tok.type === 'quoted_ident' || tok.type === 'bracket_ident') {
    return true;
  }
  if (tok.type === 'word') {
    return !EXPR_STOP_WORDS.has(tok.value.toUpperCase());
  }
  return false;
}

function isBinaryPlusAt(tokens, idx) {
  const t = tokens[idx];
  if (!t || t.type !== 'operator' || t.value !== '+') return false;
  let prevIdx = idx - 1;
  while (prevIdx >= 0 && isTrivia(tokens[prevIdx])) prevIdx -= 1;
  if (prevIdx < 0) return false;
  const prev = tokens[prevIdx];
  if (prev.type === 'punct' && prev.value === ')') return true;
  return isAtomicValueToken(prev);
}

function findMatchingOpenParenBackward(tokens, closeIdx) {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i -= 1) {
    const t = tokens[i];
    if (t.type === 'punct' && t.value === ')') depth += 1;
    else if (t.type === 'punct' && t.value === '(') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingCaseBackward(tokens, endIdx) {
  let depth = 0;
  for (let i = endIdx; i >= 0; i -= 1) {
    const t = tokens[i];
    if (t.type === 'word') {
      const up = t.value.toUpperCase();
      if (up === 'END') depth += 1;
      else if (up === 'CASE') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function findMatchingEndForward(tokens, caseIdx) {
  let depth = 0;
  for (let i = caseIdx; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type === 'word') {
      const up = t.value.toUpperCase();
      if (up === 'CASE') depth += 1;
      else if (up === 'END') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function consumePrimaryRight(tokens, startIdx) {
  let i = startIdx;
  while (i < tokens.length && isTrivia(tokens[i])) i += 1;
  while (i < tokens.length && tokens[i].type === 'operator' && ['+', '-', '~'].includes(tokens[i].value)) {
    i += 1;
    while (i < tokens.length && isTrivia(tokens[i])) i += 1;
  }
  if (i >= tokens.length) return -1;
  const tok = tokens[i];
  if (tok.type === 'punct' && tok.value === '(') {
    const closeIdx = findMatchingParen(tokens, i);
    return closeIdx === -1 ? -1 : closeIdx + 1;
  }
  if (tok.type === 'word' && tok.value.toUpperCase() === 'CASE') {
    const endIdx = findMatchingEndForward(tokens, i);
    return endIdx === -1 ? -1 : endIdx + 1;
  }
  if (!isAtomicValueToken(tok)) return -1;
  let end = i + 1;
  // Consume dotted qualification (a.b.c) or function call func(...) [OVER (...)]
  while (end < tokens.length) {
    const nextIdx = nextSigIdx(tokens, end - 1);
    if (nextIdx >= tokens.length) break;
    const nt = tokens[nextIdx];
    if (nt.type === 'punct' && nt.value === '.') {
      const afterDot = nextSigIdx(tokens, nextIdx);
      if (afterDot < tokens.length && (tokens[afterDot].type === 'word' || tokens[afterDot].type === 'quoted_ident' || tokens[afterDot].type === 'bracket_ident')) {
        end = afterDot + 1;
        continue;
      }
      break;
    }
    if (nt.type === 'punct' && nt.value === '(') {
      const closeIdx = findMatchingParen(tokens, nextIdx);
      if (closeIdx === -1) break;
      end = closeIdx + 1;
      const afterParen = nextSigIdx(tokens, closeIdx);
      if (afterParen < tokens.length && tokens[afterParen].type === 'word' && tokens[afterParen].value.toUpperCase() === 'OVER') {
        const overOpen = nextSigIdx(tokens, afterParen);
        if (tokens[overOpen]?.type === 'punct' && tokens[overOpen].value === '(') {
          const overClose = findMatchingParen(tokens, overOpen);
          if (overClose !== -1) end = overClose + 1;
        }
      }
      break;
    }
    break;
  }
  return end;
}

function consumeMulDivExprRight(tokens, startIdx) {
  let end = consumePrimaryRight(tokens, startIdx);
  if (end === -1) return -1;
  while (end < tokens.length) {
    const nextIdx = nextSigIdx(tokens, end - 1);
    if (nextIdx >= tokens.length) break;
    const nt = tokens[nextIdx];
    if (nt.type === 'operator' && ['*', '/', '%'].includes(nt.value)) {
      const nextEnd = consumePrimaryRight(tokens, nextIdx + 1);
      if (nextEnd === -1) break;
      end = nextEnd;
      continue;
    }
    break;
  }
  return end;
}

function findLeftAdditiveStart(tokens, plusIdx) {
  let i = plusIdx - 1;
  let boundStart = plusIdx;
  while (i >= 0) {
    if (isTrivia(tokens[i])) {
      i -= 1;
      continue;
    }
    const t = tokens[i];
    if (t.type === 'punct' && t.value === ')') {
      const openIdx = findMatchingOpenParenBackward(tokens, i);
      if (openIdx === -1) break;
      boundStart = openIdx;
      i = openIdx - 1;
      continue;
    }
    if (t.type === 'word' && t.value.toUpperCase() === 'END') {
      const caseIdx = findMatchingCaseBackward(tokens, i);
      if (caseIdx === -1) break;
      boundStart = caseIdx;
      i = caseIdx - 1;
      continue;
    }
    if (t.type === 'word' && t.value.toUpperCase() === 'OVER') {
      // Preceded by func(...)
      boundStart = i;
      i -= 1;
      continue;
    }
    if (t.type === 'punct' && t.value === '.') {
      boundStart = i;
      i -= 1;
      continue;
    }
    if (t.type === 'operator' && ['+', '-', '*', '/', '%', '~'].includes(t.value)) {
      // Allow unary +/-/*/%/binary additive chain to extend left if preceded by an operand or unary prefix
      boundStart = i;
      i -= 1;
      continue;
    }
    if (isAtomicValueToken(t)) {
      // Two adjacent atomic tokens with no operator (e.g., implicit alias) means stop before the right one
      if (boundStart < plusIdx) {
        let between = boundStart;
        while (between < plusIdx && isTrivia(tokens[between])) between += 1;
        const bt = tokens[between];
        if (bt && bt.type !== 'operator' && !(bt.type === 'punct' && (bt.value === '.' || bt.value === '(')) && bt.value?.toUpperCase?.() !== 'OVER') {
          break;
        }
      }
      boundStart = i;
      i -= 1;
      continue;
    }
    break;
  }
  while (boundStart < plusIdx && isTrivia(tokens[boundStart])) boundStart += 1;
  return boundStart;
}

function rewriteBinaryPlus(tokens) {
  // First recurse cleanly inside all balanced (...) groups
  const grouped = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type === 'punct' && t.value === '(') {
      const closeIdx = findMatchingParen(tokens, i);
      if (closeIdx !== -1) {
        const inner = rewriteBinaryPlus(tokens.slice(i + 1, closeIdx));
        grouped.push(t, ...inner, tokens[closeIdx]);
        i = closeIdx;
        continue;
      }
    }
    grouped.push(t);
  }

  let cur = grouped;
  let guard = 0;
  while (guard < cur.length + 10) {
    guard += 1;
    let plusIdx = -1;
    for (let i = 0; i < cur.length; i += 1) {
      if (isBinaryPlusAt(cur, i)) {
        plusIdx = i;
        break;
      }
    }
    if (plusIdx === -1) break;

    const leftStart = findLeftAdditiveStart(cur, plusIdx);
    let leftEnd = plusIdx;
    while (leftEnd > leftStart && isTrivia(cur[leftEnd - 1])) leftEnd -= 1;

    let rightStart = plusIdx + 1;
    while (rightStart < cur.length && isTrivia(cur[rightStart])) rightStart += 1;
    const rightEnd = consumeMulDivExprRight(cur, rightStart);

    if (leftStart >= leftEnd || rightEnd === -1 || rightEnd <= rightStart) {
      // Cannot parse safely; stop rewriting this occurrence rather than looping
      break;
    }

    const leftRaw = renderTokens(cur.slice(leftStart, leftEnd));
    const rightRaw = renderTokens(cur.slice(rightStart, rightEnd));
    const firstTok = cur[leftStart];
    const synthToken = {
      type: 'word',
      value: 'zc_plus',
      raw: `zc_plus(${leftRaw}, ${rightRaw})`,
      line: firstTok?.line || 1,
      col: firstTok?.col || 1,
    };
    cur = [...cur.slice(0, leftStart), synthToken, ...cur.slice(rightEnd)];
  }
  return cur;
}

function mapTsqlTypeToSqlite(typeName) {
  const t = String(typeName || '').trim().toLowerCase();
  if (['int', 'integer', 'bigint', 'smallint', 'tinyint', 'bit'].includes(t)) return 'INTEGER';
  if (['float', 'real'].includes(t)) return 'REAL';
  if (['decimal', 'numeric', 'money', 'smallmoney'].includes(t)) return 'NUMERIC';
  if (['varbinary', 'binary', 'image'].includes(t)) return 'BLOB';
  return 'TEXT';
}

function quoteIdent(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

function detectUnsupported(tokens) {
  const sig = tokens.filter((t) => !isTrivia(t));
  for (let i = 0; i < sig.length; i += 1) {
    const t = sig[i];
    if (t.type !== 'word') continue;
    const upper = t.value.toUpperCase();
    const next = sig[i + 1];
    const nextUpper = next?.type === 'word' ? next.value.toUpperCase() : '';

    if ((upper === 'CREATE' || upper === 'ALTER' || upper === 'DROP') && ['PROC', 'PROCEDURE', 'TRIGGER', 'FUNCTION'].includes(nextUpper)) {
      return {
        construct: `${upper} ${nextUpper}`,
        line: t.line,
        message: `Not supported in this environment: ${upper} ${nextUpper} (line ${t.line})`,
      };
    }
    if (upper === 'EXEC' || upper === 'EXECUTE') {
      return {
        construct: upper,
        line: t.line,
        message: `Not supported in this environment: ${upper} (line ${t.line})`,
      };
    }
    if (upper === 'PIVOT' || upper === 'UNPIVOT') {
      return {
        construct: upper,
        line: t.line,
        message: `Not supported in this environment: ${upper} (line ${t.line})`,
      };
    }
    if ((upper === 'CROSS' || upper === 'OUTER') && nextUpper === 'APPLY') {
      return {
        construct: `${upper} APPLY`,
        line: t.line,
        message: `Not supported in this environment: ${upper} APPLY (line ${t.line})`,
      };
    }
    if ((upper === 'FORMAT' || upper === 'STRING_AGG') && next?.type === 'punct' && next.value === '(') {
      return {
        construct: upper,
        line: t.line,
        message: `Not supported in this environment: ${upper}() (line ${t.line})`,
      };
    }
    if (upper === 'TOP') {
      for (let j = i + 1; j < Math.min(sig.length, i + 8); j += 1) {
        if (sig[j].type === 'word' && sig[j].value.toUpperCase() === 'WITH') {
          const after = sig[j + 1];
          if (after?.type === 'word' && after.value.toUpperCase() === 'TIES') {
            return {
              construct: 'TOP ... WITH TIES',
              line: t.line,
              message: `Not supported in this environment: TOP ... WITH TIES (line ${t.line})`,
            };
          }
        }
      }
    }
  }
  return null;
}

function buildSchemaPrefixSet(manifestEntry) {
  const set = new Set(DEFAULT_SCHEMA_PREFIXES);
  for (const t of manifestEntry?.tables || []) {
    if (t.schema) set.add(String(t.schema).toLowerCase());
  }
  for (const v of manifestEntry?.views || []) {
    if (v.schema) set.add(String(v.schema).toLowerCase());
  }
  return set;
}

function rewriteTokenList(tokens, schemaPrefixes) {
  const out = [];
  let i = 0;

  while (i < tokens.length) {
    const t = tokens[i];

    // 1. N'...' -> '...'
    if (t.type === 'nstring') {
      const literal = "'" + t.value.replace(/'/g, "''") + "'";
      out.push({ ...t, type: 'string', raw: literal });
      i += 1;
      continue;
    }

    // 2. [ident] -> "ident" (also check [schema].[table] or schema.table)
    if (t.type === 'bracket_ident' || t.type === 'word') {
      const dotIdx = nextSigIdx(tokens, i);
      const afterDotIdx = dotIdx < tokens.length ? nextSigIdx(tokens, dotIdx) : -1;
      if (
        tokens[dotIdx]?.type === 'punct' &&
        tokens[dotIdx].value === '.' &&
        afterDotIdx >= 0 &&
        afterDotIdx < tokens.length &&
        (tokens[afterDotIdx].type === 'word' || tokens[afterDotIdx].type === 'bracket_ident' || tokens[afterDotIdx].type === 'quoted_ident')
      ) {
        const schemaName = t.value.toLowerCase();
        if (schemaPrefixes.has(schemaName)) {
          const tblTok = tokens[afterDotIdx];
          const replacement = tblTok.type === 'bracket_ident' ? quoteIdent(tblTok.value) : tblTok.raw;
          out.push({ ...tblTok, raw: replacement });
          i = afterDotIdx + 1;
          continue;
        }
      }
      if (t.type === 'bracket_ident') {
        out.push({ ...t, type: 'quoted_ident', raw: quoteIdent(t.value) });
        i += 1;
        continue;
      }
    }

    // 3. Function rewrites when followed by '('
    if (t.type === 'word') {
      const upper = t.value.toUpperCase();
      const openIdx = nextSigIdx(tokens, i);
      if (tokens[openIdx]?.type === 'punct' && tokens[openIdx].value === '(') {
        const closeIdx = findMatchingParen(tokens, openIdx);
        if (closeIdx !== -1) {
          if (upper === 'ISNULL') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            if (args.length === 2) {
              const a = renderTokens(rewriteTokenList(args[0], schemaPrefixes)).trim();
              const b = renderTokens(rewriteTokenList(args[1], schemaPrefixes)).trim();
              out.push({ type: 'word', value: 'IFNULL', raw: `IFNULL(${a}, ${b})`, line: t.line, col: t.col });
              i = closeIdx + 1;
              continue;
            }
          }
          if (upper === 'LEN') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            if (args.length === 1) {
              const a = renderTokens(rewriteTokenList(args[0], schemaPrefixes)).trim();
              out.push({ type: 'word', value: 'LENGTH', raw: `LENGTH(${a})`, line: t.line, col: t.col });
              i = closeIdx + 1;
              continue;
            }
          }
          if (upper === 'GETDATE') {
            out.push({ type: 'word', value: 'DATETIME', raw: "DATETIME('now', 'localtime')", line: t.line, col: t.col });
            i = closeIdx + 1;
            continue;
          }
          if (upper === 'SUBSTRING') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            const rendered = args.map((a) => renderTokens(rewriteTokenList(a, schemaPrefixes)).trim()).join(', ');
            out.push({ type: 'word', value: 'SUBSTR', raw: `SUBSTR(${rendered})`, line: t.line, col: t.col });
            i = closeIdx + 1;
            continue;
          }
          if (upper === 'CHARINDEX') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            if (args.length === 2) {
              const sub = renderTokens(rewriteTokenList(args[0], schemaPrefixes)).trim();
              const str = renderTokens(rewriteTokenList(args[1], schemaPrefixes)).trim();
              out.push({ type: 'word', value: 'INSTR', raw: `INSTR(${str}, ${sub})`, line: t.line, col: t.col });
              i = closeIdx + 1;
              continue;
            }
            if (args.length === 3) {
              const rendered = args.map((a) => renderTokens(rewriteTokenList(a, schemaPrefixes)).trim()).join(', ');
              out.push({ type: 'word', value: 'zc_charindex', raw: `zc_charindex(${rendered})`, line: t.line, col: t.col });
              i = closeIdx + 1;
              continue;
            }
          }
          if (upper === 'CONCAT') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            const rendered = args.map((a) => renderTokens(rewriteTokenList(a, schemaPrefixes)).trim()).join(', ');
            out.push({ type: 'word', value: 'zc_concat', raw: `zc_concat(${rendered})`, line: t.line, col: t.col });
            i = closeIdx + 1;
            continue;
          }
          if (upper === 'DATEPART') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            if (args.length === 2) {
              const unitToks = args[0].filter((x) => !isTrivia(x));
              const unitName = unitToks[0]?.value?.replace(/^'|'$/g, '') || '';
              const dateExpr = renderTokens(rewriteTokenList(args[1], schemaPrefixes)).trim();
              out.push({
                type: 'word',
                value: 'zc_datepart',
                raw: `zc_datepart('${unitName.toLowerCase()}', ${dateExpr})`,
                line: t.line,
                col: t.col,
              });
              i = closeIdx + 1;
              continue;
            }
          }
          if (upper === 'DATEDIFF') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            if (args.length === 3) {
              const unitToks = args[0].filter((x) => !isTrivia(x));
              const unitName = unitToks[0]?.value?.replace(/^'|'$/g, '') || '';
              const startExpr = renderTokens(rewriteTokenList(args[1], schemaPrefixes)).trim();
              const endExpr = renderTokens(rewriteTokenList(args[2], schemaPrefixes)).trim();
              out.push({
                type: 'word',
                value: 'zc_datediff',
                raw: `zc_datediff('${unitName.toLowerCase()}', ${startExpr}, ${endExpr})`,
                line: t.line,
                col: t.col,
              });
              i = closeIdx + 1;
              continue;
            }
          }
          if (upper === 'DATEADD') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            if (args.length === 3) {
              const unitToks = args[0].filter((x) => !isTrivia(x));
              const unitName = unitToks[0]?.value?.replace(/^'|'$/g, '') || '';
              const numExpr = renderTokens(rewriteTokenList(args[1], schemaPrefixes)).trim();
              const dateExpr = renderTokens(rewriteTokenList(args[2], schemaPrefixes)).trim();
              const literalFlag = isStringLiteralArg(args[2]) ? ', 1' : '';
              out.push({
                type: 'word',
                value: 'zc_dateadd',
                raw: `zc_dateadd('${unitName.toLowerCase()}', ${numExpr}, ${dateExpr}${literalFlag})`,
                line: t.line,
                col: t.col,
              });
              i = closeIdx + 1;
              continue;
            }
          }
          if (upper === 'CAST') {
            // CAST(expr AS TSQL_TYPE[(p,s)])
            const inner = tokens.slice(openIdx + 1, closeIdx);
            let asIdx = -1;
            let depth = 0;
            for (let k = 0; k < inner.length; k += 1) {
              if (inner[k].type === 'punct' && inner[k].value === '(') depth += 1;
              else if (inner[k].type === 'punct' && inner[k].value === ')') depth -= 1;
              else if (depth === 0 && inner[k].type === 'word' && inner[k].value.toUpperCase() === 'AS') {
                asIdx = k;
                break;
              }
            }
            if (asIdx !== -1) {
              const exprSql = renderTokens(rewriteTokenList(inner.slice(0, asIdx), schemaPrefixes)).trim();
              const typeToks = inner.slice(asIdx + 1).filter((x) => !isTrivia(x));
              const sqliteType = mapTsqlTypeToSqlite(typeToks[0]?.value || 'TEXT');
              out.push({ type: 'word', value: 'CAST', raw: `CAST(${exprSql} AS ${sqliteType})`, line: t.line, col: t.col });
              i = closeIdx + 1;
              continue;
            }
          }
          if (upper === 'CONVERT') {
            const args = splitTopLevelCommaArgs(tokens, openIdx, closeIdx);
            if (args.length >= 2) {
              const typeToks = args[0].filter((x) => !isTrivia(x));
              const rawType = typeToks[0]?.value || 'TEXT';
              const exprSql = renderTokens(rewriteTokenList(args[1], schemaPrefixes)).trim();
              if (args.length === 2) {
                const sqliteType = mapTsqlTypeToSqlite(rawType);
                out.push({ type: 'word', value: 'CAST', raw: `CAST(${exprSql} AS ${sqliteType})`, line: t.line, col: t.col });
              } else {
                const styleSql = renderTokens(rewriteTokenList(args[2], schemaPrefixes)).trim();
                const normType = rawType.toLowerCase();
                const isTextTarget = ['varchar', 'nvarchar', 'char', 'nchar', 'text', 'ntext'].includes(normType);
                const literalFlag =
                  isTextTarget && isStringLiteralArg(args[1]) && styleSql.toUpperCase() !== 'NULL' ? ', 1' : '';
                out.push({
                  type: 'word',
                  value: 'zc_convert',
                  raw: `zc_convert('${normType}', ${exprSql}, ${styleSql}${literalFlag})`,
                  line: t.line,
                  col: t.col,
                });
              }
              i = closeIdx + 1;
              continue;
            }
          }
        }
      }
    }

    // 4. CURRENT_TIMESTAMP -> DATETIME('now', 'localtime') to match GETDATE() local time
    if (t.type === 'word' && t.value.toUpperCase() === 'CURRENT_TIMESTAMP') {
      const nextIdx = nextSigIdx(tokens, i);
      const isCall = tokens[nextIdx]?.type === 'punct' && tokens[nextIdx].value === '(';
      let prevIdx = i - 1;
      while (prevIdx >= 0 && isTrivia(tokens[prevIdx])) prevIdx -= 1;
      const prevTok = prevIdx >= 0 ? tokens[prevIdx] : null;
      const isQualifiedOrAlias =
        (prevTok?.type === 'punct' && prevTok.value === '.') ||
        (prevTok?.type === 'word' && prevTok.value.toUpperCase() === 'AS');
      if (!isCall && !isQualifiedOrAlias) {
        const isDefault = prevTok?.type === 'word' && prevTok.value.toUpperCase() === 'DEFAULT';
        out.push({
          type: 'word',
          value: 'DATETIME',
          raw: isDefault ? "(DATETIME('now', 'localtime'))" : "DATETIME('now', 'localtime')",
          line: t.line,
          col: t.col,
        });
        i += 1;
        continue;
      }
    }

    out.push(t);
    i += 1;
  }

  return rewriteBinaryPlus(out);
}

/**
 * Rewrite SELECT [DISTINCT] TOP n / TOP (n) into trailing LIMIT n inside each query scope.
 */
function rewriteSelectTopClauses(tokens) {
  const out = [];
  const pendingLimits = []; // stack of { depth, limitValue }
  let depth = 0;

  const flushLimitsForBoundary = (boundaryDepth) => {
    while (pendingLimits.length > 0 && pendingLimits[pendingLimits.length - 1].depth === boundaryDepth) {
      const item = pendingLimits.pop();
      out.push({ type: 'whitespace', value: ' ', raw: ' ' });
      out.push({ type: 'word', value: 'LIMIT', raw: 'LIMIT' });
      out.push({ type: 'whitespace', value: ' ', raw: ' ' });
      out.push({ type: 'number', value: item.limitValue, raw: item.limitValue });
    }
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type === 'punct' && t.value === '(') {
      depth += 1;
      out.push(t);
      continue;
    }
    if (t.type === 'punct' && t.value === ')') {
      flushLimitsForBoundary(depth);
      depth = Math.max(0, depth - 1);
      out.push(t);
      continue;
    }
    if (t.type === 'punct' && t.value === ';') {
      flushLimitsForBoundary(depth);
      out.push(t);
      continue;
    }
    if (t.type === 'word' && ['UNION', 'EXCEPT', 'INTERSECT'].includes(t.value.toUpperCase())) {
      flushLimitsForBoundary(depth);
      out.push(t);
      continue;
    }

    if (t.type === 'word' && t.value.toUpperCase() === 'TOP') {
      // Confirm preceded by SELECT or SELECT DISTINCT/ALL
      let prevIdx = out.length - 1;
      while (prevIdx >= 0 && isTrivia(out[prevIdx])) prevIdx -= 1;
      const prevUpper = prevIdx >= 0 && out[prevIdx].type === 'word' ? out[prevIdx].value.toUpperCase() : '';
      if (prevUpper === 'SELECT' || prevUpper === 'DISTINCT' || prevUpper === 'ALL') {
        const n1 = nextSigIdx(tokens, i);
        if (tokens[n1]?.type === 'number') {
          pendingLimits.push({ depth, limitValue: tokens[n1].value });
          i = n1;
          // Skip one trailing whitespace after TOP N
          if (tokens[i + 1]?.type === 'whitespace') i += 1;
          continue;
        }
        if (tokens[n1]?.type === 'punct' && tokens[n1].value === '(') {
          const closeIdx = findMatchingParen(tokens, n1);
          if (closeIdx !== -1) {
            const innerSig = tokens.slice(n1 + 1, closeIdx).filter((x) => !isTrivia(x));
            if (innerSig.length === 1 && innerSig[0].type === 'number') {
              pendingLimits.push({ depth, limitValue: innerSig[0].value });
              i = closeIdx;
              if (tokens[i + 1]?.type === 'whitespace') i += 1;
              continue;
            }
          }
        }
      }
    }

    out.push(t);
  }

  flushLimitsForBoundary(0);
  return out;
}

function consumeRowCountTokens(tokens, startIdx) {
  const t = tokens[startIdx];
  if (!t) return null;
  if (t.type === 'number') {
    return { countTokens: [t], endIdx: startIdx };
  }
  if (t.type === 'punct' && t.value === '(') {
    const closeIdx = findMatchingParen(tokens, startIdx);
    if (closeIdx !== -1) {
      return { countTokens: tokens.slice(startIdx, closeIdx + 1), endIdx: closeIdx };
    }
  }
  return null;
}

/**
 * Rewrite T-SQL OFFSET n ROW[S] [FETCH (FIRST|NEXT) m ROW[S] ONLY] into SQLite LIMIT m OFFSET n.
 */
function rewriteOffsetFetchClauses(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type === 'word' && t.value.toUpperCase() === 'OFFSET') {
      const offIdx = nextSigIdx(tokens, i);
      const off = consumeRowCountTokens(tokens, offIdx);
      if (off) {
        const rowIdx = nextSigIdx(tokens, off.endIdx);
        const rowWord = tokens[rowIdx]?.type === 'word' ? tokens[rowIdx].value.toUpperCase() : '';
        if (rowWord === 'ROW' || rowWord === 'ROWS') {
          let endConsumeIdx = rowIdx;
          let limitTokens = [{ type: 'number', value: '-1', raw: '-1' }];
          const fetchIdx = nextSigIdx(tokens, rowIdx);
          if (tokens[fetchIdx]?.type === 'word' && tokens[fetchIdx].value.toUpperCase() === 'FETCH') {
            const fnIdx = nextSigIdx(tokens, fetchIdx);
            const fnWord = tokens[fnIdx]?.type === 'word' ? tokens[fnIdx].value.toUpperCase() : '';
            if (fnWord === 'FIRST' || fnWord === 'NEXT') {
              const cntIdx = nextSigIdx(tokens, fnIdx);
              const cnt = consumeRowCountTokens(tokens, cntIdx);
              if (cnt) {
                const fRowIdx = nextSigIdx(tokens, cnt.endIdx);
                const fRowWord = tokens[fRowIdx]?.type === 'word' ? tokens[fRowIdx].value.toUpperCase() : '';
                const onlyIdx = nextSigIdx(tokens, fRowIdx);
                const onlyWord = tokens[onlyIdx]?.type === 'word' ? tokens[onlyIdx].value.toUpperCase() : '';
                if ((fRowWord === 'ROW' || fRowWord === 'ROWS') && onlyWord === 'ONLY') {
                  limitTokens = cnt.countTokens;
                  endConsumeIdx = onlyIdx;
                }
              }
            }
          }
          out.push(
            { type: 'word', value: 'LIMIT', raw: 'LIMIT' },
            { type: 'whitespace', value: ' ', raw: ' ' },
            ...limitTokens,
            { type: 'whitespace', value: ' ', raw: ' ' },
            { type: 'word', value: 'OFFSET', raw: 'OFFSET' },
            { type: 'whitespace', value: ' ', raw: ' ' },
            ...off.countTokens
          );
          i = endConsumeIdx;
          continue;
        }
      }
    }
    out.push(t);
  }
  return out;
}

/**
 * Split translated SQL into individual semicolon-delimited statements safely.
 */
export function splitSqlStatements(sql) {
  const tokens = tokenizeTsql(sql);
  const stmts = [];
  let cur = [];
  for (const tok of tokens) {
    if (tok.type === 'punct' && tok.value === ';') {
      const text = renderTokens(cur).trim();
      if (text) stmts.push(text);
      cur = [];
    } else {
      cur.push(tok);
    }
  }
  const tail = renderTokens(cur).trim();
  if (tail) stmts.push(tail);
  return stmts;
}

/**
 * Transpile T-SQL script into SQLite-compatible batches + diagnostics.
 */
export function transpileTsql(sql, { manifestEntry = null, strictUnsupported = true } = {}) {
  const tokens = tokenizeTsql(sql);
  const rawBatches = splitTsqlBatchesWithMeta(tokens);
  const schemaPrefixes = buildSchemaPrefixSet(manifestEntry);
  const batches = [];
  const diagnostics = [];

  for (const batchMeta of rawBatches) {
    if (batchMeta.goCountError) {
      diagnostics.push(batchMeta.goCountError);
      return { batches: [], diagnostics, error: batchMeta.goCountError.message };
    }
    const batchTokens = batchMeta.tokens;
    const originalSql = renderTokens(batchTokens).trim();
    if (!originalSql) continue;

    if (strictUnsupported) {
      const unsupported = detectUnsupported(batchTokens);
      if (unsupported) {
        diagnostics.push(unsupported);
        return { batches: [], diagnostics, error: unsupported.message };
      }
    }

    // Handle leading USE <db> directive(s) in batch
    let workingTokens = batchTokens;
    let useDatabase = null;
    const sig = workingTokens.filter((t) => !isTrivia(t));
    if (sig.length >= 2 && sig[0].type === 'word' && sig[0].value.toUpperCase() === 'USE') {
      useDatabase = sig[1].value;
      const afterDbIdx = workingTokens.indexOf(sig[1]) + 1;
      let cutIdx = afterDbIdx;
      while (cutIdx < workingTokens.length && isTrivia(workingTokens[cutIdx])) cutIdx += 1;
      if (workingTokens[cutIdx]?.type === 'punct' && workingTokens[cutIdx].value === ';') {
        cutIdx += 1;
      }
      workingTokens = workingTokens.slice(cutIdx);
    }

    const sqlAfterUse = renderTokens(workingTokens).trim();
    const rewritten = rewriteTokenList(
      rewriteOffsetFetchClauses(rewriteSelectTopClauses(workingTokens)),
      schemaPrefixes
    );
    const translatedSql = renderTokens(rewritten).trim();
    batches.push({
      originalSql,
      sqlAfterUse,
      translatedSql,
      useDatabase,
      repeatCount: batchMeta.repeatCount || 1,
      warnings: [],
    });
  }

  return { batches, diagnostics, error: null };
}
