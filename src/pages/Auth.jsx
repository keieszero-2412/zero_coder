import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { envConfig } from '../config/firebase';
import { Mail, KeyRound, User, ArrowRight, ShieldAlert, LogIn, UserPlus, ArrowLeft, Send, CheckCircle2, XCircle } from 'lucide-react';
import '../index.css';

export function Auth() {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [emailStatus, setEmailStatus] = useState(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [requestSent, setRequestSent] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showForgotPwd, setShowForgotPwd] = useState(false);
  const [resetStatus, setResetStatus] = useState(null); // 'email', 'admin', or null

  const [isLoading, setIsLoading] = useState(false);
  const [requestedCode, setRequestedCode] = useState('Gray');

  const { checkEmailStatus, login, register, resetPassword, currentUser, loading } = useAuth();
  const { showToast } = useNotification();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from?.pathname || "/";

  const [prefetchedStatus, setPrefetchedStatus] = useState(null);
  const prefetchTimeoutRef = React.useRef(null);
  const prefetchSeqRef = React.useRef(0);
  const lookupSeqRef = React.useRef(0);
  const turnstileSiteKey = typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_TURNSTILE_SITE_KEY || '') : '';
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileContainerRef = React.useRef(null);
  const turnstileWidgetIdRef = React.useRef(null);

  React.useEffect(() => {
    if (currentUser) {
      navigate(from, { replace: true });
    }
  }, [currentUser, navigate, from]);

  const isAccessVerified = emailStatus?.accessVerified === true && !emailStatus?.preAuthLookupRestricted;
  const isBlueOrAdminStatus = isAccessVerified && (emailStatus?.colorCode === 'Blue' || emailStatus?.colorCode === 'Green');
  const isVerifiedNewGrayAccount = isAccessVerified && emailStatus?.colorCode === 'Gray' && (
    emailStatus?.registrationEligible === true ||
    (emailStatus?.registrationEligible === undefined && emailStatus?.accountExists === false)
  );

  const resetToEmailStep = () => {
    lookupSeqRef.current += 1;
    prefetchSeqRef.current += 1;
    if (prefetchTimeoutRef.current) {
      clearTimeout(prefetchTimeoutRef.current);
    }
    setStep(1);
    setEmailStatus(null);
    setPrefetchedStatus(null);
    setError('');
    setShowForgotPwd(false);
    setResetStatus(null);
    setPassword('');
    setUsername('');
  };

  // Optimistic Prefetch Algorithm (disabled when Turnstile is active so single-use tokens are not spent early)
  React.useEffect(() => {
    const seq = ++prefetchSeqRef.current;
    if (prefetchTimeoutRef.current) {
      clearTimeout(prefetchTimeoutRef.current);
    }
    setPrefetchedStatus(null);

    if (step !== 1 || turnstileSiteKey) {
      return undefined;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
    let cancelled = false;
    if (isValidEmail) {
      prefetchTimeoutRef.current = setTimeout(async () => {
        try {
          const status = await checkEmailStatus(normalizedEmail);
          if (!cancelled && seq === prefetchSeqRef.current && status?.accessVerified === true) {
            setPrefetchedStatus({ email: normalizedEmail, status });
          }
        } catch {
          // ignore background errors
        }
      }, 400); // 400ms debounce
    }

    return () => {
      cancelled = true;
      if (prefetchTimeoutRef.current) {
        clearTimeout(prefetchTimeoutRef.current);
      }
    };
  }, [email, step, checkEmailStatus]);

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail !== email) {
      setEmail(normalizedEmail);
    }

    // Use prefetched data if available and verified (Instantaneous UX)
    if (
      prefetchedStatus &&
      prefetchedStatus.email?.trim().toLowerCase() === normalizedEmail &&
      prefetchedStatus.status?.accessVerified === true
    ) {
      setEmailStatus(prefetchedStatus.status);
      setRequestSent(false);
      setStep(2);
      return;
    }

    const reqSeq = ++lookupSeqRef.current;
    setIsLoading(true);

    try {
      if (turnstileSiteKey && !turnstileToken) {
        setError('Please complete the security verification check before continuing.');
        return;
      }
      const status = await checkEmailStatus(normalizedEmail, turnstileToken ? { turnstileToken } : undefined);
      if (reqSeq !== lookupSeqRef.current) return;
      if (turnstileSiteKey) {
        setTurnstileToken('');
        if (typeof window !== 'undefined' && window.turnstile && turnstileWidgetIdRef.current !== null) {
          try { window.turnstile.reset(turnstileWidgetIdRef.current); } catch {}
        }
      }
      setEmailStatus(status);
      setRequestSent(false); // reset request status

      // Proceed to Step 2 to show color code and request password (if authorized)
      // If not authorized, we still go to step 2 to show the Red Code and "Request Access" button
      setStep(2);
    } catch (err) {
      if (reqSeq === lookupSeqRef.current) {
        setError("Error checking email status. Please try again.");
      }
    } finally {
      if (reqSeq === lookupSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    if (!emailStatus || emailStatus.colorCode === 'Red') {
      setError('This email is not authorized to access the workspace. Please contact the admin.');
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    setIsLoading(true);
    try {
      setError(''); try { sessionStorage.setItem('zc_login_boot_transition', '1'); } catch { }
      if (!isVerifiedNewGrayAccount) {
        // Verified BlueCode / Admin / existing accounts / unverified pre-auth lookups sign in directly;
        // NEVER call createUserWithEmailAndPassword unless GrayCode new-account eligibility is verified.
        await login(normalizedEmail, password, rememberMe);
      } else {
        // Verified GrayCode new account registration only
        try {
          await register(username, normalizedEmail, password, rememberMe);
        } catch (regErr) {
          // If Auth account exists but Firestore doc was missing (due to previous partial failures)
          if (regErr.code === 'auth/email-already-in-use') {
            await login(normalizedEmail, password, rememberMe);
            const { db } = await import('../config/firebase');
            const { doc, getDoc, setDoc, serverTimestamp } = await import('firebase/firestore');
            const { getAuth } = await import('firebase/auth');
            const auth = getAuth();
            if (auth.currentUser) {
              const userDocRef = doc(db, 'users', auth.currentUser.uid);
              const existingProfile = await getDoc(userDocRef).catch(() => null);
              if (!existingProfile?.exists()) {
                await setDoc(userDocRef, {
                  username: (username || normalizedEmail.split('@')[0] || 'User').slice(0, 80),
                  email: auth.currentUser.email || normalizedEmail,
                  role: 'User',
                  colorCode: 'Red',
                  createdAt: serverTimestamp()
                });
              }
            }
          } else {
            throw regErr; // rethrow other errors
          }
        }
      }
      // Do not navigate here, the useEffect will trigger when AuthContext updates currentUser
    } catch (err) {
      if (err.code === 'auth/user-not-found' || (!isVerifiedNewGrayAccount && err.code === 'auth/invalid-credential')) {
        setError(
          isBlueOrAdminStatus
            ? 'No matching Firebase Auth account or incorrect password for this BlueCode email. Please contact the admin.'
            : 'Incorrect email or password, or no account exists for this email. Please contact the admin.'
        );
      } else if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password') {
        setError('Incorrect email or password. Please try again.');
      } else if (err.code === 'auth/too-many-requests') {
        setError('Too many failed login attempts. Please reset your password or try again later.');
      } else {
        setError(err.message);
      }
      setIsLoading(false);
    }
  };

  const handleRequestAccess = async () => {
    try {
      const { db, auth } = await import('../config/firebase');
      const { doc, setDoc, serverTimestamp } = await import('firebase/firestore');
      const activeUser = auth.currentUser;
      if (!activeUser) {
        showToast("Please sign in first before requesting access.", "error");
        return;
      }
      if (!activeUser.emailVerified) {
        showToast("Please verify your email address before requesting access.", "error");
        return;
      }
      const requestRef = doc(db, 'access_requests', activeUser.uid);
      await setDoc(requestRef, {
        uid: activeUser.uid,
        email: activeUser.email || email,
        username: (username || email.split('@')[0] || 'User').slice(0, 80),
        requestedCode: requestedCode,
        requestedAt: serverTimestamp(),
        status: 'pending'
      });

      setRequestSent(true);
      showToast("Your request for access has been sent to the admin. You will be notified once approved.", "success");
    } catch (err) {
      console.error("Failed to send request:", err);
      showToast("Failed to send request. Please try again later.", "error");
    }
  };

  const handlePasswordReset = async () => {
    setIsLoading(true);
    try {
      await resetPassword(email.trim().toLowerCase());
      setResetStatus('email');
      setError(''); try { sessionStorage.setItem('zc_login_boot_transition', '1'); } catch { }
    } catch (err) {
      setError("Could not send reset email. If you no longer have access to this recovery email, password recovery may not be possible—please contact the admin.");
    } finally {
      setIsLoading(false);
    }
  };

  // Render Cloudflare Turnstile Managed widget on Step 1 when VITE_TURNSTILE_SITE_KEY is configured
  React.useEffect(() => {
    if (!turnstileSiteKey || step !== 1 || typeof window === 'undefined' || !turnstileContainerRef.current) {
      return undefined;
    }
    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !window.turnstile || !turnstileContainerRef.current) return;
      if (turnstileWidgetIdRef.current !== null) {
        try { window.turnstile.remove(turnstileWidgetIdRef.current); } catch {}
      }
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        callback: (token) => { if (!cancelled) setTurnstileToken(token || ''); },
        'expired-callback': () => { if (!cancelled) setTurnstileToken(''); },
        'error-callback': () => { if (!cancelled) setTurnstileToken(''); },
      });
    };
    if (!window.turnstile && envConfig.useEmulator) {
      let stubSeq = 0;
      const widgets = new Map();
      window.turnstile = {
        __isLocalStub: true,
        render(container, opts = {}) {
          const id = `local-turnstile-${++stubSeq}`;
          const mint = () => {
            const override = typeof window.__ZC_TURNSTILE_STUB_TOKEN__ === 'string'
              ? window.__ZC_TURNSTILE_STUB_TOKEN__
              : '';
            const tok = override || `local-turnstile-tok-${Date.now()}-${++stubSeq}`;
            let input = container.querySelector('input[name="cf-turnstile-response"]');
            if (!input) {
              input = document.createElement('input');
              input.type = 'hidden';
              input.name = 'cf-turnstile-response';
              container.appendChild(input);
            }
            input.value = tok;
            if (typeof opts.callback === 'function') opts.callback(tok);
          };
          widgets.set(id, { container, opts, mint });
          setTimeout(mint, 0);
          return id;
        },
        reset(id) {
          const w = widgets.get(id);
          if (w) setTimeout(w.mint, 0);
        },
        remove(id) {
          const w = widgets.get(id);
          if (w?.container) w.container.innerHTML = '';
          widgets.delete(id);
        }
      };
    }
    if (window.turnstile) {
      renderWidget();
    } else {
      const existing = document.querySelector('script[data-turnstile-api]');
      if (!existing) {
        const s = document.createElement('script');
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true;
        s.defer = true;
        s.dataset.turnstileApi = '1';
        s.addEventListener('load', renderWidget, { once: true });
        document.head.appendChild(s);
      } else {
        existing.addEventListener('load', renderWidget, { once: true });
      }
    }
    return () => {
      cancelled = true;
      if (window.turnstile && turnstileWidgetIdRef.current !== null) {
        try { window.turnstile.remove(turnstileWidgetIdRef.current); } catch {}
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [turnstileSiteKey, step]);

  if (loading) {
    return <div className="app-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: 'var(--bg-base)' }}>
      <div style={{ width: '40px', height: '40px', border: '3px solid rgba(255,255,255,0.1)', borderTopColor: 'var(--accent-primary)', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
    </div>;
  }

  return (
    <div className="app-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-base)' }}>
      <div className="glass-panel" style={{ width: '100%', maxWidth: '400px', padding: '2.5rem', borderRadius: 'var(--radius-lg)' }}>

        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <h1 style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', fontSize: '1.75rem', marginBottom: '0.5rem' }}>
            <img src="/zerocoder-logo-transparent.png" alt="ZeroCoder Logo" style={{ width: '36px', height: '36px', marginTop: '2px' }} />
            zerocoder
          </h1>
          <p style={{ color: 'var(--text-secondary)' }}>
            {step === 1 ? 'Enter your email to continue' : 'Authentication'}
          </p>
        </div>

        {error && (
          <div style={{ padding: '0.75rem', marginBottom: '1.5rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem' }}>
            <ShieldAlert size={16} />
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleEmailSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Email</label>
              <div style={{ position: 'relative' }}>
                <div style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }}>
                  <Mail size={18} />
                </div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    if (e.target.value.trim().toLowerCase() !== email.trim().toLowerCase()) {
                      lookupSeqRef.current += 1;
                      setIsLoading(false);
                    }
                    setEmail(e.target.value);
                  }}
                  required
                  style={{ width: '100%', padding: '0.625rem 0.75rem 0.625rem 2.5rem', backgroundColor: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', outline: 'none' }}
                  placeholder="name@example.com"
                  autoFocus
                />
              </div>
            </div>

            {turnstileSiteKey && (
              <div ref={turnstileContainerRef} style={{ display: 'flex', justifyContent: 'center' }} />
            )}

            <button
              type="submit"
              className="button-primary"
              style={{ padding: '0.875rem', fontSize: '1rem', width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center' }}
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <div style={{ width: '20px', height: '20px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                  Checking Permission...
                </>
              ) : (
                <>
                  Continue <ArrowRight size={20} />
                </>
              )}
            </button>
          </form>
        )}

        {step === 2 && emailStatus && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              padding: '0.75rem',
              borderRadius: 'var(--radius-md)',
              backgroundColor: emailStatus.colorCode === 'Red' ? 'rgba(239, 68, 68, 0.1)' :
                !isAccessVerified ? 'rgba(156, 163, 175, 0.1)' :
                  emailStatus.colorCode === 'Blue' ? 'rgba(59, 130, 246, 0.1)' :
                    emailStatus.colorCode === 'Gray' ? 'rgba(156, 163, 175, 0.1)' :
                      'rgba(34, 197, 94, 0.1)',
              color: emailStatus.colorCode === 'Red' ? 'var(--error)' :
                !isAccessVerified ? 'var(--text-secondary)' :
                  emailStatus.colorCode === 'Blue' ? '#3b82f6' :
                    emailStatus.colorCode === 'Gray' ? '#9ca3af' :
                      '#22c55e'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{
                  width: '10px',
                  height: '10px',
                  borderRadius: '50%',
                  backgroundColor: emailStatus.colorCode === 'Red' ? 'var(--error)' :
                    !isAccessVerified ? '#9ca3af' :
                      emailStatus.colorCode === 'Green' ? '#22c55e' :
                        emailStatus.colorCode === 'Blue' ? '#3b82f6' :
                          '#9ca3af'
                }} />
                <span style={{ fontWeight: 600 }}>
                  {!isAccessVerified && emailStatus.colorCode !== 'Red'
                    ? 'Access Code: Unverified'
                    : `Access Code: ${emailStatus.colorCode}`}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', fontWeight: 500 }}>
                {!isAccessVerified && emailStatus.colorCode !== 'Red' ? (
                  <><ShieldAlert size={16} /> Access status could not be verified — Enter your password to sign in</>
                ) : emailStatus.colorCode === 'Blue' ? (
                  <><CheckCircle2 size={16} /> BlueCode verified — Enter your password to sign in</>
                ) : emailStatus.colorCode === 'Green' ? (
                  <><CheckCircle2 size={16} /> Admin verified — Enter your password to sign in</>
                ) : emailStatus.colorCode === 'Gray' ? (
                  <><CheckCircle2 size={16} /> GrayCode verified — Enter your password to continue</>
                ) : emailStatus.verificationState === 'INVALID_GRANT' ? (
                  <><XCircle size={16} /> Invalid or conflicting access grant — Please contact the admin</>
                ) : (
                  <><XCircle size={16} /> Access Denied — This email is not authorized</>
                )}
              </div>
              {!isAccessVerified && emailStatus.colorCode !== 'Red' && (
                <div style={{ fontSize: '0.75rem', textAlign: 'center' }}>
                  {emailStatus.verificationState === 'INVALID_RESPONSE'
                    ? 'The access verification service returned an invalid response.'
                    : emailStatus.verificationState === 'INVALID_REQUEST'
                      ? 'Invalid request (HTTP 400). Please retry.'
                      : emailStatus.verificationState === 'SECURITY_REJECTED'
                        ? 'Security or origin verification was rejected (HTTP 403). Please retry.'
                    : emailStatus.verificationDetail === 'http_404'
                      ? 'The access verification endpoint was not found (HTTP 404).'
                      : emailStatus.verificationDetail === 'http_400'
                        ? 'The access verification request was rejected as invalid (HTTP 400).'
                        : emailStatus.verificationDetail === 'http_403'
                          ? 'Security or origin verification was rejected (HTTP 403).'
                          : emailStatus.verificationDetail === 'http_409'
                            ? 'Firebase project configuration mismatch (HTTP 409).'
                            : emailStatus.verificationDetail === 'http_429'
                              ? 'Too many verification attempts — please wait and retry (HTTP 429).'
                              : emailStatus.verificationDetail === 'timeout'
                                ? 'The access verification request timed out.'
                                : emailStatus.verificationDetail === 'origin_cors'
                                  ? 'CORS/Origin mismatch reaching the access verification service (local page cannot use remote Worker).'
                                  : emailStatus.verificationDetail === 'network'
                                    ? 'Worker unreachable (network or CORS error reaching the access verification service).'
                                    : `The access verification service is unavailable${emailStatus.verificationDetail?.startsWith('http_') ? ` (HTTP ${emailStatus.verificationDetail.slice(5)})` : ''}.`}
                  {' '}This does not mean the email lacks access.
                </div>
              )}
            </div>

            {emailStatus.colorCode === 'Red' ? (
              <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem', fontSize: '0.875rem' }}>
                  This email is not authorized to access the workspace. Please contact the admin or request access below.
                </p>

                {emailStatus.requestStatus === 'rejected' && (
                  <div style={{ padding: '0.75rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', borderRadius: 'var(--radius-md)', fontSize: '0.875rem', marginBottom: '1rem' }}>
                    Your previous access request was rejected by the admin. You can submit a new one below.
                  </div>
                )}

                {emailStatus.requestStatus === 'pending' && !requestSent && (
                  <div style={{ padding: '0.75rem', backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6', borderRadius: 'var(--radius-md)', fontSize: '0.875rem', marginBottom: '1rem' }}>
                    You already have a pending request. You can update it below if needed.
                  </div>
                )}

                {requestSent ? (
                  <div style={{ padding: '0.75rem', backgroundColor: 'rgba(34, 197, 94, 0.1)', color: '#22c55e', borderRadius: 'var(--radius-md)', fontSize: '0.875rem' }}>
                    Access request sent successfully! An admin will review your request.
                  </div>
                ) : (
                  <>
                    <div style={{ marginBottom: '1rem', textAlign: 'left' }}>
                      <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                        Select requested access level:
                      </label>
                      <select
                        value={requestedCode}
                        onChange={(e) => setRequestedCode(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '0.75rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'var(--bg-base)',
                          color: 'var(--text-primary)',
                          outline: 'none',
                          cursor: 'pointer',
                          fontWeight: 500
                        }}
                      >
                        <option value="Gray">Gray Code (Basic Access)</option>
                        <option value="Blue">Blue Code (Full Access)</option>
                      </select>
                    </div>
                    <button
                      onClick={handleRequestAccess}
                      className="button-primary"
                      style={{ width: '100%', justifyContent: 'center', padding: '0.75rem' }}
                    >
                      <Send size={18} />
                      {emailStatus.requestStatus === 'pending' ? 'Update Request' : emailStatus.requestStatus === 'rejected' ? 'Request Again' : 'Request Access'}
                    </button>
                  </>
                )}

                <button
                  onClick={resetToEmailStep}
                  className="button-secondary"
                  style={{ width: '100%', justifyContent: 'center', padding: '0.75rem', marginTop: '1rem' }}
                >
                  <ArrowLeft size={18} />
                  Use a different email
                </button>
              </div>
            ) : showForgotPwd ? (
              <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
                <h3 style={{ fontSize: '1.125rem', fontWeight: 600, marginBottom: '0.5rem' }}>Forgot Password?</h3>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem', fontSize: '0.875rem' }}>
                  If you still have access to this recovery email, we can send you a password reset link. If you no longer have access to this email (for example, a virtual email), you may not be able to recover your password—please contact the admin to review your account: <br />
                  <a href="https://github.com/keieszero-2412" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
                    @keieszero-2412
                  </a>
                </p>

                {resetStatus ? (
                  <div style={{ padding: '0.75rem', backgroundColor: 'rgba(34, 197, 94, 0.1)', color: '#22c55e', borderRadius: 'var(--radius-md)', fontSize: '0.875rem', marginBottom: '1rem' }}>
                    Password reset email sent successfully! Please check your inbox (and spam folder).
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1rem' }}>
                    <button
                      onClick={handlePasswordReset}
                      className="button-primary"
                      style={{ width: '100%', justifyContent: 'center', padding: '0.75rem' }}
                      disabled={isLoading}
                    >
                      <Send size={18} />
                      Send Reset Email
                    </button>
                  </div>
                )}

                <button
                  onClick={() => { setShowForgotPwd(false); setResetStatus(null); setError(''); }}
                  className="button-secondary"
                  style={{ width: '100%', justifyContent: 'center', padding: '0.75rem', border: 'none', background: 'transparent' }}
                >
                  <ArrowLeft size={18} />
                  Back to login
                </button>
              </div>
            ) : (
              <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginTop: '0.5rem' }}>
                {isVerifiedNewGrayAccount && (
                  <div>
                    <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                      Choose a Username
                    </label>
                    <div style={{ position: 'relative' }}>
                      <div style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }}>
                        <User size={18} />
                      </div>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        required
                        maxLength={80}
                        style={{ width: '100%', padding: '0.625rem 0.75rem 0.625rem 2.5rem', backgroundColor: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', outline: 'none' }}
                        placeholder="Username"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Password</label>
                  <div style={{ position: 'relative' }}>
                    <div style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }}>
                      <KeyRound size={18} />
                    </div>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      style={{ width: '100%', padding: '0.625rem 0.75rem 0.625rem 2.5rem', backgroundColor: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', color: 'var(--text-primary)', outline: 'none' }}
                      placeholder="Password"
                      autoFocus
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.875rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      style={{ accentColor: 'var(--accent-primary)', cursor: 'pointer' }}
                    />
                    Remember me
                  </label>

                  {(emailStatus.accountExists || isBlueOrAdminStatus || emailStatus.preAuthLookupRestricted) && (
                    <button
                      type="button"
                      onClick={() => setShowForgotPwd(true)}
                      style={{ background: 'none', border: 'none', color: 'var(--accent-primary)', cursor: 'pointer', padding: 0 }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  className="button-primary"
                  style={{ padding: '0.875rem', fontSize: '1rem', width: '100%', marginTop: '0.5rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <>
                      <div style={{ width: '20px', height: '20px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                      Authenticating...
                    </>
                  ) : (
                    <>
                      {isVerifiedNewGrayAccount ? <UserPlus size={20} /> : <LogIn size={20} />}
                      {isVerifiedNewGrayAccount ? 'Create Account' : 'Sign In'}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={resetToEmailStep}
                  className="button-secondary"
                  style={{ width: '100%', justifyContent: 'center', padding: '0.75rem' }}
                >
                  <ArrowLeft size={18} />
                  Use a different email
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
