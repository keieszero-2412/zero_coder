export const COURSES = [
  {
    id: 'programming',
    label: 'Programming',
    badge: 'ACTIVE',
    description: 'Python fundamentals, algorithms, NumPy, Pandas, and interactive Jupyter labs.'
  },
  {
    id: 'database',
    label: 'Database',
    badge: 'ACTIVE',
    description: 'Relational schemas, SQL querying, indexing, and shared PDF lecture workspace.'
  }
];

export const TOOLS_BY_TERM = {
  mid: [
    { id: 'cheatsheet', label: 'Cheatsheet', shortLabel: 'Cheatsheet' },
    { id: 'tests', label: 'Tests', shortLabel: 'Tests' }
  ],
  final: [
    { id: 'cheatsheet', label: 'Cheatsheet', shortLabel: 'Cheatsheet' },
    { id: 'tests', label: 'Tests', shortLabel: 'Tests' },
    { id: 'interactive', label: 'Learn', shortLabel: 'Learn' }
  ]
};

export const DATABASE_TOOLS_BY_TERM = {
  mid: [
    { id: 'lectures', label: 'Lectures', shortLabel: 'Lectures' },
    ...TOOLS_BY_TERM.mid,
    { id: 'interactive', label: 'Learn', shortLabel: 'Learn' }
  ],
  final: [
    { id: 'lectures', label: 'Lectures', shortLabel: 'Lectures' },
    ...TOOLS_BY_TERM.final
  ]
};

export const normalizeCourse = (rawCourse) => {
  if (!rawCourse) return null;
  const cleaned = String(rawCourse).toLowerCase().trim();
  if (cleaned === 'database' || cleaned === 'db') return 'database';
  if (cleaned === 'programming' || cleaned === 'prog' || cleaned === 'python') return 'programming';
  return null;
};

export const normalizeTerm = (rawTerm) => {
  if (!rawTerm) return null;
  const cleaned = String(rawTerm).toLowerCase().trim();
  if (cleaned === 'mid' || cleaned === 'mid-term' || cleaned === 'midterm') return 'mid';
  if (
    cleaned === 'final' ||
    cleaned === 'final-term' ||
    cleaned === 'finalterm' ||
    cleaned === 'last' ||
    cleaned === 'last-term' ||
    cleaned === 'lastterm'
  ) {
    return 'final';
  }
  return null;
};

export const getToolsForTerm = (term, course = 'programming') => {
  const normalizedTerm = normalizeTerm(term) || 'mid';
  const normalizedCourse = normalizeCourse(course) || 'programming';
  if (normalizedCourse === 'database') {
    return DATABASE_TOOLS_BY_TERM[normalizedTerm] || DATABASE_TOOLS_BY_TERM.mid;
  }
  return TOOLS_BY_TERM[normalizedTerm] || TOOLS_BY_TERM.mid;
};

