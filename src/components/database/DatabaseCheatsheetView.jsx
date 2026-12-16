import React, { useMemo, useState } from 'react';
import { Check, Copy, Search, X } from 'lucide-react';
import cheatsheetData from '../../data/database/databaseCheatsheet.json';
import '../../styles/database-cheatsheet.css';

const INLINE_MD_RE = /`([^`\n]+)`|\*\*(?=\S)([^*\n]*?\S|\S)\*\*|\*(?=\S)([^*\n]*?\S|\S)\*/g;

function parseInlineMarkdown(text) {
  const str = String(text ?? '');
  const tokens = [];
  const re = new RegExp(INLINE_MD_RE.source, 'g');
  let lastIndex = 0;
  let match;

  while ((match = re.exec(str)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: str.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      tokens.push({ type: 'code', value: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'strong', value: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'em', value: match[3] });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < str.length) {
    tokens.push({ type: 'text', value: str.slice(lastIndex) });
  }
  return tokens;
}

function getPlainTextFromInlineMarkdown(text) {
  return parseInlineMarkdown(text).map((tok) => tok.value).join('');
}

function renderInlineMarkdown(text) {
  return parseInlineMarkdown(text).map((tok, idx) => {
    if (tok.type === 'code') {
      return <code key={idx} className="zc-db-cs-inline-code">{tok.value}</code>;
    }
    if (tok.type === 'strong') {
      return <strong key={idx}>{tok.value}</strong>;
    }
    if (tok.type === 'em') {
      return <em key={idx}>{tok.value}</em>;
    }
    return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
  });
}

const TSQL_ONLY_VERIFICATIONS = new Set(['sqlserver_verified', 'doc_only']);

function getLectureNumberLabel(sectionId) {
  return String(sectionId).replace(/^lec/, '').padStart(2, '0');
}

export function DatabaseCheatsheetView() {
  const [searchQuery, setSearchQuery] = useState('');
  const [lectureFilter, setLectureFilter] = useState('all');
  const [copiedKey, setCopiedKey] = useState(null);

  // Lecture cards stay in the data file (owner decision B) but are no longer rendered.
  const tableSections = useMemo(
    () =>
      (cheatsheetData.sections || []).filter(
        (section) => Array.isArray(section.commandTable?.rows) && section.commandTable.rows.length > 0
      ),
    []
  );

  const filteredTables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tables = [];

    for (const section of tableSections) {
      if (lectureFilter !== 'all' && section.id !== lectureFilter) continue;
      const rows = section.commandTable.rows;

      const matchingRows = q
        ? rows.filter(
            (row) =>
              ['category', 'command', 'explain', 'notes', 'exampleNote'].some((col) =>
                getPlainTextFromInlineMarkdown(row[col]).toLowerCase().includes(q)
              ) || String(row.example ?? '').toLowerCase().includes(q)
          )
        : rows;

      if (matchingRows.length > 0) {
        tables.push({ section, rows: matchingRows });
      }
    }

    return tables;
  }, [tableSections, lectureFilter, searchQuery]);

  const handleCopy = (text, key) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const hasResults = filteredTables.length > 0;

  return (
    <div className="zc-ws-section zc-db-cs-view" data-testid="database-cheatsheet-view">
      <div className="zc-cs-toolbar glass-panel">
        <div className="zc-cs-toolbar-top">
          <div className="zc-cs-search-box">
            <Search size={16} className="zc-cs-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter SQL commands (Lectures 08–12)..."
              className="zc-cs-search-input"
              aria-label="Filter database cheatsheet commands"
              data-testid="db-cs-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                className="zc-cs-clear-btn"
                onClick={() => setSearchQuery('')}
                aria-label="Clear cheatsheet filter"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="zc-cs-lecture-pills" role="group" aria-label="Filter by lecture">
          <button
            type="button"
            className={`zc-cs-pill ${lectureFilter === 'all' ? 'active' : ''}`}
            onClick={() => setLectureFilter('all')}
            data-testid="db-cs-filter-all"
          >
            All
          </button>
          {tableSections.map((section) => (
            <button
              key={section.id}
              type="button"
              className={`zc-cs-pill ${lectureFilter === section.id ? 'active' : ''}`}
              onClick={() => setLectureFilter(section.id)}
              data-testid={`db-cs-filter-${section.id}`}
            >
              {section.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {!hasResults ? (
        <div className="zc-empty-state glass-panel">
          <p>
            {searchQuery.trim()
              ? <>No SQL commands match &ldquo;{searchQuery}&rdquo;.</>
              : 'No SQL commands match the selected filters.'}
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setSearchQuery('');
              setLectureFilter('all');
            }}
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <section
          className="zc-db-cs-cmd-ref"
          data-testid="db-cs-command-reference"
          aria-labelledby="db-cs-cmd-ref-heading"
        >
          <h2 id="db-cs-cmd-ref-heading" className="zc-db-cs-cmd-ref-title">
            Command Reference
          </h2>
          {filteredTables.map(({ section, rows }) => {
            const lectureNo = getLectureNumberLabel(section.id);
            return (
              <div key={section.id} className="zc-db-cs-table-card glass-panel">
                <div
                  className="zc-db-cs-table-scroll"
                  role="region"
                  aria-label={section.title}
                  tabIndex={0}
                  data-testid={`db-cs-table-${section.id}`}
                >
                  <table className="zc-db-cs-table">
                    <caption className="zc-db-cs-table-caption">{section.title}</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="zc-db-cs-col-no">No</th>
                        <th scope="col" className="zc-db-cs-col-cat">Category</th>
                        <th scope="col" className="zc-db-cs-col-cmd">Command</th>
                        <th scope="col">Explain</th>
                        <th scope="col">Notes</th>
                        <th scope="col" className="zc-db-cs-col-example">Example</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const copyKey = `${section.id}-${row.no}`;
                        const copied = copiedKey === copyKey;
                        return (
                          <tr key={row.no} data-testid={`db-cs-row-${section.id}-${row.no}`}>
                            <td className="zc-db-cs-col-no">{row.no}</td>
                            <td className="zc-db-cs-col-cat">{renderInlineMarkdown(row.category)}</td>
                            <td className="zc-db-cs-col-cmd">{renderInlineMarkdown(row.command)}</td>
                            <td>{renderInlineMarkdown(row.explain)}</td>
                            <td>{renderInlineMarkdown(row.notes)}</td>
                            <td className="zc-db-cs-col-example" data-testid={`db-cs-example-${section.id}-${row.no}`}>
                              <div className="zc-db-cs-example-box">
                                <pre className="zc-db-cs-example-pre"><code>{row.example}</code></pre>
                                <button
                                  type="button"
                                  className="zc-cs-copy-btn zc-db-cs-example-copy"
                                  onClick={() => handleCopy(row.example, copyKey)}
                                  title="Copy example"
                                  aria-label={`Copy example Lecture ${lectureNo} No ${row.no}`}
                                  data-testid={`db-cs-copy-${section.id}-${row.no}`}
                                >
                                  {copied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                                </button>
                              </div>
                              {TSQL_ONLY_VERIFICATIONS.has(row.verification) && (
                                <span
                                  className="zc-db-cs-compat-badge is-tsql-only zc-db-cs-example-badge"
                                  data-testid={`db-cs-tsql-only-${section.id}-${row.no}`}
                                >
                                  T-SQL only
                                </span>
                              )}
                              {row.exampleNote && (
                                <p className="zc-db-cs-example-note">{renderInlineMarkdown(row.exampleNote)}</p>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="zc-db-cs-table-footer">
                  <span className="zc-db-cs-source">{section.commandTable.source.file}</span>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

export default DatabaseCheatsheetView;
