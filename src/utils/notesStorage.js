import { doc, getDoc, updateDoc, runTransaction, collection, onSnapshot, increment } from 'firebase/firestore';

export const EMPTY_CONTENT = '<p><br></p>';
export const STORAGE_PREFIX = 'zerocoder_notes_';
const ALLOWED_TAGS = new Set(['P', 'DIV', 'BR', 'H1', 'H2', 'H3', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'DEL', 'CODE', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'A', 'HR', 'FIGURE', 'FIGCAPTION', 'IMG']);
const BLOCK_FORMAT_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'PRE']);

export function sanitizeNoteHtml(value) {
  if (typeof document === 'undefined') {
    if (!value) return EMPTY_CONTENT;
    return String(value)
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/\s*on\w+=("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\u200B/g, '');
  }
  const parser = new DOMParser();
  const source = parser.parseFromString(String(value || EMPTY_CONTENT), 'text/html');
  const clean = document.createElement('div');

  const walk = (node, parent) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const cleanedText = (node.nodeValue || '').replace(/\u200B/g, '');
      if (cleanedText) {
        parent.appendChild(document.createTextNode(cleanedText));
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const rawTag = node.tagName.toUpperCase();
    if (!ALLOWED_TAGS.has(rawTag)) {
      [...node.childNodes].forEach((child) => walk(child, parent));
      return;
    }
    const tag = (rawTag === 'STRIKE' || rawTag === 'DEL') ? 'S' : rawTag;
    const next = document.createElement(tag.toLowerCase());
    if (tag === 'IMG') {
      const id = node.getAttribute('data-image-id');
      if (!/^([a-f0-9-]{36}|[a-f0-9]{64})$/i.test(id || '')) return;
      next.setAttribute('data-image-id', id);
      next.setAttribute('alt', (node.getAttribute('alt') || 'Note image').slice(0, 500));
      const imgWidth = Number(node.getAttribute('width'));
      if (Number.isFinite(imgWidth) && imgWidth >= 32 && imgWidth <= 2400) {
        next.setAttribute('width', String(Math.round(imgWidth)));
      }
      const imgHeight = Number(node.getAttribute('height'));
      if (Number.isFinite(imgHeight) && imgHeight >= 32 && imgHeight <= 2400) {
        next.setAttribute('height', String(Math.round(imgHeight)));
      }
      const figureHeightPx = parent.tagName === 'FIGURE' ? Number(parent.getAttribute('data-height-px')) : NaN;
      if (Number.isFinite(figureHeightPx) && figureHeightPx >= 32 && figureHeightPx <= 2400) {
        next.style.height = `${Math.round(figureHeightPx)}px`;
        next.style.width = '100%';
        next.style.objectFit = 'fill';
      }
    }
    if (tag === 'FIGURE') {
      next.setAttribute('contenteditable', 'false');
      const align = node.getAttribute('data-align');
      next.setAttribute('data-align', ['left', 'center', 'right'].includes(align) ? align : 'center');
      const width = Math.max(10, Math.min(100, Math.round(Number(node.getAttribute('data-width')) || 100)));
      next.setAttribute('data-width', String(width));
      const rawWidthPx = Number(node.getAttribute('data-width-px'));
      const rawHeightPx = Number(node.getAttribute('data-height-px'));
      if (Number.isFinite(rawWidthPx) && rawWidthPx >= 48 && rawWidthPx <= 2400) {
        const clampedWidthPx = Math.round(rawWidthPx);
        next.setAttribute('data-width-px', String(clampedWidthPx));
        next.style.width = `${clampedWidthPx}px`;
        next.style.maxWidth = '100%';
      } else {
        next.style.width = `${width}%`;
        next.style.maxWidth = '100%';
      }
      if (Number.isFinite(rawHeightPx) && rawHeightPx >= 32 && rawHeightPx <= 2400) {
        next.setAttribute('data-height-px', String(Math.round(rawHeightPx)));
      }
    }
    if (tag === 'A') {
      const href = (node.getAttribute('href') || '').trim();
      if (/^(https?:|mailto:)/i.test(href)) {
        next.setAttribute('href', href);
        next.setAttribute('target', '_blank');
        next.setAttribute('rel', 'noopener noreferrer');
      }
    }
    [...node.childNodes].forEach((child) => walk(child, next));
    if (tag === 'CODE' && !next.textContent && next.children.length === 0) return;
    parent.appendChild(next);
  };

  [...source.body.childNodes].forEach((node) => walk(node, clean));
  return clean.innerHTML || EMPTY_CONTENT;
}

function escapeHtmlText(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function splitTrailingUrlPunctuation(rawUrl) {
  let url = String(rawUrl || '');
  let trailing = '';
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (/[.,;:!?]/.test(last)) {
      trailing = last + trailing;
      url = url.slice(0, -1);
    } else if (last === ')' && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) {
      trailing = last + trailing;
      url = url.slice(0, -1);
    } else if (last === ']' && (url.match(/\[/g) || []).length < (url.match(/\]/g) || []).length) {
      trailing = last + trailing;
      url = url.slice(0, -1);
    } else {
      break;
    }
  }
  return { url, trailing };
}

export function isValidNoteUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return '';
  if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      if (!parsed.hostname) return '';
      return trimmed;
    }
    if (parsed.protocol === 'mailto:') {
      const addr = parsed.pathname || '';
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) ? trimmed : '';
    }
    return '';
  } catch {
    return '';
  }
}

