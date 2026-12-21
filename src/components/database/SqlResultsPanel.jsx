import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { sameSqlRows, serializeResultSetToCsv } from '../../utils/sql/sqlUiHelpers';

// Keep metadata, headers and CSV actions live while reusing an unchanged table body.
const ResultRows = React.memo(function ResultRows({ rows }) {
  return (
    <tbody>
      {rows.map((row, rIdx) => (
        <tr key={`r-${rIdx}`}>
          {row.map((val, cIdx) => (
            <td key={`c-${rIdx}-${cIdx}`}>
              {val === null || val === undefined ? (
                <span className="zc-sql-null-badge">NULL</span>
              ) : (
                String(val)
              )}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}, (previous, next) => sameSqlRows(previous.rows, next.rows));

function ResultSetTable({ rs, idx, copiedIdx, onCopyCsv }) {
  const topScrollRef = useRef(null);
  const tableWrapRef = useRef(null);
  const tableRef = useRef(null);
  const syncingRef = useRef(false);
  const [scrollWidth, setScrollWidth] = useState(0);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);

  useEffect(() => {
    const wrapEl = tableWrapRef.current;
    const tableEl = tableRef.current;
    if (!wrapEl || !tableEl) return undefined;

    const measure = () => {
      const nextScrollWidth = wrapEl.scrollWidth;
      const nextClientWidth = wrapEl.clientWidth;
      setScrollWidth(nextScrollWidth);
      setHasHorizontalOverflow(nextScrollWidth > nextClientWidth + 1);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(wrapEl);
    ro.observe(tableEl);
    return () => ro.disconnect();
  }, [rs]);

  const handleTopScroll = () => {
    if (syncingRef.current || !topScrollRef.current || !tableWrapRef.current) return;
    syncingRef.current = true;
    tableWrapRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    requestAnimationFrame(() => {
      syncingRef.current = false;
    });
  };

  const handleTableScroll = () => {
    if (syncingRef.current || !topScrollRef.current || !tableWrapRef.current) return;
    syncingRef.current = true;
    topScrollRef.current.scrollLeft = tableWrapRef.current.scrollLeft;
    requestAnimationFrame(() => {
      syncingRef.current = false;
    });
  };

  return (
    <div className="zc-sql-resultset">
      <div className="zc-sql-resultset-meta">
        <span>
          {rs.rowCount} row{rs.rowCount === 1 ? '' : 's'} ({rs.elapsedMs} ms)
          {rs.truncated ? ' — output truncated' : ''}
          {rs.isPreview ? ` — showing first ${rs.rows.length.toLocaleString()} rows` : ''}
        </span>
        <button
          type="button"
          className="zc-sql-icon-btn"
          onClick={() => onCopyCsv(rs, idx)}
          title={rs.isPreview ? 'Copy preview as CSV' : 'Copy result set as CSV'}
        >
          {copiedIdx === idx ? <Check size={12} /> : <Copy size={12} />}
          <span>{copiedIdx === idx ? 'Copied' : rs.isPreview ? 'Copy preview CSV' : 'Copy CSV'}</span>
        </button>
      </div>

      {hasHorizontalOverflow && (
        <div
          ref={topScrollRef}
          className="zc-sql-top-scroll"
          onScroll={handleTopScroll}
          aria-label="Horizontal table scrollbar"
          data-testid="sql-results-top-scroll"
        >
          <div style={{ width: `${scrollWidth}px`, height: '1px' }} />
        </div>
      )}

      <div
        ref={tableWrapRef}
        className="zc-sql-table-wrap"
        onScroll={handleTableScroll}
        data-testid="sql-results-table-wrap"
      >
        <table ref={tableRef} className="zc-sql-table">
          <thead>
            <tr>
              {rs.columns.map((col, cIdx) => (
                <th key={`${col}-${cIdx}`}>{col}</th>
              ))}
            </tr>
          </thead>
          <ResultRows rows={rs.rows} />
        </table>
      </div>
    </div>
  );
}

export function SqlResultsPanel({ executionResult, isRunning }) {
  const [activeTab, setActiveTab] = useState('results');
  const [copiedIdx, setCopiedIdx] = useState(null);

  const resultSets = executionResult?.resultSets || [];
  const messages = executionResult?.messages || [];
  const collationHint = executionResult?.collationHint || null;

  const effectiveTab =
    activeTab === 'results' && resultSets.length === 0 && messages.length > 0 ? 'messages' : activeTab;

  const handleCopyCsv = async (rs, idx) => {
    try {
      const csv = serializeResultSetToCsv(rs);
      await navigator.clipboard.writeText(csv);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section className="zc-sql-results-card" aria-label="SQL Output">
      <div className="zc-sql-tabs">
        <div className="zc-sql-tab-list" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'results'}
            className={`zc-sql-tab-btn ${effectiveTab === 'results' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('results')}
          >
            Results ({resultSets.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'messages'}
            className={`zc-sql-tab-btn ${effectiveTab === 'messages' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('messages')}
          >
            Messages ({messages.length + (collationHint ? 1 : 0)})
          </button>
        </div>
        {isRunning && <span className="zc-sql-badge">Executing query...</span>}
      </div>

      <div className="zc-sql-results-body">
        {effectiveTab === 'results' ? (
          resultSets.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Run a query to inspect results.
            </p>
          ) : (
            resultSets.map((rs, idx) => (
              <ResultSetTable
                key={`rs-${idx}`}
                rs={rs}
                idx={idx}
                copiedIdx={copiedIdx}
                onCopyCsv={handleCopyCsv}
              />
            ))
          )
        ) : (
          <div>
            {messages.length === 0 && !collationHint ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                No execution messages yet.
              </p>
            ) : (
              <>
                {messages.map((msg, idx) => (
                  <div
                    key={`msg-${idx}`}
                    className={`zc-sql-msg ${msg.type === 'error' ? 'is-error' : ''}`}
                  >
                    {msg.line ? `Line ${msg.line}: ` : ''}
                    {msg.text}
                  </div>
                ))}
                {collationHint && <div className="zc-sql-msg is-hint">{collationHint}</div>}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
