import React, { useMemo, useState } from 'react';
import { Check, Copy, Search, X } from 'lucide-react';
import cheatsheetData from '../../data/database/databaseCheatsheet.json';
import '../../styles/database-cheatsheet.css';

export function DatabaseCheatsheetView() {
  const [searchQuery, setSearchQuery] = useState('');
  const [lectureFilter, setLectureFilter] = useState('all');
  const [compatFilter, setCompatFilter] = useState('all');
  const [copiedKey, setCopiedKey] = useState(null);

  const sections = useMemo(() => cheatsheetData.sections || [], []);
  const allItems = useMemo(() => {
    const flat = [];
    sections.forEach((section) => {
      (section.items || []).forEach((item) => {
        flat.push({
          ...item,
          lectureId: section.id,
          lectureLabel: section.shortLabel,
          sectionTitle: section.title,
        });
      });
    });
    return flat;
  }, [sections]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (lectureFilter !== 'all' && item.lectureId !== lectureFilter) return false;
      if (compatFilter !== 'all' && item.compatibility !== compatFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.syntax.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.categoryName.toLowerCase().includes(q) ||
        item.source.file.toLowerCase().includes(q)
      );
    });
  }, [allItems, lectureFilter, compatFilter, searchQuery]);

  const handleCopy = (code, key) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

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
              placeholder="Filter Database & T-SQL cheatsheet (Lectures 01–11)..."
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

          <div className="zc-cs-lecture-pills" role="group" aria-label="Filter by SQLite compatibility">
            {[
              { id: 'all', label: 'All Types' },
              { id: 'sqlite_runnable', label: 'Runnable in SQL Playground' },
              { id: 'tsql_only', label: 'T-SQL only' },
              { id: 'concept', label: 'Concept / Modeling' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`zc-cs-pill ${compatFilter === opt.id ? 'active' : ''}`}
                onClick={() => setCompatFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="zc-cs-lecture-pills" role="group" aria-label="Filter by lecture">
          <button
            type="button"
            className={`zc-cs-pill ${lectureFilter === 'all' ? 'active' : ''}`}
            onClick={() => setLectureFilter('all')}
            data-testid="db-cs-filter-all"
          >
            All ({allItems.length})
          </button>
          {sections.map((section) => (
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

      <div className="zc-cs-cards-grid">
        {filteredItems.length === 0 ? (
          <div className="zc-empty-state glass-panel">
            <p>No Database cheatsheet entries match &ldquo;{searchQuery}&rdquo;.</p>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setSearchQuery('');
                setLectureFilter('all');
                setCompatFilter('all');
              }}
            >
              Reset Filters
            </button>
          </div>
        ) : (
          filteredItems.map((item) => {
            const copied = copiedKey === item.id;
            const compatLabel =
              item.compatibility === 'sqlite_runnable'
                ? 'Runnable in SQL Playground'
                : item.compatibility === 'tsql_only'
                  ? 'T-SQL only'
                  : item.visualStatus === 'NOT VERIFIED'
                    ? 'Diagram: NOT VERIFIED'
                    : 'Concept';
            const compatClass =
              item.compatibility === 'sqlite_runnable'
                ? 'is-runnable'
                : item.compatibility === 'tsql_only'
                  ? 'is-tsql-only'
                  : item.visualStatus === 'NOT VERIFIED'
                    ? 'is-not-verified'
                    : '';

            return (
              <article key={item.id} className="zc-cs-item-card glass-panel" data-testid={`db-cs-card-${item.id}`}>
                <div className="zc-cs-item-header">
                  <div>
                    <span className="zc-cs-item-cat">{item.categoryName}</span>
                    <h3 className="zc-cs-item-title">{item.title}</h3>
                  </div>
                  <button
                    type="button"
                    className="zc-cs-copy-btn"
                    onClick={() => handleCopy(item.code, item.id)}
                    title="Copy example snippet"
                    aria-label={`Copy code for ${item.title}`}
                  >
                    {copied ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                  </button>
                </div>

                <div className="zc-cs-syntax-box">
                  <code>{item.syntax}</code>
                </div>
                <p className="zc-cs-item-desc">{item.description}</p>
                <pre className="zc-cs-code-pre">
                  <code>{item.code}</code>
                </pre>

                {item.visualStatus === 'NOT VERIFIED' && (
                  <p className="zc-db-cs-notice" data-testid={`db-cs-not-verified-${item.id}`}>
                    NOT VERIFIED: Slide contains diagram/ER image content that cannot be extracted as text; open the PDF lecture directly for visual notation.
                  </p>
                )}

                <div className="zc-db-cs-meta-row">
                  <span className="zc-db-cs-source" data-testid={`db-cs-source-${item.id}`}>
                    {item.source.file} · p.{item.source.pages}
                  </span>
                  <span className={`zc-db-cs-compat-badge ${compatClass}`} data-testid={`db-cs-badge-${item.id}`}>
                    {compatLabel}
                  </span>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

export default DatabaseCheatsheetView;
