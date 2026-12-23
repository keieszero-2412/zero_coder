// Holiday window in the visitor's local time: 23 Dec 2026 00:00 up to (not including) 2 Jan 2027 00:00.
const START = new Date(2026, 11, 23).getTime();
const END = new Date(2027, 0, 2).getTime();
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
