import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle, ChevronRight, Circle, Flag, Search, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import examData from '../../data/database/mockTest1.json';
import { createSqlMockTestStorage, emptyMockTestState } from '../../utils/sql/sqlMockTestStore';
import { SqlMockTestWorkspace } from './SqlMockTestWorkspace';
import '../../styles/sql-playground.css';
import '../../styles/database-tests.css';

const EMPTY_PERSISTED = {
  draftsByQuestion: {},
  solvedByQuestion: {},
  flaggedByQuestion: {},
};

export function DatabaseTestsView({ onActiveTestChange } = {}) {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || null;
  const [store] = useState(() => createSqlMockTestStorage());

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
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
      store.save(uid, nextState).catch(() => {});
    }
  };

  const handleChangeDraft = (qId, sqlText) => {
    persistNext({
      ...persisted,
      draftsByQuestion: { ...persisted.draftsByQuestion, [qId]: sqlText },
    });
  };

  const handleMarkSolved = (qId) => {
    persistNext({
      ...persisted,
      solvedByQuestion: { ...persisted.solvedByQuestion, [qId]: true },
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

  const questions = useMemo(() => examData.questions || [], []);
  const solvedCount = useMemo(
    () => questions.filter((q) => persisted.solvedByQuestion[q.id]).length,
    [questions, persisted.solvedByQuestion]
  );

  const filteredQuestions = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return questions.filter((item) => {
      const isSolved = Boolean(persisted.solvedByQuestion[item.id]);
      const isFlagged = Boolean(persisted.flaggedByQuestion[item.id]);
      if (statusFilter === 'solved' && !isSolved) return false;
      if (statusFilter === 'unsolved' && isSolved) return false;
      if (statusFilter === 'flagged' && !isFlagged) return false;
      if (!qLower) return true;
      return (
        item.title.toLowerCase().includes(qLower) ||
        (item.summary || '').toLowerCase().includes(qLower) ||
        (item.promptEn || '').toLowerCase().includes(qLower)
      );
    });
  }, [questions, searchQuery, statusFilter, persisted.solvedByQuestion, persisted.flaggedByQuestion]);

  const activeIndex = useMemo(
    () => questions.findIndex((q) => q.id === effectiveActiveQuestionId),
    [questions, effectiveActiveQuestionId]
  );
  const activeQuestion = activeIndex >= 0 ? questions[activeIndex] : null;

  if (activeQuestion) {
    return (
      <div
        className="zc-ws-section zc-tests-ws-section zc-db-tests-view zc-db-tests-view--active"
        data-testid="database-tests-view"
      >
        <SqlMockTestWorkspace
          exam={examData}
          question={activeQuestion}
          questionIndex={activeIndex}
          totalQuestions={questions.length}
          draftSql={persisted.draftsByQuestion[activeQuestion.id] || ''}
          isSolved={Boolean(persisted.solvedByQuestion[activeQuestion.id])}
          isFlagged={Boolean(persisted.flaggedByQuestion[activeQuestion.id])}
          onChangeDraft={handleChangeDraft}
          onMarkSolved={handleMarkSolved}
          onToggleFlag={handleToggleFlag}
          onBack={() => setActiveQuestionId(null)}
          onNavigateQuestion={(nextIdx) => {
            if (nextIdx >= 0 && nextIdx < questions.length) {
              setActiveQuestionId(questions[nextIdx].id);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="zc-ws-section zc-tests-ws-section zc-db-tests-view" data-testid="database-tests-view">
      <div className="zc-db-test-disclaimer" data-testid="db-test-engine-disclaimer">
        <span>{examData.engineDisclaimer}</span>
        <span className="zc-db-test-badge">
          {solvedCount} / {questions.length} Solved
        </span>
      </div>

      <div className="zc-tests-filter-bar glass-panel">
        <div className="zc-tests-search-row">
          <div className="zc-cs-search-box">
            <Search size={15} className="zc-cs-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Mock Test 1 SQL questions..."
              className="zc-cs-search-input"
              aria-label="Filter Database Mock Test questions"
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

      <div className="category-section" data-category={examData.title}>
        <div className="category-header-sticky">
          <h2 className="category-sticky-heading">{examData.title}</h2>
        </div>

        {filteredQuestions.length === 0 ? (
          <div className="zc-empty-state glass-panel">No matching questions in Mock Test 1.</div>
        ) : (
          <div className="category-problems-list">
            {filteredQuestions.map((item) => {
              const isSolved = Boolean(persisted.solvedByQuestion[item.id]);
              const isFlagged = Boolean(persisted.flaggedByQuestion[item.id]);
              const shortDesc = (item.summary || item.promptVn || item.promptEn || '').slice(0, 180);
              return (
                <div key={item.id} className="zc-problem-row-wrapper">
                  <button
                    type="button"
                    className="problem-list-item glass-panel zc-db-test-row-btn"
                    onClick={() => setActiveQuestionId(item.id)}
                    data-testid={`db-test-item-${item.id}`}
                  >
                    <div className="problem-list-icon">
                      {isSolved ? (
                        <CheckCircle size={20} color="var(--accent-primary)" />
                      ) : (
                        <Circle size={20} color="var(--text-tertiary)" />
                      )}
                    </div>
                    <div className="problem-list-content">
                      <h3 className="problem-list-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span>{item.title}</span>
                        {item.isBonus && <span className="zc-db-test-badge is-bonus">Bonus</span>}
                        {isFlagged && (
                          <Flag size={14} fill="#fbbf24" color="#fbbf24" title="Flagged for review" />
                        )}
                      </h3>
                      <div className="problem-list-desc">{shortDesc}</div>
                    </div>
                    <div className="problem-list-action">
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Solve</span>
                      <ChevronRight size={18} color="var(--text-secondary)" />
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default DatabaseTestsView;
