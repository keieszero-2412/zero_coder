import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  FileCode,
  Flag,
  GripVertical,
  Lightbulb,
  Lock,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { gradeMidtermQuestion, isGradedMidtermQuestion, reorderList } from '../../utils/sql/midtermQuizGrader';
import {
  parseSanitizedSvgTree,
  stripRawMarkupFromText,
  tokenizeInlineMarkdown,
  toReactSvgProps,
} from '../../utils/sql/svgSanitizer';
import { LearningAIChat } from '../LearningAIChat';
import { TerminalNodeAiIcon } from '../icons/TerminalNodeAiIcon';

const DatabaseCheatsheetViewLazy = lazy(() =>
  import('./DatabaseCheatsheetView').then((m) => ({ default: m.DatabaseCheatsheetView }))
);

function renderSvgNode(node, key) {
  if (typeof node === 'string') return node;
  const props = { key, ...toReactSvgProps(node.attrs) };
  const children = (node.children || []).map((child, idx) => renderSvgNode(child, `${key}-${idx}`));
  return React.createElement(node.tag, props, children.length > 0 ? children : undefined);
}

function SafeSvgDiagram({ svgHtml, className }) {
  const tree = useMemo(() => parseSanitizedSvgTree(svgHtml), [svgHtml]);
  if (!tree) return null;
  return <div className={className}>{renderSvgNode(tree, 'svg-root')}</div>;
}

function renderInlineMarkdown(rawText, keyPrefix = 'md') {
  const tokens = tokenizeInlineMarkdown(rawText);
  if (tokens.length === 0) return '';
  return tokens.map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (tok.type === 'code') {
      return (
        <code key={key} className="zc-midterm-inline-code">
          {tok.text}
        </code>
      );
    }
    if (tok.type === 'bold') {
      return <strong key={key}>{tok.text}</strong>;
    }
    if (tok.type === 'italic') {
      return <em key={key}>{tok.text}</em>;
    }
    return <React.Fragment key={key}>{tok.text}</React.Fragment>;
  });
}

function getInitialSubmission(question) {
  if (!question) return null;
  if (question.type === 'ordering') {
    return (question.items || []).map((it) => it.id);
  }
  if (question.type === 'matching') {
    return {};
  }
  if (question.type === 'multi') {
    return [];
  }
  return '';
}

function isAnsweredInSession(question, val, isTouched) {
  if (!question) return false;
  if (question.type === 'ordering') {
    return Boolean(isTouched);
  }
  if (question.type === 'matching') {
    return Boolean(val && typeof val === 'object' && Object.values(val).some(Boolean));
  }
  if (question.type === 'multi') {
    return Array.isArray(val) && val.length > 0;
  }
  return typeof val === 'string' && val.trim().length > 0;
}

function getQuestionTypeBadgeLabel(type) {
  switch (type) {
    case 'single':
      return 'Chọn 1 đáp án';
    case 'multi':
      return 'Chọn nhiều đáp án';
    case 'ordering':
      return 'Sắp xếp thứ tự';
    case 'matching':
      return 'Ghép nối';
    case 'text':
      return 'Điền đáp án';
    default:
      return 'Câu hỏi';
  }
}

function getDefaultHintText(question) {
  if (question?.hint) return question.hint;
  if (question?.graded === false) {
    return 'Câu tự luận, không chấm điểm. Viết câu trả lời theo ý bạn, rồi bấm Check để xem đáp án mẫu.';
  }
  switch (question?.type) {
    case 'ordering':
      return 'Xác định bước khởi đầu và điều kiện tiên quyết trước, sau đó kiểm tra thứ tự phụ thuộc giữa các bước.';
    case 'matching':
      return 'Đọc kỹ từng khái niệm hoặc ký hiệu ở bên trái rồi ghép với mô tả/thành phần tương ứng.';
    case 'multi':
      return 'Kiểm tra từng mệnh đề độc lập; có thể có nhiều hơn một đáp án đúng.';
    case 'text':
      return 'Nhập từ khóa hoặc biểu thức chính xác, không dư khoảng trắng thừa.';
    default:
      return 'Đọc kỹ yêu cầu đề bài và loại trừ các phương án sai trước khi chọn đáp án.';
  }
}

