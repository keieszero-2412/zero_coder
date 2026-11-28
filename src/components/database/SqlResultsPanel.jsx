import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { serializeResultSetToCsv } from '../../utils/sql/sqlUiHelpers';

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
              <div key={`rs-${idx}`}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '0.35rem',
                    fontSize: '0.75rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>
                    {rs.rowCount} row{rs.rowCount === 1 ? '' : 's'} ({rs.elapsedMs} ms)
                    {rs.truncated ? ' — truncated at 1,000 rows' : ''}
                  </span>
                  <button
                    type="button"
                    className="zc-sql-icon-btn"
                    onClick={() => handleCopyCsv(rs, idx)}
                    title="Copy result set as CSV"
                  >
                    {copiedIdx === idx ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedIdx === idx ? 'Copied' : 'Copy CSV'}</span>
                  </button>
                </div>

                <div className="zc-sql-table-wrap">
                  <table className="zc-sql-table">
                    <thead>
                      <tr>
                        {rs.columns.map((col, cIdx) => (
                          <th key={`${col}-${cIdx}`}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rs.rows.map((row, rIdx) => (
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
                  </table>
                </div>
              </div>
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
