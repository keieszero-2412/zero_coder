/**
 * Pure T-SQL lexer/tokenizer and GO batch splitter.
 * Preserves comments, string literals (including N'...' and '' escapes),
 * [bracketed identifiers], and exact line/column numbers.
 */

export function tokenizeTsql(input) {
  const sql = String(input ?? '');
  const tokens = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (ch) => {
    if (ch === '\n') {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
    i += 1;
  };

  while (i < sql.length) {
    const startLine = line;
    const startCol = col;
    const ch = sql[i];

    // Newline (\r\n or \n)
    if (ch === '\r' || ch === '\n') {
      let raw = ch;
      advance(ch);
      if (ch === '\r' && sql[i] === '\n') {
        raw += '\n';
        advance('\n');
      }
      tokens.push({ type: 'newline', value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      let raw = '';
      while (i < sql.length && (sql[i] === ' ' || sql[i] === '\t' || sql[i] === '\f' || sql[i] === '\v')) {
        raw += sql[i];
        advance(sql[i]);
      }
      tokens.push({ type: 'whitespace', value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    // Line comment --
    if (ch === '-' && sql[i + 1] === '-') {
      let raw = '';
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') {
        raw += sql[i];
        advance(sql[i]);
      }
      tokens.push({ type: 'line_comment', value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && sql[i + 1] === '*') {
      let raw = '/*';
      advance('/');
      advance('*');
      while (i < sql.length) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          raw += '*/';
          advance('*');
          advance('/');
          break;
        }
        raw += sql[i];
        advance(sql[i]);
      }
      tokens.push({ type: 'block_comment', value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    // Unicode string N'...'
    if ((ch === 'N' || ch === 'n') && sql[i + 1] === "'") {
      let raw = ch + "'";
      let val = '';
      advance(ch);
      advance("'");
      while (i < sql.length) {
        const cur = sql[i];
        raw += cur;
        advance(cur);
        if (cur === "'") {
          if (sql[i] === "'") {
            raw += "'";
            val += "'";
            advance("'");
          } else {
            break;
          }
        } else {
          val += cur;
        }
      }
      tokens.push({ type: 'nstring', value: val, raw, line: startLine, col: startCol });
      continue;
    }

    // Standard string '...'
    if (ch === "'") {
      let raw = "'";
      let val = '';
      advance("'");
      while (i < sql.length) {
        const cur = sql[i];
        raw += cur;
        advance(cur);
        if (cur === "'") {
          if (sql[i] === "'") {
            raw += "'";
            val += "'";
            advance("'");
          } else {
            break;
          }
        } else {
          val += cur;
        }
      }
      tokens.push({ type: 'string', value: val, raw, line: startLine, col: startCol });
      continue;
    }

    // Bracketed identifier [...]
    if (ch === '[') {
      let raw = '[';
      let val = '';
      advance('[');
      while (i < sql.length) {
        const cur = sql[i];
        raw += cur;
        advance(cur);
        if (cur === ']') {
          if (sql[i] === ']') {
            raw += ']';
            val += ']';
            advance(']');
          } else {
            break;
          }
        } else {
          val += cur;
        }
      }
      tokens.push({ type: 'bracket_ident', value: val, raw, line: startLine, col: startCol });
      continue;
    }

    // Double-quoted identifier "..."
    if (ch === '"') {
      let raw = '"';
      let val = '';
      advance('"');
      while (i < sql.length) {
        const cur = sql[i];
        raw += cur;
        advance(cur);
        if (cur === '"') {
          if (sql[i] === '"') {
            raw += '"';
            val += '"';
            advance('"');
          } else {
            break;
          }
        } else {
          val += cur;
        }
      }
      tokens.push({ type: 'quoted_ident', value: val, raw, line: startLine, col: startCol });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      let raw = '';
      while (i < sql.length && /[0-9]/.test(sql[i])) {
        raw += sql[i];
        advance(sql[i]);
      }
      if (sql[i] === '.' && /[0-9]/.test(sql[i + 1] || '')) {
        raw += '.';
        advance('.');
        while (i < sql.length && /[0-9]/.test(sql[i])) {
          raw += sql[i];
          advance(sql[i]);
        }
      }
      tokens.push({ type: 'number', value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    // Word / identifier / keyword / variable
    if (/[A-Za-z_@#]/.test(ch)) {
      let raw = '';
      while (i < sql.length && /[A-Za-z0-9_@#$]/.test(sql[i])) {
        raw += sql[i];
        advance(sql[i]);
      }
      tokens.push({ type: 'word', value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    // Multi-char operators
    const two = sql.slice(i, i + 2);
    if (['<>', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '||'].includes(two)) {
      advance(sql[i]);
      advance(sql[i]);
      tokens.push({ type: 'operator', value: two, raw: two, line: startLine, col: startCol });
      continue;
    }

    // Punctuation vs single-char operator
    if ('(),.;:'.includes(ch)) {
      advance(ch);
      tokens.push({ type: 'punct', value: ch, raw: ch, line: startLine, col: startCol });
      continue;
    }

    advance(ch);
    tokens.push({ type: 'operator', value: ch, raw: ch, line: startLine, col: startCol });
  }

  return tokens;
}

/**
 * Split tokenized T-SQL into batches whenever GO appears on its own line.
 */
export function splitTsqlBatches(tokens) {
  const lines = [];
  let curLine = [];
  for (const tok of tokens) {
    if (tok.type === 'newline') {
      lines.push({ tokens: curLine, newlineTok: tok });
      curLine = [];
    } else {
      curLine.push(tok);
    }
  }
  if (curLine.length > 0) {
    lines.push({ tokens: curLine, newlineTok: null });
  }

  const batches = [];
  let currentBatchTokens = [];

  for (const lineObj of lines) {
    const meaningful = lineObj.tokens.filter(
      (t) => t.type !== 'whitespace' && t.type !== 'line_comment' && t.type !== 'block_comment'
    );
    const isGoLine =
      meaningful.length >= 1 &&
      meaningful[0].type === 'word' &&
      meaningful[0].value.toUpperCase() === 'GO' &&
      (meaningful.length === 1 || (meaningful.length === 2 && meaningful[1].type === 'number'));

    if (isGoLine) {
      if (currentBatchTokens.some((t) => t.type !== 'whitespace' && t.type !== 'newline')) {
        batches.push(currentBatchTokens);
      }
      currentBatchTokens = [];
    } else {
      currentBatchTokens.push(...lineObj.tokens);
      if (lineObj.newlineTok) currentBatchTokens.push(lineObj.newlineTok);
    }
  }

  if (currentBatchTokens.some((t) => t.type !== 'whitespace' && t.type !== 'newline')) {
    batches.push(currentBatchTokens);
  }
  return batches;
}
