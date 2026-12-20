import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
// import removed
import { auth, db, envConfig } from '../config/firebase';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  onIdTokenChanged,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  sendPasswordResetEmail
} from 'firebase/auth';
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  onSnapshot,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp
} from 'firebase/firestore';
import {
  SOLE_ADMIN_UID,
  SOLE_ADMIN_EMAIL,
  isTrustedSoleAdmin,
  basicAccessEnabled,
  resolveAccess
} from '../utils/accessPolicy';

const resolvePreAuthEndpoint = () => {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  if (envConfig.localPreauthUrl) {
    return `${envConfig.localPreauthUrl.replace(/\/$/, '')}/v1/auth/email-status`;
  }
  if (envConfig.useEmulator) {
    return '/v1/auth/email-status';
  }
  if (env?.VITE_IMAGES_ENABLED === 'true' && envConfig.workerUrl) {
    return `${envConfig.workerUrl.replace(/\/$/, '')}/v1/auth/email-status`;
  }
  return null;
};

async function finishRegistration(user, endpoint) {
  const url = endpoint.replace(/email-status$/, 'complete-registration');
  for (let attempt = 0; attempt < 3; attempt++) {
    if (auth.currentUser?.uid !== user.uid) throw new Error('Account changed during registration.');
    const token = await user.getIdToken();
    const response = await fetch(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(15000), redirect: 'error'
    }).catch(() => null);
    if (response?.ok && (await response.json()).accessCode === 'Gray') return;
    if (response && response.status < 500 && ![409, 429].includes(response.status)) break;
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
  }
  throw new Error('Registration could not be confirmed. Retry with the same email and password.');
}

const classifyPreAuthHttpFailure = (status) => {
  if (status === 400) return 'INVALID_REQUEST';
  if (status === 403) return 'SECURITY_REJECTED';
  if (status === 404) return 'ENDPOINT_NOT_FOUND';
  if (status === 409) return 'CONFIGURATION_MISMATCH';
  return 'VERIFICATION_UNAVAILABLE';
};

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

