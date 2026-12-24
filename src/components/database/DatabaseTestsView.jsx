import { progress, observe } from '../../utils/progress/client';
import { databaseView, importTests, changeTest } from '../../utils/progress/database';
import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle, ChevronRight, Circle, Flag, Lock, Search, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import testsIndex from '../../data/database/testsIndex.json';
import {
  createEmptyMockTestPersistedState,
  createSqlMockTestStorage,
} from '../../utils/sql/sqlMockTestStore';
import { finalGroupId, finalGroups, finalSetLabel, getShortDatabaseSetLabel } from '../../utils/sql/databaseTestLabels';
import { isGradedMidtermQuestion } from '../../utils/sql/midtermQuizGrader';
import { DatabaseChunkErrorBoundary } from './DatabaseChunkErrorBoundary';
import '../../styles/sql-playground.css';
import '../../styles/database-tests.css';

const SqlMockTestWorkspaceLazy = lazy(() =>
  import('./SqlMockTestWorkspace').then((m) => ({ default: m.SqlMockTestWorkspace }))
);
const MidtermQuizWorkspaceLazy = lazy(() =>
  import('./MidtermQuizWorkspace').then((m) => ({ default: m.MidtermQuizWorkspace }))
);

const DATABASE_SET_LOADERS = {
  'mockTest1.json': () => import('../../data/database/mockTest1.json').then((m) => m.default || m),
  'test1.json': () => import('../../data/database/test1.json').then((m) => m.default || m),
  'test2.json': () => import('../../data/database/test2.json').then((m) => m.default || m),
  'test3.json': () => import('../../data/database/test3.json').then((m) => m.default || m),
  'test4.json': () => import('../../data/database/test4.json').then((m) => m.default || m),
  'test5.json': () => import('../../data/database/test5.json').then((m) => m.default || m),
  'test6.json': () => import('../../data/database/test6.json').then((m) => m.default || m),
  'test7.json': () => import('../../data/database/test7.json').then((m) => m.default || m),
  'quiz5.json': () => import('../../data/database/quiz5.json').then((m) => m.default || m),
  'quiz9.json': () => import('../../data/database/quiz9.json').then((m) => m.default || m),
  'quiz10.json': () => import('../../data/database/quiz10.json').then((m) => m.default || m),
  'quiz11.json': () => import('../../data/database/quiz11.json').then((m) => m.default || m),
  'quiz12.json': () => import('../../data/database/quiz12.json').then((m) => m.default || m),
  'genQuiz9to12.json': () => import('../../data/database/genQuiz9to12.json').then((m) => m.default || m),
  'genQuiz9to12_2.json': () => import('../../data/database/genQuiz9to12_2.json').then((m) => m.default || m),
  'genQuiz9to12_3.json': () => import('../../data/database/genQuiz9to12_3.json').then((m) => m.default || m),
  'genQuiz9to12_4.json': () => import('../../data/database/genQuiz9to12_4.json').then((m) => m.default || m),
  'genQuiz9to12_5.json': () => import('../../data/database/genQuiz9to12_5.json').then((m) => m.default || m),
  'finalExercises.json': () => import('../../data/database/finalExercises.json').then((m) => m.default || m),
  'lecture10Exercises.json': () => import('../../data/database/lecture10Exercises.json').then((m) => m.default || m),
  'lecture11Exercises.json': () => import('../../data/database/lecture11Exercises.json').then((m) => m.default || m),
  'lecture12Exercises.json': () => import('../../data/database/lecture12Exercises.json').then((m) => m.default || m),
  'midtermQuizzes.json': () => import('../../data/database/midtermQuizzes.json').then((m) => m.default || m),
};

const EMPTY_PERSISTED = createEmptyMockTestPersistedState();

const WORKSPACE_FALLBACK = (
  <div className="zc-empty-state glass-panel" role="status" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
    Loading workspace...
  </div>
);

function findReturnQuestion(category, questionId) {
  if (!category) return null;
  const visible = new Set(category.items.map(item => item.id));
  if (visible.has(questionId)) return questionId;
  const index = category.questions.findIndex(item => item.id === questionId);
  for (let i = index + 1; i < category.questions.length; i++) {
    if (visible.has(category.questions[i].id)) return category.questions[i].id;
  }
  for (let i = index - 1; i >= 0; i--) {
    if (visible.has(category.questions[i].id)) return category.questions[i].id;
  }
  return null;
}

