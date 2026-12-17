import React, { useMemo, useState } from 'react';
import { Check, Copy, Search, X } from 'lucide-react';
import cheatsheetData from '../../data/database/databaseCheatsheet.json';
import SqlHighlight from './SqlHighlight';
import '../../styles/database-cheatsheet.css';

const INLINE_MD_RE = /`([^`\n]+)`|\*\*(?=\S)([^*\n]*?\S|\S)\*\*|\*(?=\S)([^*\n]*?\S|\S)\*/g;
const UNAVAILABLE_IN_PLAYGROUND = new Set(['sqlserver_verified', 'doc_only']);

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

function getLectureNumberLabel(sectionId) {
  return String(sectionId).replace(/^lec/, '').padStart(2, '0');
}

function rowMatchesQuery(row, q) {
  return (
    ['category', 'command', 'explain', 'notes', 'exampleNote'].some((col) =>
      getPlainTextFromInlineMarkdown(row[col]).toLowerCase().includes(q)
    ) || String(row.example ?? '').toLowerCase().includes(q)
  );
}

function groupRowsByCategory(rows) {
  const groups = [];
  const byCategory = new Map();
  for (const row of rows) {
    let group = byCategory.get(row.category);
    if (!group) {
      group = { category: row.category, rows: [] };
      byCategory.set(row.category, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

export function DatabaseCheatsheetView() {
  const [searchQuery, setSearchQuery] = useState('');
  const [lectureFilter, setLectureFilter] = useState('all');
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());
  const [preSearchSnapshot, setPreSearchSnapshot] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  // Lecture cards stay in the data file (owner decision B) but are no longer rendered.
  const tableSections = useMemo(
    () =>
      (cheatsheetData.sections || []).filter(
        (section) => Array.isArray(section.commandTable?.rows) && section.commandTable.rows.length > 0
      ),
    []
  );

  const findMatchingKeys = (q) => {
    const matched = new Set();
    for (const section of tableSections) {
      for (const row of section.commandTable.rows) {
        if (rowMatchesQuery(row, q)) {
          matched.add(`${section.id}-${row.no}`);
        }
      }
    }
    return matched;
  };

  const applySearchChange = (nextQuery, { resetLecture = false } = {}) => {
    const prevTrimmed = searchQuery.trim();
    const nextTrimmed = nextQuery.trim().toLowerCase();

    if (!prevTrimmed && nextTrimmed) {
      const snapshot = new Set(expandedKeys);
      const matched = findMatchingKeys(nextTrimmed);
      setPreSearchSnapshot(snapshot);
      setExpandedKeys(new Set([...snapshot, ...matched]));
    } else if (prevTrimmed && nextTrimmed) {
      const snapshot = preSearchSnapshot || new Set();
      const matched = findMatchingKeys(nextTrimmed);
      setExpandedKeys(new Set([...snapshot, ...matched]));
    } else if (prevTrimmed && !nextTrimmed) {
      setExpandedKeys(new Set(preSearchSnapshot || []));
      setPreSearchSnapshot(null);
    }

    setSearchQuery(nextQuery);
    if (resetLecture) {
      setLectureFilter('all');
    }
  };

  const toggleRow = (rowKey) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      return next;
    });
  };

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out = [];

    for (const section of tableSections) {
      if (lectureFilter !== 'all' && section.id !== lectureFilter) continue;
      const rows = section.commandTable.rows;
      const matchingRows = q ? rows.filter((row) => rowMatchesQuery(row, q)) : rows;

      if (matchingRows.length > 0) {
        out.push({
          section,
          rows: matchingRows,
          groups: groupRowsByCategory(matchingRows),
        });
      }
    }

    return out;
  }, [tableSections, lectureFilter, searchQuery]);

  const handleCopy = (text, key) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const hasResults = filteredSections.length > 0;
  const sourceFile = tableSections[0]?.commandTable?.source?.file || 'sql-commands-cheatsheet-by-lecture.md';

  return (
    <div className="zc-ws-section zc-db-cs-view" data-testid="database-cheatsheet-view">
      <div className="zc-cs-toolbar glass-panel">
        <div className="zc-cs-toolbar-top">
          <div className="zc-cs-search-box">
            <Search size={16} className="zc-cs-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => applySearchChange(e.target.value)}
              placeholder="Filter SQL commands (Lectures 08–12)..."
              className="zc-cs-search-input"
              aria-label="Filter database cheatsheet commands"
              data-testid="db-cs-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                className="zc-cs-clear-btn"
                onClick={() => applySearchChange('')}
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
            onClick={() => applySearchChange('', { resetLecture: true })}
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="zc-db-cs-sections" data-testid="db-cs-command-reference">
          {filteredSections.map(({ section, rows, groups }) => {
            const lectureNo = getLectureNumberLabel(section.id);
            const headingId = `db-cs-lecture-title-${section.id}`;
            return (
              <section
                key={section.id}
                className="zc-db-cs-lecture-section glass-panel"
                data-testid={`db-cs-section-${section.id}`}
                aria-labelledby={headingId}
              >
                <header className="zc-db-cs-lecture-head">
                  <h2 id={headingId} className="zc-db-cs-lecture-title">
                    {section.title}
                  </h2>
                  <span className="zc-db-cs-lecture-count">{rows.length} lệnh</span>
                </header>

                <div className="zc-db-cs-groups">
                  {groups.map((group, groupIdx) => (
                    <div
                      key={group.category}
                      className="zc-db-cs-group"
                      data-testid={`db-cs-group-${section.id}-${groupIdx + 1}`}
                    >
                      <h4 className="zc-db-cs-group-title">
                        <span>{getPlainTextFromInlineMarkdown(group.category)}</span>
                        <span className="zc-db-cs-group-count">({group.rows.length})</span>
                      </h4>

                      <div className="zc-db-cs-rows">
                        {group.rows.map((row) => {
                          const rowKey = `${section.id}-${row.no}`;
                          const panelId = `db-cs-panel-${rowKey}`;
                          const isExpanded = expandedKeys.has(rowKey);
                          const copied = copiedKey === rowKey;

                          return (
                            <article
                              key={row.no}
                              className={`zc-db-cs-row${isExpanded ? ' is-expanded' : ''}`}
                              data-testid={`db-cs-row-${rowKey}`}
                            >
                              <button
                                type="button"
                                className="zc-db-cs-row-btn"
                                aria-expanded={isExpanded}
                                aria-controls={panelId}
                                onClick={() => toggleRow(rowKey)}
                              >
                                <span className="zc-db-cs-row-no">{row.no}</span>
                                <span className="zc-db-cs-row-cmd">
                                  {renderInlineMarkdown(row.command)}
                                </span>
                                <span className="zc-db-cs-row-explain">
                                  {renderInlineMarkdown(row.explain)}
                                </span>
                                <span className="zc-db-cs-row-chevron" aria-hidden="true">
                                  {isExpanded ? '▾' : '▸'}
                                </span>
                              </button>

                              <div
                                id={panelId}
                                className="zc-db-cs-row-panel"
                                hidden={!isExpanded}
                              >
                                <p className="zc-db-cs-row-explain-body">
                                  {renderInlineMarkdown(row.explain)}
                                </p>
                                <p className="zc-db-cs-row-notes">
                                  <span className="zc-db-cs-notes-label">Lưu ý: </span>
                                  {renderInlineMarkdown(row.notes)}
                                </p>
                                <div
                                  className="zc-db-cs-example-box"
                                  data-testid={`db-cs-example-${rowKey}`}
                                >
                                  <pre className="zc-db-cs-example-pre">
                                    <code>
                                      <SqlHighlight code={row.example} />
                                    </code>
                                  </pre>
                                  <button
                                    type="button"
                                    className="zc-cs-copy-btn zc-db-cs-example-copy"
                                    onClick={() => handleCopy(row.example, rowKey)}
                                    title="Copy example"
                                    aria-label={`Copy example Lecture ${lectureNo} No ${row.no}`}
                                    data-testid={`db-cs-copy-${rowKey}`}
                                  >
                                    {copied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                                  </button>
                                </div>
                                {row.exampleNote && (
                                  <p className="zc-db-cs-example-note">
                                    {renderInlineMarkdown(row.exampleNote)}
                                  </p>
                                )}
                                {UNAVAILABLE_IN_PLAYGROUND.has(row.verification) && (
                                  <span
                                    className="zc-db-cs-compat-badge is-tsql-only zc-db-cs-example-badge"
                                    data-testid={`db-cs-tsql-only-${rowKey}`}
                                  >
                                    Không chạy trong SQL Playground
                                  </span>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          <footer className="zc-db-cs-page-footer">
            <span className="zc-db-cs-source">{sourceFile}</span>
          </footer>
        </div>
      )}
    </div>
  );
}

export default DatabaseCheatsheetView;
