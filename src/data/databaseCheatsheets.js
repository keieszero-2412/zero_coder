import { CHEATSHEETS, MIDTERM_CHEATSHEETS } from './cheatsheets.js';

/**
 * Database Cheatsheet content registry.
 * Intentionally empty while Database Cheatsheet content is BLOCKED pending user-approved outline/content.
 */
export const DATABASE_MIDTERM_CHEATSHEETS = {};
export const DATABASE_FINAL_CHEATSHEETS = {};

/**
 * Resolves the cheatsheet source map for a given course and term.
 * Programming remains 100% unchanged; Database returns empty until approved content is provided.
 */
export function getCheatsheetSource(course = 'programming', term = 'final', customSources = null) {
  const normalizedTerm = term === 'mid' ? 'mid' : 'final';
  if (customSources && typeof customSources === 'object') {
    return customSources[normalizedTerm] || {};
  }
  if (course === 'database') {
    return normalizedTerm === 'mid' ? DATABASE_MIDTERM_CHEATSHEETS : DATABASE_FINAL_CHEATSHEETS;
  }
  return normalizedTerm === 'mid' ? MIDTERM_CHEATSHEETS : CHEATSHEETS;
}

/**
 * Flattens a cheatsheet source map into searchable/filterable command items.
 */
export function flattenCheatsheetSource(source = {}) {
  const items = [];
  Object.values(source || {}).forEach((lecture) => {
    (lecture.categories || []).forEach((category) => {
      (category.items || []).forEach((item) => {
        items.push({
          ...item,
          lectureId: lecture.lectureId,
          lectureTitle: lecture.title,
          categoryId: category.id,
          categoryName: category.name,
        });
      });
    });
  });
  return items;
}