export async function resolveSyncedUserParallel({
  user,
  readDoc,
  healUserDoc,
  isStale,
}) {
  if (!user) return null;

  const { email, emailVerified } = user;
  const isSoleAdminCandidate = user.uid === SOLE_ADMIN_UID;
  const emailLower = (email || '').trim().toLowerCase();
  const canCheckEmailGrant = !isSoleAdminCandidate && emailVerified === true && Boolean(emailLower);

  const tokenPromise = (async () => {
    let tokenResult = typeof user.getIdTokenResult === 'function'
      ? await user.getIdTokenResult().catch(() => ({ claims: {} }))
      : { claims: {} };
    if (isSoleAdminCandidate && !tokenResult?.claims?.admin && typeof user.getIdTokenResult === 'function') {
      tokenResult = await user.getIdTokenResult(true).catch(() => tokenResult);
    }
    return tokenResult;
  })();

  const userDocPromise = readDoc(`users/${user.uid}`);
  const userAccessPromise = readDoc(`user_access/${user.uid}`);
  const emailGrantPromise = canCheckEmailGrant
    ? readDoc(`authorized_emails/${emailLower}`).catch((e) => {
        if (e?.code !== 'permission-denied') console.error(e);
        return null;
      })
    : Promise.resolve(null);
  const settingsPromise = !isSoleAdminCandidate
    ? readDoc('settings/auth').catch(() => null)
    : Promise.resolve(null);
  const legacyBypassPromise = !isSoleAdminCandidate
    ? readDoc('authorized_emails/bypass@zerocoder.admin').catch(() => null)
    : Promise.resolve(null);

  // Prevent unhandled rejection if one core doc rejects before tokenPromise settles.
  userDocPromise.catch(() => {});
  userAccessPromise.catch(() => {});

  const tokenResult = await tokenPromise;
  if (isStale()) return null;
  const tokenClaims = tokenResult?.claims || {};
  const isAdmin = isTrustedSoleAdmin(user, tokenClaims);

  try {
    const [userDoc, userAccessDoc, emailGrantSnap, settingsSnap, bypassSnap] = await Promise.all([
      userDocPromise,
      userAccessPromise,
      emailGrantPromise,
      settingsPromise,
      legacyBypassPromise,
    ]);
    if (isStale()) return null;

    const userData = userDoc.exists() ? userDoc.data() : null;
    const accessData = userAccessDoc?.exists() ? userAccessDoc.data() : null;
    const emailGrant = !accessData && canCheckEmailGrant && emailGrantSnap?.exists() ? emailGrantSnap.data() : null;
    let bypass = false;
    if (!accessData && !(user.emailVerified === true && emailGrant)) {
      const canonical = settingsSnap?.exists() ? settingsSnap.data() : null;
      const legacy = bypassSnap?.exists() ? bypassSnap.data() : null;
      bypass = basicAccessEnabled(canonical, legacy);
    }

    const determined = resolveAccess(
      { ...tokenClaims, admin: false, email_verified: Boolean(emailVerified) },
      accessData,
      emailGrant,
      bypass
    );

    if (user.uid === SOLE_ADMIN_UID) {
      return {
        uid: user.uid,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        username: userData?.username || user.email?.split('@')[0] || 'Zero',
        role: isAdmin ? 'Admin' : 'User',
        colorCode: 'Green',
        adminClaimVerified: isAdmin,
        authorizationStatus: isAdmin ? 'AUTHORIZED' : 'ADMIN_CLAIM_MISSING',
      };
    }

    if (userDoc.exists()) {
      // Membership colors / profile fields (including userData.role !== 'Admin' or userData.colorCode) never override verified access grants
      return {
        uid: user.uid,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        username: userData.username,
        role: determined.role,
        colorCode: determined.colorCode,
        ...(determined.invalidGrant ? { invalidGrant: true, authorizationStatus: 'INVALID_GRANT' } : {}),
      };
    }

    const healInfo = await healUserDoc?.(user, determined);
    if (isStale()) return null;
    const defaultUsername = healInfo?.defaultUsername || (user.email?.split('@')[0] || 'User').slice(0, 80);
    // Fail-closed on Firestore access read failure: distinguish Unavailable from confirmed Red
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      username: defaultUsername,
      role: determined.role,
      colorCode: determined.colorCode,
    };
  } catch (error) {
    console.error('Error fetching user data:', error);
    if (isStale()) return null;
    if (user.uid === SOLE_ADMIN_UID) {
      const isClaimAdmin = tokenClaims?.admin === true;
      return {
        uid: user.uid,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        username: user.email?.split('@')[0] || 'Zero',
        role: isClaimAdmin ? 'Admin' : 'User',
        colorCode: 'Green',
        adminClaimVerified: isClaimAdmin,
        authorizationStatus: isClaimAdmin ? 'AUTHORIZED' : 'ADMIN_CLAIM_MISSING',
      };
    }
    // Fail-closed on Firestore access read failure: distinguish Unavailable from confirmed Red
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      username: user.email?.split('@')[0] || 'User',
      role: 'Unavailable',
      colorCode: null,
      authorizationStatus: 'AUTHORIZATION_UNAVAILABLE',
    };
  }
}

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const pendingRegistrationRef = useRef(null);
  const syncSeqRef = useRef(0);

  const syncUserState = async (user) => {
    const seq = ++syncSeqRef.current;
    if (!user) {
      setCurrentUser(null);
      return { nextUser: null, seq };
    }
    const isStale = () => (
      seq !== syncSeqRef.current ||
      Boolean(auth.currentUser && auth.currentUser.uid !== user.uid)
    );

    const nextUser = await resolveSyncedUserParallel({
      user,
      isStale,
      readDoc: (pathStr) => getDoc(doc(db, ...pathStr.split('/'))),
      healUserDoc: async (u) => {
        const pendingReg = pendingRegistrationRef.current;
        const pendingUsername = pendingReg?.email === (u.email || '').toLowerCase()
          ? pendingReg.username
          : null;
        const defaultUsername = (pendingUsername || u.email?.split('@')[0] || 'User').slice(0, 80);
        if (!pendingUsername) {
          try {
            await setDoc(doc(db, 'users', u.uid), {
              username: defaultUsername,
              email: u.email,
              role: 'User',
              colorCode: 'Red',
              createdAt: serverTimestamp(),
            });
          } catch {
            // Best-effort profile heal; continue with evaluated session role
          }
        }
        return { defaultUsername };
      },
    });
    if (isStale()) return { nextUser: null, stale: true, seq };
    setCurrentUser(nextUser);
    return { nextUser, stale: false, seq };
  };

  useEffect(() => {
    const listenAuth = typeof onIdTokenChanged === 'function' ? onIdTokenChanged : onAuthStateChanged;
    const unsubscribe = listenAuth(auth, async (user) => {
      // Firebase publishes a sign-in before the registration transaction finishes.
      if (user && pendingRegistrationRef.current?.email === user.email?.toLowerCase()) return;
      const res = await syncUserState(user);
      if (!res?.stale && res?.seq === syncSeqRef.current) {
        setLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    const activeUid = currentUser?.uid;
    if (!activeUid || typeof onSnapshot !== 'function') return undefined;

    let firstAccessSnap = true;
    let firstSettingsSnap = true;
    let firstLegacyBypassSnap = true;
    const handleLiveGrantChange = () => {
      const signedInUser = auth.currentUser;
      if (signedInUser && signedInUser.uid === activeUid) {
        syncUserState(signedInUser);
      }
    };

    const unsubAccess = onSnapshot(doc(db, 'user_access', activeUid), () => {
      if (firstAccessSnap) {
        firstAccessSnap = false;
        return;
      }
      handleLiveGrantChange();
    }, () => { });

    const unsubSettings = onSnapshot(doc(db, 'settings', 'auth'), () => {
      if (firstSettingsSnap) {
        firstSettingsSnap = false;
        return;
      }
      handleLiveGrantChange();
    }, () => { });

    const unsubLegacyBypass = onSnapshot(doc(db, 'authorized_emails', 'bypass@zerocoder.admin'), () => {
      if (firstLegacyBypassSnap) {
        firstLegacyBypassSnap = false;
        return;
      }
      handleLiveGrantChange();
    }, () => { });

    return () => {
      unsubAccess();
      unsubSettings();
      unsubLegacyBypass();
    };
  }, [currentUser?.uid]);

  const checkEmailStatus = async (email, options = {}) => {
    let accountExists = false;
    let userLookupDenied = false;
    const rawEmail = (email || '').trim();
    const normalizedEmail = rawEmail.toLowerCase();
    const endpoint = resolvePreAuthEndpoint();

    if (endpoint && normalizedEmail) {
      // A configured Worker is the only pre-auth authority. Technical failures are VERIFICATION_UNAVAILABLE /
      // INVALID_RESPONSE — never "no access" — and never fall through to unauthenticated Firestore reads (always denied).
      const unverified = (verificationState, verificationDetail) => ({
        role: 'Unverified',
        colorCode: null,
        accountExists: null,
        registrationEligible: false,
        allowedToContinue: true,
        accessVerified: false,
        preAuthLookupRestricted: true,
        verificationState,
        verificationDetail,
        requestStatus: null
      });
      let response;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: normalizedEmail,
            projectId: auth.app?.options?.projectId,
            ...(options?.turnstileToken ? { turnstileToken: options.turnstileToken } : {})
          }),
          signal: AbortSignal.timeout(8000)
        });
      } catch (err) {
        if (err?.name === 'TimeoutError') {
          return unverified('VERIFICATION_UNAVAILABLE', 'timeout');
        }
        const isLocalPage = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location?.hostname || '');
        const isLocalEndpoint = endpoint.startsWith('/') || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\//i.test(endpoint);
        return unverified('VERIFICATION_UNAVAILABLE', isLocalPage && !isLocalEndpoint ? 'origin_cors' : 'network');
      }
      if (!response.ok) {
        return unverified(classifyPreAuthHttpFailure(response.status), `http_${response.status}`);
      }
      let data;
      try {
        data = await response.json();
      } catch {
        return unverified('INVALID_RESPONSE', 'json');
      }
      const STATE_CODES = {
        VERIFIED_GREEN: 'Green',
        VERIFIED_BLUE: 'Blue',
        VERIFIED_GRAY: 'Gray',
        VERIFIED_RED: 'Red',
        INVALID_GRANT: 'Red'
      };
      const state = data?.verificationStatus;
      const validResponse = Boolean(
        data && typeof data === 'object' &&
        Object.hasOwn(STATE_CODES, state) &&
        data.accessCode === STATE_CODES[state] &&
        typeof data.allowedToContinue === 'boolean' &&
        typeof data.registrationEligible === 'boolean' &&
        data.allowedToContinue === (state !== 'VERIFIED_RED' && state !== 'INVALID_GRANT')
      );
      if (!validResponse) {
        return unverified('INVALID_RESPONSE', 'schema');
      }
      const colorCode = data.accessCode;
      const registrationEligible = colorCode === 'Gray' && data.registrationEligible === true;
      return {
        role: colorCode === 'Green' ? 'Admin' : colorCode === 'Red' ? 'Unauthorized' : 'User',
        colorCode,
        accountExists: colorCode === 'Gray' ? !registrationEligible : true,
        registrationEligible,
        allowedToContinue: data.allowedToContinue,
        accessVerified: true,
        preAuthLookupRestricted: false,
        verificationState: state,
        requestStatus: null
      };
    }

    try {
      const usersRef = collection(db, 'users');
      const emailCandidates = [...new Set([rawEmail, normalizedEmail].filter(Boolean))];
      const isSignedInSelf = Boolean(auth.currentUser?.uid && auth.currentUser.email?.trim().toLowerCase() === normalizedEmail);
      const reqIds = [];
      if (isSignedInSelf) {
        reqIds.push(auth.currentUser.uid);
      }
      if (normalizedEmail) reqIds.push(normalizedEmail);
      if (rawEmail && rawEmail !== normalizedEmail) reqIds.push(rawEmail);
      const uniqueReqIds = [...new Set(reqIds)];

      const [selfAccessSnap, selfTokenResult, userSnaps, ...reqSnaps] = await Promise.all([
        isSignedInSelf ? getDoc(doc(db, 'user_access', auth.currentUser.uid)).catch(() => null) : Promise.resolve(null),
        isSignedInSelf && typeof auth.currentUser.getIdTokenResult === 'function'
          ? auth.currentUser.getIdTokenResult().catch(() => ({ claims: {} }))
          : Promise.resolve({ claims: {} }),
        Promise.all(
          emailCandidates.map((candidate) =>
            getDocs(query(usersRef, where('email', '==', candidate))).catch(err => {
              if (err?.code === 'permission-denied') {
                userLookupDenied = true;
              } else {
                console.error("Users fetch error:", err);
              }
              return { empty: true, docs: [] };
            })
          )
        ),
        ...uniqueReqIds.map(id => getDoc(doc(db, 'access_requests', id)).catch(() => null))
      ]);
      const userSnap = userSnaps.find((snap) => !snap.empty) || { empty: true, docs: [] };

      const roleData = await determineRole(
        email,
        '',
        selfAccessSnap?.exists() ? selfAccessSnap.data() : null,
        isSignedInSelf ? Boolean(auth.currentUser.emailVerified) : false,
        selfTokenResult?.claims || {}
      );

      let requestStatus = null;
      const foundReq = reqSnaps.find(snap => snap && snap.exists());
      if (foundReq) {
        requestStatus = foundReq.data().status;
      }

      if (normalizedEmail === SOLE_ADMIN_EMAIL && ((isSignedInSelf && auth.currentUser?.uid === SOLE_ADMIN_UID) || (!endpoint && !userLookupDenied))) {
        return {
          role: 'Admin',
          colorCode: 'Green',
          accountExists: true,
          accessVerified: true,
          preAuthLookupRestricted: false,
          requestStatus
        };
      }

      accountExists = !userSnap.empty;

      if (accountExists) {
        // Profile fields (users/{uid}.role / colorCode) never grant or override verified access
        const matchedDoc = userSnap.docs[0];
        const isSoleAdminProfile = matchedDoc.id === SOLE_ADMIN_UID && normalizedEmail === SOLE_ADMIN_EMAIL;
        if (isSoleAdminProfile) {
          return {
            role: 'Admin',
            colorCode: 'Green',
            accountExists,
            accessVerified: true,
            preAuthLookupRestricted: false,
            requestStatus
          };
        }
        return {
          role: roleData.role,
          colorCode: roleData.colorCode,
          accountExists,
          accessVerified: true,
          preAuthLookupRestricted: false,
          requestStatus
        };
      }

      // Unauthenticated Step-1 lookups cannot read users/authorized_emails/settings under hardened rules.
      // Never assume colorCode='Gray' or accountExists=false when pre-auth lookup is restricted.
      if (!auth.currentUser && userLookupDenied && roleData.colorCode === 'Red') {
        return {
          role: 'Unverified',
          colorCode: null,
          accountExists: null,
          registrationEligible: false,
          allowedToContinue: true,
          accessVerified: false,
          requestStatus,
          preAuthLookupRestricted: true
        };
      }
      if (!auth.currentUser && !selfAccessSnap && roleData.colorCode === 'Red') {
        return {
          role: 'Unverified',
          colorCode: null,
          accountExists: null,
          registrationEligible: false,
          allowedToContinue: true,
          accessVerified: false,
          requestStatus,
          preAuthLookupRestricted: true,
          verificationState: 'UNVERIFIED'
        };
      }

      return {
        role: roleData.role,
        colorCode: roleData.colorCode,
        accountExists,
        accessVerified: true,
        preAuthLookupRestricted: false,
        requestStatus
      };
    } catch (e) {
      console.error(e);
      return {
        role: 'Unverified',
        colorCode: null,
        accountExists: null,
        registrationEligible: false,
        allowedToContinue: true,
        accessVerified: false,
        preAuthLookupRestricted: true,
        verificationState: 'VERIFICATION_UNAVAILABLE',
        verificationDetail: 'error',
        requestStatus: null
      };
    }
  };

  const register = async (username, email, password, remember = true) => {
    const safeUsername = String(username || email?.split('@')[0] || 'User').slice(0, 80);
    // Best-effort username check when rules allow unauthenticated listing
    try {
      const usersRef = collection(db, 'users');
      const q = query(usersRef, where('username', '==', safeUsername));
      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        throw new Error('Username already taken');
      }
    } catch (err) {
      if (err?.message === 'Username already taken') {
        throw err;
      }
    }

    // Set persistence
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    syncSeqRef.current += 1;

    pendingRegistrationRef.current = {
      email: (email || '').toLowerCase(),
      username: safeUsername
    };

    try {
      let user;
      let created = false;
      try {
        user = (await createUserWithEmailAndPassword(auth, email, password)).user;
        created = true;
      } catch (error) {
        if (error.code !== 'auth/email-already-in-use') throw error;
        // A previous attempt may have created the Auth identity but failed before commit.
        user = (await signInWithEmailAndPassword(auth, email, password)).user;
      }
      try {
        const profileRef = doc(db, 'users', user.uid);
        const existingProfile = await getDoc(profileRef);
        if (!existingProfile.exists()) {
          try {
            await setDoc(profileRef, {
              username: safeUsername, email: user.email || email,
              role: 'User', colorCode: 'Red', createdAt: serverTimestamp()
            });
          } catch (error) {
            if (error.code !== 'permission-denied' || !(await getDoc(profileRef)).exists()) throw error;
            if (created) await updateDoc(profileRef, { username: safeUsername });
          }
        } else if (created) {
          await updateDoc(profileRef, { username: safeUsername });
        }
        const endpoint = resolvePreAuthEndpoint();
        if (!endpoint) throw new Error('Registration service unavailable.');
        await finishRegistration(user, endpoint);
        if (auth.currentUser?.uid !== user.uid) throw new Error('Account changed during registration.');
        pendingRegistrationRef.current = null;
        await syncUserState(user);
        return user;
      } catch (error) {
        if (auth.currentUser?.uid === user.uid) await signOut(auth);
        throw error;
      }
    } finally {
      pendingRegistrationRef.current = null;
    }
  };

  const login = async (email, password, remember = true) => {
    syncSeqRef.current += 1;
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    return userCredential.user;
  };

  const logout = async () => {
    syncSeqRef.current += 1;
    await signOut(auth);
    setCurrentUser(null);
  };

  const resetPassword = async (email) => {
    await sendPasswordResetEmail(auth, email);
  };

  const refreshUser = async () => {
    if (!auth.currentUser) return null;
    if (typeof auth.currentUser.reload === 'function') {
      await auth.currentUser.reload();
    }
    if (typeof auth.currentUser.getIdToken === 'function') {
      await auth.currentUser.getIdToken(true);
    }
    await syncUserState(auth.currentUser);
    return auth.currentUser;
  };

  const value = {
    currentUser,
    checkEmailStatus,
    register,
    login,
    logout,
    resetPassword,
    refreshUser,
    loading
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
