import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  COURSES,
  TOOLS_BY_TERM,
  DATABASE_TOOLS_BY_TERM,
  getToolsForTerm,
  DESTINATION_METADATA,
  normalizeCourse,
  normalizeTerm,
  resolveValidTool,
  getDestinationMeta,
  getDestinationUrl
} from '../utils/termRouting.js';

export {
  COURSES,
  TOOLS_BY_TERM,
  DATABASE_TOOLS_BY_TERM,
  getToolsForTerm,
  DESTINATION_METADATA,
  normalizeCourse,
  normalizeTerm,
  resolveValidTool,
  getDestinationMeta,
  getDestinationUrl
};

const TermContext = createContext();

export const useTerm = () => useContext(TermContext);

/**
 * Build path-grouped searchable items across Programming (real content) and Database (scaffold destinations only).
 */
export const buildSearchIndex = ({
  midtermCheatsheets = {},
  finalCheatsheets = {},
  lecturesManifest = [],
  problems = [],
  has2809Access = false
}) => {
  const items = [];
  const seenIds = new Set();

  const pushItem = (entry) => {
    if (!entry || !entry.id || seenIds.has(entry.id)) return;
    seenIds.add(entry.id);
    items.push(entry);
  };

  // 1. Course Workspace Destinations (Programming + Database)
  Object.entries(DESTINATION_METADATA).forEach(([key, meta]) => {
    if (
      key === 'database:mid:lectures' ||
      key === 'database:final:lectures' ||
      key === 'database:mid:interactive' ||
      key === 'database:final:interactive'
    ) {
      return;
    }
    pushItem({
      id: meta.course === 'database' && (meta.tool === 'lectures' || meta.tool === 'interactive')
        ? `dest:database:${meta.tool}`
        : `dest:${meta.course}:${meta.term}:${meta.tool}`,
      course: meta.course,
      courseLabel: meta.courseLabel,
      term: meta.term,
      termLabel: meta.termLabel,
      tool: meta.tool,
      toolLabel: meta.toolLabel,
      groupPath: meta.pathLabel,
      title: meta.title,
      subtitle: meta.isEmptyScaffold ? meta.emptyMessage : meta.subtitle,
      badge: meta.badge,
      path: getDestinationUrl(meta.course, meta.term, meta.tool),
      isDestination: true,
      isEmptyScaffold: meta.isEmptyScaffold,
      keywords: `${meta.courseLabel} ${meta.termLabel} ${meta.toolLabel} ${meta.title} ${meta.subtitle}`.toLowerCase()
    });
  });

  // 2. Programming / Mid-term / Cheatsheet (Topics 1–7 & syntax cards)
  Object.values(midtermCheatsheets).forEach((topic) => {
    const totalCmds = (topic.categories || []).reduce((acc, c) => acc + (c.items?.length || 0), 0);
    pushItem({
      id: `prog:mid:cs:topic:${topic.lectureId}`,
      course: 'programming',
      courseLabel: 'Programming',
      term: 'mid',
      termLabel: 'Mid-term',
      tool: 'cheatsheet',
      toolLabel: 'Cheatsheet',
      groupPath: 'Programming / Mid-term / Cheatsheet',
      title: topic.title,
      subtitle: `${totalCmds} syntax commands — ${topic.subtitle || ''}`,
      badge: topic.lectureId,
      path: getDestinationUrl('programming', 'mid', 'cheatsheet', { filter: topic.lectureId }),
      keywords: `programming mid-term cheatsheet ${topic.lectureId} ${topic.title} ${topic.subtitle || ''}`.toLowerCase()
    });

    (topic.categories || []).forEach((cat) => {
      (cat.items || []).forEach((cmd, idx) => {
        pushItem({
          id: `prog:mid:cs:cmd:${topic.lectureId}:${cat.id}:${idx}`,
          course: 'programming',
          courseLabel: 'Programming',
          term: 'mid',
          termLabel: 'Mid-term',
          tool: 'cheatsheet',
          toolLabel: 'Cheatsheet',
          groupPath: 'Programming / Mid-term / Cheatsheet',
          title: `${cmd.title} (${cmd.syntax})`,
          subtitle: `${topic.title.split(':')[0]} • ${cat.name}`,
          badge: 'Syntax',
          path: getDestinationUrl('programming', 'mid', 'cheatsheet', { filter: topic.lectureId }),
          keywords: `programming mid-term cheatsheet ${topic.lectureId} ${cat.name} ${cmd.title} ${cmd.syntax} ${cmd.description || ''}`.toLowerCase()
        });
      });
    });
  });

  // 3. Programming / Final-term / Cheatsheet (Lectures 5–12 & syntax cards)
  Object.values(finalCheatsheets).forEach((sheet) => {
    const totalCmds = (sheet.categories || []).reduce((acc, c) => acc + (c.items?.length || 0), 0);
    pushItem({
      id: `prog:final:cs:sheet:${sheet.lectureId}`,
      course: 'programming',
      courseLabel: 'Programming',
      term: 'final',
      termLabel: 'Final-term',
      tool: 'cheatsheet',
      toolLabel: 'Cheatsheet',
      groupPath: 'Programming / Final-term / Cheatsheet',
      title: sheet.title,
      subtitle: `${totalCmds} reference commands — ${sheet.subtitle || ''}`,
      badge: sheet.lectureId,
      path: getDestinationUrl('programming', 'final', 'cheatsheet', { filter: sheet.lectureId }),
      keywords: `programming final-term cheatsheet ${sheet.lectureId} ${sheet.title} ${sheet.subtitle || ''}`.toLowerCase()
    });

    (sheet.categories || []).forEach((cat) => {
      (cat.items || []).forEach((cmd, idx) => {
        pushItem({
          id: `prog:final:cs:cmd:${sheet.lectureId}:${cat.id}:${idx}`,
          course: 'programming',
          courseLabel: 'Programming',
          term: 'final',
          termLabel: 'Final-term',
          tool: 'cheatsheet',
          toolLabel: 'Cheatsheet',
          groupPath: 'Programming / Final-term / Cheatsheet',
          title: `${cmd.title} (${cmd.syntax})`,
          subtitle: `${sheet.lectureId} • ${cat.name}`,
          badge: 'Syntax',
          path: getDestinationUrl('programming', 'final', 'cheatsheet', { filter: sheet.lectureId }),
          keywords: `programming final-term cheatsheet ${sheet.lectureId} ${cat.name} ${cmd.title} ${cmd.syntax} ${cmd.description || ''}`.toLowerCase()
        });
      });
    });
  });

  // 4. Programming / Final-term / Learn (Notebooks from lectures.json)
  if (Array.isArray(lecturesManifest)) {
    lecturesManifest.forEach((lecture) => {
      (lecture.notebooks || []).forEach((nb) => {
        pushItem({
          id: `prog:final:nb:${lecture.id}:${nb.id}`,
          course: 'programming',
          courseLabel: 'Programming',
          term: 'final',
          termLabel: 'Final-term',
          tool: 'interactive',
          toolLabel: 'Learn',
          groupPath: 'Programming / Final-term / Learn',
          title: nb.title,
          subtitle: `${lecture.id}: ${nb.description || lecture.title}`,
          badge: 'Notebook',
          path: `/learn/${lecture.id}/${nb.id}`,
          keywords: `programming final-term interactive learning learn notebook ${lecture.id} ${lecture.title} ${nb.title} ${nb.description || ''}`.toLowerCase()
        });
      });
    });
  }

  // 5. Programming / Mid-term & Final-term / Tests (Problems from ProblemsContext)
  if (Array.isArray(problems)) {
    problems.forEach((prob) => {
      const catLower = (prob.category || '').toLowerCase();
      if (catLower.includes('2809') && !has2809Access) return;
      const isFinal = catLower.includes('last-term') || catLower.includes('final');
      const termId = isFinal ? 'final' : 'mid';
      const termLabel = isFinal ? 'Final-term' : 'Mid-term';
      const displayCat = (prob.category || 'Practice').replace(/^Last-term/i, 'Final-term');

      pushItem({
        id: `prog:${termId}:test:${prob.id}`,
        course: 'programming',
        courseLabel: 'Programming',
        term: termId,
        termLabel,
        tool: 'tests',
        toolLabel: 'Tests',
        groupPath: `Programming / ${termLabel} / Tests`,
        title: prob.title,
        subtitle: `${displayCat}${prob.subCategory ? ` • ${prob.subCategory}` : ''}`,
        badge: prob.type === 'multiple_choice' ? 'Quiz' : 'Code',
        path: `/workspace/${prob.id}`,
        keywords: `programming ${termLabel} tests problem ${prob.title} ${displayCat} ${prob.subCategory || ''}`.toLowerCase()
      });
    });
  }

  return items;
};

