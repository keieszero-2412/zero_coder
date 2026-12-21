import { editorCompletions } from '../../utils/editor/completionKeymap';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { sqlEditorLanguage } from '../../utils/sql/sqlEditorLanguage';
import { keymap } from '@codemirror/view';
import {
  Bookmark,
  BookOpen,
  Code2,
  Database,
  Eraser,
  HelpCircle,
  History,
  PanelLeft,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import { TerminalNodeAiIcon } from '../icons/TerminalNodeAiIcon';
import { useSettings } from '../../context/SettingsContext';
import { getCodeTheme } from '../../theme/CodeTheme';
import { useSqlWorkspace } from '../../hooks/useSqlWorkspace';
import { useSplitPaneResize } from '../../hooks/useSplitPaneResize';
import {
  buildCodeMirrorSchema,
  buildSqlAiContext,
  formatDatabaseDisplayName,
  formatDatasetSize,
  SQL_CURATED_EXAMPLES,
} from '../../utils/sql/sqlUiHelpers';
import { LearningAIChat } from '../LearningAIChat';
import { AiFixReviewBar } from '../AiFixReviewBar';
import { SqlObjectExplorer } from './SqlObjectExplorer';
import { SqlResultsPanel } from './SqlResultsPanel';
import '../../styles/sql-playground.css';

export function SqlPlaygroundView() {
  const { settings } = useSettings();
  const ws = useSqlWorkspace({ syncPlayground: true });
  const editorViewRef = useRef(null);
  const actionsWrapRef = useRef(null);
  const splitBodyRef = useRef(null);
  const mainColRef = useRef(null);

  const [openPopover, setOpenPopover] = useState(null); // 'examples' | 'history' | 'help' | null
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [stagedFix, setStagedFix] = useState(null);
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    setStagedFix(null);
  }, [ws.activeDbId]);

  useEffect(() => {
    const el = splitBodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const sync = () => setContainerWidth(el.getBoundingClientRect().width || 1280);
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const CENTER_MIN = 360;
  const EXPLORER_MIN = 180;
  const AI_MIN = 280;
  const SPLITTER_W = aiOpen ? 16 : 8;

  const leftResize = useSplitPaneResize({
    orientation: 'horizontal',
    initialSize: 280,
    defaultSize: 280,
    min: EXPLORER_MIN,
    max: 480,
    getBounds: () => {
      const total = splitBodyRef.current?.getBoundingClientRect().width || containerWidth || 1280;
      const rightReserved = aiOpen ? AI_MIN : 0;
      return {
        min: EXPLORER_MIN,
        max: Math.max(EXPLORER_MIN, Math.min(480, total - CENTER_MIN - rightReserved - SPLITTER_W)),
      };
    },
  });

  const aiResize = useSplitPaneResize({
    orientation: 'horizontal',
    initialSize: 360,
    defaultSize: 360,
    min: AI_MIN,
    max: 520,
    reverse: true,
    getBounds: () => {
      const total = splitBodyRef.current?.getBoundingClientRect().width || containerWidth || 1280;
      const availForRight = total - leftResize.size - CENTER_MIN - SPLITTER_W;
      return {
        min: AI_MIN,
        max: Math.max(AI_MIN, Math.min(520, availForRight)),
      };
    },
  });

  const editorHeightResize = useSplitPaneResize({
    orientation: 'vertical',
    initialSize: 240,
    defaultSize: 240,
    min: 140,
    max: 520,
    getBounds: () => {
      const totalH = mainColRef.current?.getBoundingClientRect().height || 620;
      return {
        min: 140,
        max: Math.max(140, totalH - 200),
      };
    },
  });

  const effectiveLeftWidth = (() => {
    const rightReserve = aiOpen ? AI_MIN : 0;
    const maxL = Math.max(EXPLORER_MIN, containerWidth - CENTER_MIN - rightReserve - SPLITTER_W);
    return Math.min(leftResize.size, maxL);
  })();

  const effectiveRightWidth = aiOpen
    ? (() => {
        const maxR = Math.max(AI_MIN, containerWidth - effectiveLeftWidth - CENTER_MIN - SPLITTER_W);
        return Math.min(aiResize.size, maxR);
      })()
    : 0;

  const gridTemplateColumns = aiOpen
    ? `${Math.round(effectiveLeftWidth)}px 8px minmax(0, 1fr) 8px ${Math.round(effectiveRightWidth)}px`
    : `${Math.round(effectiveLeftWidth)}px 8px minmax(0, 1fr)`;

  const handleCloseAi = () => {
    setAiOpen(false);
    setStagedFix(null);
  };

  const handleAcceptStagedSql = () => {
    if (!stagedFix) return;
    ws.setEditorSql(stagedFix.stagedCode);
    setStagedFix(null);
  };

  const handleRejectStagedSql = () => {
    if (!stagedFix) return;
    ws.setEditorSql(stagedFix.originalCode);
    setStagedFix(null);
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpenPopover(null);
        setMobileExplorerOpen(false);
        setAiOpen(false);
      }
    };
    const handleMouseDown = (e) => {
      if (actionsWrapRef.current && !actionsWrapRef.current.contains(e.target)) {
        setOpenPopover(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, []);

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
      sqlEditorLanguage(schemaMap),
      editorCompletions,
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
    setStagedFix(null);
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
  const activeDbDisplayName = formatDatabaseDisplayName(ws.activeDbEntry || ws.activeDbId);
  const sqlAiContext = useMemo(
    () =>
      buildSqlAiContext({
        activeDbEntry: ws.activeDbEntry,
        activeDbId: ws.activeDbId,
        activeSql: ws.activeSql,
        lastError: ws.executionResult?.error || '',
      }),
    [ws.activeDbEntry, ws.activeDbId, ws.activeSql, ws.executionResult?.error]
  );

  if (ws.catalogLoading) {
    return (
      <div className="zc-sql-editor-card" style={{ padding: '1.5rem', color: 'var(--text-secondary)' }}>
        Loading SQL dataset catalog...
      </div>
    );
  }

  if (ws.catalogError) {
    const isAuthError = /401|403|sign in|unauthorized|session|access/i.test(ws.catalogError);
    return (
      <div className="zc-sql-playground" data-testid="sql-playground-view">
        <section
          className="zc-sql-catalog-error-card"
          role="alert"
          data-testid="sql-catalog-error-card"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.95rem' }}>
            <Database size={18} />
            <span>Unable to Load SQL Datasets</span>
          </div>
          <p className="zc-sql-msg is-error" style={{ margin: '0.65rem 0' }}>
            {ws.catalogError}
          </p>
          {isAuthError && (
            <p style={{ margin: '0 0 0.75rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Please verify your active ZeroCoder session or sign in again, then click Retry.
            </p>
          )}
          <button
            type="button"
            className="zc-sql-btn is-primary"
            onClick={ws.retryCatalog}
            data-testid="sql-catalog-retry-btn"
          >
            <RefreshCw size={13} />
            <span>Retry</span>
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className={`zc-sql-playground ${aiOpen ? 'has-ai-open' : ''}`} data-testid="sql-playground-view">
      <header className="zc-sql-topbar" aria-label="SQL Workspace Toolbar">
        <div className="zc-sql-toolbar-group zc-sql-topbar-status">
          <button
            type="button"
            className="zc-sql-btn zc-sql-mobile-only"
            onClick={() => setMobileExplorerOpen((v) => !v)}
            aria-expanded={mobileExplorerOpen}
            title="Toggle SQL Object Explorer"
            data-testid="sql-mobile-explorer-toggle"
          >
            <PanelLeft size={14} />
            <span>Explorer</span>
          </button>
          <span className="zc-sql-badge" data-testid="sql-active-db-badge">
            <span className={`zc-sql-dot ${ws.loadedDbId === ws.activeDbId ? 'is-active' : ''}`} />
            <Database size={13} />
            <span className="zc-sql-badge-name">{activeDbDisplayName}</span>
            {ws.activeDbEntry && (
              <span className="zc-sql-badge-meta">· {formatDatasetSize(ws.activeDbEntry.rawBytes)}</span>
            )}
            {ws.dbSwitchMs !== null && !ws.loadingDbId && (
              <span className="zc-sql-badge-meta">· {ws.dbSwitchMs} ms</span>
            )}
          </span>
          {ws.loadingDbId && (
            <span className="zc-sql-badge is-loading">
              Loading {ws.loadingDbId}...
            </span>
          )}
          {ws.cacheBypassed && (
            <span className="zc-sql-badge" title="Cache API quota unavailable; using in-memory copy">
              Cache Bypassed
            </span>
          )}
        </div>

        <div className="zc-sql-toolbar-group zc-sql-toolbar-actions" ref={actionsWrapRef}>
          <button
            type="button"
            className="zc-sql-btn is-primary"
            onClick={() => ws.executeSql()}
            disabled={!ws.loadedDbId || Boolean(ws.loadingDbId) || ws.isRunning}
            title="Run query (Ctrl+Enter or F5)"
            data-testid="sql-run-btn"
          >
            <Play size={14} />
            <span>Run</span>
          </button>
          <button
            type="button"
            className="zc-sql-btn"
            onClick={handleRunSelection}
            disabled={!ws.loadedDbId || Boolean(ws.loadingDbId) || ws.isRunning}
            title="Run selected SQL text"
          >
            <Code2 size={14} />
            <span>Run Selection</span>
          </button>
          <button
            type="button"
            className="zc-sql-btn is-danger"
            onClick={ws.cancelQuery}
            disabled={!ws.isRunning}
            title="Cancel active execution"
            data-testid="sql-cancel-btn"
          >
            <Square size={13} />
            <span>Cancel</span>
          </button>
          <button
            type="button"
            className="zc-sql-btn"
            onClick={() => {
              setStagedFix(null);
              ws.setEditorSql('');
            }}
            disabled={ws.isRunning}
            title="Clear editor"
            data-testid="sql-clear-btn"
          >
            <Eraser size={14} />
            <span>Clear</span>
          </button>

          <button
            type="button"
            className="zc-sql-btn"
            onClick={() => togglePopover('examples')}
            aria-expanded={openPopover === 'examples'}
            title="Insert curated non-PII example query"
            data-testid="sql-examples-btn"
          >
            <BookOpen size={14} />
            <span>Examples</span>
          </button>

          <button
            type="button"
            className="zc-sql-btn"
            onClick={() => togglePopover('history')}
            aria-expanded={openPopover === 'history'}
            title="Saved queries and query history"
            data-testid="sql-history-btn"
          >
            <History size={14} />
            <span>History</span>
          </button>

          <button
            type="button"
            className="zc-sql-btn"
            onClick={() => togglePopover('help')}
            aria-expanded={openPopover === 'help'}
            title="T-SQL engine capabilities & collation guide"
            data-testid="sql-help-btn"
          >
            <HelpCircle size={14} />
            <span>SQL Help</span>
          </button>

          <button
            type="button"
            className={`zc-sql-btn is-ai-pill ${aiOpen ? 'is-active' : ''}`}
            onClick={() => {
              setAiOpen((v) => {
                if (v) setStagedFix(null);
                return !v;
              });
            }}
            aria-expanded={aiOpen}
            title="Ask AI"
            aria-label="Ask AI Assistant"
            data-testid="sql-ai-helper-toggle"
          >
            <TerminalNodeAiIcon size={14} />
            <span>Ask AI</span>
          </button>

          {openPopover === 'examples' && (
            <div className="zc-sql-popover" role="dialog" aria-label="Curated SQL Examples">
              <div style={{ fontWeight: 700, marginBottom: '0.45rem' }}>
                Examples for {activeDbDisplayName} (insert only)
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
      </header>

      <div
        ref={splitBodyRef}
        className="zc-sql-split-body"
        style={{ gridTemplateColumns }}
      >
        <SqlObjectExplorer
          catalog={ws.catalog}
          activeDbId={ws.activeDbId}
          loadedDbId={ws.loadedDbId}
          loadingDbId={ws.loadingDbId}
          runtimeObjects={ws.runtimeObjectsByDb[ws.activeDbId] || []}
          columnDetailsByKey={ws.columnDetailsByKey}
          mobileOpen={mobileExplorerOpen}
          onCloseMobile={() => setMobileExplorerOpen(false)}
          onSelectDatabase={(nextDbId) => {
            setStagedFix(null);
            ws.selectDatabase(nextDbId);
          }}
          onRefreshSchema={ws.refreshSchema}
          onResetDatabase={() => {
            setStagedFix(null);
            ws.resetDatabase();
          }}
          onExpandObject={ws.describeTableColumns}
          onSelectTop1000={ws.selectTop1000}
        />

        <div
          className={`zc-split-handle is-horizontal is-desktop-only ${leftResize.isDragging ? 'is-dragging' : ''}`}
          aria-label="Resize Object Explorer and SQL Editor"
          data-testid="sql-split-explorer"
          {...leftResize.handleProps}
        >
          <span className="zc-split-handle-grip" />
        </div>

        <div className="zc-sql-main" ref={mainColRef}>
          {ws.dbError && (
            <div className="zc-sql-msg is-error" role="alert">
              {ws.dbError}
            </div>
          )}

          <section
            className="zc-sql-editor-card"
            aria-label="SQL Query Editor"
            style={{ flex: `0 0 ${Math.round(stagedFix ? Math.max(290, editorHeightResize.size) : editorHeightResize.size)}px` }}
          >
            <div className="zc-sql-editor-pane-header">
              <span className="zc-sql-editor-pane-title" data-testid="sql-editor-pane-title">
                <Code2 size={13} />
                <span>QUERY.SQL</span>
              </span>
              <span className="zc-sql-editor-pane-hint">Ctrl+Enter to run</span>
            </div>

            <AiFixReviewBar
              stagedFix={stagedFix}
              onAccept={handleAcceptStagedSql}
              onReject={handleRejectStagedSql}
            />

            <div className="zc-sql-codemirror-wrap">
              <CodeMirror
                style={{ fontSize: settings?.editorFontSize || '14px' }}
                value={stagedFix ? stagedFix.stagedCode : ws.activeSql}
                height="100%"
                theme={cmTheme}
                extensions={extensions}
                onCreateEditor={(view) => {
                  editorViewRef.current = view;
                }}
                onChange={(value) => {
                  if (stagedFix) {
                    setStagedFix((prev) => (prev ? { ...prev, stagedCode: value } : null));
                  } else {
                    ws.setEditorSql(value);
                  }
                }}
                basicSetup={{
                  lineNumbers: true,
                  highlightActiveLineGutter: true,
                  foldGutter: true,
                  autocompletion: false,
                  completionKeymap: false,
                }}
              />
            </div>
          </section>

          <div
            className={`zc-split-handle is-vertical ${editorHeightResize.isDragging ? 'is-dragging' : ''}`}
            aria-label="Resize SQL Editor and Results"
            data-testid="sql-split-editor-results"
            {...editorHeightResize.handleProps}
          >
            <span className="zc-split-handle-grip" />
          </div>

          <SqlResultsPanel executionResult={ws.executionResult} isRunning={ws.isRunning} />
        </div>

        {aiOpen && (
          <>
            <div
              className={`zc-split-handle is-horizontal is-desktop-only ${aiResize.isDragging ? 'is-dragging' : ''}`}
              aria-label="Resize SQL Editor and AI Assistant"
              data-testid="sql-split-ai"
              {...aiResize.handleProps}
            >
              <span className="zc-split-handle-grip" />
            </div>
            <aside className="zc-sql-ai-drawer" aria-label="SQL AI Helper" data-testid="sql-ai-helper-panel">
            <LearningAIChat
              isOpen={aiOpen}
              onClose={handleCloseAi}
              notebookTitle={`SQL · ${activeDbDisplayName}`}
              activeCellCode={sqlAiContext.contextText}
              activeCellOutput={sqlAiContext.errorText ? [{ text: sqlAiContext.errorText }] : []}
              activeCellIndex={null}
              contextLabel={`SQL Context: ${activeDbDisplayName}`}
              explainLabel="Explain SQL"
              debugLabel="Debug SQL"
              explainPrompt="Giải thích ngắn gọn truy vấn T-SQL hiện tại và các bảng/cột liên quan dựa trên schema context (đây là SQLite WASM sandbox)."
              debugPrompt="Mình chạy truy vấn T-SQL bị lỗi. Hãy phân tích thông báo lỗi và schema context để chỉ ra nguyên nhân và trả về TOÀN BỘ truy vấn SQL đã sửa tối thiểu trong một block ```sql."
              storageKeyPrefix="zerocoder_sql_ai_chat"
              course="database"
              mode="learn"
              onProposeFix={setStagedFix}
              liveRawCode={stagedFix ? stagedFix.stagedCode : ws.activeSql}
              getLiveRawCode={() =>
                stagedFix
                  ? stagedFix.stagedCode
                  : (editorViewRef.current?.state?.doc?.toString() ?? ws.activeSql)
              }
              getLiveContext={() => {
                const liveSql = stagedFix
                  ? stagedFix.stagedCode
                  : (editorViewRef.current?.state?.doc?.toString() ?? ws.activeSql);
                const liveCtx = buildSqlAiContext({
                  activeDbEntry: ws.activeDbEntry,
                  activeDbId: ws.activeDbId,
                  activeSql: liveSql,
                  lastError: ws.executionResult?.error || ws.dbError || '',
                });
                return {
                  activeCellCode: liveCtx.contextText,
                  activeCellOutput: liveCtx.errorText ? [{ text: liveCtx.errorText }] : [],
                };
              }}
            />
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
