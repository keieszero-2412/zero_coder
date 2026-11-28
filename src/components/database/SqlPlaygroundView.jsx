import React, { useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { MSSQL, sql } from '@codemirror/lang-sql';
import { keymap } from '@codemirror/view';
import {
  Bookmark,
  BookOpen,
  Code2,
  Database,
  Eraser,
  HelpCircle,
  History,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { getCodeTheme } from '../../theme/CodeTheme';
import { useSqlWorkspace } from '../../hooks/useSqlWorkspace';
import {
  buildCodeMirrorSchema,
  formatDatasetSize,
  SQL_CURATED_EXAMPLES,
} from '../../utils/sql/sqlUiHelpers';
import { SqlObjectExplorer } from './SqlObjectExplorer';
import { SqlResultsPanel } from './SqlResultsPanel';
import '../../styles/sql-playground.css';

export function SqlPlaygroundView() {
  const { settings } = useSettings();
  const ws = useSqlWorkspace();
  const editorViewRef = useRef(null);

  const [openPopover, setOpenPopover] = useState(null); // 'examples' | 'history' | 'help' | null
  const [saveTitle, setSaveTitle] = useState('');

  const schemaMap = useMemo(() => buildCodeMirrorSchema(ws.activeDbEntry), [ws.activeDbEntry]);
  const runCurrentSql = ws.executeSql;

  const extensions = useMemo(() => {
    const runKeymap = keymap.of([
      {
        key: 'Mod-Enter',
        run: () => {
          runCurrentSql();
          return true;
        },
      },
      {
        key: 'F5',
        run: () => {
          runCurrentSql();
          return true;
        },
      },
    ]);
    return [
      sql({
        dialect: MSSQL,
        schema: schemaMap,
        upperCaseKeywords: true,
      }),
      runKeymap,
    ];
  }, [schemaMap, runCurrentSql]);

  const cmTheme = useMemo(() => getCodeTheme(settings?.theme || 'midnight'), [settings?.theme]);

  const handleRunSelection = () => {
    const view = editorViewRef.current;
    if (!view) {
      ws.executeSql();
      return;
    }
    const sel = view.state.selection.main;
    const selectedText = sel.empty ? '' : view.state.sliceDoc(sel.from, sel.to);
    ws.executeSql(selectedText.trim() ? selectedText : null);
  };

  const handleInsertExample = (exampleSql) => {
    ws.setEditorSql(exampleSql);
    setOpenPopover(null);
  };

  const handleSaveQuery = async (e) => {
    e.preventDefault();
    const title = saveTitle.trim() || `Query (${ws.activeDbId})`;
    await ws.saveNamedQuery(title);
    setSaveTitle('');
  };

  const togglePopover = (name) => {
    setOpenPopover((prev) => (prev === name ? null : name));
  };

  const examples = SQL_CURATED_EXAMPLES[ws.activeDbId] || [];

  if (ws.catalogLoading) {
    return (
      <div className="zc-sql-editor-card" style={{ padding: '1.5rem', color: 'var(--text-secondary)' }}>
        Loading SQL dataset catalog...
      </div>
    );
  }

  if (ws.catalogError) {
    return (
      <div className="zc-sql-editor-card" style={{ padding: '1.5rem', color: '#f87171' }}>
        {ws.catalogError}
      </div>
    );
  }

  return (
    <div className="zc-sql-playground" data-testid="sql-playground-view">
      <SqlObjectExplorer
        catalog={ws.catalog}
        activeDbId={ws.activeDbId}
        loadedDbId={ws.loadedDbId}
        loadingDbId={ws.loadingDbId}
        runtimeObjects={ws.runtimeObjectsByDb[ws.activeDbId] || []}
        columnDetailsByKey={ws.columnDetailsByKey}
        onSelectDatabase={ws.selectDatabase}
        onRefreshSchema={ws.refreshSchema}
        onResetDatabase={ws.resetDatabase}
        onExpandObject={ws.describeTableColumns}
        onSelectTop1000={ws.selectTop1000}
      />

      <div className="zc-sql-main">
        {ws.dbError && (
          <div className="zc-sql-msg is-error" role="alert">
            {ws.dbError}
          </div>
        )}

        <section className="zc-sql-editor-card" aria-label="SQL Query Editor">
          <div className="zc-sql-toolbar">
            <div className="zc-sql-toolbar-group">
              <span className="zc-sql-badge" data-testid="sql-active-db-badge">
                <Database size={12} style={{ marginRight: '0.3rem' }} />
                {ws.activeDbEntry?.displayName || ws.activeDbId}
                {ws.activeDbEntry ? ` (${formatDatasetSize(ws.activeDbEntry.rawBytes)})` : ''}
              </span>
              {ws.loadingDbId && (
                <span className="zc-sql-badge">
                  Loading {ws.loadingDbId}...
                </span>
              )}
              {ws.cacheBypassed && (
                <span className="zc-sql-badge" title="Cache API quota unavailable; using in-memory copy">
                  Cache Bypassed
                </span>
              )}
              {ws.dbSwitchMs !== null && !ws.loadingDbId && (
                <span className="zc-sql-badge">{ws.dbSwitchMs} ms</span>
              )}
            </div>

            <div className="zc-sql-toolbar-group">
              <button
                type="button"
                className="zc-sql-btn is-primary"
                onClick={() => ws.executeSql()}
                disabled={!ws.loadedDbId || Boolean(ws.loadingDbId) || ws.isRunning}
                title="Run query (Ctrl+Enter or F5)"
                data-testid="sql-run-btn"
              >
                <Play size={13} />
                <span>Run</span>
              </button>
              <button
                type="button"
                className="zc-sql-btn"
                onClick={handleRunSelection}
                disabled={!ws.loadedDbId || Boolean(ws.loadingDbId) || ws.isRunning}
                title="Run selected SQL text"
              >
                <Code2 size={13} />
                <span>Run Selection</span>
              </button>
              <button
                type="button"
                className="zc-sql-btn is-danger"
                onClick={ws.cancelQuery}
                disabled={!ws.isRunning}
                title="Cancel active execution"
              >
                <Square size={12} />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                className="zc-sql-btn"
                onClick={() => ws.setEditorSql('')}
                disabled={ws.isRunning}
                title="Clear editor"
              >
                <Eraser size={13} />
                <span>Clear</span>
              </button>

              <button
                type="button"
                className="zc-sql-btn"
                onClick={() => togglePopover('examples')}
                aria-expanded={openPopover === 'examples'}
                title="Insert curated non-PII example query"
              >
                <BookOpen size={13} />
                <span>Examples</span>
              </button>

              <button
                type="button"
                className="zc-sql-btn"
                onClick={() => togglePopover('history')}
                aria-expanded={openPopover === 'history'}
                title="Saved queries and query history"
              >
                <History size={13} />
                <span>History</span>
              </button>

              <button
                type="button"
                className="zc-sql-btn"
                onClick={() => togglePopover('help')}
                aria-expanded={openPopover === 'help'}
                title="T-SQL engine capabilities & collation guide"
              >
                <HelpCircle size={13} />
                <span>SQL Help</span>
              </button>

              {openPopover === 'examples' && (
                <div className="zc-sql-popover" role="dialog" aria-label="Curated SQL Examples">
                  <div style={{ fontWeight: 700, marginBottom: '0.45rem' }}>
                    Examples for {ws.activeDbEntry?.displayName || ws.activeDbId} (insert only)
                  </div>
                  {examples.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      className="zc-sql-popover-item"
                      onClick={() => handleInsertExample(ex.sql)}
                    >
                      <strong>{ex.title}</strong>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        {ex.sql.split('\n')[0]}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {openPopover === 'history' && (
                <div className="zc-sql-popover" role="dialog" aria-label="Saved Queries & History">
                  <form onSubmit={handleSaveQuery} style={{ display: 'flex', gap: '0.35rem', marginBottom: '0.6rem' }}>
                    <input
                      type="text"
                      value={saveTitle}
                      onChange={(e) => setSaveTitle(e.target.value)}
                      placeholder="Query title..."
                      style={{
                        flex: 1,
                        padding: '0.3rem 0.45rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-base)',
                        color: 'var(--text-primary)',
                        fontSize: '0.76rem',
                      }}
                    />
                    <button type="submit" className="zc-sql-btn">
                      <Bookmark size={12} />
                      <span>Save</span>
                    </button>
                  </form>

                  <div style={{ fontWeight: 700, marginBottom: '0.3rem' }}>
                    Saved ({ws.savedQueries.length})
                  </div>
                  {ws.savedQueries.map((sq) => (
                    <div key={sq.id} style={{ display: 'flex', gap: '0.25rem', alignItems: 'center', marginBottom: '0.3rem' }}>
                      <button
                        type="button"
                        className="zc-sql-popover-item"
                        style={{ marginBottom: 0, flex: 1 }}
                        onClick={() => {
                          ws.setEditorSql(sq.sql);
                          setOpenPopover(null);
                        }}
                      >
                        <strong>{sq.title}</strong>
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{sq.dbId}</span>
                      </button>
                      <button
                        type="button"
                        className="zc-sql-icon-btn"
                        onClick={() => ws.deleteSavedQuery(sq.id)}
                        title="Delete saved query"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}

                  <div style={{ fontWeight: 700, margin: '0.5rem 0 0.3rem' }}>
                    Recent History ({ws.queryHistory.length})
                  </div>
                  {ws.queryHistory.slice(0, 10).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      className="zc-sql-popover-item"
                      onClick={() => {
                        ws.setEditorSql(h.sql);
                        setOpenPopover(null);
                      }}
                    >
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
                        {h.sql.slice(0, 90)}
                      </span>
                      <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                        {h.dbId} • {h.rowCount} rows • {h.durationMs} ms • {h.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {openPopover === 'help' && (
                <div className="zc-sql-popover" role="dialog" aria-label="SQL Engine Help">
                  <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
                    T-SQL Compatibility & Collation Guide
                  </div>
                  <p style={{ margin: '0 0 0.45rem', color: 'var(--text-secondary)' }}>
                    Queries run locally inside an isolated in-memory SQLite WASM Worker. Your edits affect only your session and can be reset via <strong>Reset DB</strong>.
                  </p>
                  <div style={{ fontWeight: 600, marginBottom: '0.2rem' }}>Supported:</div>
                  <div style={{ color: 'var(--text-secondary)', marginBottom: '0.45rem' }}>
                    <code>SELECT TOP (n)</code>, schema prefixes (<code>SalesLT.</code>, <code>dbo.</code>), <code>JOIN</code>s, CTEs, <code>ISNULL</code>, <code>CHARINDEX</code>, <code>SUBSTRING</code>, <code>CONCAT</code>, <code>DATEPART</code>/<code>DATEDIFF</code>/<code>DATEADD</code>, <code>GO</code> batches, <code>USE</code>.
                  </div>
                  <div style={{ fontWeight: 600, marginBottom: '0.2rem' }}>Unsupported in Sandbox:</div>
                  <div style={{ color: 'var(--text-secondary)', marginBottom: '0.45rem' }}>
                    Stored procedures, triggers, user-defined functions, <code>PIVOT</code>/<code>CROSS APPLY</code>, <code>FORMAT</code>, <code>STRING_AGG</code>, <code>OFFSET ... FETCH</code>, <code>TOP ... WITH TIES</code>.
                  </div>
                  <div style={{ fontWeight: 600, marginBottom: '0.2rem' }}>Collation Difference:</div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    SQLite compares text case-sensitively by default (unlike SQL Server CI). Use <code>LOWER(...)</code> or <code>zc_vn_like()</code> for case-insensitive matching.
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="zc-sql-codemirror-wrap">
            <CodeMirror
              value={ws.activeSql}
              height="240px"
              theme={cmTheme}
              extensions={extensions}
              onCreateEditor={(view) => {
                editorViewRef.current = view;
              }}
              onChange={(value) => ws.setEditorSql(value)}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLineGutter: true,
                foldGutter: true,
                autocompletion: true,
              }}
            />
          </div>
        </section>

        <SqlResultsPanel executionResult={ws.executionResult} isRunning={ws.isRunning} />
      </div>
    </div>
  );
}
