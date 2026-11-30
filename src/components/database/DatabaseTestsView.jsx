import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle, ChevronRight, Circle, Flag, Lock, Search, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import examData from '../../data/database/mockTest1.json';
import quiz5Data from '../../data/database/quiz5.json';
import finalExercisesData from '../../data/database/finalExercises.json';
import midtermQuizzesData from '../../data/database/midtermQuizzes.json';
import { createSqlMockTestStorage, emptyMockTestState } from '../../utils/sql/sqlMockTestStore';
import { getShortDatabaseSetLabel } from '../../utils/sql/databaseTestLabels';
import { SqlMockTestWorkspace } from './SqlMockTestWorkspace';
import { MidtermQuizWorkspace } from './MidtermQuizWorkspace';
import '../../styles/sql-playground.css';
import '../../styles/database-tests.css';

const EMPTY_PERSISTED = {
  draftsByQuestion: {},
  solvedByQuestion: {},
  flaggedByQuestion: {},
};

export function DatabaseTestsView({ term = 'final', onActiveTestChange } = {}) {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || null;
  const [store] = useState(() => createSqlMockTestStorage());

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');
  const [activeQuestionId, setActiveQuestionId] = useState(null);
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

  // Load per-UID state; clear in-memory store cache on sign-out
  useEffect(() => {
    let cancelled = false;
    if (!uid) {
      store.clearMemory();
      return undefined;
    }
    store
      .load(uid)
      .then((rec) => {
        if (!cancelled && rec) {
          setLoadedForUid(uid);
          setPersistedState({
            draftsByQuestion: rec.draftsByQuestion || {},
            solvedByQuestion: rec.solvedByQuestion || {},
            flaggedByQuestion: rec.flaggedByQuestion || {},
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          const empty = emptyMockTestState(uid);
          setLoadedForUid(uid);
          setPersistedState({
            draftsByQuestion: empty.draftsByQuestion,
            solvedByQuestion: empty.solvedByQuestion,
            flaggedByQuestion: empty.flaggedByQuestion,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [uid, store]);

  const persistNext = (nextState) => {
    setLoadedForUid(uid);
    setPersistedState(nextState);
    if (uid) {
      store.save(uid, nextState).catch(() => { });
    }
  };

  const handleChangeDraft = (qId, value) => {
    persistNext({
      ...persisted,
      draftsByQuestion: { ...persisted.draftsByQuestion, [qId]: value },
    });
  };

  const handleMarkSolved = (qId) => {
    const targetQ = allQuestions.find((q) => q.id === qId);
    if (targetQ?.mode === 'practice') return;
    persistNext({
      ...persisted,
      solvedByQuestion: { ...persisted.solvedByQuestion, [qId]: true },
    });
  };

  const handleApplySolvedBatch = ({ markSolvedIds = [], unmarkSolvedIds = [] } = {}) => {
    const nextSolved = { ...persisted.solvedByQuestion };
    for (const id of markSolvedIds) {
      const targetQ = allQuestions.find((q) => q.id === id);
      if (targetQ?.mode !== 'practice') {
        nextSolved[id] = true;
      }
    }
    for (const id of unmarkSolvedIds) {
      delete nextSolved[id];
    }
    persistNext({
      ...persisted,
      solvedByQuestion: nextSolved,
    });
  };

  const handleResetQuizSubmissions = (questionIds = []) => {
    const nextDrafts = { ...persisted.draftsByQuestion };
    for (const id of questionIds) {
      delete nextDrafts[id];
    }
    persistNext({
      ...persisted,
      draftsByQuestion: nextDrafts,
    });
  };

  const handleToggleFlag = (qId) => {
    const nextFlags = { ...persisted.flaggedByQuestion };
    if (nextFlags[qId]) delete nextFlags[qId];
    else nextFlags[qId] = true;
    persistNext({
      ...persisted,
      flaggedByQuestion: nextFlags,
    });
  };

  const categories = useMemo(() => {
    if (term === 'mid') {
      return (midtermQuizzesData.quizzes || []).map((qz) => ({
        id: qz.id,
        title: qz.title,
        kind: 'midterm',
        questions: qz.questions || [],
      }));
    }
    return [
      {
        id: examData.id,
        title: examData.title,
        kind: 'sql',
        exam: examData,
        questions: examData.questions || [],
      },
      {
        id: quiz5Data.id,
        title: quiz5Data.title,
        kind: 'sql',
        exam: quiz5Data,
        questions: quiz5Data.questions || [],
      },
      ...(finalExercisesData.sets || []).map((exSet) => ({
        id: exSet.id,
        title: exSet.title,
        kind: 'sql',
        exam: exSet,
        questions: exSet.questions || [],
      })),
    ];
  }, [term]);

  const allQuestions = categories.flatMap((cat) =>
    cat.questions.map((q) => ({ ...q, _categoryId: cat.id, _categoryTitle: cat.title, _categoryKind: cat.kind, _exam: cat.exam }))
  );

  const activeQuestionsOnly = allQuestions.filter((q) => q.status !== 'inactive' && q.mode !== 'practice');

  const solvedCount = activeQuestionsOnly.filter((q) => persisted.solvedByQuestion[q.id]).length;

  const flaggedCount = allQuestions.filter((q) => persisted.flaggedByQuestion[q.id]).length;

  const filteredCategories = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return categories
      .map((cat) => {
        const items = cat.questions.filter((item) => {
          const isSolved = Boolean(persisted.solvedByQuestion[item.id]);
          const isFlagged = Boolean(persisted.flaggedByQuestion[item.id]);
          if (statusFilter === 'solved' && !isSolved) return false;
          if (statusFilter === 'unsolved' && (isSolved || item.status === 'inactive' || item.mode === 'practice')) return false;
          if (statusFilter === 'flagged' && !isFlagged) return false;
          if (!qLower) return true;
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
  }, [categories, searchQuery, statusFilter, persisted.solvedByQuestion, persisted.flaggedByQuestion]);

  const effectiveSelectedCategory =
    selectedCategoryId !== 'all' && filteredCategories.some((c) => c.id === selectedCategoryId)
      ? selectedCategoryId
      : 'all';

  const visibleCategories = useMemo(
    () =>
      effectiveSelectedCategory === 'all'
        ? filteredCategories
        : filteredCategories.filter((c) => c.id === effectiveSelectedCategory),
    [filteredCategories, effectiveSelectedCategory]
  );

  const activeIndex = useMemo(
    () => allQuestions.findIndex((q) => q.id === effectiveActiveQuestionId),
    [allQuestions, effectiveActiveQuestionId]
  );
  const activeQuestion = activeIndex >= 0 ? allQuestions[activeIndex] : null;

  if (activeQuestion) {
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
          <MidtermQuizWorkspace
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
        <SqlMockTestWorkspace
          exam={activeQuestion._exam || examData}
          question={activeQuestion}
          questionIndex={localIdx >= 0 ? localIdx : 0}
          totalQuestions={sqlSiblingQuestions.length || 1}
          draftSql={persisted.draftsByQuestion[activeQuestion.id] || ''}
          isSolved={Boolean(persisted.solvedByQuestion[activeQuestion.id])}
          isFlagged={Boolean(persisted.flaggedByQuestion[activeQuestion.id])}
          onChangeDraft={handleChangeDraft}
          onMarkSolved={handleMarkSolved}
          onToggleFlag={handleToggleFlag}
          onBack={() => setActiveQuestionId(null)}
          onNavigateQuestion={(nextIdx) => {
            if (nextIdx >= 0 && nextIdx < sqlSiblingQuestions.length) {
              setActiveQuestionId(sqlSiblingQuestions[nextIdx].id);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="zc-ws-section zc-tests-ws-section zc-db-tests-view"
      data-testid={term === 'mid' ? 'workspace-database-mid-tests' : 'database-tests-view'}
    >
      <div
        className="zc-db-test-disclaimer"
        data-testid={term === 'mid' ? 'database-tests-view' : 'db-test-engine-disclaimer'}
      >
        <span>
          {term === 'mid'
            ? 'Database Mid-term Quizzes (Quiz 1, 2, 3 & 7) — Hỗ trợ chọn đáp án, kéo thả / ghép nối, sắp xếp (kéo thả hoặc nút ↑/↓) và điền từ.'
            : examData.engineDisclaimer}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span className="zc-db-test-badge">
            {solvedCount} / {activeQuestionsOnly.length} Solved
          </span>
          {flaggedCount > 0 && (
            <span className="zc-db-test-badge is-bonus">
              {flaggedCount} Flagged
            </span>
          )}
        </div>
      </div>

      <div className="zc-tests-filter-bar glass-panel">
        <div className="zc-tests-search-row">
          <div className="zc-cs-search-box">
            <Search size={15} className="zc-cs-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={term === 'mid' ? 'Search Mid-term quizzes...' : 'Search Mock Test 1, Quiz 5 & Exercises...'}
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
          </div>
        </div>
      </div>

      {filteredCategories.length > 0 && (
        <nav
          className="category-nav-container zc-tests-sticky-nav"
          aria-label={term === 'mid' ? 'Mid-term Quiz Sets' : 'Final-term Test Sets'}
          data-testid="db-tests-category-nav"
        >
          <button
            type="button"
            data-category="all"
            data-testid="db-cat-pill-all"
            aria-current={effectiveSelectedCategory === 'all' ? 'true' : undefined}
            className={`category-nav-btn ${effectiveSelectedCategory === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedCategoryId('all')}
          >
            <span className="category-nav-label">All</span>
            <span className="category-nav-count">
              ({filteredCategories.reduce((sum, c) => sum + c.items.length, 0)})
            </span>
          </button>

          {filteredCategories.map((cat) => {
            const shortLabel = getShortDatabaseSetLabel(cat.id, cat.title);
            const isActive = effectiveSelectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-category={cat.id}
                data-testid={`db-cat-pill-${cat.id}`}
                aria-current={isActive ? 'true' : undefined}
                className={`category-nav-btn ${isActive ? 'active' : ''}`}
                onClick={() => setSelectedCategoryId(cat.id)}
              >
                <span className="category-nav-label">{shortLabel}</span>
                <span className="category-nav-count">({cat.items.length})</span>
              </button>
            );
          })}
        </nav>
      )}

      {visibleCategories.length === 0 ? (
        <div className="zc-empty-state glass-panel">No matching questions found.</div>
      ) : (
        visibleCategories.map((cat) => {
          const shortLabel = getShortDatabaseSetLabel(cat.id, cat.title);
          return (
          <div key={cat.id} className="category-section" data-category={shortLabel}>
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
                        if (!isInactive || term === 'mid') {
                          setActiveQuestionId(item.id);
                        }
                      }}
                      disabled={isInactive && term !== 'mid'}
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
                          {isInactive && item.inactiveReason ? `${shortDesc} — ${item.inactiveReason}` : shortDesc}
                        </p>
                      </div>
                      {!isInactive && <ChevronRight size={18} color="var(--text-tertiary)" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          );
        })
      )}
    </div>
  );
}

export default DatabaseTestsView;
