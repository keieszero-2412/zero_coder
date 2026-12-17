/**
 * Custom SQLite scalar functions and Vietnamese-aware case-insensitive helper
 * registered inside the SQLite WASM Worker (and Node test harness).
 */

const UNIT_ALIASES = {
  year: 'year',
  yy: 'year',
  yyyy: 'year',
  quarter: 'quarter',
  qq: 'quarter',
  q: 'quarter',
  month: 'month',
  mm: 'month',
  m: 'month',
  day: 'day',
  dd: 'day',
  d: 'day',
  dayofyear: 'dayofyear',
  dy: 'dayofyear',
  y: 'dayofyear',
  weekday: 'weekday',
  dw: 'weekday',
  hour: 'hour',
  hh: 'hour',
  minute: 'minute',
  mi: 'minute',
  n: 'minute',
  second: 'second',
  ss: 'second',
  s: 'second',
};

export function normalizeDatePartUnit(rawUnit) {
  const key = String(rawUnit || '').trim().toLowerCase();
  return UNIT_ALIASES[key] || null;
}

function parseIsoDate(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,3}))?)?)?$/.exec(s);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    const hour = Number(m[4] || 0);
    const min = Number(m[5] || 0);
    const sec = Number(m[6] || 0);
    const ms = Number((m[7] || '0').padEnd(3, '0'));
    return new Date(Date.UTC(year, month, day, hour, min, sec, ms));
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatUtcDate(d, includeTime, forceMillis = false) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const y = d.getUTCFullYear();
  const m = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  if (!includeTime) return `${y}-${m}-${day}`;
  const hh = pad2(d.getUTCHours());
  const mm = pad2(d.getUTCMinutes());
  const ss = pad2(d.getUTCSeconds());
  const ms = d.getUTCMilliseconds();
  const base = `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
  return forceMillis || ms ? `${base}.${String(ms).padStart(3, '0')}` : base;
}

function formatLocalDateTime(d) {
  const pad2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function zcCharindex(sub, str, start = 1) {
  if (sub === null || sub === undefined || str === null || str === undefined) return null;
  const needle = String(sub).toLowerCase();
  const haystack = String(str).toLowerCase();
  const offset = Math.max(0, (Number(start) || 1) - 1);
  const idx = haystack.indexOf(needle, offset);
  return idx === -1 ? 0 : idx + 1;
}

export function zcPlus(a, b) {
  if (a === null || a === undefined || b === null || b === undefined) return null;
  const aIsNum = typeof a === 'number' || typeof a === 'bigint';
  const bIsNum = typeof b === 'number' || typeof b === 'bigint';
  if (aIsNum && bIsNum) return Number(a) + Number(b);
  if (!aIsNum && !bIsNum) return String(a) + String(b);
  const numVal = aIsNum ? Number(a) : Number(b);
  const strRaw = String(aIsNum ? b : a);
  const strTrimmed = strRaw.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(strTrimmed)) {
    throw new Error(`Conversion failed when converting the varchar value '${strRaw}' to data type numeric.`);
  }
  const parsed = Number(strTrimmed);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Conversion failed when converting the varchar value '${strRaw}' to data type numeric.`);
  }
  return numVal + parsed;
}

export function zcConcat(...args) {
  return args.map((v) => (v === null || v === undefined ? '' : String(v))).join('');
}

export function zcDatepart(unit, val) {
  const norm = normalizeDatePartUnit(unit);
  const d = parseIsoDate(val);
  if (!norm || !d) return null;
  switch (norm) {
    case 'year':
      return d.getUTCFullYear();
    case 'quarter':
      return Math.floor(d.getUTCMonth() / 3) + 1;
    case 'month':
      return d.getUTCMonth() + 1;
    case 'day':
      return d.getUTCDate();
    case 'dayofyear': {
      const start = Date.UTC(d.getUTCFullYear(), 0, 1);
      return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - start) / 86400000) + 1;
    }
    case 'weekday':
      return d.getUTCDay() + 1; // SQL Server default Sunday=1..Saturday=7
    case 'hour':
      return d.getUTCHours();
    case 'minute':
      return d.getUTCMinutes();
    case 'second':
      return d.getUTCSeconds();
    default:
      return null;
  }
}