export function createLinkHtml(href, label = href) {
  const valid = isValidNoteUrl(href);
  if (!valid) return escapeHtmlText(label);
  return `<a href="${escapeHtmlText(valid)}" target="_blank" rel="noopener noreferrer">${escapeHtmlText(label)}</a>`;
}

const URL_FINDER_REGEX = /(https?:\/\/[^\s<>"'`]+|mailto:[^\s<>"'`@]+@[^\s<>"'`]+\.[^\s<>"'`]+)/gi;

export function linkifyPlainTextToHtml(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n');
  let urlCount = 0;
  const htmlLines = normalized.split('\n').map((line) => {
    let result = '';
    let lastIndex = 0;
    URL_FINDER_REGEX.lastIndex = 0;
    let match;
    while ((match = URL_FINDER_REGEX.exec(line)) !== null) {
      const prefix = line.slice(lastIndex, match.index);
      if (prefix) result += escapeHtmlText(prefix);
      const { url, trailing } = splitTrailingUrlPunctuation(match[0]);
      const valid = isValidNoteUrl(url);
      if (valid) {
        result += createLinkHtml(valid, url);
        urlCount += 1;
      } else {
        result += escapeHtmlText(url);
      }
      if (trailing) result += escapeHtmlText(trailing);
      lastIndex = match.index + match[0].length;
    }
    result += escapeHtmlText(line.slice(lastIndex));
    return result;
  });
  return { html: htmlLines.join('<br>'), urlCount };
}

export function linkifyHtmlFragment(rawHtml) {
  if (typeof document === 'undefined') {
    const sanitized = sanitizeNoteHtml(rawHtml);
    return { html: sanitized, urlCount: 0 };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(rawHtml || ''), 'text/html');
  let urlCount = 0;
  const skipTags = new Set(['A', 'CODE', 'PRE', 'SCRIPT', 'STYLE']);
  const textNodes = [];

  const collect = (node, insideSkipped) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!insideSkipped && node.nodeValue) textNodes.push(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const nextSkipped = insideSkipped || skipTags.has(node.tagName.toUpperCase());
    [...node.childNodes].forEach((child) => collect(child, nextSkipped));
  };
  collect(doc.body, false);

  for (const textNode of textNodes) {
    const value = textNode.nodeValue || '';
    URL_FINDER_REGEX.lastIndex = 0;
    let match = URL_FINDER_REGEX.exec(value);
    if (!match) continue;

    URL_FINDER_REGEX.lastIndex = 0;
    const frag = doc.createDocumentFragment();
    let lastIndex = 0;
    let replacedAny = false;
    while ((match = URL_FINDER_REGEX.exec(value)) !== null) {
      const before = value.slice(lastIndex, match.index);
      if (before) frag.appendChild(doc.createTextNode(before));
      const { url, trailing } = splitTrailingUrlPunctuation(match[0]);
      const valid = isValidNoteUrl(url);
      if (valid) {
        const anchor = doc.createElement('a');
        anchor.setAttribute('href', valid);
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
        anchor.textContent = url;
        frag.appendChild(anchor);
        urlCount += 1;
        replacedAny = true;
      } else {
        frag.appendChild(doc.createTextNode(url));
      }
      if (trailing) frag.appendChild(doc.createTextNode(trailing));
      lastIndex = match.index + match[0].length;
    }
    const tail = value.slice(lastIndex);
    if (tail) frag.appendChild(doc.createTextNode(tail));
    if (replacedAny && textNode.parentNode) {
      textNode.parentNode.replaceChild(frag, textNode);
    }
  }

  return { html: sanitizeNoteHtml(doc.body.innerHTML), urlCount };
}

