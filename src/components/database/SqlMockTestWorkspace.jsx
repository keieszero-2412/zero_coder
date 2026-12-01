import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import CodeMirror from '@uiw/react-codemirror';
import { MSSQL, sql } from '@codemirror/lang-sql';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  FileCode,
  Flag,
  Play,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { getCodeTheme } from '../../theme/CodeTheme';
import { useSqlWorkspace } from '../../hooks/useSqlWorkspace';
import { useSplitPaneResize } from '../../hooks/useSplitPaneResize';
import { SqlResultsPanel } from './SqlResultsPanel';
import { LearningAIChat } from '../LearningAIChat';
import { AiFixReviewBar } from '../AiFixReviewBar';
import { TerminalNodeAiIcon } from '../icons/TerminalNodeAiIcon';
import { buildCodeMirrorSchema, buildSqlAiContext } from '../../utils/sql/sqlUiHelpers';
import { compareSqlResultSets } from '../../utils/sql/sqlResultComparator';

const DatabaseCheatsheetViewLazy = lazy(() =>
  import('./DatabaseCheatsheetView').then((m) => ({ default: m.DatabaseCheatsheetView }))
);

export function SqlMockTestWorkspace({
  exam,
  question,
  questionIndex,
  totalQuestions,
  draftSql,
  isSolved,
  isFlagged,
  onChangeDraft,
  onMarkSolved,
  onToggleFlag,
  onBack,
  onNavigateQuestion,
}) {
  const { theme } = useSettings();
  const ws = useSqlWorkspace();
  const { activeDbId, loadedDbId, loadingDbId, selectDatabase, resetDatabase, activeDbEntry, executionResult, dbError } = ws;
  const [verdictState, setVerdictState] = useState(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [cheatsheetOpen, setCheatsheetOpen] = useState(false);
  const [stagedFixState, setStagedFixState] = useState(null);
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const editorViewRef = useRef(null);
  const splitBodyRef = useRef(null);
  const editorPaneRef = useRef(null);
  const syncedQuestionRef = useRef(null);
  const workspaceRootRef = useRef(null);
  const topbarRef = useRef(null);

  useEffect(() => {
    const rootEl = workspaceRootRef.current;
    if (!rootEl) return undefined;
    const syncStickyVars = () => {
      const headerEl = document.querySelector('header.global-header, .global-header, header.header');
      const appHeaderH = headerEl ? Math.round(headerEl.getBoundingClientRect().height) : 0;
      const topbarH = topbarRef.current ? Math.round(topbarRef.current.getBoundingClientRect().height) : 0;
      rootEl.style.setProperty('--app-header-h', `${appHeaderH}px`);
      rootEl.style.setProperty('--quiz-topbar-h', `${topbarH}px`);
    };
    syncStickyVars();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncStickyVars);
      const headerEl = document.querySelector('header.global-header, .global-header, header.header');
      if (headerEl) ro.observe(headerEl);
      if (topbarRef.current) ro.observe(topbarRef.current);
    }
    window.addEventListener('resize', syncStickyVars);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncStickyVars);
    };
  }, []);

  useEffect(() => {
    const el = splitBodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const sync = () => setContainerWidth(el.getBoundingClientRect().width || 1280);
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const CENTER_MIN = 360;
  const PROMPT_MIN = 240;
  const AI_MIN = 280;
  const SPLITTER_W = aiOpen ? 16 : 8;

  const promptResize = useSplitPaneResize({
    orientation: 'horizontal',
    initialSize: 380,
    defaultSize: 380,
    min: PROMPT_MIN,
    max: 560,
    getBounds: () => {
      const total = splitBodyRef.current?.getBoundingClientRect().width || containerWidth || 1280;
      const rightReserved = aiOpen ? AI_MIN : 0;
      return {
        min: PROMPT_MIN,
        max: Math.max(PROMPT_MIN, Math.min(560, total - CENTER_MIN - rightReserved - SPLITTER_W)),
      };
    },
  });

  const aiResize = useSplitPaneResize({
    orientation: 'horizontal',
    initialSize: 340,
    defaultSize: 340,
    min: AI_MIN,
    max: 500,
    reverse: true,
    getBounds: () => {
      const total = splitBodyRef.current?.getBoundingClientRect().width || containerWidth || 1280;
      const availForRight = total - promptResize.size - CENTER_MIN - SPLITTER_W;
      return {
        min: AI_MIN,
        max: Math.max(AI_MIN, Math.min(500, availForRight)),
      };
    },
  });

  const editorHeightResize = useSplitPaneResize({
    orientation: 'vertical',
    initialSize: 220,
    defaultSize: 220,
    min: 130,
    max: 480,
    getBounds: () => {
      const totalH = editorPaneRef.current?.getBoundingClientRect().height || 620;
      return {
        min: 130,
        max: Math.max(130, totalH - 180),
      };
    },
  });

  const effectivePromptWidth = (() => {
    const rightReserve = aiOpen ? AI_MIN : 0;
    const maxP = Math.max(PROMPT_MIN, containerWidth - CENTER_MIN - rightReserve - SPLITTER_W);
    return Math.min(promptResize.size, maxP);
  })();

  const effectiveAiWidth = aiOpen
    ? (() => {
      const maxR = Math.max(AI_MIN, containerWidth - effectivePromptWidth - CENTER_MIN - SPLITTER_W);
      return Math.min(aiResize.size, maxR);
    })()
    : 0;

  const gridTemplateColumns = aiOpen
    ? `${Math.round(effectivePromptWidth)}px 8px minmax(0, 1fr) 8px ${Math.round(effectiveAiWidth)}px`
    : `${Math.round(effectivePromptWidth)}px 8px minmax(0, 1fr)`;

  const stagedFix = stagedFixState?.questionId === question?.id ? stagedFixState.fix : null;
  const setStagedFix = (nextFix) => {
    if (!nextFix || !question?.id) {
      setStagedFixState(null);
      return;
    }
    setStagedFixState({ questionId: question.id, fix: nextFix });
  };

  const handleAcceptStagedSql = () => {
    if (!stagedFix) return;
    onChangeDraft(question.id, stagedFix.stagedCode);
    setStagedFixState(null);
  };

  const handleRejectStagedSql = () => {
    if (!stagedFix) return;
    onChangeDraft(question.id, stagedFix.originalCode);
    setStagedFixState(null);
  };

  const checkVerdict = verdictState?.questionId === question?.id ? verdictState.verdict : null;

  useEffect(() => {
    if (!question?.id || loadingDbId || !ws.catalog?.length) return;
    const desiredDb = question.databaseId || 'adventureworks';
    if (syncedQuestionRef.current !== question.id) {
      syncedQuestionRef.current = question.id;
      if (activeDbId !== desiredDb || loadedDbId !== desiredDb) {
        selectDatabase(desiredDb);
      } else {
        resetDatabase();
      }
    }
  }, [question?.id, question?.databaseId, ws.catalog, activeDbId, loadedDbId, loadingDbId, selectDatabase, resetDatabase]);

  const cmTheme = useMemo(() => getCodeTheme(theme), [theme]);
  const cmSchema = useMemo(() => buildCodeMirrorSchema(activeDbEntry), [activeDbEntry]);
  const extensions = useMemo(
    () => [sql({ dialect: MSSQL, schema: cmSchema, upperCaseKeywords: true })],
    [cmSchema]
  );

  const targetDbId = question?.databaseId || 'adventureworks';
  const safeQuestionPrompt = useMemo(() => {
    if (!question) return '';
    const parts = [question.title || ''];
    if (question.promptVn) parts.push(`[VN] ${question.promptVn}`);
    if (question.promptEn) parts.push(`[EN] ${question.promptEn}`);
    const bullets = Array.isArray(question.metadataBullets) ? question.metadataBullets : [];
    for (const b of bullets) {
      if (Array.isArray(b.codes)) {
        parts.push(`- ${b.label}: ${b.codes.join(', ')}`);
      } else if (b.text) {
        parts.push(`- ${b.label}: ${b.text}`);
      }
    }
    return parts.filter(Boolean).join('\n');
  }, [question]);

  const sqlAiContext = useMemo(
    () =>
      buildSqlAiContext({
        activeDbId: targetDbId,
        activeDbEntry,
        activeSql: draftSql,
        lastError: executionResult?.error || checkVerdict?.reason || dbError || '',
      }),
    [targetDbId, activeDbEntry, draftSql, executionResult, checkVerdict, dbError]
  );

  const getLiveSqlAiContext = () => {
    const liveSql = editorViewRef.current?.state?.doc?.toString() ?? draftSql;
    const liveCtx = buildSqlAiContext({
      activeDbId: targetDbId,
      activeDbEntry,
      activeSql: liveSql,
      lastError: executionResult?.error || checkVerdict?.reason || dbError || '',
    });
    return {
      activeCellCode: liveCtx.contextText,
      activeCellOutput: liveCtx.errorText ? [{ text: liveCtx.errorText }] : [],
    };
  };

  const handleRun = async () => {
    setVerdictState(null);
    await ws.executeSql(draftSql);
  };

  const handleCheck = async () => {
    setVerdictState(null);
    const result = await ws.executeSql(draftSql);
    if (!result || result.error) {
      setVerdictState({
        questionId: question.id,
        verdict: {
          pass: false,
          reason: result?.error || 'Query execution failed before comparison.',
        },
      });
      return;
    }
    const lastRs = (result.resultSets || []).at(-1) || null;
    const cmp = compareSqlResultSets(lastRs, question.expectedResultSet, {
      orderSensitive: Boolean(question.orderSensitive),
    });
    setVerdictState({ questionId: question.id, verdict: cmp });
    if (cmp.pass) {
      onMarkSolved(question.id);
    }
  };

  const handleReset = () => {
    setStagedFixState(null);
    onChangeDraft(question.id, '');
    setVerdictState(null);
    const desiredDb = question?.databaseId || 'adventureworks';
    if (activeDbId !== desiredDb || loadedDbId !== desiredDb) {
      selectDatabase(desiredDb);
    } else {
      resetDatabase();
    }
  };

  const isPractice = question?.mode === 'practice';
  const canCheck = !isPractice && question.keyStatus !== 'unverified-key' && Boolean(question.expectedResultSet);
  const examples = Array.isArray(question.examples) ? question.examples : [];
  const metadataBullets = Array.isArray(question.metadataBullets) ? question.metadataBullets : [];

  return (
    <div ref={workspaceRootRef} className="zc-db-test-workspace" data-testid="db-mock-test-workspace">
      <div ref={topbarRef} className="zc-db-test-ws-topbar">
        <div className="zc-db-test-ws-group">
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={() => {
              setStagedFixState(null);
              onBack();
            }}
            data-testid="db-test-back-btn"
          >
            <ArrowLeft size={14} />
            <span>All Questions</span>
          </button>
          <span className="zc-db-test-badge">
            Q{question.number} / {totalQuestions}
          </span>
          {isPractice && (
            <span className="zc-db-test-badge is-bonus" data-testid="db-test-practice-badge">
              Practice (Run SQL only)
            </span>
          )}
          {isSolved && (
            <span className="zc-db-test-badge is-pass" data-testid="db-test-solved-badge">
              <CheckCircle size={12} />
              Solved
            </span>
          )}
          {ws.loadingDbId && (
            <span className="zc-db-test-badge">Loading {ws.loadingDbId}...</span>
          )}
        </div>

        <div className="zc-db-test-ws-group">
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={() => onNavigateQuestion(questionIndex - 1)}
            disabled={questionIndex <= 0}
            title="Previous question"
            aria-label="Previous question"
            data-testid="db-test-prev-btn"
          >
            <ChevronLeft size={14} />
            <span className="hide-on-mobile">Prev</span>
          </button>
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={() => onNavigateQuestion(questionIndex + 1)}
            disabled={questionIndex >= totalQuestions - 1}
            title="Next question"
            aria-label="Next question"
            data-testid="db-test-next-btn"
          >
            <span className="hide-on-mobile">Next</span>
            <ChevronRight size={14} />
          </button>
          <span className="zc-topbar-divider" aria-hidden="true" />
          <button
            type="button"
            className={`zc-db-test-pill ${isFlagged ? 'is-flagged' : ''}`}
            onClick={() => onToggleFlag(question.id)}
            aria-label={isFlagged ? 'Unflag question' : 'Flag question'}
            data-testid="db-test-flag-btn"
          >
            <Flag size={13} />
            <span className="hide-on-mobile">{isFlagged ? 'Flagged' : 'Flag'}</span>
          </button>
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={handleReset}
            disabled={ws.isRunning}
            aria-label="Reset SQL draft"
            data-testid="db-test-reset-btn"
          >
            <RotateCcw size={13} />
            <span className="hide-on-mobile">Reset</span>
          </button>
          <button
            type="button"
            className="zc-db-test-pill is-primary"
            onClick={handleRun}
            disabled={!ws.loadedDbId || Boolean(ws.loadingDbId) || ws.isRunning}
            aria-label="Run SQL query"
            data-testid="db-test-run-btn"
          >
            <Play size={13} />
            <span className="hide-on-mobile">Run</span>
          </button>
          {canCheck && (
            <button
              type="button"
              className="zc-db-test-pill is-primary"
              onClick={handleCheck}
              disabled={!ws.loadedDbId || Boolean(ws.loadingDbId) || ws.isRunning}
              aria-label="Check SQL solution"
              data-testid="db-test-check-btn"
            >
              <CheckCircle size={13} />
              <span className="hide-on-mobile">Check</span>
            </button>
          )}
          <button
            type="button"
            className={`button-ai zc-db-test-ai-btn ${aiOpen ? 'is-active' : ''}`}
            onClick={() => {
              setAiOpen((v) => {
                if (v) setStagedFixState(null);
                return !v;
              });
            }}
            aria-expanded={aiOpen}
            aria-label="Ask AI Assistant"
            data-testid="db-test-ai-btn"
          >
            <TerminalNodeAiIcon size={14} />
            <span className="hide-on-mobile">Ask AI</span>
          </button>
          <span className="zc-topbar-divider" aria-hidden="true" />
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={() => setCheatsheetOpen(true)}
            aria-label="Open Database Cheatsheet"
            data-testid="db-test-cheatsheet-btn"
          >
            <FileCode size={14} />
            <span className="hide-on-mobile">Cheatsheet</span>
          </button>
        </div>
      </div>

      <div
        ref={splitBodyRef}
        className={`zc-db-test-ws-body ${aiOpen ? 'has-ai' : ''}`}
        style={{ gridTemplateColumns }}
      >
        <section className="zc-db-test-prompt-pane" aria-label="Problem Description">
          <div className="problem-container zc-db-problem-container" data-testid="db-test-problem-description">
            <div className="section-header zc-db-problem-section-header">
              <BookOpen size={17} color="var(--accent-primary)" />
              <span>Problem Description</span>
            </div>

            <div className="zc-db-problem-title-row">
              <h2 className="problem-title zc-db-problem-title">{question.title}</h2>
              {question.isBonus && <span className="zc-db-test-badge is-bonus">Bonus</span>}
            </div>

            <div className="problem-description-content zc-db-problem-body">
              {question.promptVn && (
                <p className="zc-db-prompt-para" data-testid="db-test-prompt-vn">
                  <strong className="zc-db-lang-tag">[VN]</strong> {question.promptVn}
                </p>
              )}
              {question.promptEn && (
                <p className="zc-db-prompt-para" data-testid="db-test-prompt-en">
                  <strong className="zc-db-lang-tag">[EN]</strong> {question.promptEn}
                </p>
              )}

              {metadataBullets.length > 0 && (
                <ul className="zc-db-schema-bullets" data-testid="db-test-schema-bullets">
                  {metadataBullets.map((bullet, bIdx) => (
                    <li key={`meta-${bIdx}`}>
                      <strong>{bullet.label}:</strong>{' '}
                      {Array.isArray(bullet.codes) ? (
                        <span className="zc-db-code-chip-list">
                          {bullet.codes.map((code, cIdx) => (
                            <code key={`code-${cIdx}`} className="zc-db-inline-code">
                              {code}
                            </code>
                          ))}
                        </span>
                      ) : (
                        <span>{bullet.text}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="zc-db-source-line">
                <strong>Database:</strong> <code className="zc-db-inline-code">{question.databaseId}</code> ·{' '}
                <strong>Source:</strong> {question.source.file} (Q{question.source.questionNumber})
              </div>
            </div>

            {examples.map((ex, exIdx) => (
              <div
                key={`example-${exIdx}`}
                className="example-box zc-db-example-box"
                data-testid={`db-test-example-${exIdx + 1}`}
              >
                <div className="zc-db-example-header">
                  <strong>Example {exIdx + 1}:</strong>
                  <span className="zc-db-example-caption">
                    {ex.caption} ({ex.rows.length} rows{question.orderSensitive ? ', order-sensitive' : ''})
                  </span>
                </div>
                <div className="zc-db-test-expected-wrap">
                  <table className="zc-sql-table">
                    <thead>
                      <tr>
                        {ex.columns.map((col, idx) => (
                          <th key={`${col}-${idx}`}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {ex.rows.map((row, rIdx) => (
                        <tr key={`ex-r-${rIdx}`}>
                          {row.map((cell, cIdx) => (
                            <td key={`ex-c-${rIdx}-${cIdx}`}>
                              {cell === null || cell === undefined ? (
                                <span className="zc-sql-null-badge">NULL</span>
                              ) : (
                                String(cell)
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

            <div className="zc-db-engine-note">{exam.engineDisclaimer}</div>
          </div>
        </section>

        <div
          className={`zc-split-handle is-horizontal is-desktop-only ${promptResize.isDragging ? 'is-dragging' : ''}`}
          aria-label="Resize Problem Description and SQL Editor"
          data-testid="db-test-split-prompt"
          {...promptResize.handleProps}
        >
          <span className="zc-split-handle-grip" />
        </div>

        <div className="zc-db-test-editor-pane" ref={editorPaneRef}>
          {ws.dbError && (
            <div className="zc-sql-msg is-error" role="alert">
              {ws.dbError}
            </div>
          )}

          <div className="zc-sql-editor-pane-header" style={{ flexShrink: 0 }}>
            <span className="zc-sql-editor-pane-title">QUERY.SQL</span>
            <span className="zc-sql-editor-pane-hint">adventureworks · SQLite WASM</span>
          </div>

          <AiFixReviewBar
            stagedFix={stagedFix}
            onAccept={handleAcceptStagedSql}
            onReject={handleRejectStagedSql}
          />

          <div
            className="zc-sql-codemirror-wrap"
            style={{ flex: `0 0 ${Math.round(editorHeightResize.size)}px`, minHeight: '130px' }}
          >
            <CodeMirror
              value={stagedFix ? stagedFix.stagedCode : draftSql}
              height="100%"
              placeholder="-- Write your T-SQL query here"
              theme={cmTheme}
              extensions={extensions}
              onCreateEditor={(view) => {
                editorViewRef.current = view;
              }}
              onChange={(val) => {
                if (stagedFix) {
                  setStagedFixState((prev) =>
                    prev ? { ...prev, fix: { ...prev.fix, stagedCode: val } } : null
                  );
                } else {
                  onChangeDraft(question.id, val);
                }
              }}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLineGutter: true,
                autocompletion: true,
              }}
            />
          </div>

          <div
            className={`zc-split-handle is-vertical ${editorHeightResize.isDragging ? 'is-dragging' : ''}`}
            aria-label="Resize SQL Editor and Results"
            data-testid="db-test-split-editor-results"
            {...editorHeightResize.handleProps}
          >
            <span className="zc-split-handle-grip" />
          </div>

          {checkVerdict && (
            <div
              className={`zc-db-test-verdict ${checkVerdict.pass ? 'is-pass' : 'is-fail'}`}
              role="status"
              data-testid="db-test-check-verdict"
            >
              {checkVerdict.pass ? <CheckCircle size={15} /> : <XCircle size={15} />}
              <span>{checkVerdict.pass ? 'PASS — ' : 'NOT MATCHED — '}{checkVerdict.reason}</span>
            </div>
          )}

          <SqlResultsPanel executionResult={ws.executionResult} isRunning={ws.isRunning} />
        </div>

        {aiOpen && (
          <>
            <div
              className={`zc-split-handle is-horizontal is-desktop-only ${aiResize.isDragging ? 'is-dragging' : ''}`}
              aria-label="Resize SQL Editor and AI Assistant"
              data-testid="db-test-split-ai"
              {...aiResize.handleProps}
            >
              <span className="zc-split-handle-grip" />
            </div>
            <aside className="zc-sql-ai-drawer" aria-label="SQL Test AI Helper" data-testid="db-test-ai-panel">
              <LearningAIChat
                isOpen={aiOpen}
                onClose={() => {
                  setStagedFixState(null);
                  setAiOpen(false);
                }}
                notebookTitle={`MockTest1 · Q${question.number}`}
                activeCellCode={sqlAiContext.contextText}
                activeCellOutput={sqlAiContext.errorText ? [{ text: sqlAiContext.errorText }] : []}
                activeCellIndex={null}
                contextLabel={`SQL Mock Test 1 · Q${question.number}`}
                explainLabel="Explain Prompt"
                debugLabel="Debug SQL"
                explainPrompt="Giải thích ngắn gọn yêu cầu bài SQL và các bảng/cột cần dùng (không đưa đáp án nguyên văn ngay nếu người dùng chỉ cần gợi ý)."
                debugPrompt="Truy vấn SQL của mình chưa khớp kết quả mong đợi. Hãy phân tích lỗi hoặc điểm sai dựa trên schema và câu lệnh hiện tại, chỉ gợi ý sửa tối thiểu."
                storageKeyPrefix="zerocoder_sql_mock_ai_chat"
                course="database"
                mode="test"
                questionPrompt={safeQuestionPrompt}
                onProposeFix={setStagedFix}
                getLiveRawCode={() =>
                  stagedFix
                    ? stagedFix.stagedCode
                    : (editorViewRef.current?.state?.doc?.toString() ?? draftSql)
                }
                getLiveContext={getLiveSqlAiContext}
              />
            </aside>
          </>
        )}
      </div>

      {cheatsheetOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="zc-midterm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Database Cheatsheet"
          data-testid="db-test-cheatsheet-modal"
          onClick={() => setCheatsheetOpen(false)}
        >
          <div className="zc-midterm-modal-card glass-panel" onClick={(e) => e.stopPropagation()}>
            <div className="zc-midterm-modal-head">
              <strong>Database &amp; T-SQL Cheatsheet</strong>
              <button
                type="button"
                className="zc-db-test-pill"
                onClick={() => setCheatsheetOpen(false)}
                aria-label="Close Cheatsheet"
              >
                <X size={14} />
              </button>
            </div>
            <div className="zc-midterm-modal-body">
              <Suspense fallback={<div style={{ padding: '1rem' }}>Loading Cheatsheet...</div>}>
                <DatabaseCheatsheetViewLazy />
              </Suspense>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default SqlMockTestWorkspace;