export function zcDatediff(unit, startVal, endVal) {
  const norm = normalizeDatePartUnit(unit);
  const d1 = parseIsoDate(startVal);
  const d2 = parseIsoDate(endVal);
  if (!norm || !d1 || !d2) return null;
  switch (norm) {
    case 'year':
      return d2.getUTCFullYear() - d1.getUTCFullYear();
    case 'quarter': {
      const q1 = d1.getUTCFullYear() * 4 + Math.floor(d1.getUTCMonth() / 3);
      const q2 = d2.getUTCFullYear() * 4 + Math.floor(d2.getUTCMonth() / 3);
      return q2 - q1;
    }
    case 'month':
      return (d2.getUTCFullYear() - d1.getUTCFullYear()) * 12 + (d2.getUTCMonth() - d1.getUTCMonth());
    case 'day': {
      const day1 = Math.floor(Date.UTC(d1.getUTCFullYear(), d1.getUTCMonth(), d1.getUTCDate()) / 86400000);
      const day2 = Math.floor(Date.UTC(d2.getUTCFullYear(), d2.getUTCMonth(), d2.getUTCDate()) / 86400000);
      return day2 - day1;
    }
    case 'hour':
      return Math.floor(d2.getTime() / 3600000) - Math.floor(d1.getTime() / 3600000);
    case 'minute':
      return Math.floor(d2.getTime() / 60000) - Math.floor(d1.getTime() / 60000);
    case 'second':
      return Math.floor(d2.getTime() / 1000) - Math.floor(d1.getTime() / 1000);
    default:
      return null;
  }
}

function addUtcMonthsClamped(d, deltaMonths) {
  const copy = new Date(d.getTime());
  const origDay = copy.getUTCDate();
  const totalMonths = copy.getUTCFullYear() * 12 + copy.getUTCMonth() + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths - targetYear * 12;
  copy.setUTCFullYear(targetYear, targetMonth + 1, 0);
  copy.setUTCDate(Math.min(origDay, copy.getUTCDate()));
  return copy;
}

export function zcDateadd(unit, amount, dateVal, isStringLiteral = 0) {
  const norm = normalizeDatePartUnit(unit);
  const d = parseIsoDate(dateVal);
  const n = Number(amount);
  if (!norm || !d || !Number.isFinite(n)) return null;
  let copy = new Date(d.getTime());
  switch (norm) {
    case 'year':
      copy = addUtcMonthsClamped(d, Math.trunc(n) * 12);
      break;
    case 'quarter':
      copy = addUtcMonthsClamped(d, Math.trunc(n) * 3);
      break;
    case 'month':
      copy = addUtcMonthsClamped(d, Math.trunc(n));
      break;
    case 'day':
    case 'dayofyear':
    case 'weekday':
      copy.setUTCDate(copy.getUTCDate() + Math.trunc(n));
      break;
    case 'hour':
      copy.setUTCHours(copy.getUTCHours() + Math.trunc(n));
      break;
    case 'minute':
      copy.setUTCMinutes(copy.getUTCMinutes() + Math.trunc(n));
      break;
    case 'second':
      copy.setUTCSeconds(copy.getUTCSeconds() + Math.trunc(n));
      break;
    default:
      return null;
  }
  const hasTime =
    Boolean(isStringLiteral) ||
    ['hour', 'minute', 'second'].includes(norm) ||
    (typeof dateVal === 'string' && /[:T]/.test(dateVal));
  return formatUtcDate(copy, hasTime);
}

export function zcConvert(targetType, val, style = null, isStringLiteral = 0) {
  if (val === null || val === undefined) return null;
  const t = String(targetType || '').trim().toLowerCase();
  const s = style === null || style === undefined ? null : Number(style);

  if (t.startsWith('int') || t.startsWith('bigint') || t.startsWith('smallint') || t.startsWith('tinyint')) {
    const num = Number.parseInt(String(val), 10);
    return Number.isNaN(num) ? null : num;
  }
  if (t.startsWith('decimal') || t.startsWith('numeric') || t.startsWith('float') || t.startsWith('real') || t.startsWith('money')) {
    const num = Number(val);
    return Number.isNaN(num) ? null : num;
  }
  if (t.startsWith('date')) {
    const d = parseIsoDate(val);
    if (!d) return String(val);
    return t === 'date' ? formatUtcDate(d, false) : formatUtcDate(d, true);
  }
  // String conversion with optional T-SQL date style
  if (s === 23) {
    const d = parseIsoDate(val);
    return d ? formatUtcDate(d, false) : String(val);
  }
  if (s === 102) {
    if (isStringLiteral) return String(val);
    const d = parseIsoDate(val);
    return d ? formatUtcDate(d, false).replace(/-/g, '.') : String(val);
  }
  if (s === 120) {
    const d = parseIsoDate(val);
    return d ? formatUtcDate(d, true, false) : String(val);
  }
  if (s === 21 || s === 121) {
    const d = parseIsoDate(val);
    return d ? formatUtcDate(d, true, true) : String(val);
  }
  return String(val);
}

export function zcVnLower(val) {
  if (val === null || val === undefined) return null;
  return String(val).toLocaleLowerCase('vi-VN');
}

export function zcVnLike(pattern, value) {
  if (pattern === null || pattern === undefined || value === null || value === undefined) return 0;
  const patLower = String(pattern).toLocaleLowerCase('vi-VN');
  const valLower = String(value).toLocaleLowerCase('vi-VN');
  const regexStr =
    '^' +
    patLower
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/%/g, '[\\s\\S]*')
      .replace(/_/g, '[\\s\\S]') +
    '$';
  return new RegExp(regexStr).test(valLower) ? 1 : 0;
}