function getEditorRange(editor, savedRange = null) {
  if (!editor || typeof window === 'undefined') return null;
  const selection = window.getSelection();
  if (selection && selection.rangeCount > 0) {
    const current = selection.getRangeAt(0);
    if (editor.contains(current.commonAncestorContainer)) {
      return current;
    }
  }
  if (savedRange && editor.contains(savedRange.commonAncestorContainer)) {
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }
    return savedRange;
  }
  return null;
}

function setEditorRange(range) {
  if (!range || typeof window === 'undefined') return;
  const selection = window.getSelection();
  if (!selection) return;
  selection.removeAllRanges();
  selection.addRange(range);
}

function findClosestAncestorTag(node, editor, tagNames) {
  let current = node?.nodeType === 3 ? node.parentElement : node;
  while (current && current !== editor) {
    if (tagNames.has(current.tagName?.toUpperCase())) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

function findEnclosingBlock(node, editor) {
  const blockTags = new Set(['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'PRE', 'DIV', 'LI']);
  let current = node?.nodeType === 3 ? node.parentElement : node;
  let candidate = null;
  while (current && current !== editor) {
    if (blockTags.has(current.tagName?.toUpperCase())) {
      candidate = current;
      if (current.parentElement === editor || current.tagName.toUpperCase() === 'LI') {
        return current;
      }
    }
    current = current.parentElement;
  }
  return candidate;
}

function collectRangeBlocks(editor, range) {
  const blocks = [];
  const pushUnique = (el) => {
    if (el && el !== editor && !blocks.includes(el)) blocks.push(el);
  };

  if (range.collapsed) {
    let targetNode = range.startContainer;
    if (targetNode === editor) {
      targetNode = editor.childNodes[range.startOffset] || editor.childNodes[Math.max(0, range.startOffset - 1)] || null;
    }
    const block = targetNode ? findEnclosingBlock(targetNode, editor) : null;
    if (block) pushUnique(block);
    return blocks;
  }

  const startBlock = findEnclosingBlock(range.startContainer, editor);
  const endBlock = findEnclosingBlock(range.endContainer, editor);
  if (startBlock) pushUnique(startBlock);

  for (const child of [...editor.children]) {
    if (typeof range.intersectsNode === 'function' && range.intersectsNode(child)) {
      if (['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'PRE', 'DIV'].includes(child.tagName.toUpperCase())) {
        pushUnique(child);
      } else if (child.tagName.toUpperCase() === 'UL' || child.tagName.toUpperCase() === 'OL') {
        for (const li of [...child.querySelectorAll('li')]) {
          if (range.intersectsNode(li)) pushUnique(li);
        }
      }
    }
  }
  if (endBlock) pushUnique(endBlock);
  return blocks;
}

export function applyBlockFormatToEditor(editor, requestedTag, savedRange = null, { toggleToParagraph = false } = {}) {
  if (!editor || typeof document === 'undefined') return 'p';
  const normalized = String(requestedTag || 'p').replace(/[<>]/g, '').toLowerCase();
  const upperTag = normalized.toUpperCase();
  const safeTag = BLOCK_FORMAT_TAGS.has(upperTag) ? normalized : 'p';

  let range = getEditorRange(editor, savedRange);
  if (!range) {
    range = document.createRange();
    const target = editor.firstElementChild || editor;
    range.selectNodeContents(target);
    range.collapse(false);
    setEditorRange(range);
  }

  let blocks = collectRangeBlocks(editor, range);
  if (blocks.length === 0) {
    // Wrap inline/text content at caret into a block element
    const p = document.createElement(safeTag);
    const bareNodes = [...editor.childNodes].filter((n) => n.nodeType === 3 || !['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'FIGURE', 'HR'].includes(n.tagName?.toUpperCase()));
    if (bareNodes.length > 0) {
      bareNodes[0].parentNode.insertBefore(p, bareNodes[0]);
      bareNodes.forEach((n) => p.appendChild(n));
    } else {
      p.innerHTML = '<br>';
      editor.appendChild(p);
    }
    const nextRange = document.createRange();
    nextRange.selectNodeContents(p);
    nextRange.collapse(false);
    setEditorRange(nextRange);
    return safeTag;
  }

  const allSame = toggleToParagraph && blocks.every((b) => b.tagName.toLowerCase() === safeTag);
  const finalTag = allSame ? 'p' : safeTag;

  const replacementBlocks = [];
  for (const block of blocks) {
    if (block.tagName.toLowerCase() === 'li') {
      const list = block.closest('ul, ol');
      const nextEl = document.createElement(finalTag);
      while (block.firstChild) nextEl.appendChild(block.firstChild);
      if (!nextEl.firstChild) nextEl.innerHTML = '<br>';
      if (list && list.parentNode) {
        list.parentNode.insertBefore(nextEl, list.nextSibling);
        block.remove();
        if (list.children.length === 0) list.remove();
      }
      replacementBlocks.push(nextEl);
      continue;
    }

    if (block.tagName.toLowerCase() === finalTag) {
      replacementBlocks.push(block);
      continue;
    }

    const nextEl = document.createElement(finalTag);
    while (block.firstChild) nextEl.appendChild(block.firstChild);
    if (!nextEl.firstChild) nextEl.innerHTML = '<br>';
    block.parentNode.replaceChild(nextEl, block);
    replacementBlocks.push(nextEl);
  }

  if (replacementBlocks.length > 0) {
    const newRange = document.createRange();
    const first = replacementBlocks[0];
    const last = replacementBlocks[replacementBlocks.length - 1];
    if (range.collapsed) {
      newRange.selectNodeContents(last);
      newRange.collapse(false);
    } else {
      newRange.setStart(first, 0);
      newRange.setEnd(last, last.childNodes.length);
    }
    setEditorRange(newRange);
  }
  return finalTag;
}

export function toggleInlineCodeInEditor(editor, savedRange = null) {
  if (!editor || typeof document === 'undefined') return false;
  let range = getEditorRange(editor, savedRange);
  if (!range) return false;

  const startCode = findClosestAncestorTag(range.startContainer, editor, new Set(['CODE']));
  const endCode = findClosestAncestorTag(range.endContainer, editor, new Set(['CODE']));
  if (startCode && (!endCode || startCode === endCode) && !startCode.closest('pre')) {
    const parent = startCode.parentNode;
    const textContent = startCode.textContent?.replace(/\u200B/g, '') || '';
    const textNode = document.createTextNode(textContent);
    parent.replaceChild(textNode, startCode);
    const nextRange = document.createRange();
    nextRange.setStart(textNode, textContent.length);
    nextRange.setEnd(textNode, textContent.length);
    setEditorRange(nextRange);
    return false;
  }

  const codeEl = document.createElement('code');
  if (range.collapsed) {
    const zwsp = document.createTextNode('\u200B');
    codeEl.appendChild(zwsp);
    range.insertNode(codeEl);
    const nextRange = document.createRange();
    nextRange.setStart(zwsp, 1);
    nextRange.setEnd(zwsp, 1);
    setEditorRange(nextRange);
    return true;
  }

  const fragment = range.extractContents();
  codeEl.appendChild(fragment);
  range.insertNode(codeEl);
  const nextRange = document.createRange();
  nextRange.selectNodeContents(codeEl);
  setEditorRange(nextRange);
  return true;
}

export function toggleInlineTagInEditor(editor, command, tagAliases, savedRange = null) {
  if (!editor || typeof document === 'undefined') return false;
  let range = getEditorRange(editor, savedRange);
  if (!range) {
    const fallback = document.createRange();
    const target = editor.firstElementChild || editor;
    fallback.selectNodeContents(target);
    fallback.collapse(false);
    setEditorRange(fallback);
    range = fallback;
  }

  const beforeHtml = editor.innerHTML;
  if (typeof document.execCommand === 'function') {
    try {
      document.execCommand(command, false);
      if (editor.innerHTML !== beforeHtml || range.collapsed) {
        return true;
      }
    } catch {
      // Fall through to deterministic DOM toggle for environments without execCommand
    }
  }

  const aliasSet = new Set(tagAliases.map((t) => t.toUpperCase()));
  const canonical = tagAliases[0].toLowerCase();
  const startMatch = findClosestAncestorTag(range.startContainer, editor, aliasSet);
  const endMatch = findClosestAncestorTag(range.endContainer, editor, aliasSet);

  if (startMatch && (!endMatch || startMatch === endMatch)) {
    const parent = startMatch.parentNode;
    const textContent = startMatch.textContent || '';
    const textNode = document.createTextNode(textContent);
    parent.replaceChild(textNode, startMatch);
    const nextRange = document.createRange();
    if (range.collapsed) {
      nextRange.setStart(textNode, textContent.length);
      nextRange.collapse(true);
    } else {
      nextRange.selectNodeContents(textNode);
    }
    setEditorRange(nextRange);
    return false;
  }

  const wrapper = document.createElement(canonical);
  if (range.collapsed) {
    const zwsp = document.createTextNode('\u200B');
    wrapper.appendChild(zwsp);
    range.insertNode(wrapper);
    const nextRange = document.createRange();
    nextRange.setStart(zwsp, 1);
    nextRange.setEnd(zwsp, 1);
    setEditorRange(nextRange);
    return true;
  }

  wrapper.appendChild(range.extractContents());
  range.insertNode(wrapper);
  const nextRange = document.createRange();
  nextRange.selectNodeContents(wrapper);
  setEditorRange(nextRange);
  return true;
}

export function computeEditorToolbarState(editor, range = null) {
  const emptyState = {
    bold: false,
    italic: false,
    underline: false,
    strikeThrough: false,
    inlineCode: false,
    unorderedList: false,
    orderedList: false,
    blockquote: false,
    codeBlock: false,
    block: 'p'
  };
  if (!editor || typeof document === 'undefined') return emptyState;

  let activeRange = range;
  if (!activeRange && typeof window !== 'undefined') {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const candidate = sel.getRangeAt(0);
      if (editor.contains(candidate.commonAncestorContainer)) {
        activeRange = candidate;
      }
    }
  }
  if (!activeRange || !editor.contains(activeRange.commonAncestorContainer)) {
    return emptyState;
  }

  const safeQueryState = (cmd) => {
    if (typeof document.queryCommandState !== 'function') return false;
    try {
      return Boolean(document.queryCommandState(cmd));
    } catch {
      return false;
    }
  };

  let anchorNode = activeRange.startContainer;
  if (anchorNode === editor && editor.childNodes.length > 0) {
    anchorNode = editor.childNodes[Math.min(activeRange.startOffset, editor.childNodes.length - 1)];
  }
  const endNode = activeRange.collapsed
    ? anchorNode
    : (activeRange.endContainer === editor && editor.childNodes.length > 0
      ? editor.childNodes[Math.max(0, Math.min(activeRange.endOffset - 1, editor.childNodes.length - 1))]
      : activeRange.endContainer);

  const leafNodes = [];
  if (!activeRange.collapsed && typeof document.createTreeWalker === 'function') {
    const root = activeRange.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let current;
    while ((current = walker.nextNode())) {
      if (!current.nodeValue?.trim()) continue;
      if (typeof activeRange.intersectsNode === 'function' ? activeRange.intersectsNode(current) : true) {
        leafNodes.push(current);
      }
    }
  }
  const checkNodes = leafNodes.length > 0 ? leafNodes : [anchorNode, endNode].filter(Boolean);
  const allHaveTag = (tagSet) => checkNodes.length > 0 && checkNodes.every((n) => Boolean(findClosestAncestorTag(n, editor, tagSet)));
  const anyHasTag = (tagSet) => checkNodes.some((n) => Boolean(findClosestAncestorTag(n, editor, tagSet)));

  const codeBlock = anyHasTag(new Set(['PRE']));
  const blockquote = anyHasTag(new Set(['BLOCKQUOTE']));
  const unorderedList = anyHasTag(new Set(['UL']));
  const orderedList = anyHasTag(new Set(['OL']));

  let block = 'p';
  const headingEl = findClosestAncestorTag(anchorNode, editor, new Set(['H1', 'H2', 'H3', 'P']));
  if (headingEl && ['H1', 'H2', 'H3'].includes(headingEl.tagName.toUpperCase())) {
    block = headingEl.tagName.toLowerCase();
  } else if (checkNodes.length > 0) {
    const firstHeading = findClosestAncestorTag(checkNodes[0], editor, new Set(['H1', 'H2', 'H3']));
    if (firstHeading && checkNodes.every((n) => findClosestAncestorTag(n, editor, new Set(['H1', 'H2', 'H3'])) === firstHeading)) {
      block = firstHeading.tagName.toLowerCase();
    }
  }

  return {
    bold: allHaveTag(new Set(['B', 'STRONG'])) || safeQueryState('bold'),
    italic: allHaveTag(new Set(['I', 'EM'])) || safeQueryState('italic'),
    underline: allHaveTag(new Set(['U'])) || safeQueryState('underline'),
    strikeThrough: allHaveTag(new Set(['S', 'STRIKE', 'DEL'])) || safeQueryState('strikeThrough'),
    inlineCode: allHaveTag(new Set(['CODE'])) && !codeBlock,
    unorderedList: unorderedList || safeQueryState('insertUnorderedList'),
    orderedList: orderedList || safeQueryState('insertOrderedList'),
    blockquote,
    codeBlock,
    block
  };
}

export function extractImageIds(content) {
  if (!content || typeof content !== 'string') return [];
  const ids = [];
  const regex = /data-image-id=["']([a-f0-9-]{36}|[a-f0-9]{64})["']/gi;
  let match;
  while ((match = regex.exec(content)) !== null) {
    if (!ids.includes(match[1])) ids.push(match[1]);
  }
  return ids.slice(0, 200);
}

export function normalizeNote(note) {
  const now = Date.now();
  const content = sanitizeNoteHtml(note.content || EMPTY_CONTENT);
  return {
    id: String(note.id || `note-${now}-${Math.random().toString(36).slice(2, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
    title: typeof note.title === 'string' ? note.title.slice(0, 500) : 'New note',
    content,
    createdAt: Number(note.createdAt) || now,
    updatedAt: Number(note.updatedAt) || Number(note.createdAt) || now,
    tags: Array.isArray(note.tags) ? [...new Set(note.tags.filter(Boolean).map((t) => String(t).trim().slice(0, 32)))].slice(0, 20) : [],
    source: note.source && typeof note.source === 'object' ? { ...note.source } : null,
    revision: Number.isInteger(note.revision) && note.revision >= 1 ? note.revision : 1,
    imageIds: Array.isArray(note.imageIds) ? note.imageIds.slice(0, 200) : extractImageIds(content),
    deleted: Boolean(note.deleted),
    ...(note.conflictOf ? { conflictOf: String(note.conflictOf).slice(0, 128) } : {}),
    ...(note.migrationId ? { migrationId: String(note.migrationId).slice(0, 128) } : {})
  };
}

export function makeNote() {
  const now = Date.now();
  return normalizeNote({
    id: `note-${now}-${Math.random().toString(36).slice(2, 8)}`,
    title: 'New note',
    content: EMPTY_CONTENT,
    createdAt: now,
    updatedAt: now,
    tags: [],
    source: null,
    revision: 1,
    imageIds: []
  });
}

// Stand-in shown when an account has no notes loaded yet. It exists only in memory: storage and
// sync ignore it until the user edits it, otherwise every fresh browser would leave an empty note behind.
export function makePlaceholderNote() {
  return { ...makeNote(), placeholder: true };
}

export function withoutPlaceholders(notes, keepId = null) {
  const real = notes.filter((note) => !note.placeholder || note.id === keepId);
  return real.length ? real : notes;
}

export function isBlankNote(note) {
  const content = note?.content || '';
  return (!note?.title || note.title === 'New note')
    && !(note?.tags?.length)
    && !/<(img|hr)\b/i.test(content)
    && !content.replace(/<[^>]*>/g, '').replace(/&nbsp;|\u200B/g, ' ').trim();
}

export function noteStorageKey(uid) {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

// Separate prefix from STORAGE_PREFIX so it can never collide with a notes list key.
const LAST_NOTE_PREFIX = 'zerocoder_last_note_';

export function rememberLastNote(uid, noteId) {
  try {
    localStorage.setItem(`${LAST_NOTE_PREFIX}${uid || 'guest'}`, noteId);
  } catch { /* best effort: reopening falls back to the latest edited note */ }
}

// The note to reopen: the last one used in this browser, else the latest edited note with content.
export function pickNoteToReopen(uid, notes) {
  let lastId = null;
  try {
    lastId = localStorage.getItem(`${LAST_NOTE_PREFIX}${uid || 'guest'}`);
  } catch { /* storage unavailable */ }
  const last = lastId && notes.find((note) => note.id === lastId);
  if (last) return last;
  const written = notes.filter((note) => !isBlankNote(note));
  return (written.length ? written : notes)
    .reduce((latest, note) => (!latest || note.updatedAt > latest.updatedAt ? note : latest), null);
}

export function loadLocalNotes(uid) {
  try {
    const raw = localStorage.getItem(noteStorageKey(uid));
    const notes = raw ? JSON.parse(raw) : [];
    const saved = Array.isArray(notes) ? notes.map(normalizeNote).filter((n) => !n.deleted) : [];
    return saved.length ? saved : [makePlaceholderNote()];
  } catch {
    return [makePlaceholderNote()];
  }
}

export function saveLocalNotes(uid, notes) {
  try {
    localStorage.setItem(noteStorageKey(uid), JSON.stringify(notes.filter((note) => !note.placeholder)));
  } catch (err) {
    console.error('Failed to save notes locally:', err);
  }
}

const noteSyncQueues = new Map();
const sessionSyncedState = new Map();

function enqueueNoteSync(key, task) {
  const previous = noteSyncQueues.get(key) || Promise.resolve();
  const next = previous.catch(() => { }).then(task);
  const tracked = next.catch(() => { }).finally(() => {
    if (noteSyncQueues.get(key) === tracked) {
      noteSyncQueues.delete(key);
    }
  });
  noteSyncQueues.set(key, tracked);
  return next;
}

function canonicalizeValue(val) {
  if (Array.isArray(val)) return val.map(canonicalizeValue);
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (val[k] !== undefined) out[k] = canonicalizeValue(val[k]);
    }
    return out;
  }
  return val;
}

function deterministicHashHex(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + ((i & 0xff) << 3);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function buildConflictId(noteId, baseRev, title, content, tags, source) {
  const safeId = String(noteId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  const hash = deterministicHashHex(JSON.stringify([noteId, baseRev, title, content, tags, canonicalizeValue(source)]));
  return `${safeId}-conflict-${hash}`.slice(0, 128);
}

function isSameNotePayload(existing, payloadTitle, payloadContent, payloadTags, payloadSource, imageIds) {
  return (
    (existing.title || 'New note') === payloadTitle &&
    (existing.content || EMPTY_CONTENT) === payloadContent &&
    JSON.stringify(existing.tags || []) === JSON.stringify(payloadTags) &&
    JSON.stringify(canonicalizeValue(existing.source || null)) === JSON.stringify(canonicalizeValue(payloadSource)) &&
    JSON.stringify(existing.imageIds || []) === JSON.stringify(imageIds)
  );
}

export function syncNoteToFirestore(db, uid, note) {
  if (!uid || uid === 'guest' || !db || !note?.id) return Promise.resolve(note);
  const syncKey = `${uid}:${note.id}`;
  return enqueueNoteSync(syncKey, async () => {
    const imageIds = extractImageIds(note.content).slice(0, 200);
    const noteRef = doc(db, 'users', uid, 'notes', note.id);
    const payloadTitle = (note.title || 'New note').slice(0, 500);
    const payloadContent = (note.content || EMPTY_CONTENT).slice(0, 800000);
    const payloadTags = Array.isArray(note.tags) ? note.tags.slice(0, 20) : [];
    const payloadSource = note.source || null;
    const payloadCreatedAt = Number(note.createdAt) || Date.now();
    const baseRev = Number(note.revision) || 1;
    const sessionSync = sessionSyncedState.get(syncKey);
    const conflictId = buildConflictId(note.id, baseRev, payloadTitle, payloadContent, payloadTags, payloadSource);

    // Fast read-only skip when remote already matches identically (keeps same-content reads minimal).
    const preSnap = await getDoc(noteRef);
    const preExisting = preSnap.exists() ? preSnap.data() : null;
    if (preExisting && !preExisting.deleted && isSameNotePayload(preExisting, payloadTitle, payloadContent, payloadTags, payloadSource, imageIds)) {
      sessionSyncedState.set(syncKey, {
        revision: Number(preExisting.revision) || 1,
        updatedAt: Number(preExisting.updatedAt) || 0
      });
      return { ...note, ...normalizeNote(preExisting) };
    }

    // Atomic check-then-write: retries use the fixed baseRev and user payload, re-reading remote state.
    // Firestore security rules verify `revision == resource.data.revision + 1`, so an interleaved remote
    // update between tx.get and commit can surface as `permission-denied` on emulators instead of `aborted`;
    // only retry `permission-denied` when a fresh read confirms the server revision actually advanced.
    let result;
    for (let txAttempt = 1; txAttempt <= 3; txAttempt++) {
      let lastAttemptRemoteRev = 0;
      try {
        result = await runTransaction(db, async (tx) => {
          const snap = await tx.get(noteRef);
          const existing = snap.exists() ? snap.data() : null;
          lastAttemptRemoteRev = existing && !existing.deleted ? (Number(existing.revision) || 1) : 0;

          if (existing && !existing.deleted) {
            if (isSameNotePayload(existing, payloadTitle, payloadContent, payloadTags, payloadSource, imageIds)) {
              return { kind: 'same', existing };
            }

            const remoteRev = Number(existing.revision) || 1;
            const knownLocalRev = sessionSync && remoteRev <= sessionSync.revision
              ? Math.max(baseRev, sessionSync.revision)
              : baseRev;
            if (remoteRev > knownLocalRev) {
              const conflictRef = doc(db, 'users', uid, 'notes', conflictId);
              const existingConflictSnap = await tx.get(conflictRef);
              if (existingConflictSnap.exists()) {
                return {
                  kind: 'conflict',
                  existing,
                  conflictCopy: existingConflictSnap.data()
                };
              }
              const conflictPayload = {
                id: conflictId,
                ownerUid: uid,
                title: `${payloadTitle.slice(0, 480)} (Conflict copy)`,
                content: payloadContent,
                tags: payloadTags,
                source: payloadSource,
                createdAt: payloadCreatedAt,
                updatedAt: Date.now(),
                revision: 1,
                imageIds,
                conflictOf: note.id
              };
              tx.set(conflictRef, conflictPayload);
              return {
                kind: 'conflict',
                existing,
                conflictCopy: conflictPayload
              };
            }
          }

          const nextRevision = existing ? (Number(existing.revision) || 1) + 1 : 1;
          const payload = {
            id: note.id,
            ownerUid: uid,
            title: payloadTitle,
            content: payloadContent,
            tags: payloadTags,
            source: payloadSource,
            createdAt: payloadCreatedAt,
            updatedAt: Date.now(),
            revision: nextRevision,
            imageIds,
            ...(note.conflictOf ? { conflictOf: String(note.conflictOf).slice(0, 128) } : {}),
            ...(note.migrationId ? { migrationId: String(note.migrationId).slice(0, 128) } : {})
          };
          tx.set(noteRef, payload);
          return { kind: 'written', payload };
        });
        break;
      } catch (err) {
        const code = err?.code;
        const canRetryContention = code === 'aborted' || code === 'failed-precondition';
        let racedAhead = false;
        if (!canRetryContention && code === 'permission-denied' && txAttempt < 3) {
          const checkSnap = await getDoc(noteRef).catch(() => null);
          const checkRev = checkSnap?.exists() && !checkSnap.data()?.deleted ? (Number(checkSnap.data()?.revision) || 1) : 0;
          racedAhead = checkRev > lastAttemptRemoteRev;
        }
        if (txAttempt < 3 && (canRetryContention || racedAhead)) {
          continue;
        }
        throw err;
      }
    }

    if (result.kind === 'same') {
      sessionSyncedState.set(syncKey, {
        revision: Number(result.existing.revision) || 1,
        updatedAt: Number(result.existing.updatedAt) || 0
      });
      return { ...note, ...normalizeNote(result.existing) };
    }
    if (result.kind === 'conflict') {
      // Conflict copy created without adopting remote content: do not advance sessionSyncedState past local base revision.
      return {
        ...normalizeNote(result.existing),
        conflictCopy: normalizeNote(result.conflictCopy)
      };
    }

    sessionSyncedState.set(syncKey, { revision: result.payload.revision, updatedAt: result.payload.updatedAt });
    return { ...note, ...result.payload };
  });
}

export function deleteNoteInFirestore(db, uid, noteId) {
  if (!uid || uid === 'guest' || !db || !noteId) return Promise.resolve({ ok: true, skipped: true });
  return enqueueNoteSync(`${uid}:${noteId}`, async () => {
    const noteRef = doc(db, 'users', uid, 'notes', noteId);
    try {
      await updateDoc(noteRef, {
        deleted: true,
        revision: increment(1),
        updatedAt: Date.now()
      });
      return { ok: true };
    } catch (err) {
      if (err?.code === 'not-found') {
        return { ok: true, notFound: true };
      }
      console.warn('Could not soft-delete note in Firestore:', err);
      return { ok: false, error: err };
    }
  });
}

export function subscribeNotesFromFirestore(db, uid, onSync) {
  if (!uid || uid === 'guest' || !db) return () => { };
  const notesCol = collection(db, 'users', uid, 'notes');
  return onSnapshot(notesCol, (snapshot) => {
    const remoteNotes = [];
    const deletedIds = [];
    snapshot.forEach((d) => {
      const data = d.data();
      if (data.deleted) {
        deletedIds.push(data.id || d.id);
      } else {
        remoteNotes.push(normalizeNote(data));
      }
    });
    if (remoteNotes.length > 0 || deletedIds.length > 0) {
      onSync(remoteNotes, deletedIds);
    }
  }, (err) => {
    console.warn('Firestore notes subscription error:', err);
  });
}