export const DESTINATION_METADATA = {
  'programming:mid:cheatsheet': {
    course: 'programming',
    courseLabel: 'Programming',
    term: 'mid',
    termLabel: 'Mid-term',
    tool: 'cheatsheet',
    toolLabel: 'Cheatsheet',
    pathLabel: 'Programming / Mid-term / Cheatsheet',
    title: 'Mid-term Programming Cheatsheet',
    subtitle: 'Quick-reference syntax cards, runnable examples, and common pitfalls across Topics 1–7',
    badge: '84 Cards',
    isEmptyScaffold: false
  },
  'programming:mid:tests': {
    course: 'programming',
    courseLabel: 'Programming',
    term: 'mid',
    termLabel: 'Mid-term',
    tool: 'tests',
    toolLabel: 'Tests',
    pathLabel: 'Programming / Mid-term / Tests',
    title: 'Mid-term Programming Tests & Practice',
    subtitle: 'Mock Tests 1–4 and core Python coding exercises with instant Pyodide grading',
    badge: 'Mid-term',
    isEmptyScaffold: false
  },
  'programming:final:cheatsheet': {
    course: 'programming',
    courseLabel: 'Programming',
    term: 'final',
    termLabel: 'Final-term',
    tool: 'cheatsheet',
    toolLabel: 'Cheatsheet',
    pathLabel: 'Programming / Final-term / Cheatsheet',
    title: 'Final-term Programming Cheatsheet',
    subtitle: 'Comprehensive reference for Python OOP, Exceptions, File I/O, NumPy, Pandas & SQL',
    badge: 'Reference',
    isEmptyScaffold: false
  },
  'programming:final:tests': {
    course: 'programming',
    courseLabel: 'Programming',
    term: 'final',
    termLabel: 'Final-term',
    tool: 'tests',
    toolLabel: 'Tests',
    pathLabel: 'Programming / Final-term / Tests',
    title: 'Final-term Programming Tests & Quizzes',
    subtitle: 'Final-term Test 1, Mock Tests, Summer Course Test, Lecture Quizzes & Coding Practice',
    badge: 'Final-term',
    isEmptyScaffold: false
  },
  'programming:final:interactive': {
    course: 'programming',
    courseLabel: 'Programming',
    term: 'final',
    termLabel: 'Final-term',
    tool: 'interactive',
    toolLabel: 'Learn',
    pathLabel: 'Programming / Final-term / Learn',
    title: 'Final-term Interactive Learning Notebooks',
    subtitle: 'Hands-on runnable Jupyter Notebooks (.ipynb) with live Pyodide execution and AI tutor',
    badge: '15 Labs',
    isEmptyScaffold: false
  },
  'database:lectures': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'lectures',
    toolLabel: 'Lectures',
    pathLabel: 'Database / Lectures',
    title: 'Database Lectures',
    subtitle: 'Shared published PDF lecture slides and notes for Database Systems.',
    badge: 'PDF Lectures',
    isEmptyScaffold: false
  },
  'database:mid:lectures': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'lectures',
    toolLabel: 'Lectures',
    pathLabel: 'Database / Lectures',
    title: 'Database Lectures',
    subtitle: 'Shared published PDF lecture slides and notes for Database Systems.',
    badge: 'PDF Lectures',
    isEmptyScaffold: false
  },
  'database:final:lectures': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'lectures',
    toolLabel: 'Lectures',
    pathLabel: 'Database / Lectures',
    title: 'Database Lectures',
    subtitle: 'Shared published PDF lecture slides and notes for Database Systems.',
    badge: 'PDF Lectures',
    isEmptyScaffold: false
  },
  'database:cheatsheet': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'cheatsheet',
    toolLabel: 'Cheatsheet',
    pathLabel: 'Database / Cheatsheet',
    title: 'Database Systems & T-SQL Cheatsheet',
    subtitle: 'Source-backed quick reference across Lectures 01–11: Data Modeling, Normalization, Data Warehouse & T-SQL.',
    badge: '11 Lectures',
    isEmptyScaffold: false
  },
  'database:mid:cheatsheet': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'cheatsheet',
    toolLabel: 'Cheatsheet',
    pathLabel: 'Database / Cheatsheet',
    title: 'Database Systems & T-SQL Cheatsheet',
    subtitle: 'Source-backed quick reference across Lectures 01–11: Data Modeling, Normalization, Data Warehouse & T-SQL.',
    badge: '11 Lectures',
    isEmptyScaffold: false
  },
  'database:mid:tests': {
    course: 'database',
    courseLabel: 'Database',
    term: 'mid',
    termLabel: 'Mid-term',
    tool: 'tests',
    toolLabel: 'Tests',
    pathLabel: 'Database / Mid-term / Tests',
    title: 'Database Mid-term Tests',
    subtitle: 'Database workspace is ready for future content.',
    emptyMessage: 'No tests available yet.',
    scaffoldDir: 'public/database/mid-term/tests',
    badge: 'Empty Scaffold',
    isEmptyScaffold: true
  },
  'database:final:cheatsheet': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'cheatsheet',
    toolLabel: 'Cheatsheet',
    pathLabel: 'Database / Cheatsheet',
    title: 'Database Systems & T-SQL Cheatsheet',
    subtitle: 'Source-backed quick reference across Lectures 01–11: Data Modeling, Normalization, Data Warehouse & T-SQL.',
    badge: '11 Lectures',
    isEmptyScaffold: false
  },
  'database:final:tests': {
    course: 'database',
    courseLabel: 'Database',
    term: 'final',
    termLabel: 'Final-term',
    tool: 'tests',
    toolLabel: 'Tests',
    pathLabel: 'Database / Final-term / Tests',
    title: 'Database Final-term Tests',
    subtitle: 'Mock Test 1 — 15 SQL coding questions on AdventureWorks with live in-browser execution & result-set checking.',
    badge: 'Mock Test 1',
    isEmptyScaffold: false
  },
  'database:interactive': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'interactive',
    toolLabel: 'Learn',
    pathLabel: 'Database / Learn',
    title: 'Database SQL Playground',
    subtitle: 'Interactive T-SQL sandbox powered by in-browser SQLite WASM.',
    badge: 'SQL Lab',
    isEmptyScaffold: false
  },
  'database:mid:interactive': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'interactive',
    toolLabel: 'Learn',
    pathLabel: 'Database / Learn',
    title: 'Database SQL Playground',
    subtitle: 'Interactive T-SQL sandbox powered by in-browser SQLite WASM.',
    badge: 'SQL Lab',
    isEmptyScaffold: false
  },
  'database:final:interactive': {
    course: 'database',
    courseLabel: 'Database',
    term: null,
    termLabel: 'Shared',
    tool: 'interactive',
    toolLabel: 'Learn',
    pathLabel: 'Database / Learn',
    title: 'Database SQL Playground',
    subtitle: 'Interactive T-SQL sandbox powered by in-browser SQLite WASM.',
    badge: 'SQL Lab',
    isEmptyScaffold: false
  }
};

