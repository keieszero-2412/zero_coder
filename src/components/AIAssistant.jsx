import React, { useState, useRef, useEffect } from 'react';
import { Loader2, X, Send, Check, Copy, Wand2, Lock, Trash2 } from 'lucide-react';
import { askAIForHelp } from '../config/aiService';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { preprocessMarkdown } from '../utils/latexHelper';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { db } from '../config/firebase';
import { serverTimestamp, setDoc, doc } from 'firebase/firestore';
import { TerminalNodeAiIcon } from './icons/TerminalNodeAiIcon';
import { prepareStagedEdit } from '../utils/aiCodeStaging';



const CodeBlock = ({ inline, className, children, onProposeFix, ...props }) => {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  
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
            {onProposeFix && match[1] === 'python' && (
              <button 
                onClick={() => onProposeFix(String(children).replace(/\n$/, ''))} 
                style={{ background: 'none', border: 'none', color: 'var(--accent-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 600 }}
                title="Apply fix to editor"
                aria-label="Apply fix to editor"
              >
                <Wand2 size={16} /> Apply Fix
              </button>
            )}
            <button 
              onClick={handleCopy} 
              style={{ background: 'none', border: 'none', color: copied ? 'var(--success)' : 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', transition: 'color 0.2s' }} 
              title="Copy code"
              aria-label="Copy code block"
            >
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

const completedAssistantMessageIds = new Set();
let assistantMsgSeq = 0;
function nextAssistantMsgId() {
  assistantMsgSeq += 1;
  return `amsg_${Date.now()}_${assistantMsgSeq}`;
}

function serializeAssistantMessages(list) {
  return JSON.stringify(
    (list || []).map(({ id, role, content }) => ({ id, role, content }))
  );
}

const MessageBubble = React.memo(({ msg, onProposeFix, onAnimationDone }) => {
  const shouldAnimate = Boolean(
    msg.isNew &&
      msg.role === 'assistant' &&
      msg.id &&
      !completedAssistantMessageIds.has(msg.id)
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
        completedAssistantMessageIds.add(msg.id);
        onAnimationDone?.(msg.id);
        return;
      }
      setDisplayedContent(msg.content.slice(0, i));
      const container = document.querySelector('.ai-chat-messages');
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
          code: (props) => <CodeBlock {...props} onProposeFix={onProposeFix} />,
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

// Helper to sanitize loaded messages and remove any orphaned or mismatched fix proposal messages
const sanitizeHistory = (msgs) => {
  if (!Array.isArray(msgs)) return [];
  const sanitized = [];
  for (let i = 0; i < msgs.length; i++) {
    const msg = msgs[i];
    // If it is the hardcoded fix proposal message
    if (msg.role === 'assistant' && typeof msg.content === 'string' && msg.content.includes('Mình đã đề xuất bản sửa code')) {
      const prevMsg = i > 0 ? msgs[i - 1] : null;
      // Must be immediately preceded by a 'Fix my code' request
      if (!prevMsg || prevMsg.role !== 'user' || prevMsg.content?.includes('Analyze my code') || !prevMsg.content?.toLowerCase().includes('fix')) {
        continue; // Discard orphaned/mismatched fix proposal
      }
    }
    const id = msg?.id || `amsg_saved_${i}_${String(msg?.content || '').length}`;
    completedAssistantMessageIds.add(id);
    sanitized.push({
      id,
      role: msg?.role === 'user' ? 'user' : 'assistant',
      content: String(msg?.content || ''),
      isNew: false,
    });
  }
  return sanitized;
};

function getAssistantStorageKeys(uid, problemId) {
  return {
    primaryKey: `zerocoder_ai_chat_${uid}_${problemId}`,
    sessionKey: `ai_chat_${uid}_${problemId}`,
  };
}

function readAssistantHistory(uid, problemId) {
  if (!problemId) return [];
  try {
    const { primaryKey, sessionKey } = getAssistantStorageKeys(uid, problemId);
    const saved = localStorage.getItem(primaryKey) || sessionStorage.getItem(sessionKey);
    if (!saved) return [];
    return sanitizeHistory(JSON.parse(saved));
  } catch {
    return [];
  }
}

function writeAssistantHistory(uid, problemId, list) {
  if (!problemId || !Array.isArray(list) || list.length === 0) return;
  try {
    const { primaryKey, sessionKey } = getAssistantStorageKeys(uid, problemId);
    const json = serializeAssistantMessages(list);
    localStorage.setItem(primaryKey, json);
    sessionStorage.setItem(sessionKey, json);
  } catch (e) {
    console.error('Failed to save chat to storage', e);
  }
}

function appendAndPersistAssistantMessage(uid, problemId, nextMsg) {
  if (!problemId || !nextMsg) return;
  const existing = readAssistantHistory(uid, problemId);
  if (nextMsg.id && existing.some((m) => m.id === nextMsg.id)) return;
  writeAssistantHistory(uid, problemId, [...existing, nextMsg]);
}

export function AIAssistant({ problem, userCode, getLiveCode, testResults, onClose, onProposeFix }) {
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
  const problemId = problem?.id;
  const uid = currentUser?.uid || 'anonymous';
  const currentSessionKey = problemId ? `${uid}::${problemId}` : '';
  const [loadingSessions, setLoadingSessions] = useState(() => new Set());
  const isLoading = Boolean(currentSessionKey && loadingSessions.has(currentSessionKey));
  const [chatBySession, setChatBySession] = useState({});
  const messages = React.useMemo(() => {
    if (!currentSessionKey) return [];
    if (Object.prototype.hasOwnProperty.call(chatBySession, currentSessionKey)) {
      return chatBySession[currentSessionKey];
    }
    return readAssistantHistory(uid, problemId);
  }, [chatBySession, currentSessionKey, uid, problemId]);
  const [inputState, setInputState] = useState(() => ({ sessionKey: currentSessionKey, value: '' }));
  const inputValue = inputState.sessionKey === currentSessionKey ? inputState.value : '';
  const setInputValue = React.useCallback(
    (val) => setInputState({ sessionKey: currentSessionKey, value: val }),
    [currentSessionKey]
  );
  const [errorState, setErrorState] = useState(() => ({ sessionKey: currentSessionKey, text: '' }));
  const error = errorState.sessionKey === currentSessionKey ? errorState.text : '';
  const [currentProvider, setCurrentProvider] = useState('Gemini');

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

  const resolveLiveCode = React.useCallback(() => {
    const raw = typeof getLiveCode === 'function' ? getLiveCode() : userCode;
    return typeof raw === 'string' ? raw : '';
  }, [getLiveCode, userCode]);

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

  const commitSessionMessage = (sessionKey, reqUid, reqProblemId, nextMsg) => {
    if (!sessionKey || !isMountedRef.current) return;
    setChatBySession((prev) => {
      const base = Object.prototype.hasOwnProperty.call(prev, sessionKey)
        ? prev[sessionKey]
        : readAssistantHistory(reqUid, reqProblemId).filter((m) => m.id !== nextMsg.id);
      if (nextMsg.id && base.some((m) => m.id === nextMsg.id)) return prev;
      return { ...prev, [sessionKey]: [...base, nextMsg] };
    });
  };

  const handleStageCodeBlock = React.useCallback(
    (codeText) => {
      if (!onProposeFix) return;
      const liveCode = resolveLiveCode();
      const prepared = prepareStagedEdit({
        originalCode: liveCode,
        codeOverride: codeText,
        language: 'python',
        mode: 'learn',
      });
      if (!prepared.canStage) {
        if (prepared.blockedReason) {
          showToast(prepared.blockedReason, 'info');
        }
        return;
      }
      onProposeFix({
        originalCode: liveCode,
        stagedCode: prepared.stagedCode,
        diff: prepared.diff,
        isDestructiveRewrite: prepared.isDestructiveRewrite,
      });
    },
    [onProposeFix, resolveLiveCode, showToast]
  );

  // Auto-scroll to bottom of chat safely without locking scroll
  useEffect(() => {
    if (chatContainerRef.current) {
      setTimeout(() => {
        if (chatContainerRef.current) {
          chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
      }, 50);
    }
  }, [messages, isLoading]);

  const setSessionLoading = (sessionKey, loading) => {
    if (!sessionKey || !isMountedRef.current) return;
    setLoadingSessions((prev) => {
      const next = new Set(prev);
      if (loading) next.add(sessionKey);
      else next.delete(sessionKey);
      return next;
    });
  };

  const handleIntent = async (intentPrompt, uiLabel = null) => {
    if (isLoading || !currentSessionKey) return;
    const reqUid = uid;
    const reqProblemId = problemId;
    const reqSessionKey = currentSessionKey;

    setSessionLoading(reqSessionKey, true);
    setErrorState({ sessionKey: reqSessionKey, text: '' });

    const liveCode = resolveLiveCode();
    const displayLabel = uiLabel || (intentPrompt.length > 50 ? 'Analyze my code' : intentPrompt);
    const intentMessage = { id: nextAssistantMsgId(), role: 'user', content: intentPrompt };
    const uiUserMsg = { id: nextAssistantMsgId(), role: 'user', content: displayLabel };
    const prevMessages = messages;
    const nextWithUser = [...prevMessages, uiUserMsg];

    writeAssistantHistory(reqUid, reqProblemId, nextWithUser);
    setChatBySession((prev) => ({ ...prev, [reqSessionKey]: nextWithUser }));

    try {
      const { text, providerName } = await askAIForHelp(problem, liveCode, testResults, [...prevMessages, intentMessage], false);
      const assistantMsg = { id: nextAssistantMsgId(), role: 'assistant', content: text, isNew: true };
      appendAndPersistAssistantMessage(reqUid, reqProblemId, assistantMsg);
      commitSessionMessage(reqSessionKey, reqUid, reqProblemId, assistantMsg);

      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setCurrentProvider(providerName || 'AI');
      }
    } catch (err) {
      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setErrorState({ sessionKey: reqSessionKey, text: err.message || 'An error occurred while communicating with the AI.' });
      }
    } finally {
      setSessionLoading(reqSessionKey, false);
    }
  };

  const handleFixIntent = async () => {
    if (isLoading || !currentSessionKey) return;
    const reqUid = uid;
    const reqProblemId = problemId;
    const reqSessionKey = currentSessionKey;

    setSessionLoading(reqSessionKey, true);
    setErrorState({ sessionKey: reqSessionKey, text: '' });

    const liveCode = resolveLiveCode();
    const fixUserMsg = { id: nextAssistantMsgId(), role: 'user', content: 'Fix my code' };
    const nextWithUser = [...messages, fixUserMsg];
    writeAssistantHistory(reqUid, reqProblemId, nextWithUser);
    setChatBySession((prev) => ({ ...prev, [reqSessionKey]: nextWithUser }));

    if (!liveCode.trim()) {
      const emptyPrompt = {
        id: nextAssistantMsgId(),
        role: 'user',
        content: 'Trình soạn thảo hiện đang trống, chưa có code. Hãy hướng dẫn ngắn gọn cách tiếp cận và cấu trúc hàm cần viết (không tự động ghi đè editor).',
      };
      try {
        const { text, providerName } = await askAIForHelp(problem, '', testResults, [emptyPrompt], false);
        const assistantMsg = { id: nextAssistantMsgId(), role: 'assistant', content: text, isNew: true };
        appendAndPersistAssistantMessage(reqUid, reqProblemId, assistantMsg);
        commitSessionMessage(reqSessionKey, reqUid, reqProblemId, assistantMsg);

        if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
          setCurrentProvider(providerName || 'AI');
        }
      } catch (err) {
        if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
          setErrorState({ sessionKey: reqSessionKey, text: err.message || 'An error occurred while communicating with the AI.' });
        }
      } finally {
        setSessionLoading(reqSessionKey, false);
      }
      return;
    }

    // Inline Agent-style minimal-fix debug: analyze live code and stage inline Accept/Reject diff
    const intentMessage = {
      id: nextAssistantMsgId(),
      role: 'user',
      content: `Dưới đây là mã nguồn HIỆN TẠI của tôi trong editor:\n\`\`\`python\n${liveCode}\n\`\`\`\nHãy phân tích ngắn gọn lỗi trên chính đoạn code này, giữ nguyên các dòng đúng và trả về TOÀN BỘ file Python đã được sửa tối thiểu trong một block \`\`\`python duy nhất. Nếu mã đã chính xác và không có lỗi, hãy trả về "No error to fix".`
    };

    try {
      const { text: response, providerName } = await askAIForHelp(problem, liveCode, testResults, [intentMessage], true);
      const isStillSameSession = isMountedRef.current && activeSessionKeyRef.current === reqSessionKey;

      if (response.toLowerCase().includes('no error to fix')) {
        const assistantMsg = { id: nextAssistantMsgId(), role: 'assistant', content: 'Mã nguồn của bạn đã chính xác hoặc không có lỗi cần sửa.', isNew: true };
        appendAndPersistAssistantMessage(reqUid, reqProblemId, assistantMsg);
        commitSessionMessage(reqSessionKey, reqUid, reqProblemId, assistantMsg);
        if (isStillSameSession) {
          setCurrentProvider(providerName || 'AI');
        }
        return;
      }

      const prepared = prepareStagedEdit({
        originalCode: liveCode,
        responseText: response,
        language: 'python',
        mode: 'learn',
      });

      const finalContent = prepared.canStage && onProposeFix
        ? `${response}\n\nMình đã chuẩn bị bản sửa ở trình soạn thảo bên trái (+${prepared.diff.stats.added} / -${prepared.diff.stats.removed} dòng). Bạn hãy kiểm tra và bấm **Accept** hoặc **Reject**.`
        : `${response}${prepared.blockedReason ? `\n\n_${prepared.blockedReason}_` : ''}`;

      const assistantMsg = { id: nextAssistantMsgId(), role: 'assistant', content: finalContent, isNew: true };
      appendAndPersistAssistantMessage(reqUid, reqProblemId, assistantMsg);
      commitSessionMessage(reqSessionKey, reqUid, reqProblemId, assistantMsg);

      if (isStillSameSession) {
        setCurrentProvider(providerName || 'AI');
        if (prepared.canStage && onProposeFix) {
          onProposeFix({
            originalCode: liveCode,
            stagedCode: prepared.stagedCode,
            diff: prepared.diff,
            isDestructiveRewrite: prepared.isDestructiveRewrite,
          });
        }
      }
    } catch (err) {
      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setErrorState({ sessionKey: reqSessionKey, text: err.message || 'An error occurred while communicating with the AI.' });
      }
    } finally {
      setSessionLoading(reqSessionKey, false);
    }
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!inputValue.trim() || isLoading || !currentSessionKey) return;

    const reqUid = uid;
    const reqProblemId = problemId;
    const reqSessionKey = currentSessionKey;

    const liveCode = resolveLiveCode();
    const userMessage = { id: nextAssistantMsgId(), role: 'user', content: inputValue };
    const updatedMessages = [...messages, userMessage];

    writeAssistantHistory(reqUid, reqProblemId, updatedMessages);
    setChatBySession((prev) => ({ ...prev, [reqSessionKey]: updatedMessages }));
    setInputValue('');
    setSessionLoading(reqSessionKey, true);
    setErrorState({ sessionKey: reqSessionKey, text: '' });

    try {
      // Send the entire chat history with the exact live editor buffer
      const { text, providerName } = await askAIForHelp(problem, liveCode, testResults, updatedMessages);
      const assistantMsg = { id: nextAssistantMsgId(), role: 'assistant', content: text, isNew: true };
      appendAndPersistAssistantMessage(reqUid, reqProblemId, assistantMsg);
      commitSessionMessage(reqSessionKey, reqUid, reqProblemId, assistantMsg);

      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setCurrentProvider(providerName || 'AI');
      }
    } catch (err) {
      if (isMountedRef.current && activeSessionKeyRef.current === reqSessionKey) {
        setErrorState({ sessionKey: reqSessionKey, text: err.message || 'An error occurred while communicating with the AI.' });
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
        if (problemId) {
          localStorage.removeItem(`zerocoder_ai_chat_${uid}_${problemId}`);
          sessionStorage.removeItem(`ai_chat_${uid}_${problemId}`);
          localStorage.removeItem(`zerocoder_ai_chat_${problemId}`);
          sessionStorage.removeItem(`ai_chat_${problemId}`);
        }
        showToast('Chat history cleared successfully.', 'success');
      }
    );
  };

  // Standard Markdown rendering with CSS taking care of styling
  return (
    <div style={{ backgroundColor: 'var(--bg-surface-elevated)', display: 'flex', flexDirection: 'column', height: '100%', maxHeight: '100%', minHeight: 0, overflow: 'hidden' }}>
      {/* Header */}
      <div className="section-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', height: '40px', padding: '0 1rem', flexShrink: 0 }}>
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
          {onClose && (
            <button 
              onClick={onClose}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              title="Close AI Assistant"
              aria-label="Close AI Assistant"
            >
              <X size={16} />
            </button>
          )}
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
          <div ref={chatContainerRef} className="ai-chat-messages" style={{ flex: '1 1 0%', minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', display: 'flex', flexDirection: 'column', padding: '1rem' }}>
            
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
                onProposeFix={onProposeFix ? handleStageCodeBlock : null}
                onAnimationDone={handleAnimationDone}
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

          {/* Persistent Suggestions */}
          {!isLoading && (
            <div style={{ display: 'flex', gap: '0.5rem', padding: '0.6rem 1rem', overflowX: 'auto', borderTop: '1px solid var(--border-color)', whiteSpace: 'nowrap', flexShrink: 0 }}>
              {problem?.type === 'multiple_choice' ? (
                <button 
                  onClick={() => handleIntent('Hãy kiểm tra và chấm điểm các đáp án trắc nghiệm mà tôi đã chọn, đồng thời giải thích ngắn gọn lý do cho các câu sai.', 'Grade & Explain')}
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '1.25rem', padding: '0.35rem 0.75rem', color: 'var(--text-secondary)', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                  onMouseOver={(e) => { e.target.style.background = 'var(--bg-surface-highlight)'; e.target.style.color = 'var(--text-primary)'; }}
                  onMouseOut={(e) => { e.target.style.background = 'var(--bg-base)'; e.target.style.color = 'var(--text-secondary)'; }}
                >
                  Grade & Explain
                </button>
              ) : (
                <>
                  <button 
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const liveCode = resolveLiveCode();
                      const codeSnippet = liveCode && liveCode.trim() 
                        ? liveCode 
                        : '# (Editor hiện đang trống, chưa có mã)';
                      const prompt = `Dưới đây là mã nguồn HIỆN TẠI MỚI NHẤT của tôi trong editor:
\`\`\`python
${codeSnippet}
\`\`\`

Hãy phân tích kỹ mã nguồn hiện tại này của tôi và chỉ ra những chỗ tôi có thể đang làm sai, thiếu sót hoặc chưa tối ưu logic.
LƯU Ý QUAN TRỌNG CHO BẠN (AI):
- Bạn PHẢI phân tích dựa trên chính xác mã nguồn HIỆN TẠI ở trên, tuyệt đối không phân tích theo mã khởi tạo ban đầu (initial code/template) và không lặp lại nhận xét cũ nếu tôi đã sửa mã.
- KHÔNG cung cấp lời giải trực tiếp hay toàn bộ code giải. Hãy giải thích nguyên nhân và hướng dẫn từng bước để tôi tự sửa.
- Tuyệt đối KHÔNG đề xuất code sang editor hay bảo người dùng xem diff/bấm Accept hay Reject vì bạn đang ở chế độ phân tích (Analyze), không phải chế độ sửa code (Fix).`;
                      handleIntent(prompt, 'Analyze my code');
                    }}
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '1.25rem', padding: '0.35rem 0.75rem', color: 'var(--text-secondary)', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                    onMouseOver={(e) => { e.target.style.background = 'var(--bg-surface-highlight)'; e.target.style.color = 'var(--text-primary)'; }}
                    onMouseOut={(e) => { e.target.style.background = 'var(--bg-base)'; e.target.style.color = 'var(--text-secondary)'; }}
                  >
                    Analyze my code
                  </button>
                  {(!testResults.length || !testResults.every(tr => tr.passed)) && (
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFixIntent();
                      }}
                      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '1.25rem', padding: '0.35rem 0.75rem', color: 'var(--text-secondary)', fontSize: '0.75rem', cursor: 'pointer', transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                      onMouseOver={(e) => { e.target.style.background = 'var(--bg-surface-highlight)'; e.target.style.color = 'var(--text-primary)'; }}
                      onMouseOut={(e) => { e.target.style.background = 'var(--bg-base)'; e.target.style.color = 'var(--text-secondary)'; }}
                    >
                      Fix my code
                    </button>
                  )}
                </>
              )}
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
                aria-label="Send message to AI"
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
