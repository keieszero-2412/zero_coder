import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { collection, getDocs, query, orderBy } from 'firebase/firestore';
import { db } from '../config/firebase';

const ProblemsContext = createContext();

export function useProblems() {
  return useContext(ProblemsContext);
}

const CACHE_VERSION = 'v18_debug_problems';

export function shouldAutoLoadProblems(pathname = '', search = '') {
  const path = String(pathname || '');
  if (path.startsWith('/auth') || path.startsWith('/unauthorized')) {
    return false;
  }
  const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const course = String(params.get('course') || '').trim().toLowerCase();
  if (course === 'database') {
    return false;
  }
  return true;
}

export function ProblemsProvider({ children }) {
  // Initialize from localStorage for instant load (SWR pattern)
  const [problems, setProblems] = useState(() => {
    try {
      const version = localStorage.getItem('problems_cache_version');
      if (version === CACHE_VERSION) {
        const cached = localStorage.getItem('cached_problems');
        if (cached) {
          return JSON.parse(cached);
        }
      } else {
        // Version mismatch — clear stale cache but don't block load
        localStorage.removeItem('cached_problems');
        localStorage.setItem('problems_cache_version', CACHE_VERSION);
      }
    } catch (e) {
      console.error('Failed to parse cached problems', e);
    }
    return [];
  });

  const [isLoading, setIsLoading] = useState(() => {
    if (problems.length > 0) return false;
    if (typeof window === 'undefined') return false;
    return shouldAutoLoadProblems(window.location.pathname, window.location.search);
  });
  const [isFetching, setIsFetching] = useState(false);
  const fetchPromiseRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const ensureProblemsLoaded = useCallback(() => {
    if (fetchPromiseRef.current) return fetchPromiseRef.current;

    if (problems.length === 0 && isMountedRef.current) {
      setIsLoading(true);
    }
    if (isMountedRef.current) {
      setIsFetching(true);
    }

    const run = (async () => {
      try {
        let fetchedProblems = [];

        try {
          const q = query(collection(db, 'problems'), orderBy('order', 'asc'));
          const querySnapshot = await getDocs(q);
          querySnapshot.forEach((doc) => {
            fetchedProblems.push(doc.data());
          });
        } catch (dbErr) {
          console.warn("Could not query DB directly, falling back to local problems.json:", dbErr);
        }

        // Always fetch local problems.json and merge quiz data from it
        try {
          const res = await fetch('/problems.json');
          if (res.ok) {
            const localData = await res.json();
            if (localData && localData.length > 0) {
              if (fetchedProblems.length === 0) {
                fetchedProblems = localData;
              } else {
                // For quiz/MCQ problems, prefer the local version (has latest question format)
                const localMap = new Map(localData.map(p => [String(p.id), p]));
                fetchedProblems = fetchedProblems.map(p => {
                  const localP = localMap.get(String(p.id));
                  if (localP && (localP.type === 'multiple_choice' || localP.questions || String(localP.id) === 'final_mock_4' || String(localP.id).startsWith('final_2809_test_'))) {
                    return localP;
                  }
                  return p;
                });
                // Add any problems from local that don't exist in Firestore
                const fetchedIds = new Set(fetchedProblems.map(p => String(p.id)));
                const missing = localData.filter(p => !fetchedIds.has(String(p.id)));
                if (missing.length > 0) {
                  fetchedProblems = [...fetchedProblems, ...missing];
                }
              }
            }
          }
        } catch (e) {
          console.error("Local fetch failed:", e);
        }

        if (isMountedRef.current) {
          setProblems(fetchedProblems);
          if (fetchedProblems.length > 0) {
            localStorage.setItem('cached_problems', JSON.stringify(fetchedProblems));
            localStorage.setItem('problems_cache_version', CACHE_VERSION);
          }
          setIsLoading(false);
          setIsFetching(false);
        }
        return fetchedProblems;
      } catch (err) {
        console.error("Failed to fetch problems:", err);
        fetchPromiseRef.current = null;
        if (isMountedRef.current) {
          setIsLoading(false);
          setIsFetching(false);
        }
        return [];
      }
    })();

    fetchPromiseRef.current = run;
    return run;
  }, [problems.length]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (shouldAutoLoadProblems(window.location.pathname, window.location.search)) {
      ensureProblemsLoaded();
    }

    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        ensureProblemsLoaded();
      }
    };
    const onGlobalClick = (e) => {
      const target = e.target;
      if (target?.closest?.('.zc-search-trigger, [aria-label*="Quick Jump" i], [aria-label*="Search" i]')) {
        ensureProblemsLoaded();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onGlobalClick, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onGlobalClick, true);
    };
  }, [ensureProblemsLoaded]);

  return (
    <ProblemsContext.Provider value={{ problems, isLoading, isFetching, ensureProblemsLoaded }}>
      {children}
    </ProblemsContext.Provider>
  );
}
