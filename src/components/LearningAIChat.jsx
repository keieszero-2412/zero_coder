import React, { useState, useRef, useEffect } from 'react';
import { Loader2, X, Send, Check, Copy, BookOpen, Lock, Trash2, Wand2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { preprocessMarkdown } from '../utils/latexHelper';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { db } from '../config/firebase';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { TerminalNodeAiIcon } from './icons/TerminalNodeAiIcon';
import {
  TEST_MODE_MANUAL_APPLY_POLICY,
  TEST_MODE_STAGING_POLICY,
  hasExecutableSql,
  prepareStagedEdit,
} from '../utils/aiCodeStaging';

function getVietnameseSqlBlockReason(prepared) {
  if (!prepared) return 'Không thể áp dụng bản sửa SQL lúc này.';
  if (prepared.isNoOp) return 'Mã SQL đề xuất trùng với nội dung hiện tại trong trình soạn thảo.';
  if (prepared.isPartialSnippet) {
    return 'Đoạn SQL đề xuất chỉ là một phần ngắn so với truy vấn hiện tại nên không áp dụng để tránh mất code.';
  }
  return prepared.blockedReason || 'Không thể áp dụng bản sửa SQL này.';
}

const CodeBlock = ({ inline, className, children, onStageCode, evaluateSqlStage, course = 'programming', ...props }) => {
  const [copied, setCopied] = useState(false);
  const match = /language-([a-zA-Z0-9_-]+)/.exec(className || '');
  const lang = (match?.[1] || '').toLowerCase();
  const rawCode = String(children).replace(/\n$/, '');
  const canApplySql = Boolean(
    onStageCode &&
      course === 'database' &&
      ['sql', 'tsql', 'mssql', 'sqlite', 'postgresql', 'mysql'].includes(lang)
  );
  const stageState = canApplySql && evaluateSqlStage
    ? evaluateSqlStage(rawCode)
    : { canStage: canApplySql, reason: '' };
  
  const handleCopy = () => {
    navigator.clipboard.writeText(rawCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!inline && match) {
    return (
      <div className="code-block-wrapper" style={{ position: 'relative', margin: '1rem 0', borderRadius: '0.5rem', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface-elevated)', padding: '0.4rem 1rem', fontSize: '0.75rem', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-color)' }}>
          <span style={{ textTransform: 'uppercase', fontWeight: 600 }}>{match[1]}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            {canApplySql && (
              <button
                type="button"
                disabled={!stageState.canStage}
                aria-disabled={!stageState.canStage ? 'true' : undefined}
                onClick={stageState.canStage ? () => onStageCode(rawCode) : undefined}
                data-testid="ai-apply-sql-fix-btn"
                style={{
                  background: 'none',
                  border: 'none',
                  color: stageState.canStage ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                  opacity: stageState.canStage ? 1 : 0.55,
                  cursor: stageState.canStage ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  fontWeight: 600,
                }}
                title={stageState.canStage ? 'Áp dụng gợi ý SQL vào trình soạn thảo' : stageState.reason}
                aria-label={stageState.canStage ? 'Áp dụng gợi ý SQL vào trình soạn thảo' : `Apply Fix bị khóa: ${stageState.reason}`}
              >
                <Wand2 size={15} /> Apply Fix
              </button>
            )}
            <button onClick={handleCopy} style={{ background: 'none', border: 'none', color: copied ? 'var(--accent-primary)' : 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', transition: 'color 0.2s' }} title="Copy code">
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </button>
          </div>
        </div>
        <pre style={{ margin: 0, padding: '1rem', backgroundColor: 'var(--bg-base)', overflowX: 'auto' }} {...props}>
          <code className={className} style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>
            {children}
          </code>
        </pre>
      </div>
    );
  }
  return <code className={className} style={{ backgroundColor: 'var(--bg-surface-elevated)', padding: '0.2rem 0.4rem', borderRadius: '0.25rem', fontSize: '0.85rem', fontFamily: 'monospace' }} {...props}>{children}</code>;
};

const completedLearningMessageIds = new Set();
let learningMsgSeq = 0;
function nextLearningMsgId() {
  learningMsgSeq += 1;
  return `lmsg_${Date.now()}_${learningMsgSeq}`;
}

function hydrateLearningMessages(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => {
    const id = item?.id || `lmsg_saved_${idx}_${String(item?.content || '').length}`;
    completedLearningMessageIds.add(id);
    return {
      role: item?.role === 'user' ? 'user' : 'assistant',
      content: String(item?.content || ''),
      id,
      isNew: false,
    };
  });
}

function serializeLearningMessages(list) {
  return JSON.stringify(
    (list || []).map(({ id, role, content }) => ({ id, role, content }))
  );
}

function getLearningStorageKeys(storageKeyPrefix, uid, notebookTitle) {
  return {
    primaryKey: `${storageKeyPrefix}_${uid}_${notebookTitle}`,
    sessionKey: `ai_learning_chat_${uid}_${notebookTitle}`,
  };
}

function readLearningHistory(storageKeyPrefix, uid, notebookTitle) {
  if (!notebookTitle) return [];
  try {
    const { primaryKey, sessionKey } = getLearningStorageKeys(storageKeyPrefix, uid, notebookTitle);
    const saved = localStorage.getItem(primaryKey) || sessionStorage.getItem(sessionKey);
    return saved ? hydrateLearningMessages(JSON.parse(saved)) : [];
  } catch {
    return [];
  }
}

function writeLearningHistory(storageKeyPrefix, uid, notebookTitle, list) {
  if (!notebookTitle || !Array.isArray(list) || list.length === 0) return;
  try {
    const { primaryKey, sessionKey } = getLearningStorageKeys(storageKeyPrefix, uid, notebookTitle);
    const json = serializeLearningMessages(list);
    localStorage.setItem(primaryKey, json);
    sessionStorage.setItem(sessionKey, json);
  } catch (e) {
    console.error('Failed to save learning chat to storage', e);
  }
}

function appendAndPersistLearningMessage(storageKeyPrefix, uid, notebookTitle, nextMsg) {
  if (!notebookTitle || !nextMsg) return;
  const existing = readLearningHistory(storageKeyPrefix, uid, notebookTitle);
  if (nextMsg.id && existing.some((m) => m.id === nextMsg.id)) return;
  writeLearningHistory(storageKeyPrefix, uid, notebookTitle, [...existing, nextMsg]);
}

const MessageBubble = React.memo(({ msg, onAnimationDone, onStageCode, evaluateSqlStage, course }) => {
  const shouldAnimate = Boolean(
    msg.isNew &&
      msg.role === 'assistant' &&
      msg.id &&
      !completedLearningMessageIds.has(msg.id)
  );
  const [displayedContent, setDisplayedContent] = useState(() =>
    shouldAnimate ? '' : msg.content
  );

  useEffect(() => {
    if (!shouldAnimate) {
      setDisplayedContent(msg.content);
      return undefined;
    }

    let i = 0;
    const charsPerTick = Math.max(1, Math.floor(msg.content.length / 80));
    const interval = setInterval(() => {
      i += charsPerTick;
      if (i >= msg.content.length) {
        setDisplayedContent(msg.content);
        clearInterval(interval);
        completedLearningMessageIds.add(msg.id);
        onAnimationDone?.(msg.id);
        return;
      }
      setDisplayedContent(msg.content.slice(0, i));
      const container = document.querySelector('.learning-ai-chat-messages');
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
    }, 15);

    return () => {
      clearInterval(interval);
    };
  }, [msg.content, msg.id, shouldAnimate, onAnimationDone]);

  return (
    <div className={`ai-chat-bubble ${msg.role}`}>
      <ReactMarkdown 
        remarkPlugins={[remarkGfm, remarkMath]} 
        rehypePlugins={[rehypeKatex]}
        components={{ 
          code: (props) => <CodeBlock {...props} onStageCode={onStageCode} evaluateSqlStage={evaluateSqlStage} course={course} />,
          span: ({node, className, children, ...props}) => {
            if (className === 'katex-error') {
              const rawText = String(children);
              if (rawText === 'undefined' || rawText === 'null') return null;
              return <span className="katex-error-override" title={props.title} style={{ color: 'inherit', fontStyle: 'italic' }}>{children}</span>;
            }
            return <span className={className} {...props}>{children}</span>;
          }
        }}
      >
        {preprocessMarkdown(displayedContent)}
      </ReactMarkdown>
    </div>
  );
});

export function LearningAIChat({
  isOpen,
  onClose,
  notebookTitle,
  activeCellCode,
  activeCellOutput,
  activeCellIndex,
  contextLabel = null,
  explainLabel = 'Explain this code',
  debugLabel = 'Debug error',
  explainPrompt = 'Giải thích chi tiết code và logic trong cell hiện tại cho mình hiểu. Nếu không có cell nào đang chọn, hãy tóm tắt nội dung chính của notebook.',
  debugPrompt = 'Mình chạy code bị lỗi. Hãy phân tích output và chỉ ra lỗi ở đâu, hướng dẫn cách sửa.',
  storageKeyPrefix = 'zerocoder_learning_chat',
  course = 'programming',
  mode = 'learn',
  questionPrompt = '',
  getLiveContext = null,
  onProposeFix = null,
  getLiveRawCode = null,
  liveRawCode = undefined,
  getDebugGuardMessage = null,
}) {
  const { currentUser } = useAuth();
  const { showConfirm, showToast } = useNotification();
  const [requestSent, setRequestSent] = useState(false);
  
  const handleRequestBlueCode = async () => {
    try {
      await setDoc(doc(db, 'access_requests', currentUser.uid), {
        uid: currentUser.uid,
        email: currentUser.email,
        username: (currentUser.username || currentUser.email?.split('@')[0] || 'User').slice(0, 80),
        requestedCode: 'Blue',
        requestedAt: serverTimestamp(),
        status: 'pending'
      });
      setRequestSent(true);
    } catch (error) {
      console.error("Failed to request Blue Code:", error);
    }
  };

  const uid = currentUser?.uid || 'anonymous';
  const currentSessionKey = notebookTitle ? `${storageKeyPrefix}_${uid}_${notebookTitle}` : '';
  const [loadingSessions, setLoadingSessions] = useState(() => new Set());
  const isLoading = Boolean(currentSessionKey && loadingSessions.has(currentSessionKey));
  const [chatBySession, setChatBySession] = useState({});
  const messages = React.useMemo(() => {
    if (!currentSessionKey) return [];
    if (Object.prototype.hasOwnProperty.call(chatBySession, currentSessionKey)) {
      return chatBySession[currentSessionKey];
    }
    return readLearningHistory(storageKeyPrefix, uid, notebookTitle);
  }, [chatBySession, currentSessionKey, storageKeyPrefix, uid, notebookTitle]);
  const [inputState, setInputState] = useState(() => ({ sessionKey: currentSessionKey, value: '' }));
  const inputValue = inputState.sessionKey === currentSessionKey ? inputState.value : '';
  const setInputValue = React.useCallback(
    (val) => setInputState({ sessionKey: currentSessionKey, value: val }),
    [currentSessionKey]
  );
  const [errorState, setErrorState] = useState(() => ({ sessionKey: currentSessionKey, text: '' }));
  const error = errorState.sessionKey === currentSessionKey ? errorState.text : '';
  const [currentProvider, setCurrentProvider] = useState('AI');

  const chatContainerRef = useRef(null);
  const activeSessionKeyRef = useRef(currentSessionKey);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeSessionKeyRef.current = currentSessionKey;
  }, [currentSessionKey]);

  const handleAnimationDone = React.useCallback((msgId) => {
    setChatBySession((prev) => {
      let changed = false;
      const next = {};
      for (const [k, list] of Object.entries(prev)) {
        if (Array.isArray(list) && list.some((m) => m.id === msgId && m.isNew)) {
          changed = true;
          next[k] = list.map((m) => (m.id === msgId && m.isNew ? { ...m, isNew: false } : m));
        } else {
          next[k] = list;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const commitSessionMessage = (sessionKey, reqPrefix, reqUid, reqTitle, nextMsg) => {
    if (!sessionKey || !isMountedRef.current) return;
    setChatBySession((prev) => {
      const base = Object.prototype.hasOwnProperty.call(prev, sessionKey)
        ? prev[sessionKey]
        : readLearningHistory(reqPrefix, reqUid, reqTitle).filter((m) => m.id !== nextMsg.id);
      if (nextMsg.id && base.some((m) => m.id === nextMsg.id)) return prev;
      return { ...prev, [sessionKey]: [...base, nextMsg] };
    });
  };

  // Auto-scroll to bottom
  useEffect(() => {
    if (chatContainerRef.current) {
      setTimeout(() => {
        if (chatContainerRef.current) {
          chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
      }, 50);
    }
  }, [messages, isLoading]);

  const resolveLivePayload = () => {
    const live = typeof getLiveContext === 'function' ? getLiveContext() : null;
    return {
      code: live?.activeCellCode !== undefined ? live.activeCellCode : (activeCellCode || ''),
      output: live?.activeCellOutput !== undefined ? live.activeCellOutput : (activeCellOutput || []),
    };
  };

  const liveRawCodeSnapshot =
    liveRawCode !== undefined
      ? liveRawCode
      : (course === 'database' && onProposeFix && typeof getLiveRawCode === 'function'
          ? getLiveRawCode()
          : '');

  const evaluateSqlStage = React.useCallback(
    (codeText) => {
      if (!onProposeFix || course !== 'database') {
        return { canStage: false, reason: 'Không hỗ trợ áp dụng trực tiếp ở chế độ này.' };
      }
      const policy = mode === 'test' ? TEST_MODE_MANUAL_APPLY_POLICY : TEST_MODE_STAGING_POLICY;
      const prepared = prepareStagedEdit({
        originalCode: liveRawCodeSnapshot,
        codeOverride: codeText,
        language: 'sql',
        mode,
        policy,
      });
      return {
        canStage: prepared.canStage,
        reason: prepared.canStage ? '' : getVietnameseSqlBlockReason(prepared),
      };
    },
    [onProposeFix, course, liveRawCodeSnapshot, mode]
  );

  const handleStageSqlBlock = React.useCallback(
    (codeText) => {
      if (!onProposeFix || course !== 'database') return;
      const liveRaw = typeof getLiveRawCode === 'function' ? getLiveRawCode() : '';
      const policy = mode === 'test' ? TEST_MODE_MANUAL_APPLY_POLICY : TEST_MODE_STAGING_POLICY;
      const prepared = prepareStagedEdit({
        originalCode: liveRaw,
        codeOverride: codeText,
        language: 'sql',
        mode,
        policy,
      });
      if (!prepared.canStage) return;
      const propose = () =>
        onProposeFix({
          originalCode: liveRaw,
          stagedCode: prepared.stagedCode,
          diff: prepared.diff,
          isDestructiveRewrite: prepared.isDestructiveRewrite,
        });
      if (mode === 'test') {
        showConfirm(
          'Bạn có muốn đưa gợi ý SQL này vào trình soạn thảo để xem khác biệt (Accept / Reject) không?',
          propose
        );
        return;
      }
      propose();
    },
    [onProposeFix, course, getLiveRawCode, mode, showConfirm]
  );

  const setSessionLoading = (sessionKey, loading) => {
    if (!sessionKey || !isMountedRef.current) return;
    setLoadingSessions((prev) => {
      const next = new Set(prev);
      if (loading) next.add(sessionKey);
      else next.delete(sessionKey);
      return next;
    });
  };

  const handleIntent = async (intentPrompt, { isDebug = false } = {}) => {
    if (isLoading || !currentSessionKey) return;
    const reqPrefix = storageKeyPrefix;
    const reqUid = uid;
    const reqTitle = notebookTitle;
    const reqSessionKey = currentSessionKey;
    const reqCourse = course;
    const reqMode = mode;

    setSessionLoading(reqSessionKey, true);
    setErrorState({ sessionKey: reqSessionKey, text: '' });

    const intentMessage = { id: nextLearningMsgId(), role: 'user', content: intentPrompt };
    const { code, output } = resolveLivePayload();
    const liveRaw = typeof getLiveRawCode === 'function' ? getLiveRawCode() : '';

    const passedGuardText = isDebug && reqCourse === 'database' && typeof getDebugGuardMessage === 'function'
      ? getDebugGuardMessage()
      : null;
    if (isDebug && reqCourse === 'database' && (!hasExecutableSql(liveRaw) || passedGuardText)) {
      const guardMsg = {
        id: nextLearningMsgId(),
        role: 'assistant',
        content: hasExecutableSql(liveRaw) ? passedGuardText : 'Enter your SQL query before using Debug.',
        isNew: true,
      };
      appendAndPersistLearningMessage(reqPrefix, reqUid, reqTitle, guardMsg);
      commitSessionMessage(reqSessionKey, reqPrefix, reqUid, reqTitle, guardMsg);
      setSessionLoading(reqSessionKey, false);
      return;
    }

    try {
      const { askAIForLearning } = await import('../config/aiService');
      const { text, providerName } = await askAIForLearning(
        reqTitle,
        code,
        output,
        activeCellIndex,
        [intentMessage],
        {
          course: reqCourse,
          mode: reqMode,
          contextLabel,
          questionPrompt,
          intent: isDebug ? 'debug' : '',
        }
      );

      const isStillSameSession = isMountedRef.current && activeSessionKeyRef.current === reqSessionKey;
      let finalContent = text;

      if (isDebug && onProposeFix && reqCourse === 'database') {
        const policy = reqMode === 'test' ? TEST_MODE_MANUAL_APPLY_POLICY : TEST_MODE_STAGING_POLICY;
        const prepared = prepareStagedEdit({
          originalCode: liveRaw,
          responseText: text,
          language: 'sql',
          mode: reqMode,
          policy,
        });
        if (prepared.canStage) {
          if (isStillSameSession) {
            onProposeFix({
              originalCode: liveRaw,
              stagedCode: prepared.stagedCode,
              diff: prepared.diff,
              isDestructiveRewrite: prepared.isDestructiveRewrite,
            });
          }
          finalContent = `${text}\n\nMình đã chuẩn bị bản sửa SQL ở khung soạn thảo (+${prepared.diff.stats.added} / -${prepared.diff.stats.removed} dòng). Bạn hãy kiểm tra và bấm **Accept** hoặc **Reject**.`;
        } else if (prepared.blockedReason) {
          finalContent = `${text}\n\n_${prepared.blockedReason}_`;
        }
      }

      const assistantMsg = { id: nextLearningMsgId(), role: 'assistant', content: finalContent, isNew: true };
      appendAndPersistLearningMessage(reqPrefix, reqUid, reqTitle, assistantMsg);
      commitSessionMessage(reqSessionKey, reqPrefix, reqUid, reqTitle, assistantMsg);

      if (isStillSameSession) {
        setCurrentProvider(providerName || 'AI');
      }
    } catch (err) {
      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setErrorState({ sessionKey: reqSessionKey, text: err.message || 'Đã xảy ra lỗi khi kết nối AI.' });
      }
    } finally {
      setSessionLoading(reqSessionKey, false);
    }
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!inputValue.trim() || isLoading || !currentSessionKey) return;

    const reqPrefix = storageKeyPrefix;
    const reqUid = uid;
    const reqTitle = notebookTitle;
    const reqSessionKey = currentSessionKey;
    const reqCourse = course;
    const reqMode = mode;

    const userMessage = { id: nextLearningMsgId(), role: 'user', content: inputValue };
    const updatedMessages = [...messages, userMessage];
    const { code, output } = resolveLivePayload();

    writeLearningHistory(reqPrefix, reqUid, reqTitle, updatedMessages);
    setChatBySession((prev) => ({ ...prev, [reqSessionKey]: updatedMessages }));
    setInputValue('');
    setSessionLoading(reqSessionKey, true);
    setErrorState({ sessionKey: reqSessionKey, text: '' });

    try {
      const { askAIForLearning } = await import('../config/aiService');
      const { text, providerName } = await askAIForLearning(
        reqTitle,
        code,
        output,
        activeCellIndex,
        updatedMessages,
        { course: reqCourse, mode: reqMode, contextLabel, questionPrompt }
      );
      const assistantMsg = { id: nextLearningMsgId(), role: 'assistant', content: text, isNew: true };
      appendAndPersistLearningMessage(reqPrefix, reqUid, reqTitle, assistantMsg);
      commitSessionMessage(reqSessionKey, reqPrefix, reqUid, reqTitle, assistantMsg);

      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setCurrentProvider(providerName || 'AI');
      }
    } catch (err) {
      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setErrorState({ sessionKey: reqSessionKey, text: err.message || 'Đã xảy ra lỗi khi kết nối AI.' });
      }
    } finally {
      setSessionLoading(reqSessionKey, false);
    }
  };

  const handleDeleteHistory = () => {
    if (!messages || messages.length === 0) return;
    showConfirm(
      'Are you sure you want to clear this chat history? All previous messages will be deleted permanently.',
      () => {
        setChatBySession((prev) => ({ ...prev, [currentSessionKey]: [] }));
        if (notebookTitle) {
          localStorage.removeItem(`${storageKeyPrefix}_${uid}_${notebookTitle}`);
          sessionStorage.removeItem(`ai_learning_chat_${uid}_${notebookTitle}`);
          localStorage.removeItem(`zerocoder_learning_chat_${notebookTitle}`);
          sessionStorage.removeItem(`ai_learning_chat_${notebookTitle}`);
        }
        showToast('Chat history cleared successfully.', 'success');
      }
    );
  };

  if (!isOpen) return null;

  return (
    <div className="learning-ai-panel" style={{
      display: 'flex',
      flexDirection: 'column',
      width: '380px',
      minWidth: '320px',
      height: '100%',
      maxHeight: '100%',
      minHeight: 0,
      backgroundColor: 'var(--bg-surface-elevated)',
      borderLeft: '1px solid var(--border-color)',
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div className="section-header" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        borderBottom: '1px solid var(--border-color)',
        height: '40px', padding: '0 1rem', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.3rem 0.85rem',
              backgroundColor: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-color)',
              borderRadius: '99px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.05)'
            }}>
              <TerminalNodeAiIcon size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
              <span style={{
                color: 'var(--text-primary)',
                fontWeight: 600,
                fontSize: '0.9rem',
                letterSpacing: '0.3px',
                fontFamily: 'inherit',
                textTransform: 'none'
              }}>Ask AI</span>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          {messages.length > 0 && (
            <button 
              onClick={handleDeleteHistory}
              style={{
                background: 'transparent',
                border: '1px solid color-mix(in srgb, var(--error) 25%, var(--border-color))',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                padding: '0.24rem 0.55rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
                fontWeight: 500,
                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.color = 'var(--error)';
                e.currentTarget.style.borderColor = 'var(--error)';
                e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--error) 12%, transparent)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.color = 'var(--text-secondary)';
                e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--error) 25%, var(--border-color))';
                e.currentTarget.style.backgroundColor = 'transparent';
              }}
              title="Clear chat history"
            >
              <Trash2 size={13} />
              <span>Clear History</span>
            </button>
          )}
          <button 
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            title="Close AI Assistant"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {currentUser?.colorCode === 'Gray' ? (
        <div style={{ flex: '1', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem', textAlign: 'center' }}>
          <div style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            <Lock size={48} style={{ opacity: 0.5 }} />
          </div>
          <h3 style={{ margin: '0 0 0.5rem 0', color: 'var(--text-primary)' }}>Access Denied</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem', fontSize: '0.95rem' }}>
            You don't have access to this feature.
          </p>
          <button 
            onClick={handleRequestBlueCode}
            disabled={requestSent}
            className={requestSent ? "button-secondary" : "button-primary"}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1.5rem', borderRadius: 'var(--radius-full)' }}
          >
            {requestSent ? (
              <>
                <Check size={18} />
                Request Sent to Admin
              </>
            ) : (
              <>
                Request for Blue Code
              </>
            )}
          </button>
        </div>
      ) : (
        <>
          {/* Chat Area */}
          <div
            ref={chatContainerRef}
            className="learning-ai-chat-messages"
            style={{ flex: '1 1 0%', minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', display: 'flex', flexDirection: 'column', padding: '1rem' }}
          >
            
            {messages.length === 0 && !isLoading && !error && (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
                <div style={{ color: 'var(--accent-primary)', margin: '0 auto 0.75rem', opacity: 0.85, display: 'flex', justifyContent: 'center' }}>
                  <TerminalNodeAiIcon size={32} />
                </div>
                <p style={{ color: 'var(--text-primary)', fontWeight: 500 }}>How can I help you?</p>
                <p style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>Ask a question or use the suggestions below.</p>
              </div>
            )}

            {messages.map((msg, index) => (
              <MessageBubble
                key={`${currentSessionKey}:${msg.id || index}`}
                msg={msg}
                onAnimationDone={handleAnimationDone}
                onStageCode={onProposeFix ? handleStageSqlBlock : null}
                evaluateSqlStage={onProposeFix && course === 'database' ? evaluateSqlStage : null}
                course={course}
              />
            ))}

            {isLoading && (
              <div className="ai-chat-bubble assistant" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Loader2 size={16} className="spinner" style={{ animation: 'spin 2s linear infinite' }} />
                Thinking...
              </div>
            )}

            {error && (
              <div
                data-testid="ai-chat-error"
                style={{ color: 'var(--error)', padding: '0.75rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', borderRadius: '8px', margin: '1rem 0' }}
              >
                {error}
              </div>
            )}
            
          </div>

          {/* Cell Context Indicator */}
          {activeCellCode && (
            <div style={{
              padding: '0.4rem 1rem',
              fontSize: '0.7rem',
              color: 'var(--text-tertiary)',
              borderTop: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-base)',
              display: 'flex', alignItems: 'center', gap: '0.4rem',
              flexShrink: 0,
            }}>
              <BookOpen size={11} />
              {contextLabel || `Đang xem Cell [${activeCellIndex !== null ? activeCellIndex + 1 : '?'}]`}
            </div>
          )}

          {/* Persistent Suggestion Buttons */}
          {!isLoading && (
            <div style={{ display: 'flex', gap: '0.5rem', padding: '0.6rem 1rem', overflowX: 'auto', borderTop: '1px solid var(--border-color)', whiteSpace: 'nowrap', flexShrink: 0 }}>
              <button 
                onClick={() => handleIntent(explainPrompt)}
                style={{ background: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '1.25rem', padding: '0.35rem 0.75rem', color: 'var(--text-secondary)', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                onMouseOver={(e) => { e.target.style.background = 'var(--bg-surface-highlight)'; e.target.style.color = 'var(--text-primary)'; }}
                onMouseOut={(e) => { e.target.style.background = 'var(--bg-base)'; e.target.style.color = 'var(--text-secondary)'; }}
              >
                {explainLabel}
              </button>
              <button 
                onClick={() => handleIntent(debugPrompt, { isDebug: true })}
                style={{ background: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '1.25rem', padding: '0.35rem 0.75rem', color: 'var(--text-secondary)', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                onMouseOver={(e) => { e.target.style.background = 'var(--bg-surface-highlight)'; e.target.style.color = 'var(--text-primary)'; }}
                onMouseOut={(e) => { e.target.style.background = 'var(--bg-base)'; e.target.style.color = 'var(--text-secondary)'; }}
              >
                {debugLabel}
              </button>
            </div>
          )}

          {/* Input Area */}
          <div style={{ padding: '0 1rem 0.85rem 1rem', backgroundColor: 'var(--bg-surface-elevated)', flexShrink: 0 }}>
            <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', backgroundColor: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '1.5rem', padding: '0.25rem 0.25rem 0.25rem 1rem' }}>
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={messages.length === 0 ? "Ask a question..." : "Follow up..."}
                disabled={isLoading}
                style={{
                  flex: '1',
                  padding: '0.5rem 0',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  outline: 'none'
                }}
              />
              <button 
                type="submit" 
                disabled={!inputValue.trim() || isLoading}
                style={{
                  backgroundColor: inputValue.trim() && !isLoading ? 'var(--accent-primary)' : 'transparent',
                  color: inputValue.trim() && !isLoading ? 'white' : 'var(--text-tertiary)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: inputValue.trim() && !isLoading ? 'pointer' : 'default',
                  transition: 'all 0.2s'
                }}
              >
                <Send size={14} style={{ marginLeft: inputValue.trim() && !isLoading ? '2px' : '0' }} />
              </button>
            </form>
            
            {/* Disclaimer */}
            <div style={{ textAlign: 'center', fontSize: '0.65rem', color: 'var(--text-tertiary)', marginTop: '0.5rem' }}>
              Powered by {currentProvider}. AI can make mistakes.
            </div>
          </div>
        </>
      )}
      
      <style dangerouslySetInnerHTML={{__html: `
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}} />
    </div>
  );
}