export const resolveValidTool = (term, requestedTool, course = 'programming') => {
  const normalizedTerm = normalizeTerm(term) || 'mid';
  const normalizedCourse = normalizeCourse(course) || 'programming';
  const cleaned = String(requestedTool || '').toLowerCase().trim();
  if (cleaned === 'lecture' || cleaned === 'lectures') {
    return normalizedCourse === 'database' ? 'lectures' : 'cheatsheet';
  }
  if (cleaned === 'cheatsheets') {
    return 'cheatsheet';
  }
  if (cleaned === 'test' || cleaned === 'exams' || cleaned === 'practice') {
    return 'tests';
  }
  if (cleaned === 'learning' || cleaned === 'notebooks' || cleaned === 'interactive-learning' || cleaned === 'learn' || cleaned === 'sql') {
    if (normalizedCourse === 'database') return 'interactive';
    return normalizedTerm === 'final' ? 'interactive' : 'tests';
  }
  const allowed = getToolsForTerm(normalizedTerm, normalizedCourse);
  if (allowed.some((t) => t.id === cleaned)) {
    return cleaned;
  }
  return 'tests';
};

export const getDestinationMeta = (courseOrTerm, termOrTool, maybeTool) => {
  let c = 'programming';
  let t = 'mid';
  let tl = 'tests';

  if (maybeTool !== undefined) {
    c = normalizeCourse(courseOrTerm) || 'programming';
    t = normalizeTerm(termOrTool) || 'mid';
    tl = resolveValidTool(t, maybeTool, c);
  } else {
    t = normalizeTerm(courseOrTerm) || 'mid';
    tl = resolveValidTool(t, termOrTool, c);
  }
  if (c === 'database' && (tl === 'lectures' || tl === 'interactive' || tl === 'cheatsheet')) {
    return DESTINATION_METADATA[`database:${tl}`];
  }
  return (
    DESTINATION_METADATA[`${c}:${t}:${tl}`] ||
    DESTINATION_METADATA[`programming:${t}:${tl}`] ||
    DESTINATION_METADATA['programming:mid:tests']
  );
};

export const getDestinationUrl = (courseOrTerm, termOrTool, maybeToolOrParams = {}, extraParams = {}) => {
  let c = 'programming';
  let t = 'mid';
  let tl = 'tests';
  let paramsObj = {};

  if (typeof maybeToolOrParams === 'string') {
    c = normalizeCourse(courseOrTerm) || 'programming';
    t = normalizeTerm(termOrTool) || 'mid';
    tl = resolveValidTool(t, maybeToolOrParams, c);
    paramsObj = extraParams || {};
  } else {
    c = 'programming';
    t = normalizeTerm(courseOrTerm) || 'mid';
    tl = resolveValidTool(t, termOrTool, c);
    paramsObj = maybeToolOrParams || {};
  }

  const params = new URLSearchParams();
  params.set('course', c);
  if (!(c === 'database' && (tl === 'lectures' || tl === 'interactive' || tl === 'cheatsheet'))) {
    params.set('term', t);
  }
  params.set('tool', tl);
  Object.entries(paramsObj).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      params.set(k, String(v));
    }
  });
  return `/?${params.toString()}`;
};

export const getDestinationSearchEntries = () => {
  const entries = [];
  const seenIds = new Set();
  Object.entries(DESTINATION_METADATA).forEach(([key, meta]) => {
    if (
      key === 'database:mid:lectures' ||
      key === 'database:final:lectures' ||
      key === 'database:mid:interactive' ||
      key === 'database:final:interactive' ||
      key === 'database:mid:cheatsheet' ||
      key === 'database:final:cheatsheet'
    ) {
      return;
    }
    const id =
      meta.course === 'database' &&
      (meta.tool === 'lectures' || meta.tool === 'interactive' || meta.tool === 'cheatsheet')
        ? `dest:database:${meta.tool}`
        : `dest:${meta.course}:${meta.term}:${meta.tool}`;
    if (seenIds.has(id)) return;
    seenIds.add(id);
    entries.push({
      id,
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
  return entries;
};