export function zcLeft(str, count) {
  if (str === null || str === undefined || count === null || count === undefined) return null;
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  return String(str).slice(0, n);
}

export function zcRight(str, count) {
  if (str === null || str === undefined || count === null || count === undefined) return null;
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  if (n === 0) return '';
  return String(str).slice(-n);
}

export function zcSubstring(str, start, len) {
  if (str === null || str === undefined || start === null || start === undefined) return null;
  const s = String(str);
  const startIdx = Math.max(0, Math.trunc(Number(start) || 1) - 1);
  if (len === undefined || len === null) return s.slice(startIdx);
  const count = Math.max(0, Math.trunc(Number(len) || 0));
  return s.slice(startIdx, startIdx + count);
}

export function zcUdfBuildIso8601Date(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return `${String(Math.trunc(y)).padStart(4, '0')}-${String(Math.trunc(m)).padStart(2, '0')}-${String(Math.trunc(d)).padStart(2, '0')}`;
}

/**
 * Register custom T-SQL compatibility scalar functions on an @sqlite.org/sqlite-wasm DB.
 */
export function registerSqliteFunctions(db) {
  const register = (name, arity, xFunc, deterministic = true) => {
    db.createFunction({ name, arity, xFunc, deterministic });
  };

  register('zc_charindex', -1, (_ctx, ...args) => zcCharindex(args[0], args[1], args[2] ?? 1));
  register('zc_concat', -1, (_ctx, ...args) => zcConcat(...args));
  register('zc_plus', 2, (_ctx, a, b) => zcPlus(a, b));
  register('zc_datepart', 2, (_ctx, unit, val) => zcDatepart(unit, val));
  register('zc_datediff', 3, (_ctx, unit, startVal, endVal) => zcDatediff(unit, startVal, endVal));
  register('zc_dateadd', -1, (_ctx, unit, amount, dateVal, isLit = 0) => zcDateadd(unit, amount, dateVal, isLit));
  register('zc_convert', -1, (_ctx, ...args) => zcConvert(args[0], args[1], args[2] ?? null, args[3] ?? 0));
  register('zc_vn_lower', 1, (_ctx, val) => zcVnLower(val));
  register('zc_vn_like', 2, (_ctx, pattern, value) => zcVnLike(pattern, value));

  // Standard T-SQL scalar functions used inside stored SQL Server views & queries
  register('year', 1, (_ctx, val) => zcDatepart('year', val));
  register('month', 1, (_ctx, val) => zcDatepart('month', val));
  register('day', 1, (_ctx, val) => zcDatepart('day', val));
  register('getdate', 0, () => formatLocalDateTime(new Date()), false);
  register('isnull', 2, (_ctx, a, b) => (a === null || a === undefined ? b : a));
  register('len', 1, (_ctx, val) => (val === null || val === undefined ? null : String(val).length));
  register('left', 2, (_ctx, str, count) => zcLeft(str, count));
  register('right', 2, (_ctx, str, count) => zcRight(str, count));
  register('charindex', -1, (_ctx, ...args) => zcCharindex(args[0], args[1], args[2] ?? 1));
  register('substring', -1, (_ctx, str, start, len) => zcSubstring(str, start, len));
  register('concat', -1, (_ctx, ...args) => zcConcat(...args));
  register('space', 1, (_ctx, n) => (n === null || n === undefined ? null : ' '.repeat(Math.max(0, Math.min(4000, Math.trunc(Number(n) || 0))))));
  register('replicate', 2, (_ctx, s, n) => (s === null || s === undefined || n === null || n === undefined ? null : String(s).repeat(Math.max(0, Math.min(4000, Math.trunc(Number(n) || 0))))));
  register('ceiling', 1, (_ctx, x) => (x === null || x === undefined ? null : Math.ceil(Number(x))));
  register('floor', 1, (_ctx, x) => (x === null || x === undefined ? null : Math.floor(Number(x))));
  register('power', 2, (_ctx, x, y) => (x === null || x === undefined || y === null || y === undefined ? null : Math.pow(Number(x), Number(y))));
  register('reverse', 1, (_ctx, s) => (s === null || s === undefined ? null : Array.from(String(s)).reverse().join('')));
  register('ltrim', 1, (_ctx, s) => (s === null || s === undefined ? null : String(s).replace(/^\s+/, '')));
  register('rtrim', 1, (_ctx, s) => (s === null || s === undefined ? null : String(s).replace(/\s+$/, '')));
  register('udfBuildISO8601Date', 3, (_ctx, y, m, d) => zcUdfBuildIso8601Date(y, m, d));
}
