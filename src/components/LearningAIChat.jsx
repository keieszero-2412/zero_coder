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
import { prepareStagedEdit } from '../utils/aiCodeStaging';

const CodeBlock = ({ inline, className, children, onStageCode, course = 'programming', ...props }) => {
  const [copied, setCopied] = useState(false);
  const match = /language-([a-zA-Z0-9_-]+)/.exec(className || '');
  const lang = (match?.[1] || '').toLowerCase();
  const canApplySql = Boolean(
    onStageCode &&
      course === 'database' &&
      ['sql', 'tsql', 'mssql', 'sqlite', 'postgresql', 'mysql'].includes(lang)
  );
  
  const handleCopy = () => {
    navigator.clipboard.writeText(String(children).replace(/\n$/, ''));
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
                onClick={() => onStageCode(String(children).replace(/\n$/, ''))}
                style={{ background: 'none', border: 'none', color: 'var(--accent-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 600 }}
                title="Apply fix to SQL editor"
                aria-label="Apply fix to SQL editor"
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

const MessageBubble = React.memo(({ msg, onAnimationDone, onStageCode, course }) => {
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
          code: (props) => <CodeBlock {...props} onStageCode={onStageCode} course={course} />,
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
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState(() => {
    try {
      if (!notebookTitle) return [];
      const saved = localStorage.getItem(`${storageKeyPrefix}_${uid}_${notebookTitle}`) || sessionStorage.getItem(`ai_learning_chat_${uid}_${notebookTitle}`);
      return saved ? hydrateLearningMessages(JSON.parse(saved)) : [];
    } catch (e) {
      return [];
    }
  });
  const [inputValue, setInputValue] = useState('');
  const [error, setError] = useState('');
  const [currentProvider, setCurrentProvider] = useState('AI');
  
  const chatContainerRef = useRef(null);

  const handleAnimationDone = React.useCallback((msgId) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId && m.isNew ? { ...m, isNew: false } : m))
    );
  }, []);

  // Persist chat to localStorage & sessionStorage (never persisting isNew: true)
  useEffect(() => {
    if (notebookTitle && messages.length > 0) {
      try {
        const json = serializeLearningMessages(messages);
        localStorage.setItem(`${storageKeyPrefix}_${uid}_${notebookTitle}`, json);
        sessionStorage.setItem(`ai_learning_chat_${uid}_${notebookTitle}`, json);
      } catch (e) {
        console.error('Failed to save learning chat to storage', e);
      }
    }
  }, [messages, notebookTitle, uid, storageKeyPrefix]);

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

  // Reset/sync conversation when notebook changes
  useEffect(() => {
    if (!notebookTitle) {
      setMessages([]);
      return;
    }
    try {
      const saved = localStorage.getItem(`${storageKeyPrefix}_${uid}_${notebookTitle}`) || sessionStorage.getItem(`ai_learning_chat_${uid}_${notebookTitle}`);
      setMessages(saved ? hydrateLearningMessages(JSON.parse(saved)) : []);
    } catch (e) {
      setMessages([]);
    }
    setError('');
  }, [notebookTitle, uid, storageKeyPrefix]);

  const resolveLivePayload = () => {
    const live = typeof getLiveContext === 'function' ? getLiveContext() : null;
    return {
      code: live?.activeCellCode !== undefined ? live.activeCellCode : (activeCellCode || ''),
      output: live?.activeCellOutput !== undefined ? live.activeCellOutput : (activeCellOutput || []),
    };
  };

  const handleStageSqlBlock = React.useCallback(
    (codeText) => {
      if (!onProposeFix || course !== 'database') return;
      const liveRaw = typeof getLiveRawCode === 'function' ? getLiveRawCode() : '';
      const prepared = prepareStagedEdit({
        originalCode: liveRaw,
        codeOverride: codeText,
        language: 'sql',
        mode,
      });
      if (!prepared.canStage) {
        if (prepared.blockedReason) showToast(prepared.blockedReason, 'info');
        return;
      }
      onProposeFix({
        originalCode: liveRaw,
        stagedCode: prepared.stagedCode,
        diff: prepared.diff,
        isDestructiveRewrite: prepared.isDestructiveRewrite,
      });
    },
    [onProposeFix, course, getLiveRawCode, mode, showToast]
  );

  const handleIntent = async (intentPrompt, { isDebug = false } = {}) => {
    if (isLoading) return;
    setIsLoading(true);
    setError('');
    
    const intentMessage = { id: nextLearningMsgId(), role: 'user', content: intentPrompt };
    const { code, output } = resolveLivePayload();
    const liveRaw = typeof getLiveRawCode === 'function' ? getLiveRawCode() : '';
    
    try {
      const { askAIForLearning } = await import('../config/aiService');
      const { text, providerName } = await askAIForLearning(
        notebookTitle,
        code,
        output,
        activeCellIndex,
        [intentMessage],
        { course, mode, contextLabel, questionPrompt }
      );
      setCurrentProvider(providerName || 'AI');
      setIsLoading(false);

      if (isDebug && onProposeFix && course === 'database') {
        const prepared = prepareStagedEdit({
          originalCode: liveRaw,
          responseText: text,
          language: 'sql',
          mode,
        });
        if (prepared.canStage) {
          onProposeFix({
            originalCode: liveRaw,
            stagedCode: prepared.stagedCode,
            diff: prepared.diff,
            isDestructiveRewrite: prepared.isDestructiveRewrite,
          });
          setMessages(prev => [
            ...prev,
            {
              id: nextLearningMsgId(),
              role: 'assistant',
              content: `${text}\n\nMình đã chuẩn bị bản sửa SQL ở khung soạn thảo (+${prepared.diff.stats.added} / -${prepared.diff.stats.removed} dòng). Bạn hãy kiểm tra và bấm **Accept** hoặc **Reject**.`,
              isNew: true,
            },
          ]);
          return;
        }
        if (prepared.blockedReason) {
          setMessages(prev => [
            ...prev,
            {
              id: nextLearningMsgId(),
              role: 'assistant',
              content: `${text}\n\n_${prepared.blockedReason}_`,
              isNew: true,
            },
          ]);
          return;
        }
      }

      setMessages(prev => [...prev, { id: nextLearningMsgId(), role: 'assistant', content: text, isNew: true }]);
    } catch (err) {
      setError(err.message || 'Đã xảy ra lỗi khi kết nối AI.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!inputValue.trim() || isLoading) return;

    const userMessage = { id: nextLearningMsgId(), role: 'user', content: inputValue };
    const updatedMessages = [...messages, userMessage];
    const { code, output } = resolveLivePayload();
    
    setMessages(updatedMessages);
    setInputValue('');
    setIsLoading(true);
    setError('');

    try {
      const { askAIForLearning } = await import('../config/aiService');
      const { text, providerName } = await askAIForLearning(
        notebookTitle,
        code,
        output,
        activeCellIndex,
        updatedMessages,
        { course, mode, contextLabel, questionPrompt }
      );
      setCurrentProvider(providerName || 'AI');
      setIsLoading(false);
      setMessages(prev => [...prev, { id: nextLearningMsgId(), role: 'assistant', content: text, isNew: true }]);
    } catch (err) {
      setError(err.message || 'Đã xảy ra lỗi khi kết nối AI.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteHistory = () => {
    if (!messages || messages.length === 0) return;
    showConfirm(
      'Are you sure you want to clear this chat history? All previous messages will be deleted permanently.',
      () => {
        setMessages([]);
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
                key={msg.id || index}
                msg={msg}
                onAnimationDone={handleAnimationDone}
                onStageCode={onProposeFix ? handleStageSqlBlock : null}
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