/**
 * Filter and group search results by logical breadcrumb path (Course / Term / Tool).
 */
export const queryGroupedSearchResults = (allItems, rawQuery, limit = 18) => {
  const q = String(rawQuery || '').trim().toLowerCase();
  let matched = [];

  if (!q) {
    // When empty query, return the 10 core course/term/tool destinations + top notebooks/tests
    matched = allItems.filter((item) => item.isDestination).slice(0, 10);
  } else {
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const item of allItems) {
      if (tokens.every((tk) => item.keywords.includes(tk))) {
        let score = 0;
        const titleLower = item.title.toLowerCase();
        const pathLower = item.groupPath.toLowerCase();
        if (titleLower === q) score += 100;
        else if (titleLower.startsWith(q)) score += 60;
        else if (titleLower.includes(q)) score += 35;
        if (pathLower.includes(q)) score += 25;
        if (item.isDestination) score += 15;
        scored.push({ item, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    matched = scored.slice(0, limit).map((s) => s.item);
  }

  const groupsMap = new Map();
  const flatItems = [];

  matched.forEach((item) => {
    if (!groupsMap.has(item.groupPath)) {
      groupsMap.set(item.groupPath, {
        groupPath: item.groupPath,
        course: item.course,
        termLabel: item.termLabel,
        tool: item.tool,
        toolLabel: item.toolLabel,
        items: []
      });
    }
    const flatIndex = flatItems.length;
    const enriched = { ...item, flatIndex };
    groupsMap.get(item.groupPath).items.push(enriched);
    flatItems.push(enriched);
  });

  return {
    groups: Array.from(groupsMap.values()),
    flatItems
  };
};

const RECENT_STORAGE_KEY = 'zc_recent_activities_v2';

export const getRecentActivities = () => {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
};

export const recordRecentActivity = (activity) => {
  if (!activity || !activity.id || !activity.title) return;
  try {
    const existing = getRecentActivities().filter((item) => item.id !== activity.id);
    const next = [
      {
        ...activity,
        timestamp: Date.now()
      },
      ...existing
    ].slice(0, 6);
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
};

export const TermProvider = ({ children }) => {
  const [activeCourse, setActiveCourseState] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const urlCourse = normalizeCourse(params.get('course'));
    if (urlCourse) return urlCourse;
    const saved = normalizeCourse(localStorage.getItem('active_course'));
    return saved || 'programming';
  });

  const [activeTerm, setActiveTermState] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const urlTerm = normalizeTerm(params.get('term'));
    if (urlTerm) return urlTerm;
    const saved = normalizeTerm(localStorage.getItem('active_term'));
    return saved || 'mid';
  });

  const [activeTool, setActiveToolState] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const initialCourse =
      normalizeCourse(params.get('course')) ||
      normalizeCourse(localStorage.getItem('active_course')) ||
      'programming';
    const initialTerm =
      normalizeTerm(params.get('term')) ||
      normalizeTerm(localStorage.getItem('active_term')) ||
      'mid';
    const urlTool = params.get('tool');
    if (urlTool) return resolveValidTool(initialTerm, urlTool, initialCourse);
    const savedTool = localStorage.getItem('active_tool');
    return resolveValidTool(initialTerm, savedTool || 'tests', initialCourse);
  });

  // Animated ZeroCoder Logo Transition state
  const [logoTransition, setLogoTransition] = useState({
    active: false,
    label: '',
    key: 0
  });
  const transitionTimerRef = useRef(null);

  const triggerLogoTransition = useCallback((label = 'Initializing Workspace') => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current);
    }

    if (prefersReducedMotion) {
      // Respect prefers-reduced-motion: immediate non-blocking state
      setLogoTransition({ active: false, label, key: Date.now() });
      return;
    }

    const nextKey = Date.now();
    setLogoTransition({
      active: true,
      label,
      key: nextKey
    });

    transitionTimerRef.current = setTimeout(() => {
      setLogoTransition((prev) => (prev.key === nextKey ? { ...prev, active: false } : prev));
    }, 280);
  }, []);

  // Trigger Login -> Home boot transition if sessionStorage flag was set during login
  useEffect(() => {
    try {
      const loginBoot = sessionStorage.getItem('zc_login_boot_transition');
      if (loginBoot === '1') {
        sessionStorage.removeItem('zc_login_boot_transition');
        triggerLogoTransition('ZeroCoder Home');
      }
    } catch {
      // Ignore sessionStorage errors
    }
    return () => {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }
    };
  }, [triggerLogoTransition]);

  const setActiveCourse = useCallback((newCourse) => {
    const normalized = normalizeCourse(newCourse) || 'programming';
    setActiveCourseState(normalized);
    localStorage.setItem('active_course', normalized);
  }, []);

  const setActiveTerm = useCallback((newTerm) => {
    const normalized = normalizeTerm(newTerm) || 'mid';
    setActiveTermState(normalized);
    localStorage.setItem('active_term', normalized);
    setActiveToolState((prevTool) => {
      const nextTool = resolveValidTool(normalized, prevTool, activeCourse);
      localStorage.setItem('active_tool', nextTool);
      return nextTool;
    });
  }, [activeCourse]);

  const setActiveTool = useCallback((newTool, targetTerm, targetCourse) => {
    setActiveTermState((currentTerm) => {
      const termToUse = normalizeTerm(targetTerm) || currentTerm || 'mid';
      const courseToUse = normalizeCourse(targetCourse) || activeCourse || 'programming';
      const validTool = resolveValidTool(termToUse, newTool, courseToUse);
      setActiveToolState(validTool);
      localStorage.setItem('active_tool', validTool);
      return currentTerm;
    });
  }, [activeCourse]);

  useEffect(() => {
    const normalizedCourse = normalizeCourse(activeCourse) || 'programming';
    localStorage.setItem('active_course', normalizedCourse);
    const normalizedTerm = normalizeTerm(activeTerm) || 'mid';
    localStorage.setItem('active_term', normalizedTerm);
    const validTool = resolveValidTool(normalizedTerm, activeTool, normalizedCourse);
    if (validTool !== activeTool) {
      setActiveToolState(validTool);
    }
    localStorage.setItem('active_tool', validTool);
  }, [activeCourse, activeTerm, activeTool]);

  const contextValue = useMemo(
    () => ({
      activeCourse,
      setActiveCourse,
      activeTerm,
      setActiveTerm,
      activeTool,
      setActiveTool,
      logoTransition,
      triggerLogoTransition
    }),
    [
      activeCourse,
      setActiveCourse,
      activeTerm,
      setActiveTerm,
      activeTool,
      setActiveTool,
      logoTransition,
      triggerLogoTransition
    ]
  );

  return (
    <TermContext.Provider value={contextValue}>
      {children}
    </TermContext.Provider>
  );
};