export function MidtermQuizWorkspace({
  quizId,
  quizTitle,
  quizQuestions = [],
  initialQuestionId = null,
  savedSubmissionsByQuestion = {},
  solvedByQuestion = {},
  flaggedByQuestion = {},
  hasPrevQuiz = false,
  hasNextQuiz = false,
  onPrevQuiz,
  onNextQuiz,
  onSaveSubmission,
  onApplySolvedBatch,
  onResetQuizSubmissions,
  onToggleFlag,
  onBack,
}) {
  const [localSubmissions, setLocalSubmissions] = useState(() => {
    const init = {};
    for (const q of quizQuestions) {
      init[q.id] =
        savedSubmissionsByQuestion[q.id] !== undefined
          ? savedSubmissionsByQuestion[q.id]
          : getInitialSubmission(q);
    }
    return init;
  });
  const [touchedByQuestion, setTouchedByQuestion] = useState(() => {
    const init = {};
    for (const q of quizQuestions) {
      if (savedSubmissionsByQuestion[q.id] !== undefined) {
        init[q.id] = true;
      }
    }
    return init;
  });
  const [verdictsByQuestion, setVerdictsByQuestion] = useState({});
  const [activeQuestionId, setActiveQuestionId] = useState(
    () => initialQuestionId || quizQuestions[0]?.id || null
  );
  const [selectedMatchItemByQuestion, setSelectedMatchItemByQuestion] = useState({});
  const [dragOrderingState, setDragOrderingState] = useState({ qId: null, index: null });
  const [dragMatchState, setDragMatchState] = useState({ qId: null, itemId: null });
  const [showHint, setShowHint] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [cheatsheetOpen, setCheatsheetOpen] = useState(false);
  const workspaceRootRef = useRef(null);
  const topbarRef = useRef(null);
  const rightPaneRef = useRef(null);
  const isProgrammaticScrollRef = useRef(false);
  const suppressScrollSpyRef = useRef(false);
  const scrollUnlockCleanupRef = useRef(null);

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

  const scrollToQuestion = (qId, { focus = true } = {}) => {
    setActiveQuestionId(qId);
    const el = document.getElementById(`midterm-question-${qId}`);
    if (!el || typeof window === 'undefined') return;

    const pane = rightPaneRef.current;
    const isDesktopPane = pane && window.innerWidth > 900 && pane.scrollHeight > pane.clientHeight + 2;
    const scrollTarget = isDesktopPane ? pane : window;
    const getPos = () => (isDesktopPane ? pane.scrollTop : window.scrollY);

    scrollUnlockCleanupRef.current?.();
    isProgrammaticScrollRef.current = true;

    let rafId = null;
    let lastPos = getPos();
    let stableFrames = 0;
    const unlock = () => {
      isProgrammaticScrollRef.current = false;
      scrollTarget.removeEventListener('scrollend', unlock);
      if (rafId) cancelAnimationFrame(rafId);
      clearTimeout(safetyTimer);
      scrollUnlockCleanupRef.current = null;
    };
    const checkStable = () => {
      const curPos = getPos();
      if (Math.abs(curPos - lastPos) < 0.5) {
        stableFrames += 1;
        if (stableFrames >= 3) {
          unlock();
          return;
        }
      } else {
        stableFrames = 0;
        lastPos = curPos;
      }
      rafId = requestAnimationFrame(checkStable);
    };
    const safetyTimer = setTimeout(unlock, 1200);
    scrollTarget.addEventListener('scrollend', unlock, { once: true });
    rafId = requestAnimationFrame(checkStable);
    scrollUnlockCleanupRef.current = unlock;

    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const behavior = prefersReduced ? 'auto' : 'smooth';

    if (isDesktopPane) {
      const paneRect = pane.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const nextTop = Math.max(0, Math.round(pane.scrollTop + (elRect.top - paneRect.top) - 12));
      pane.scrollTo({ top: nextTop, behavior });
    } else {
      el.scrollIntoView({ behavior, block: 'start' });
    }
    if (focus) {
      el.focus({ preventScroll: true });
    }
  };

  useEffect(() => {
    if (!initialQuestionId) return undefined;
    if (initialQuestionId === quizQuestions[0]?.id) {
      if (rightPaneRef.current && window.innerWidth > 900) {
        rightPaneRef.current.scrollTo({ top: 0, behavior: 'auto' });
      } else if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      return undefined;
    }
    if (quizQuestions.some((q) => q.id === initialQuestionId)) {
      const timer = setTimeout(() => {
        scrollToQuestion(initialQuestionId, { focus: true });
      }, 40);
      return () => clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizId, initialQuestionId]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const cards = quizQuestions
      .map((q) => document.getElementById(`midterm-question-${q.id}`))
      .filter(Boolean);
    if (cards.length === 0) return undefined;

    const pane = rightPaneRef.current;
    const isDesktopPane = pane && typeof window !== 'undefined' && window.innerWidth > 900;
    const getScrollTop = () => (isDesktopPane ? pane.scrollTop : window.scrollY);
    let lastScrollTop = getScrollTop();

    const syncActiveQuestionFromScroll = () => {
      const curScrollTop = getScrollTop();
      if (isProgrammaticScrollRef.current || suppressScrollSpyRef.current) {
        lastScrollTop = curScrollTop;
        return;
      }
      if (Math.abs(curScrollTop - lastScrollTop) < 2) {
        return;
      }
      lastScrollTop = curScrollTop;
      const pinnedEl = workspaceRootRef.current?.querySelector('.zc-midterm-progress-pinned');
      const activationLine = isDesktopPane
        ? pane.getBoundingClientRect().top + 28
        : (topbarRef.current?.getBoundingClientRect().bottom || 0) +
        (pinnedEl?.getBoundingClientRect().height || 0) +
        24;
      let currentId = cards[0].getAttribute('data-midterm-question-id');
      for (const card of cards) {
        const rect = card.getBoundingClientRect();
        if (rect.top <= activationLine) {
          currentId = card.getAttribute('data-midterm-question-id') || currentId;
        }
      }
      if (
        isDesktopPane &&
        pane.scrollHeight - (pane.scrollTop + pane.clientHeight) <= 3 &&
        pane.scrollTop > 20
      ) {
        currentId = cards[cards.length - 1].getAttribute('data-midterm-question-id') || currentId;
      }
      if (currentId) {
        setActiveQuestionId((prev) => (prev === currentId ? prev : currentId));
      }
    };

    const observer = new IntersectionObserver(
      () => {
        syncActiveQuestionFromScroll();
      },
      {
        root: isDesktopPane ? pane : null,
        rootMargin: isDesktopPane ? '-12px 0px -65% 0px' : '-18% 0px -65% 0px',
        threshold: 0,
      }
    );
    cards.forEach((c) => observer.observe(c));
    const scrollTarget = isDesktopPane ? pane : window;
    scrollTarget.addEventListener('scroll', syncActiveQuestionFromScroll, { passive: true });
    return () => {
      observer.disconnect();
      scrollTarget.removeEventListener('scroll', syncActiveQuestionFromScroll);
    };
  }, [quizQuestions]);

  useEffect(() => () => scrollUnlockCleanupRef.current?.(), []);

  const updateVal = (q, nextVal) => {
    setActiveQuestionId(q.id);
    setLocalSubmissions((prev) => ({ ...prev, [q.id]: nextVal }));
    setTouchedByQuestion((prev) => ({ ...prev, [q.id]: true }));
    onSaveSubmission?.(q.id, nextVal);
  };

  const assignMatchItem = (q, slotId, itemId) => {
    const current = localSubmissions[q.id] || {};
    const next = { ...current };
    if (!itemId) {
      delete next[slotId];
    } else {
      for (const [k, v] of Object.entries(next)) {
        if (v === itemId) delete next[k];
      }
      next[slotId] = itemId;
    }
    updateVal(q, next);
  };

  const suppressScrollSpyForLayoutShift = () => {
    suppressScrollSpyRef.current = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          suppressScrollSpyRef.current = false;
        });
      });
    } else {
      suppressScrollSpyRef.current = false;
    }
  };

  const handleCheckAll = async () => {
    const { MIDTERM_QUIZ_KEYS } = await import('../../data/database/midtermQuizKeys.js');
    const nextVerdicts = {};
    const markSolvedIds = [];
    const unmarkSolvedIds = [];

    for (const q of quizQuestions) {
      if (q.status !== 'active') continue;
      const val = localSubmissions[q.id];
      if (!isGradedMidtermQuestion(q)) {
        // Shown-not-graded: reveal the sample answer only; never touch score, progress or Solved.
        nextVerdicts[q.id] = gradeMidtermQuestion(q, val, MIDTERM_QUIZ_KEYS[q.id]);
        continue;
      }
      const answered = isAnsweredInSession(q, val, touchedByQuestion[q.id]);
      if (!answered) {
        nextVerdicts[q.id] = {
          pass: false,
          unanswered: true,
          reason: 'Unanswered',
        };
        continue;
      }
      const res = gradeMidtermQuestion(q, val, MIDTERM_QUIZ_KEYS[q.id]);
      nextVerdicts[q.id] = res;
      if (res.pass) {
        markSolvedIds.push(q.id);
      } else {
        unmarkSolvedIds.push(q.id);
      }
    }

    suppressScrollSpyForLayoutShift();
    setVerdictsByQuestion(nextVerdicts);
    onApplySolvedBatch?.({ markSolvedIds, unmarkSolvedIds });
  };

  const handleResetQuiz = () => {
    const fresh = {};
    const qIds = [];
    for (const q of quizQuestions) {
      fresh[q.id] = getInitialSubmission(q);
      qIds.push(q.id);
    }
    suppressScrollSpyForLayoutShift();
    setLocalSubmissions(fresh);
    setTouchedByQuestion({});
    setVerdictsByQuestion({});
    setSelectedMatchItemByQuestion({});
    onResetQuizSubmissions?.(qIds);
  };

  const gradedQuestions = quizQuestions.filter(isGradedMidtermQuestion);
  const activeQuizCount = gradedQuestions.length || quizQuestions.length;
  const hasChecked = Object.keys(verdictsByQuestion).length > 0;
  const answeredCount = gradedQuestions.filter((q) =>
    isAnsweredInSession(q, localSubmissions[q.id], touchedByQuestion[q.id])
  ).length;
  const correctCount = gradedQuestions.filter((q) => verdictsByQuestion[q.id]?.pass).length;
  const unansweredCount = gradedQuestions.filter((q) => verdictsByQuestion[q.id]?.unanswered).length;
  const wrongCount = gradedQuestions.filter(
    (q) => verdictsByQuestion[q.id] && !verdictsByQuestion[q.id].pass && !verdictsByQuestion[q.id].unanswered
  ).length;
  const solvedInQuiz = gradedQuestions.filter((q) => solvedByQuestion[q.id]).length;
  const progressPercent = activeQuizCount > 0
    ? Math.round((answeredCount / activeQuizCount) * 100)
    : 0;
  const scorePercent = activeQuizCount > 0
    ? Math.round((correctCount / activeQuizCount) * 100)
    : 0;
  const resultStatusClass =
    correctCount === activeQuizCount
      ? 'is-pass'
      : correctCount > 0
        ? 'is-partial'
        : 'is-fail';
  const resultStatusLabel =
    correctCount === activeQuizCount
      ? 'Passed'
      : correctCount > 0
        ? 'Partial'
        : 'Needs Review';

  const activeQuestion =
    quizQuestions.find((q) => q.id === activeQuestionId) || quizQuestions[0] || null;
  const activeIsFlagged = activeQuestion ? Boolean(flaggedByQuestion[activeQuestion.id]) : false;
  const activeCleanPrompt = stripRawMarkupFromText(activeQuestion?.prompt || '');

  return (
    <div ref={workspaceRootRef} className="zc-db-test-workspace zc-midterm-quiz-workspace" data-testid="db-midterm-quiz-workspace">
      <div ref={topbarRef} className="zc-db-test-ws-topbar">
        <div className="zc-db-test-ws-group">
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={onBack}
            aria-label="Back to tests"
            title="Back to tests"
            data-testid="db-test-back-btn"
          >
            <ArrowLeft size={16} />
          </button>
          <span className="zc-db-test-badge">{quizTitle}</span>
          <span className="zc-db-test-badge" data-testid="midterm-solved-summary">
            {solvedInQuiz} / {activeQuizCount} Solved
          </span>
        </div>

        <div className="zc-db-test-ws-group">
          <button
            type="button"
            className="zc-db-test-pill"
            disabled={!hasPrevQuiz}
            onClick={onPrevQuiz}
            aria-label="Previous quiz"
            data-testid="midterm-prev-quiz-btn"
          >
            <ChevronLeft size={14} />
            <span className="hide-on-mobile">Prev</span>
          </button>
          <button
            type="button"
            className="zc-db-test-pill"
            disabled={!hasNextQuiz}
            onClick={onNextQuiz}
            aria-label="Next quiz"
            data-testid="midterm-next-quiz-btn"
          >
            <span className="hide-on-mobile">Next</span>
            <ChevronRight size={14} />
          </button>
          <span className="zc-topbar-divider" aria-hidden="true" />
          <button
            type="button"
            className={`zc-db-test-pill ${activeIsFlagged ? 'is-flagged' : ''}`}
            onClick={() => activeQuestion && onToggleFlag?.(activeQuestion.id)}
            aria-label={activeIsFlagged ? 'Unflag active question' : 'Flag active question'}
            aria-pressed={activeIsFlagged}
            data-testid="midterm-topbar-flag-btn"
          >
            <Flag size={14} />
            <span className="hide-on-mobile">{activeIsFlagged ? 'Flagged' : 'Flag'}</span>
          </button>
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={handleResetQuiz}
            aria-label="Reset quiz answers"
            data-testid="midterm-topbar-reset-btn"
          >
            <RotateCcw size={14} />
            <span className="hide-on-mobile">Reset</span>
          </button>
          <button
            type="button"
            className="zc-db-test-pill is-primary"
            onClick={handleCheckAll}
            data-testid="midterm-check-btn"
          >
            <CheckCircle size={14} />
            <span className="hide-on-mobile">Check</span>
          </button>
          <button
            type="button"
            className={`zc-db-test-pill ${aiOpen ? 'is-primary' : ''}`}
            onClick={() => setAiOpen((prev) => !prev)}
            data-testid="midterm-ask-ai-btn"
          >
            <TerminalNodeAiIcon size={14} />
            <span className="hide-on-mobile">Ask AI</span>
          </button>
          <span className="zc-topbar-divider" aria-hidden="true" />
          <button
            type="button"
            className="zc-db-test-pill"
            onClick={() => setCheatsheetOpen(true)}
            data-testid="midterm-cheatsheet-btn"
          >
            <FileCode size={14} />
            <span className="hide-on-mobile">Cheatsheet</span>
          </button>
        </div>
      </div>

      <div className={`zc-midterm-layout ${aiOpen ? 'has-ai-open' : ''}`}>
        <div className="zc-midterm-split-grid">
          {/* Left Column: PROBLEM DESCRIPTION + Hint */}
          <aside className="zc-midterm-problem-pane" data-testid="midterm-problem-pane">
            <div className="zc-midterm-pane-eyebrow">PROBLEM DESCRIPTION</div>
            <h2 className="zc-midterm-title">{quizTitle}</h2>
            <p className="zc-midterm-prompt">
              Bộ câu hỏi gồm {quizQuestions.length} câu ({activeQuizCount} câu kích hoạt chấm điểm). Chọn đáp án cho các câu bên phải và bấm <strong>Check</strong> trên thanh công cụ để chấm toàn bộ bài.
            </p>
            {activeQuestion && (
              <div className="zc-midterm-active-ref">
                Đang chọn: <strong>{activeQuestion.title}</strong>
              </div>
            )}

            <div className="zc-midterm-hint-box">
              <button
                type="button"
                className="zc-db-test-pill"
                onClick={() => setShowHint((prev) => !prev)}
                aria-expanded={showHint}
                data-testid="midterm-hint-toggle"
              >
                <Lightbulb size={14} />
                <span>{showHint ? 'Hide Hint' : 'Hint'}</span>
              </button>
              {showHint && (
                <p className="zc-midterm-hint-text" data-testid="midterm-hint-body">
                  {getDefaultHintText(activeQuestion)}
                </p>
              )}
            </div>

            {hasChecked && (
              <div
                className="zc-midterm-test-results glass-panel"
                data-testid="midterm-test-results"
              >
                <div className="zc-midterm-tr-head">
                  <div className="zc-midterm-tr-title">
                    <Activity size={16} color="var(--accent-secondary)" />
                    <span>Test Results</span>
                  </div>
                  <button
                    type="button"
                    className="zc-midterm-tr-reset-btn"
                    onClick={handleResetQuiz}
                    data-testid="midterm-results-reset-btn"
                  >
                    Reset All
                  </button>
                </div>
                <div className="zc-midterm-tr-score-row">
                  <div className="zc-midterm-tr-score" data-testid="midterm-results-score">
                    <strong>{correctCount} / {activeQuizCount}</strong>
                    <span>({scorePercent}%)</span>
                  </div>
                  <span
                    className={`zc-db-test-badge ${resultStatusClass}`}
                    data-testid="midterm-results-status-badge"
                  >
                    {resultStatusLabel}
                  </span>
                </div>
                <div className="zc-midterm-tr-breakdown" data-testid="midterm-results-breakdown">
                  <span className="is-pass">Correct: <strong>{correctCount}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span className="is-fail">Incorrect: <strong>{wrongCount}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span className="is-unanswered">Unanswered: <strong>{unansweredCount}</strong></span>
                </div>
              </div>
            )}
          </aside>

          {/* Right Column: Pinned Progress Card + Continuous Questions Scroll */}
          <div className="zc-midterm-answer-pane">
            <div className="zc-midterm-progress-pinned">
              <div className="quiz-header-card glass-panel" data-testid="midterm-progress-card">
                <div className="zc-midterm-progress-head">
                  <span>
                    Tiến độ làm bài: <strong>{answeredCount} / {activeQuizCount} câu</strong>
                  </span>
                  <span className="zc-midterm-progress-pct">{progressPercent}%</span>
                </div>
                <div className="zc-midterm-progress-track">
                  <div
                    className="zc-midterm-progress-fill"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <div className="quiz-jump-bar" data-testid="midterm-jump-bar">
                  {quizQuestions.map((qItem, idx) => {
                    const isCurrent = qItem.id === activeQuestion?.id;
                    const itemInactive = qItem.status !== 'active';
                    const itemFlagged = Boolean(flaggedByQuestion[qItem.id]);
                    const verdict = verdictsByQuestion[qItem.id];
                    const answeredNow = isAnsweredInSession(
                      qItem,
                      localSubmissions[qItem.id],
                      touchedByQuestion[qItem.id]
                    );

                    let btnClass = 'quiz-jump-btn';
                    if (verdict && !verdict.ungraded) {
                      if (verdict.pass) btnClass += ' correct';
                      else if (verdict.unanswered) btnClass += ' unanswered';
                      else btnClass += ' wrong';
                    } else if (answeredNow) {
                      btnClass += ' answered';
                    } else if (solvedByQuestion[qItem.id]) {
                      btnClass += ' correct';
                    }
                    if (isCurrent) btnClass += ' is-current';
                    if (itemFlagged) btnClass += ' is-flagged';
                    if (itemInactive) btnClass += ' is-inactive';

                    return (
                      <button
                        key={qItem.id}
                        type="button"
                        className={btnClass}
                        aria-current={isCurrent ? 'step' : undefined}
                        onClick={() => {
                          scrollToQuestion(qItem.id);
                        }}
                        data-testid={`midterm-jump-btn-${idx + 1}`}
                        title={`Câu ${idx + 1}${itemFlagged ? ' (Flagged)' : ''}`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <section ref={rightPaneRef} className="zc-quiz-right-pane zc-midterm-questions-scroll">

              {quizQuestions.map((q, qIdx) => {
                const isInactive = q.status !== 'active';
                const currentVal =
                  localSubmissions[q.id] !== undefined && localSubmissions[q.id] !== null
                    ? localSubmissions[q.id]
                    : getInitialSubmission(q);
                const verdict = verdictsByQuestion[q.id];
                const itemFlagged = Boolean(flaggedByQuestion[q.id]);
                const selectedMatchItemId = selectedMatchItemByQuestion[q.id] || null;
                const itemMap = new Map((q.items || []).map((it) => [it.id, it]));

                const isUngraded = !isInactive && !isGradedMidtermQuestion(q);
                let cardClass = 'quiz-question-card';
                if (verdict && !verdict.ungraded) {
                  if (verdict.pass) cardClass += ' correct-card';
                  else if (verdict.unanswered) cardClass += ' unanswered-card';
                  else cardClass += ' wrong-card';
                }

                return (
                  <article
                    key={q.id}
                    id={`midterm-question-${q.id}`}
                    data-midterm-question-id={q.id}
                    tabIndex={-1}
                    className={cardClass}
                    data-testid={`midterm-question-card-${q.id}`}
                    onMouseDown={() => {
                      setActiveQuestionId(q.id);
                    }}
                    onFocusCapture={() => {
                      setActiveQuestionId(q.id);
                    }}
                  >
                    <div className="zc-midterm-qcard-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span className="zc-midterm-qcard-badge">
                          CÂU {qIdx + 1} / {quizQuestions.length}
                        </span>
                        {q.confidence === 'low' && (
                          <span className="zc-db-test-badge is-bonus" title="Bóc tách từ hình ảnh/SVG - chờ Owner kiểm tra">
                            Độ tin cậy thấp
                          </span>
                        )}
                        {isUngraded && (
                          <span className="zc-db-test-badge" data-testid={`midterm-ungraded-badge-${q.id}`}>
                            Không chấm điểm
                          </span>
                        )}
                        {verdict && !verdict.ungraded && (
                          verdict.pass ? (
                            <span className="zc-midterm-status-tag is-pass">
                              <CheckCircle size={14} /> Correct
                            </span>
                          ) : verdict.unanswered ? (
                            <span className="zc-midterm-status-tag is-unanswered" data-testid={`midterm-unanswered-${q.id}`}>
                              Unanswered
                            </span>
                          ) : (
                            <span className="zc-midterm-status-tag is-fail">
                              <XCircle size={14} /> Incorrect
                            </span>
                          )
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <span className="zc-midterm-qtype-badge">
                          {getQuestionTypeBadgeLabel(q.type)}
                        </span>
                        <button
                          type="button"
                          className={`zc-db-test-pill ${itemFlagged ? 'is-flagged' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveQuestionId(q.id);
                            onToggleFlag?.(q.id);
                          }}
                          aria-label={itemFlagged ? `Unflag question ${qIdx + 1}` : `Flag question ${qIdx + 1}`}
                          aria-pressed={itemFlagged}
                          data-testid={`midterm-card-flag-${q.id}`}
                        >
                          <Flag size={13} />
                          <span>{itemFlagged ? 'Flagged' : 'Flag'}</span>
                        </button>
                      </div>
                    </div>

                    <p className="zc-midterm-prompt" data-testid={`midterm-question-prompt-${q.id}`}>
                      {renderInlineMarkdown(q.prompt || '', `prompt-${q.id}`)}
                    </p>

                    {q.svgHtml && (
                      <SafeSvgDiagram svgHtml={q.svgHtml} className="zc-midterm-svg-box" />
                    )}

                    {isInactive && (
                      <div className="zc-midterm-inactive-banner" data-testid="midterm-inactive-notice">
                        <Lock size={16} />
                        <div>
                          <strong>Chưa kích hoạt (Cô lập chờ Owner xác nhận):</strong>{' '}
                          {q.inactiveReason}
                        </div>
                      </div>
                    )}

                    {!isInactive && q.type === 'single' && (
                      <div className="quiz-options-list" role="radiogroup" aria-label={q.title}>
                        {(q.options || []).map((opt, idx) => {
                          const checked = currentVal === opt.id;
                          const letter = String.fromCharCode(65 + idx);
                          return (
                            <label
                              key={opt.id}
                              className={`quiz-option-card ${checked ? 'selected' : ''}`}
                              data-testid={`quiz-option-${opt.id}`}
                            >
                              <input
                                type="radio"
                                className="zc-sr-only"
                                name={`q-${q.id}`}
                                checked={checked}
                                onChange={() => updateVal(q, opt.id)}
                              />
                              <span className="quiz-letter-badge">{letter}</span>
                              <div className="zc-midterm-option-content">
                                <span>{renderInlineMarkdown(opt.text, `opt-${opt.id}`)}</span>
                                {opt.svgHtml && (
                                  <SafeSvgDiagram svgHtml={opt.svgHtml} className="zc-midterm-option-svg" />
                                )}
                              </div>
                              <span className="quiz-indicator" aria-hidden="true">
                                {checked && <Check size={13} />}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {!isInactive && q.type === 'multi' && (
                      <div className="quiz-options-list" role="group" aria-label={q.title}>
                        {(q.options || []).map((opt, idx) => {
                          const arr = Array.isArray(currentVal) ? currentVal : [];
                          const checked = arr.includes(opt.id);
                          const letter = String.fromCharCode(65 + idx);
                          return (
                            <label
                              key={opt.id}
                              className={`quiz-option-card ${checked ? 'selected' : ''}`}
                              data-testid={`quiz-option-${opt.id}`}
                            >
                              <input
                                type="checkbox"
                                className="zc-sr-only"
                                checked={checked}
                                onChange={() => {
                                  const next = checked ? arr.filter((id) => id !== opt.id) : [...arr, opt.id];
                                  updateVal(q, next);
                                }}
                              />
                              <span className="quiz-letter-badge">{letter}</span>
                              <div className="zc-midterm-option-content">
                                <span>{renderInlineMarkdown(opt.text, `mopt-${opt.id}`)}</span>
                              </div>
                              <span className="quiz-indicator" aria-hidden="true">
                                {checked && <Check size={13} />}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {!isInactive && q.type === 'text' && (
                      <div className="zc-midterm-text-wrap">
                        <input
                          type="text"
                          className="zc-midterm-text-input"
                          value={typeof currentVal === 'string' ? currentVal : ''}
                          placeholder={q.placeholder || 'Type your answer...'}
                          onChange={(e) => updateVal(q, e.target.value)}
                          data-testid={`quiz-text-input-${q.id}`}
                        />
                      </div>
                    )}

                    {!isInactive && q.type === 'ordering' && (
                      <div className="zc-midterm-ordering" data-testid="quiz-ordering-list">
                        {(Array.isArray(currentVal) ? currentVal : []).map((itemId, idx, arr) => {
                          const item = itemMap.get(itemId);
                          if (!item) return null;
                          const isDragging = dragOrderingState.qId === q.id && dragOrderingState.index === idx;
                          return (
                            <div
                              key={itemId}
                              className={`zc-midterm-order-item ${isDragging ? 'is-dragging' : ''}`}
                              draggable
                              tabIndex={0}
                              data-testid={`ordering-item-${itemId}`}
                              onDragStart={() => setDragOrderingState({ qId: q.id, index: idx })}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={() => {
                                if (dragOrderingState.qId === q.id && dragOrderingState.index !== null && dragOrderingState.index !== idx) {
                                  updateVal(q, reorderList(arr, dragOrderingState.index, idx));
                                }
                                setDragOrderingState({ qId: null, index: null });
                              }}
                              onDragEnd={() => setDragOrderingState({ qId: null, index: null })}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowUp' && idx > 0) {
                                  e.preventDefault();
                                  updateVal(q, reorderList(arr, idx, idx - 1));
                                } else if (e.key === 'ArrowDown' && idx < arr.length - 1) {
                                  e.preventDefault();
                                  updateVal(q, reorderList(arr, idx, idx + 1));
                                }
                              }}
                            >
                              <span className="zc-midterm-order-handle" aria-hidden="true">
                                <GripVertical size={15} />
                              </span>
                              <span className="zc-midterm-order-pos">{idx + 1}.</span>
                              <span className="zc-midterm-order-text">{renderInlineMarkdown(item.text, `ord-${item.id}`)}</span>
                              <div className="zc-midterm-order-actions">
                                <button
                                  type="button"
                                  className="zc-db-test-pill"
                                  disabled={idx === 0}
                                  onClick={() => updateVal(q, reorderList(arr, idx, idx - 1))}
                                  aria-label="Move up"
                                  title="Move up"
                                  data-testid={`ordering-up-${itemId}`}
                                >
                                  <ArrowUp size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="zc-db-test-pill"
                                  disabled={idx === arr.length - 1}
                                  onClick={() => updateVal(q, reorderList(arr, idx, idx + 1))}
                                  aria-label="Move down"
                                  title="Move down"
                                  data-testid={`ordering-down-${itemId}`}
                                >
                                  <ArrowDown size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!isInactive && q.type === 'matching' && (
                      <div className="zc-midterm-matching" data-testid="quiz-matching-board">
                        <div className="zc-midterm-match-pool">
                          {(q.items || []).map((item) => {
                            const isUsed = Object.values(currentVal || {}).includes(item.id);
                            const isSelected = selectedMatchItemId === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                draggable
                                aria-pressed={isSelected}
                                className={`zc-midterm-match-chip ${isSelected ? 'is-selected' : ''} ${isUsed ? 'is-used' : ''}`}
                                onClick={() =>
                                  setSelectedMatchItemByQuestion((prev) => ({
                                    ...prev,
                                    [q.id]: isSelected ? null : item.id,
                                  }))
                                }
                                onDragStart={() => setDragMatchState({ qId: q.id, itemId: item.id })}
                                onDragEnd={() => setDragMatchState({ qId: null, itemId: null })}
                                data-testid={`matching-chip-${item.id}`}
                              >
                                {renderInlineMarkdown(item.text, `chip-${item.id}`)}
                              </button>
                            );
                          })}
                        </div>

                        <div className="zc-midterm-match-slots">
                          {(q.slots || []).map((slot) => {
                            const assignedId = (currentVal || {})[slot.id] || '';
                            const assignedItem = itemMap.get(assignedId);
                            return (
                              <div
                                key={slot.id}
                                className={`zc-midterm-match-slot ${assignedItem ? 'has-value' : ''}`}
                                data-testid={`matching-slot-${slot.id}`}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={() => {
                                  if (dragMatchState.qId === q.id && dragMatchState.itemId) {
                                    assignMatchItem(q, slot.id, dragMatchState.itemId);
                                    setDragMatchState({ qId: null, itemId: null });
                                  }
                                }}
                                onClick={() => {
                                  if (selectedMatchItemId) {
                                    assignMatchItem(q, slot.id, selectedMatchItemId);
                                    setSelectedMatchItemByQuestion((prev) => ({ ...prev, [q.id]: null }));
                                  }
                                }}
                              >
                                <div className="zc-midterm-match-slot-head">
                                  <strong>{renderInlineMarkdown(slot.label, `slot-lbl-${slot.id}`)}</strong>
                                  {slot.svgHtml && (
                                    <SafeSvgDiagram svgHtml={slot.svgHtml} className="zc-midterm-slot-svg" />
                                  )}
                                </div>

                                {assignedItem && (
                                  <div className="zc-midterm-match-assigned" data-testid={`matching-assigned-${slot.id}`}>
                                    <span>{renderInlineMarkdown(assignedItem.text, `slot-val-${slot.id}`)}</span>
                                    <button
                                      type="button"
                                      className="zc-db-test-pill"
                                      aria-label={`Remove ${stripRawMarkupFromText(slot.label)}`}
                                      title="Remove"
                                      data-testid={`matching-clear-${slot.id}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        assignMatchItem(q, slot.id, '');
                                      }}
                                    >
                                      <X size={13} />
                                      <span>Clear</span>
                                    </button>
                                  </div>
                                )}

                                <div
                                  className="zc-midterm-match-slot-options"
                                  role="group"
                                  aria-label={`Options for ${stripRawMarkupFromText(slot.label)}`}
                                >
                                  {(q.items || []).map((it) => {
                                    const isChosenHere = assignedId === it.id;
                                    return (
                                      <button
                                        key={it.id}
                                        type="button"
                                        aria-pressed={isChosenHere}
                                        className={`zc-midterm-match-slot-btn ${isChosenHere ? 'is-selected' : ''}`}
                                        data-testid={`matching-slot-btn-${slot.id}-${it.id}`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          assignMatchItem(q, slot.id, isChosenHere ? '' : it.id);
                                          setSelectedMatchItemByQuestion((prev) => ({ ...prev, [q.id]: null }));
                                        }}
                                      >
                                        {renderInlineMarkdown(it.text, `slot-opt-${slot.id}-${it.id}`)}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {verdict?.ungraded && (
                      <div
                        className="zc-midterm-verdict is-unanswered"
                        role="status"
                        data-testid={`midterm-sample-answer-${q.id}`}
                      >
                        <div className="zc-midterm-verdict-title">
                          <span>Câu này không chấm điểm và không tính vào tổng điểm.</span>
                        </div>
                        {verdict.sampleAnswer && (
                          <div className="zc-midterm-verdict-detail">
                            <strong>Đáp án mẫu:</strong> {verdict.sampleAnswer}
                          </div>
                        )}
                      </div>
                    )}

                    {verdict && !verdict.ungraded && (
                      <div
                        className={`zc-midterm-verdict ${verdict.pass ? 'is-pass' : verdict.unanswered ? 'is-unanswered' : 'is-fail'}`}
                        role="status"
                        data-testid={`midterm-verdict-${q.id}`}
                      >
                        <div className="zc-midterm-verdict-title">
                          {verdict.pass ? <CheckCircle size={17} /> : <XCircle size={17} />}
                          <span>{verdict.reason}</span>
                        </div>
                        {verdict.correctDisplay && (
                          <div className="zc-midterm-verdict-detail">
                            <strong>Correct answer:</strong> {verdict.correctDisplay}
                          </div>
                        )}
                        {verdict.explanation && (
                          <div className="zc-midterm-verdict-detail">
                            <strong>Explanation:</strong> {verdict.explanation}{' '}
                            {verdict.explanationSource === 'generated' && (
                              <span className="zc-db-test-badge is-bonus">
                                Giải thích tự soạn - chờ Owner duyệt
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          </div>
        </div>

        {aiOpen && (
          <aside className="zc-sql-ai-drawer zc-midterm-ai-drawer" aria-label="Database Quiz AI Helper">
            <LearningAIChat
              isOpen={aiOpen}
              onClose={() => setAiOpen(false)}
              notebookTitle={`${quizTitle} · ${activeQuestion?.title || ''}`}
              activeCellCode={activeCleanPrompt}
              activeCellOutput={[]}
              activeCellIndex={null}
              contextLabel={`${quizTitle} · ${activeQuestion?.title || ''}`}
              explainLabel="Explain Question"
              debugLabel="Check Reasoning"
              explainPrompt="Giải thích ngắn gọn khái niệm và yêu cầu của câu hỏi Database này (không đưa ngay đáp án nếu người dùng chỉ hỏi gợi ý)."
              debugPrompt="Hãy phân tích từng phương án hoặc bước làm cho câu hỏi Database này và chỉ ra điểm cần lưu ý."
              storageKeyPrefix="zerocoder_db_midterm_ai_chat"
              course="database"
              mode="test"
              questionPrompt={activeCleanPrompt}
            />
          </aside>
        )}
      </div>

      {cheatsheetOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="zc-midterm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Database Cheatsheet"
          data-testid="midterm-cheatsheet-modal"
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
