const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'rect',
  'line',
  'polyline',
  'polygon',
  'circle',
  'ellipse',
  'path',
  'text',
  'tspan',
  'defs',
  'marker',
  'title',
]);

const FORBIDDEN_CONTAINER_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'style',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'xmlns',
  'width',
  'height',
  'viewbox',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'text-anchor',
  'dominant-baseline',
  'font-family',
  'font-size',
  'font-weight',
  'text-decoration',
  'transform',
]);

const SVG_TO_REACT_PROP = {
  viewbox: 'viewBox',
  'stroke-width': 'strokeWidth',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'fill-opacity': 'fillOpacity',
  'stroke-opacity': 'strokeOpacity',
  'text-anchor': 'textAnchor',
  'dominant-baseline': 'dominantBaseline',
  'font-family': 'fontFamily',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'text-decoration': 'textDecoration',
};

export function stripRawMarkupFromText(rawText) {
  if (rawText === null || rawText === undefined) return '';
  return String(rawText)
    .replace(/```(?:svg|html|xml)?[\s\S]*?```/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/?(?:svg|g|rect|line|polyline|polygon|circle|ellipse|path|text|tspan|defs|marker|div|img|script|foreignObject)\b[^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeInlineMarkdown(rawText) {
  const cleaned = stripRawMarkupFromText(rawText);
  if (!cleaned) return [];

  const tokens = [];
  const re = /`([^`\n]+?)`|\*\*(?=\S)([^*\n]*?\S|\S)\*\*|\*(?=\S)([^*\n]*?\S|\S)\*/g;
  let lastIndex = 0;
  let match;

  while ((match = re.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: cleaned.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      tokens.push({ type: 'code', text: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'bold', text: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'italic', text: match[3] });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < cleaned.length) {
    tokens.push({ type: 'text', text: cleaned.slice(lastIndex) });
  }
  return tokens;
}

function parseAttributes(attrText) {
  const attrs = {};
  if (!attrText) return attrs;
  const attrRe = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = attrRe.exec(attrText)) !== null) {
    const rawName = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : (m[3] || '');
    if (rawName.startsWith('on')) continue;
    if (/^\s*javascript:/i.test(val) || /data:text\/html/i.test(val)) continue;
    if (!ALLOWED_SVG_ATTRS.has(rawName)) continue;
    attrs[rawName] = val;
  }
  return attrs;
}

export function parseSanitizedSvgTree(svgHtml) {
  if (!svgHtml || typeof svgHtml !== 'string') return null;
  // Strip forbidden container blocks completely before tokenizing
  let cleaned = svgHtml;
  for (const tag of FORBIDDEN_CONTAINER_TAGS) {
    cleaned = cleaned.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), '');
    cleaned = cleaned.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), '');
  }

  const root = { tag: '__root__', attrs: {}, children: [] };
  const stack = [root];
  const tokenRe = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)([^>]*?)(\/?)>|([^<]+)/g;
  let match;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match[5] !== undefined) {
      const textVal = match[5];
      if (textVal && stack.length > 1) {
        stack[stack.length - 1].children.push(textVal);
      }
      continue;
    }

    const isClose = match[1] === '/';
    const tagLower = match[2].toLowerCase();
    const attrText = match[3] || '';
    const isSelfClose = match[4] === '/';

    if (!ALLOWED_SVG_TAGS.has(tagLower)) {
      continue;
    }

    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tag === tagLower) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const node = {
      tag: tagLower,
      attrs: parseAttributes(attrText),
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    if (!isSelfClose) {
      stack.push(node);
    }
  }

  const svgNode = root.children.find((c) => typeof c === 'object' && c.tag === 'svg');
  return svgNode || null;
}

export function toReactSvgProps(attrs = {}) {
  const out = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'xmlns') continue;
    const propName = SVG_TO_REACT_PROP[k] || k;
    out[propName] = v;
  }
  return out;
}

function escapeXmlAttr(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeSvgNode(node) {
  if (typeof node === 'string') {
    return node.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  const attrStr = Object.entries(node.attrs || {})
    .map(([k, v]) => ` ${SVG_TO_REACT_PROP[k] === 'viewBox' ? 'viewBox' : k}="${escapeXmlAttr(v)}"`)
    .join('');
  if (!node.children || node.children.length === 0) {
    return `<${node.tag}${attrStr} />`;
  }
  return `<${node.tag}${attrStr}>${node.children.map(serializeSvgNode).join('')}</${node.tag}>`;
}

export function sanitizeSvgMarkup(svgHtml) {
  const tree = parseSanitizedSvgTree(svgHtml);
  return tree ? serializeSvgNode(tree) : '';
}
