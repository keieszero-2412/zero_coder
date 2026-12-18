/**
 * Vietnamese Unicode normalization and offset-mapping utilities for PDF text search & selection.
 * Maps normalized (NFC) search offsets back to original raw PDF text offsets so highlighting
 * and selection remain accurate for precomposed (NFC), decomposed (NFD), and mixed text.
 */

const COMBINING_MARK_RE = /^[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\ufe20-\ufe2f]$/;

/**
 * Splits a raw string into base+combining-mark clusters with exact UTF-16 [start, end) spans,
 * then builds an NFC-normalized string and a per-code-unit mapping back to raw spans.
 *
 * @param {string} rawText
 * @returns {{ normalized: string, spans: Array<{ start: number, end: number }>, unmapped: boolean }}
 */
export function buildNormalizedTextMap(rawText) {
  const source = typeof rawText === 'string' ? rawText : '';
  if (!source) {
    return { normalized: '', spans: [], unmapped: false };
  }

  const clusters = [];
  let i = 0;
  while (i < source.length) {
    const start = i;
    const code = source.codePointAt(i);
    i += code > 0xffff ? 2 : 1;

    while (i < source.length && COMBINING_MARK_RE.test(source[i])) {
      i += 1;
    }
    clusters.push({ text: source.slice(start, i), start, end: i });
  }

  let normalized = '';
  const spans = [];
  let unmapped = false;

  for (const cluster of clusters) {
    const normCluster = cluster.text.normalize('NFC');
    if (!normCluster) {
      unmapped = true;
      continue;
    }
    normalized += normCluster;
    for (let k = 0; k < normCluster.length; k += 1) {
      spans.push({ start: cluster.start, end: cluster.end });
    }
  }

  return { normalized, spans, unmapped };
}

/**
 * Searches `rawText` for `query` using NFC normalization on both source and query,
 * returning match ranges in BOTH normalized coordinates and original `rawText` offsets.
 *
 * @param {string} rawText
 * @param {string} query
 * @param {{ caseSensitive?: boolean }} [options]
 * @returns {Array<{ normStart: number, normEnd: number, origStart: number, origEnd: number, matchedOriginal: string }>}
 */
export function searchWithOffsetMapping(rawText, query, options = {}) {
  const { caseSensitive = false } = options;
  const rawQuery = typeof query === 'string' ? query : '';
  if (!rawText || !rawQuery) return [];

  const normQueryRaw = rawQuery.normalize('NFC');
  if (!normQueryRaw) return [];

  const { normalized, spans } = buildNormalizedTextMap(rawText);
  if (!normalized || spans.length !== normalized.length) return [];

  const haystack = caseSensitive ? normalized : normalized.toLocaleLowerCase('vi');
  const needle = caseSensitive ? normQueryRaw : normQueryRaw.toLocaleLowerCase('vi');
  if (!needle) return [];

  const matches = [];
  let searchFrom = 0;

  while (searchFrom <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, searchFrom);
    if (idx === -1) break;

    const normStart = idx;
    const normEnd = idx + needle.length;
    const firstSpan = spans[normStart];
    const lastSpan = spans[normEnd - 1];

    if (firstSpan && lastSpan && firstSpan.start <= lastSpan.end) {
      matches.push({
        normStart,
        normEnd,
        origStart: firstSpan.start,
        origEnd: lastSpan.end,
        matchedOriginal: rawText.slice(firstSpan.start, lastSpan.end)
      });
    }

    searchFrom = normEnd > normStart ? normEnd : normStart + 1;
  }

  return matches;
}


// PDF.js textDivs include empty strings but not marked-content operators.
export function searchPageItems(items, query) {
  let text = '';
  const runs = [];
  let lineBreak = false;
  let item = 0;
  for (const part of items) {
    if (typeof part.str !== 'string') continue;
    if (part.str) {
      if (lineBreak && text && !/\s$/.test(text) && !/^\s/.test(part.str)) text += ' ';
      const start = text.length;
      text += part.str;
      runs.push({ item, start, end: text.length });
      lineBreak = false;
    }
    lineBreak ||= part.hasEOL;
    item++;
  }
  let first = 0;
  return searchWithOffsetMapping(text, query.trim()).map(({ origStart, origEnd }) => {
    while (first < runs.length && runs[first].end <= origStart) first++;
    const pieces = [];
    for (let i = first; i < runs.length && runs[i].start < origEnd; i++) {
      const run = runs[i];
      pieces.push({
        item: run.item,
        start: Math.max(0, origStart - run.start),
        end: Math.min(run.end, origEnd) - run.start
      });
    }
    return pieces;
  });
}

const documents = new WeakMap();

export function getPageText(doc, number) {
  if (!documents.has(doc)) documents.set(doc, new Map());
  const pages = documents.get(doc);
  if (!pages.has(number)) {
    pages.set(number, doc.getPage(number).then(page => page.getTextContent()).catch(error => {
      pages.delete(number);
      throw error;
    }));
  }
  return pages.get(number);
}
