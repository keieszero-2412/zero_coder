// Holiday window in the visitor's local time: 23 Dec 2026 00:00 up to (not including) 1 Jan 2027 00:00.
const START = new Date(2026, 11, 23).getTime();
const END = new Date(2027, 0, 1).getTime();
const LIGHT_THEMES = ['daylight', 'blush', 'amber'];

export function isChristmasSeason(now = new Date()) {
  const t = now.getTime();
  return t >= START && t < END;
}

// settings.christmas: 'light' | 'dark' | 'off'. Missing means "follow the saved theme".
// settings.theme is never overwritten, so it comes back by itself after the holidays.
export function resolveTheme(settings, now = new Date()) {
  if (!isChristmasSeason(now) || settings.christmas === 'off') return settings.theme;
  if (settings.christmas === 'light' || settings.christmas === 'dark') return `christmas-${settings.christmas}`;
  return LIGHT_THEMES.includes(settings.theme) ? 'christmas-light' : 'christmas-dark';
}

export function festiveDecorEnabled(settings, now = new Date()) {
  return settings.festiveDecor !== false && isChristmasSeason(now);
}

// One-time welcome: the next visit of each account on this browser opens the home page.
// introShown also covers browsers that block storage, so nobody is sent home twice in a visit.
const introShown = new Set();
const introKey = (uid) => `zerocoder_christmas_intro_2026:${uid}`;

export function christmasIntroDue(uid, now = new Date()) {
  if (!uid || !isChristmasSeason(now) || introShown.has(uid)) return false;
  try {
    return localStorage.getItem(introKey(uid)) === null;
  } catch {
    return true;
  }
}

export function markChristmasIntroShown(uid) {
  introShown.add(uid);
  try {
    localStorage.setItem(introKey(uid), '1');
  } catch {
    // Storage is blocked; introShown still covers this visit.
  }
}