export function DatabaseTestsView({ term = 'final', onActiveTestChange } = {}) {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || null;
  const [store] = useState(() => createSqlMockTestStorage());
  const client = useMemo(() => progress(uid), [uid]);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');
  const [activeQuestionId, setActiveQuestionId] = useState(null);
  const [loadedSetsByKey, setLoadedSetsByKey] = useState({});
  const [setLoadError, setSetLoadError] = useState('');
  const pendingReturn = useRef(null);
  const listRootRef = useRef(null);
  const catNavRef = useRef(null);
  const isProgrammaticScrollRef = useRef(false);
  const scrollUnlockCleanupRef = useRef(null);
  const [loadedForUid, setLoadedForUid] = useState(null);
  const [persistedState, setPersistedState] = useState(EMPTY_PERSISTED);

  const persisted = uid && loadedForUid === uid ? persistedState : EMPTY_PERSISTED;
  const effectiveActiveQuestionId = uid ? activeQuestionId : null;

  useEffect(() => {
    onActiveTestChange?.(Boolean(effectiveActiveQuestionId));
  }, [effectiveActiveQuestionId, onActiveTestChange]);

  useEffect(() => () => {
    onActiveTestChange?.(false);
  }, [onActiveTestChange]);

  useEffect(() => {
    if (!client) return;
    let alive = true;
    let scheduled = false;
    const stop = observe(client, 'summary', (key) => {
      if (scheduled || !/^[dsfnr]_/.test(key)) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (!alive) return;
        setLoadedForUid(uid);
        setPersistedState(databaseView(client));
      });
    });
    importTests(client, () => store.load(uid, { strict: true }),
      new Set(testsIndex.mid.flatMap(c => c.questions.map(q => q.id))));
    return () => { alive = false; stop(); };
  }, [client, uid, store]);

  const applyMutation = (action) => {
    if (client) changeTest(client, action, term === 'mid');
  };

  const handleChangeDraft = (qId, value) => {
    applyMutation({ type: 'set_draft', questionId: qId, value });
  };

  const handleMarkSolved = (qId) => {
    const targetQ = allQuestions.find((q) => q.id === qId);
    if (targetQ?.mode === 'practice') return;
    applyMutation({ type: 'mark_solved', questionId: qId });
  };

  const handleApplySolvedBatch = ({ markSolvedIds = [], unmarkSolvedIds = [] } = {}) => {
    const allowedMarkIds = markSolvedIds.filter((id) => {
      const targetQ = allQuestions.find((q) => q.id === id);
      return targetQ?.mode !== 'practice';
    });
    applyMutation({
      type: 'apply_solved_batch',
      markSolvedIds: allowedMarkIds,
      unmarkSolvedIds,
    });
  };

  const handleResetQuizSubmissions = (questionIds = []) => {
    applyMutation({ type: 'reset_drafts', questionIds });
  };

  const handleToggleFlag = (qId) => {
    applyMutation({ type: 'toggle_flag', questionId: qId });
  };

  const handleIncrementFailedCheck = (qId) => {
    const targetQ = allQuestions.find((q) => q.id === qId);
    if (!qId || targetQ?.mode === 'practice') return;
    applyMutation({ type: 'increment_failed_check', questionId: qId });
  };

  const categories = useMemo(() => {
    const rawCats = term === 'mid' ? (testsIndex.mid || []) : (testsIndex.final || []);
    return rawCats.map((cat) => {
      const fullModule = loadedSetsByKey[cat.sourceKey];
      if (!fullModule) return cat;
      if (cat.sourceKey === 'midtermQuizzes.json') {
        const fullQz = (fullModule.quizzes || []).find((q) => q.id === cat.id);
        return fullQz ? { ...cat, exam: fullQz, questions: fullQz.questions || [] } : cat;
      }
      if (cat.sourceKey === 'finalExercises.json') {
        const fullSet = (fullModule.sets || []).find((s) => s.id === cat.id);
        return fullSet ? { ...cat, exam: fullSet, questions: fullSet.questions || [] } : cat;
      }
      return { ...cat, exam: fullModule, questions: fullModule.questions || [] };
    });
  }, [term, loadedSetsByKey]);

  const allQuestions = categories.flatMap((cat) =>
    cat.questions.map((q) => ({
      ...q,
      _categoryId: cat.id,
      _categoryTitle: cat.title,
      _categoryKind: cat.kind,
      _sourceKey: cat.sourceKey,
      _exam: cat.exam || { id: cat.id, title: cat.title },
    }))
  );

  const activeQuestionsOnly = allQuestions.filter(
    (q) => q.status !== 'inactive' && q.graded !== false && q.mode !== 'practice'
  );

  const solvedCount = activeQuestionsOnly.filter((q) => persisted.solvedByQuestion[q.id]).length;

  const flaggedCount = allQuestions.filter((q) => persisted.flaggedByQuestion[q.id]).length;

  const filteredCategories = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return categories
      .map((cat) => {
        const matchesSet = term === 'final' && finalSetLabel(cat).toLowerCase().includes(qLower);
        const items = cat.questions.filter((item) => {
          const isSolved = Boolean(persisted.solvedByQuestion[item.id]);
          const isFlagged = Boolean(persisted.flaggedByQuestion[item.id]);
          if (statusFilter === 'solved' && !isSolved) return false;
          if (statusFilter === 'unsolved' && (isSolved || item.status === 'inactive' || item.mode === 'practice')) return false;
          if (statusFilter === 'flagged' && !isFlagged) return false;
          if (!qLower || matchesSet) return true;
          return (
            (item.title || '').toLowerCase().includes(qLower) ||
            (item.summary || '').toLowerCase().includes(qLower) ||
            (item.prompt || '').toLowerCase().includes(qLower) ||
            (item.promptVn || '').toLowerCase().includes(qLower) ||
            (item.promptEn || '').toLowerCase().includes(qLower)
          );
        });
        return { ...cat, items };
      })
      .filter((cat) => cat.items.length > 0);
  }, [term, categories, searchQuery, statusFilter, persisted.solvedByQuestion, persisted.flaggedByQuestion]);

  const filteredMidtermQuizzes = useMemo(() => {
    if (term !== 'mid') return [];
    const qLower = searchQuery.trim().toLowerCase();
    return categories
      .map((cat) => {
        const shortLabel = getShortDatabaseSetLabel(cat.id, cat.title);
        const topicTitle = (cat.title || '')
          .replace(/^Quiz\s*\d+\s*[—-]\s*/i, '')
          .trim();
        // Solved denominator counts graded questions only (shown-not-graded items are excluded).
        const activeItems = cat.questions.filter(isGradedMidtermQuestion);
        const inactiveCount = cat.questions.filter((q) => q.status === 'inactive').length;
        const ungradedCount = cat.questions.filter((q) => q.status !== 'inactive' && q.graded === false).length;
        const quizSolvedCount = activeItems.filter((q) =>
          Boolean(persisted.solvedByQuestion[q.id])
        ).length;
        const quizFlaggedCount = cat.questions.filter((q) =>
          Boolean(persisted.flaggedByQuestion[q.id])
        ).length;
        const isCompleted = activeItems.length > 0 && quizSolvedCount === activeItems.length;
        return {
          cat,
          shortLabel,
          topicTitle,
          totalCount: cat.questions.length,
          activeCount: activeItems.length,
          inactiveCount,
          ungradedCount,
          quizSolvedCount,
          quizFlaggedCount,
          isCompleted,
        };
      })
      .filter((entry) => {
        if (statusFilter === 'solved' && !entry.isCompleted) return false;
        if (statusFilter === 'unsolved' && entry.isCompleted) return false;
        if (statusFilter === 'flagged' && entry.quizFlaggedCount === 0) return false;
        if (!qLower) return true;
        if (
          entry.shortLabel.toLowerCase().includes(qLower) ||
          (entry.cat.title || '').toLowerCase().includes(qLower)
        ) {
          return true;
        }
        return entry.cat.questions.some(
          (item) =>
            (item.title || '').toLowerCase().includes(qLower) ||
            (item.summary || '').toLowerCase().includes(qLower) ||
            (item.prompt || '').toLowerCase().includes(qLower)
        );
      });
  }, [term, categories, searchQuery, statusFilter, persisted.solvedByQuestion, persisted.flaggedByQuestion]);

  const effectiveSelectedCategory =
    selectedCategoryId !== 'all' && filteredCategories.some((c) => c.id === selectedCategoryId)
      ? selectedCategoryId
      : 'all';

  useEffect(() => {
    if (effectiveActiveQuestionId) return undefined;
    const rootEl = listRootRef.current;
    if (!rootEl) return undefined;
    const scrollEl = rootEl.closest('.zc-layout-scroll');
    const syncStickyTop = () => {
      const headerEl = document.querySelector('.zc-command-header, header.global-header, .global-header, header.header');
      const headerRect = headerEl ? headerEl.getBoundingClientRect() : { bottom: 0 };
      const scrollRect = scrollEl ? scrollEl.getBoundingClientRect() : { top: 0 };
      const catStickyTop = scrollEl
        ? Math.max(0, Math.round(headerRect.bottom - scrollRect.top))
        : Math.max(0, Math.round(headerRect.bottom));
      const catBarHeight = catNavRef.current ? Math.ceil(catNavRef.current.getBoundingClientRect().height) : 52;
      const sectionStickyTop = catStickyTop + catBarHeight;

      rootEl.style.setProperty('--zc-cat-sticky-top', `${catStickyTop}px`);
      rootEl.style.setProperty('--zc-cat-bar-height', `${catBarHeight}px`);
      rootEl.style.setProperty('--zc-section-sticky-top', `${sectionStickyTop}px`);
      rootEl.style.setProperty('--zc-section-scroll-margin', `${sectionStickyTop}px`);
    };
    syncStickyTop();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncStickyTop);
      const headerEl = document.querySelector('.zc-command-header, header.global-header, .global-header, header.header');
      if (headerEl) ro.observe(headerEl);
      if (catNavRef.current) ro.observe(catNavRef.current);
      if (scrollEl) ro.observe(scrollEl);
    }
    const scrollTarget = scrollEl || window;
    scrollTarget.addEventListener('scroll', syncStickyTop, { passive: true });
    window.addEventListener('resize', syncStickyTop);
    return () => {
      ro?.disconnect();
      scrollTarget.removeEventListener('scroll', syncStickyTop);
      window.removeEventListener('resize', syncStickyTop);
    };
  }, [effectiveActiveQuestionId, filteredCategories]);

  useEffect(() => {
    if (effectiveActiveQuestionId || typeof IntersectionObserver === 'undefined') return undefined;
    const rootEl = listRootRef.current;
    if (!rootEl) return undefined;
    const scrollEl = rootEl.closest('.zc-layout-scroll');
    const sections = filteredCategories
      .map((c) => document.getElementById(`db-cat-section-${c.id}`))
      .filter(Boolean);
    if (sections.length === 0) return undefined;

    const getStickyMetrics = () => {
      const headerEl = document.querySelector('.zc-command-header, header.global-header, .global-header, header.header');
      const headerRect = headerEl ? headerEl.getBoundingClientRect() : { bottom: 0 };
      const scrollRect = scrollEl ? scrollEl.getBoundingClientRect() : { top: 0 };
      const catStickyTop = scrollEl
        ? Math.max(0, Math.round(headerRect.bottom - scrollRect.top))
        : Math.max(0, Math.round(headerRect.bottom));
      const catBarHeight = catNavRef.current ? Math.ceil(catNavRef.current.getBoundingClientRect().height) : 52;
      return { scrollRect, sectionStickyTop: catStickyTop + catBarHeight };
    };

    const syncActiveCategoryFromPositions = () => {
      if (isProgrammaticScrollRef.current) return;
      const { scrollRect, sectionStickyTop } = getStickyMetrics();
      const activationLine = scrollRect.top + sectionStickyTop + 16;
      let currentCat = 'all';

      for (const sec of sections) {
        const rect = sec.getBoundingClientRect();
        if (rect.top <= activationLine) {
          currentCat = sec.getAttribute('data-category-id') || currentCat;
        }
      }

      if (
        scrollEl &&
        scrollEl.scrollHeight - (scrollEl.scrollTop + scrollEl.clientHeight) <= 3 &&
        scrollEl.scrollTop > 20
      ) {
        currentCat = sections[sections.length - 1].getAttribute('data-category-id') || currentCat;
      }

      setSelectedCategoryId((prev) => (prev === currentCat ? prev : currentCat));
    };

    const { sectionStickyTop } = getStickyMetrics();
    const observer = new IntersectionObserver(
      () => {
        syncActiveCategoryFromPositions();
      },
      {
        root: scrollEl || null,
        rootMargin: `-${sectionStickyTop + 16}px 0px -65% 0px`,
        threshold: 0,
      }
    );
    sections.forEach((sec) => observer.observe(sec));
    const scrollTarget = scrollEl || window;
    scrollTarget.addEventListener('scroll', syncActiveCategoryFromPositions, { passive: true });
    return () => {
      observer.disconnect();
      scrollTarget.removeEventListener('scroll', syncActiveCategoryFromPositions);
    };
  }, [effectiveActiveQuestionId, filteredCategories]);

  useEffect(() => () => scrollUnlockCleanupRef.current?.(), []);

  const scrollToListTarget = useCallback((targetEl, catId, instant = false) => {
    setSelectedCategoryId(catId);
    if (!targetEl || typeof window === 'undefined') return;

    const scrollEl = listRootRef.current?.closest('.zc-layout-scroll');
    const getPos = () => (scrollEl ? scrollEl.scrollTop : window.scrollY);

    scrollUnlockCleanupRef.current?.();
    isProgrammaticScrollRef.current = true;

    if (instant) {
      const container = scrollEl || window;
      const controller = new AbortController();
      const { signal } = controller;
      let frame;
      const stop = () => {
        if (signal.aborted) return;
        controller.abort();
        cancelAnimationFrame(frame);
        isProgrammaticScrollRef.current = false;
        scrollUnlockCleanupRef.current = null;
      };
      scrollUnlockCleanupRef.current = stop;
      const options = { capture: true, passive: true, signal };
      // Capture pointerdown too: the native scrollbar may consume subsequent events.
      for (const event of ['wheel', 'touchmove', 'pointerdown', 'mousedown']) {
        window.addEventListener(event, stop, options);
      }
      window.addEventListener('keydown', event => {
        if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) stop();
      }, options);

      const section = targetEl.closest('.category-section');
      const heading = section?.querySelector('.category-header-sticky');
      const images = [...listRootRef.current.querySelectorAll('img')].filter(img => img.loading !== 'lazy');
      let stable = 0;
      let previous;
      let applied;
      const align = () => {
        if (signal.aborted) return;
        const header = document.querySelector('.zc-command-header, header.global-header, .global-header, header.header');
        const barBottom = Math.max(scrollEl?.getBoundingClientRect().top ?? 0,
          header?.getBoundingClientRect().bottom ?? 0) + (catNavRef.current?.getBoundingClientRect().height ?? 0);
        const top = targetEl.getBoundingClientRect().top;
        const titleHeight = heading?.getBoundingClientRect().height ?? 0;
        // The first desktop row sits beside the heading, before it sticks.
        const offset = top - (section?.getBoundingClientRect().top ?? top);
        const clearance = offset < titleHeight ? Math.max(8, Math.min(12, offset + 1)) : titleHeight + 8;
        const desired = catId === 'all' ? 0 : getPos() + top - barBottom - clearance;
        const el = scrollEl || document.scrollingElement;
        const next = Math.max(0, Math.min(desired, el.scrollHeight - el.clientHeight));
        // Some native scrollbars swallow pointer events. A changed scroll position
        // with an unchanged layout target belongs to the user.
        if (next === previous && Math.abs(getPos() - applied) > 1) return stop();
        if (Math.abs(next - getPos()) > 0.5) container.scrollTo({ top: next, behavior: 'instant' });
        applied = getPos();
        const ready = document.fonts?.status !== 'loading' && images.every(img => img.complete);
        stable = next === previous && ready ? stable + 1 : 0;
        previous = next;
        if (stable >= 3) stop();
        else frame = requestAnimationFrame(align);
      };
      align();
      return stop;
    }

    let rafId = null;
    let lastPos = getPos();
    let stableFrames = 0;
    const unlock = () => {
      isProgrammaticScrollRef.current = false;
      (scrollEl || window).removeEventListener('scrollend', unlock);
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
    (scrollEl || window).addEventListener('scrollend', unlock, { once: true });
    rafId = requestAnimationFrame(checkStable);
    scrollUnlockCleanupRef.current = unlock;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const behavior = prefersReduced ? 'auto' : 'smooth';

    if (scrollEl) {
      if (catId === 'all') {
        scrollEl.scrollTo({ top: 0, behavior });
        return;
      }
      const headerEl = document.querySelector('.zc-command-header, header.global-header, .global-header, header.header');
      const headerRect = headerEl ? headerEl.getBoundingClientRect() : { bottom: 0 };
      const scrollRect = scrollEl.getBoundingClientRect();
      const catStickyTop = Math.max(0, Math.round(headerRect.bottom - scrollRect.top));
      const catBarHeight = catNavRef.current ? Math.ceil(catNavRef.current.getBoundingClientRect().height) : 52;
      const desiredViewportTop = scrollRect.top + catStickyTop + catBarHeight;
      const targetRect = targetEl.getBoundingClientRect();
      const nextScrollTop = Math.max(
        0,
        Math.round(scrollEl.scrollTop + (targetRect.top - desiredViewportTop))
      );
      scrollEl.scrollTo({ top: nextScrollTop, behavior });
    } else {
      if (catId === 'all') {
        window.scrollTo({ top: 0, behavior });
        return;
      }
      const headerEl = document.querySelector('.zc-command-header, header.global-header, .global-header, header.header');
      const headerH = headerEl ? headerEl.getBoundingClientRect().height : 0;
      const navH = catNavRef.current ? catNavRef.current.getBoundingClientRect().height : 0;
      const targetY = Math.max(0, targetEl.getBoundingClientRect().top + window.scrollY - headerH - navH - 4);
      window.scrollTo({ top: targetY, behavior });
    }
  }, []);

  useLayoutEffect(() => {
    const pending = pendingReturn.current;
    if (!pending || effectiveActiveQuestionId) return;
    pendingReturn.current = null;
    if (term !== 'final' || pending.uid !== uid) return;
    const category = filteredCategories.find(cat => cat.id === pending.categoryId);
    const id = findReturnQuestion(category, pending.questionId);
    const root = listRootRef.current;
    const row = id && root?.querySelector(`[data-question-id="${CSS.escape(id)}"]`);
    return scrollToListTarget(row || root, row ? category.id : 'all', true);
  }, [effectiveActiveQuestionId, filteredCategories, scrollToListTarget, term, uid]);

  const activeIndex = useMemo(
    () => allQuestions.findIndex((q) => q.id === effectiveActiveQuestionId),
    [allQuestions, effectiveActiveQuestionId]
  );
  const activeQuestion = activeIndex >= 0 ? allQuestions[activeIndex] : null;
  const draftGroup = term === 'mid' ? activeQuestion?._categoryId : activeQuestion?.id;
  useEffect(() => {
    if (!draftGroup || !client) return;
    const ids = term === 'mid'
      ? testsIndex.mid.find(c => c.id === draftGroup)?.questions.map(q => q.id) || []
      : [draftGroup];
    const refresh = () => ids.forEach(id => client.refresh('d_' + id));
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      client.flush();
    };
  }, [client, draftGroup, term]);
  const activeSourceKey = activeQuestion?._sourceKey || null;
  const isActiveSetLoaded = Boolean(!activeSourceKey || loadedSetsByKey[activeSourceKey]);

  useEffect(() => {
    if (!activeSourceKey || loadedSetsByKey[activeSourceKey]) return undefined;
    const loader = DATABASE_SET_LOADERS[activeSourceKey];
    if (!loader) return undefined;
    let cancelled = false;
    setSetLoadError('');
    loader()
      .then((mod) => {
        if (!cancelled) {
          setLoadedSetsByKey((prev) => (prev[activeSourceKey] ? prev : { ...prev, [activeSourceKey]: mod }));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSetLoadError(err?.message || 'Unable to load test dataset.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSourceKey, loadedSetsByKey]);

  if (activeQuestion) {
    if (!isActiveSetLoaded) {
      return (
        <div
          className="zc-ws-section zc-tests-ws-section zc-db-tests-view zc-db-tests-view--active"
          data-testid="database-tests-view"
        >
          {setLoadError ? (
            <div className="zc-empty-state glass-panel" role="alert" style={{ padding: '2rem', textAlign: 'center', color: 'var(--error)' }}>
              {setLoadError}
            </div>
          ) : WORKSPACE_FALLBACK}
        </div>
      );
    }

    if (term === 'mid') {
      const catIndex = categories.findIndex((c) => c.id === activeQuestion._categoryId);
      const activeCategory = catIndex >= 0 ? categories[catIndex] : null;
      const quizSiblingQuestions = activeCategory?.questions || allQuestions.filter(
        (q) => q._categoryId === activeQuestion._categoryId
      );
      const prevCategory = catIndex > 0 ? categories[catIndex - 1] : null;
      const nextCategory = catIndex >= 0 && catIndex < categories.length - 1 ? categories[catIndex + 1] : null;
      const shortQuizTitle = getShortDatabaseSetLabel(
        activeQuestion._categoryId,
        activeQuestion._categoryTitle
      );

      return (
        <div
          className="zc-ws-section zc-tests-ws-section zc-db-tests-view zc-db-tests-view--active"
          data-testid="database-tests-view"
        >
          <DatabaseChunkErrorBoundary title="Unable to load quiz workspace">
            <Suspense fallback={WORKSPACE_FALLBACK}>
              <MidtermQuizWorkspaceLazy
                key={activeQuestion._categoryId}
                quizId={activeQuestion._categoryId}
                quizTitle={shortQuizTitle}
                quizQuestions={quizSiblingQuestions}
                initialQuestionId={activeQuestion.id}
                savedSubmissionsByQuestion={persisted.draftsByQuestion}
                solvedByQuestion={persisted.solvedByQuestion}
                flaggedByQuestion={persisted.flaggedByQuestion}
                hasPrevQuiz={Boolean(prevCategory)}
                hasNextQuiz={Boolean(nextCategory)}
                onPrevQuiz={() => {
                  if (prevCategory?.questions?.[0]?.id) {
                    setActiveQuestionId(prevCategory.questions[0].id);
                  }
                }}
                onNextQuiz={() => {
                  if (nextCategory?.questions?.[0]?.id) {
                    setActiveQuestionId(nextCategory.questions[0].id);
                  }
                }}
                onSaveSubmission={handleChangeDraft}
                onApplySolvedBatch={handleApplySolvedBatch}
                onResetQuizSubmissions={handleResetQuizSubmissions}
                onToggleFlag={handleToggleFlag}
                onBack={() => setActiveQuestionId(null)}
              />
            </Suspense>
          </DatabaseChunkErrorBoundary>
        </div>
      );
    }

    const sqlSiblingQuestions = allQuestions.filter(
      (q) => q._categoryId === activeQuestion._categoryId && q.status !== 'inactive'
    );
    const localIdx = sqlSiblingQuestions.findIndex((q) => q.id === activeQuestion.id);

    return (
      <div
        className="zc-ws-section zc-tests-ws-section zc-db-tests-view zc-db-tests-view--active"
        data-testid="database-tests-view"
      >
        <DatabaseChunkErrorBoundary title="Unable to load SQL test workspace">
          <Suspense fallback={WORKSPACE_FALLBACK}>
            <SqlMockTestWorkspaceLazy
              exam={activeQuestion._exam}
              question={activeQuestion}
              questionIndex={localIdx >= 0 ? localIdx : 0}
              totalQuestions={sqlSiblingQuestions.length || 1}
              draftSql={persisted.draftsByQuestion[activeQuestion.id] || ''}
              isSolved={Boolean(persisted.solvedByQuestion[activeQuestion.id])}
              isFlagged={Boolean(persisted.flaggedByQuestion[activeQuestion.id])}
              failedCheckCount={persisted.failedChecksByQuestion?.[activeQuestion.id] || 0}
              onChangeDraft={handleChangeDraft}
              onMarkSolved={handleMarkSolved}
              onIncrementFailedCheck={handleIncrementFailedCheck}
              onToggleFlag={handleToggleFlag}
              onBack={() => {
                pendingReturn.current = { uid, questionId: activeQuestion.id, categoryId: activeQuestion._categoryId };
                setActiveQuestionId(null);
              }}
              onNavigateQuestion={(nextIdx) => {
                if (nextIdx >= 0 && nextIdx < sqlSiblingQuestions.length) {
                  setActiveQuestionId(sqlSiblingQuestions[nextIdx].id);
                }
              }}
            />
          </Suspense>
        </DatabaseChunkErrorBoundary>
      </div>
    );
  }

  return (
    <div
      ref={listRootRef}
      className="zc-ws-section zc-tests-ws-section zc-db-tests-view"
      data-testid={term === 'mid' ? 'workspace-database-mid-tests' : 'database-tests-view'}
    >
      <div
        className="zc-tests-filter-bar glass-panel"
        data-testid={term === 'mid' ? 'database-tests-view' : undefined}
      >
        <div className="zc-tests-search-row">
          <div className="zc-cs-search-box">
            <Search size={15} className="zc-cs-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={term === 'mid' ? 'Search Mid-term quizzes...' : 'Search questions, topics or test sets...'}
              className="zc-cs-search-input"
              aria-label="Filter Database Test questions"
              data-testid="db-tests-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                className="zc-cs-clear-btn"
                onClick={() => setSearchQuery('')}
                aria-label="Clear test search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="zc-tests-status-pills" role="group" aria-label="Filter by completion status">
            {[
              { id: 'all', label: 'All' },
              { id: 'unsolved', label: 'Unsolved' },
              { id: 'solved', label: 'Solved' },
              { id: 'flagged', label: 'Flagged' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                className={`zc-cs-pill ${statusFilter === st.id ? 'active' : ''}`}
                onClick={() => setStatusFilter(st.id)}
              >
                {st.label}
              </button>
            ))}
            <span className="zc-db-test-badge" data-testid="db-tests-solved-badge">
              {solvedCount} / {activeQuestionsOnly.length} Solved
            </span>
            {flaggedCount > 0 && (
              <span className="zc-db-test-badge is-bonus" data-testid="db-tests-flagged-badge">
                {flaggedCount} Flagged
              </span>
            )}
          </div>
        </div>
      </div>

      {term === 'mid' ? (
        filteredMidtermQuizzes.length === 0 ? (
          <div className="zc-empty-state glass-panel">No matching quizzes found.</div>
        ) : (
          <div className="category-problems-list" data-testid="db-midterm-quiz-list">
            {filteredMidtermQuizzes.map(
              ({
                cat,
                shortLabel,
                topicTitle,
                totalCount,
                activeCount,
                inactiveCount,
                ungradedCount,
                quizSolvedCount,
                quizFlaggedCount,
                isCompleted,
              }) => {
                const countNotes = [];
                if (inactiveCount > 0) countNotes.push(`${inactiveCount} câu chưa kích hoạt`);
                if (ungradedCount > 0) countNotes.push(`${ungradedCount} câu không chấm điểm`);
                const countDesc =
                  countNotes.length > 0
                    ? `${totalCount} câu hỏi (${activeCount} câu chấm điểm, ${countNotes.join(', ')})`
                    : `${totalCount} câu hỏi trắc nghiệm`;
                const cardDesc = topicTitle ? `${topicTitle} · ${countDesc}` : countDesc;
                return (
                  <div key={cat.id} className="zc-problem-row-wrapper">
                    <button
                      type="button"
                      className="problem-list-item glass-panel zc-db-test-row-btn"
                      onClick={() => {
                        if (cat.questions[0]?.id) {
                          setActiveQuestionId(cat.questions[0].id);
                        }
                      }}
                      data-testid={`db-quiz-card-${cat.id}`}
                    >
                      <div className="problem-list-icon">
                        {isCompleted ? (
                          <CheckCircle size={20} color="var(--accent-primary)" />
                        ) : (
                          <Circle size={20} color="var(--text-tertiary)" />
                        )}
                      </div>
                      <div className="problem-list-content">
                        <h3
                          className="problem-list-title"
                          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}
                        >
                          <span>{shortLabel}</span>
                          <span className="zc-db-test-badge" data-testid={`db-quiz-progress-${cat.id}`}>
                            {quizSolvedCount} / {activeCount} Solved
                          </span>
                          {quizFlaggedCount > 0 && (
                            <span
                              className="zc-db-test-badge is-bonus"
                              data-testid={`db-quiz-flagged-${cat.id}`}
                            >
                              <Flag size={12} fill="#fbbf24" color="#fbbf24" title="Flagged for review" />
                              {quizFlaggedCount} Flagged
                            </span>
                          )}
                        </h3>
                        <p className="problem-list-desc">{cardDesc}</p>
                      </div>
                      <div className="problem-list-action">
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                          Solve
                        </span>
                        <ChevronRight size={18} color="var(--text-secondary)" />
                      </div>
                    </button>
                  </div>
                );
              }
            )}
          </div>
        )
      ) : (
        <>
          {filteredCategories.length > 0 && (
            <nav
              ref={catNavRef}
              className="category-nav-container zc-tests-sticky-nav"
              aria-label="Final-term Test Sets"
              data-testid="db-tests-category-nav"
            >
              <button
                type="button"
                data-category="all"
                data-testid="db-cat-pill-all"
                aria-current={effectiveSelectedCategory === 'all' ? 'true' : undefined}
                className={`category-nav-btn ${effectiveSelectedCategory === 'all' ? 'active' : ''}`}
                onClick={() => scrollToListTarget(listRootRef.current, 'all')}
              >
                <span className="category-nav-label">All</span>
                <span className="category-nav-count">
                  ({filteredCategories.reduce((sum, c) => sum + c.items.length, 0)})
                </span>
              </button>

              {finalGroups(filteredCategories).map((group) => {
                const isActive = finalGroupId(effectiveSelectedCategory) === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    data-category={group.id}
                    data-testid={`db-cat-pill-${group.id}`}
                    aria-current={isActive ? 'true' : undefined}
                    className={`category-nav-btn ${isActive ? 'active' : ''}`}
                    onClick={() => scrollToListTarget(document.getElementById(`db-cat-section-${group.firstId}`), group.firstId)}
                  >
                    <span className="category-nav-label">{group.label}</span>
                    <span className="category-nav-count">({group.count})</span>
                  </button>
                );
              })}
            </nav>
          )}

          {filteredCategories.length === 0 ? (
            <div className="zc-empty-state glass-panel">No matching questions found.</div>
          ) : (
            filteredCategories.map((cat) => {
              const shortLabel = finalSetLabel(cat);
              return (
              <div
                key={cat.id}
                id={`db-cat-section-${cat.id}`}
                className="category-section"
                data-category={shortLabel}
                data-category-id={cat.id}
              >
                <div className="category-header-sticky">
                  <h2 className="category-sticky-heading">{shortLabel}</h2>
                </div>

                <div className="category-problems-list">
                  {cat.items.map((item) => {
                    const isInactive = item.status === 'inactive';
                    const isSolved = Boolean(persisted.solvedByQuestion[item.id]);
                    const isFlagged = Boolean(persisted.flaggedByQuestion[item.id]);
                    const shortDesc = (item.summary || item.prompt || item.promptVn || item.promptEn || '').slice(0, 180);
                    return (
                      <div key={item.id} className="zc-problem-row-wrapper">
                        <button
                          type="button"
                          className={`problem-list-item glass-panel zc-db-test-row-btn ${isInactive ? 'is-inactive-item' : ''}`}
                          onClick={() => {
                            if (!isInactive) {
                              setActiveQuestionId(item.id);
                            }
                          }}
                          disabled={isInactive}
                          data-question-id={item.id}
                          data-testid={`db-test-item-${item.id}`}
                        >
                          <div className="problem-list-icon">
                            {isInactive ? (
                              <Lock size={18} color="var(--text-tertiary)" />
                            ) : isSolved ? (
                              <CheckCircle size={20} color="var(--accent-primary)" />
                            ) : (
                              <Circle size={20} color="var(--text-tertiary)" />
                            )}
                          </div>
                          <div className="problem-list-content">
                            <h3 className="problem-list-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <span>{item.title}</span>
                              {item.mode === 'practice' && (
                                <span className="zc-db-test-badge is-bonus" data-testid={`practice-badge-${item.id}`}>
                                  Practice (Run SQL only)
                                </span>
                              )}
                              {item.isBonus && <span className="zc-db-test-badge is-bonus">Bonus</span>}
                              {item.confidence === 'low' && (
                                <span className="zc-db-test-badge is-bonus">Độ tin cậy thấp</span>
                              )}
                              {isInactive && (
                                <span className="zc-db-test-badge is-inactive" data-testid={`inactive-badge-${item.id}`}>
                                  Chưa kích hoạt
                                </span>
                              )}
                              {isFlagged && (
                                <Flag size={14} fill="#fbbf24" color="#fbbf24" title="Flagged for review" />
                              )}
                            </h3>
                            <p className="problem-list-desc">
                              {isInactive && item.inactiveReason ? `${shortDesc} - ${item.inactiveReason}` : shortDesc}
                            </p>
                          </div>
                          {!isInactive && (
                            <div className="problem-list-action">
                              <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                                Solve
                              </span>
                              <ChevronRight size={18} color="var(--text-secondary)" />
                            </div>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })
          )}
        </>
      )}
    </div>
  );
}

export default DatabaseTestsView;
