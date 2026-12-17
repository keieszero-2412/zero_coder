import React, { useMemo } from 'react';
import { MSSQL } from '@codemirror/lang-sql';
import { highlightCode, tagHighlighter, tags } from '@lezer/highlight';

const sqlTagHighlighter = tagHighlighter([
  {
    tag: [
      tags.keyword,
      tags.operatorKeyword,
      tags.controlKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.bool,
      tags.null,
    ],
    class: 'zc-sql-tok-keyword',
  },
  {
    tag: [
      tags.function(tags.variableName),
      tags.standard(tags.variableName),
      tags.standard(tags.name),
      tags.typeName,
      tags.className,
    ],
    class: 'zc-sql-tok-fn',
  },
  {
    tag: [tags.string, tags.special(tags.string)],
    class: 'zc-sql-tok-string',
  },
  {
    tag: [tags.number, tags.integer, tags.float],
    class: 'zc-sql-tok-number',
  },
]);

function tokenizeSql(code) {
  const source = String(code ?? '');
  if (!source) return [];
  try {
    const tree = MSSQL.language.parser.parse(source);
    const parts = [];
    highlightCode(
      source,
      tree,
      sqlTagHighlighter,
      (text, classes) => {
        if (text) parts.push({ text, classes: classes || '' });
      },
      () => {
        parts.push({ text: '\n', classes: '' });
      }
    );
    return parts;
  } catch {
    return [{ text: source, classes: '' }];
  }
}

export function SqlHighlight({ code }) {
  const tokens = useMemo(() => tokenizeSql(code), [code]);
  if (tokens.length === 0) return null;

  return tokens.map((tok, idx) =>
    tok.classes ? (
      <span key={idx} className={tok.classes}>
        {tok.text}
      </span>
    ) : (
      <React.Fragment key={idx}>{tok.text}</React.Fragment>
    )
  );
}

export default SqlHighlight;
