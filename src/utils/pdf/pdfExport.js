async function inflateDeflate(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  throw new Error('Browser does not support WOFF font decompression (DecompressionStream).');
}

/**
 * Converts WOFF1 font bytes into an uncompressed SFNT/TTF buffer so pdf-lib embeds
 * valid TrueType data into /FontFile2 instead of raw WOFF bytes.
 */
async function ensureSfntFontBytes(fontBytes) {
  const bytes = fontBytes instanceof Uint8Array ? fontBytes : new Uint8Array(fontBytes);
  if (bytes.byteLength < 44) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // 'wOFF' = 0x774F4646
  if (view.getUint32(0, false) !== 0x774f4646) return bytes;

  const flavor = view.getUint32(4, false);
  const numTables = view.getUint16(12, false);

  const tables = [];
  for (let i = 0; i < numTables; i += 1) {
    const entryOffset = 44 + i * 20;
    const tag = view.getUint32(entryOffset, false);
    const offset = view.getUint32(entryOffset + 4, false);
    const compLength = view.getUint32(entryOffset + 8, false);
    const origLength = view.getUint32(entryOffset + 12, false);
    const origChecksum = view.getUint32(entryOffset + 16, false);

    const slice = bytes.subarray(offset, offset + compLength);
    const data = compLength < origLength ? await inflateDeflate(slice) : slice;
    tables.push({ tag, origChecksum, origLength, data });
  }

  let maxPow2 = 1;
  let entrySelector = 0;
  while (maxPow2 * 2 <= numTables) {
    maxPow2 *= 2;
    entrySelector += 1;
  }
  const searchRange = maxPow2 * 16;
  const rangeShift = numTables * 16 - searchRange;

  let dataOffset = 12 + numTables * 16;
  const tableOffsets = [];
  for (const t of tables) {
    tableOffsets.push(dataOffset);
    const paddedLen = (t.data.byteLength + 3) & ~3;
    dataOffset += paddedLen;
  }

  const out = new Uint8Array(dataOffset);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, flavor, false);
  outView.setUint16(4, numTables, false);
  outView.setUint16(6, searchRange, false);
  outView.setUint16(8, entrySelector, false);
  outView.setUint16(10, rangeShift, false);

  for (let i = 0; i < numTables; i += 1) {
    const t = tables[i];
    const dirOff = 12 + i * 16;
    outView.setUint32(dirOff, t.tag, false);
    outView.setUint32(dirOff + 4, t.origChecksum, false);
    outView.setUint32(dirOff + 8, tableOffsets[i], false);
    outView.setUint32(dirOff + 12, t.origLength, false);
    out.set(t.data, tableOffsets[i]);
  }

  return out;
}

function hexToRgb(rgb, hex, fallback = { r: 0.98, g: 0.8, b: 0.08 }) {
  if (typeof hex !== 'string') return rgb(fallback.r, fallback.g, fallback.b);
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return rgb(fallback.r, fallback.g, fallback.b);
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function canEncodeChar(font, ch) {
  if (!font) return false;
  try {
    const raw = font.embedder?.font;
    if (raw && typeof raw.hasGlyphForCodePoint === 'function') {
      const cp = ch.codePointAt(0);
      return cp !== undefined && raw.hasGlyphForCodePoint(cp);
    }
    font.widthOfTextAtSize(ch, 10);
    return true;
  } catch {
    return false;
  }
}

function pickFontForChar(ch, vnFont, latinFont) {
  if (vnFont && canEncodeChar(vnFont, ch)) return vnFont;
  if (latinFont && canEncodeChar(latinFont, ch)) return latinFont;
  return null;
}

function splitFontRuns(text, vnFont, latinFont) {
  const runs = [];
  for (const ch of text) {
    const font = pickFontForChar(ch, vnFont, latinFont);
    const safeChar = font ? ch : '?';
    const resolvedFont = font || latinFont;
    if (runs.length > 0 && runs[runs.length - 1].font === resolvedFont) {
      runs[runs.length - 1].text += safeChar;
    } else {
      runs.push({ font: resolvedFont, text: safeChar });
    }
  }
  return runs;
}

function measureMixedWidth(text, fontSize, vnFont, latinFont) {
  const runs = splitFontRuns(text, vnFont, latinFont);
  let total = 0;
  for (const run of runs) {
    total += run.font.widthOfTextAtSize(run.text, fontSize);
  }
  return total;
}

function wrapMixedLines(text, maxWidth, fontSize, vnFont, latinFont) {
  const paragraphs = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const lines = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/(\s+)/);
    let current = '';
    for (const token of words) {
      const candidate = current + token;
      if (!current || measureMixedWidth(candidate, fontSize, vnFont, latinFont) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current.trimEnd());
        current = token.trimStart();
      }
    }
    if (current) lines.push(current.trimEnd());
  }

  return lines;
}

function drawMixedTextLine(page, line, { x, y, fontSize, color, vnFont, latinFont }) {
  const runs = splitFontRuns(line, vnFont, latinFont);
  let cursorX = x;
  for (const run of runs) {
    page.drawText(run.text, {
      x: cursorX,
      y,
      size: fontSize,
      font: run.font,
      color
    });
    cursorX += run.font.widthOfTextAtSize(run.text, fontSize);
  }
}

/**
 * Exports a new, independent flattened PDF with highlights, pen strokes, and Vietnamese sticky notes.
 * Original `pdfBytes` is never mutated.
 */
export async function exportFlattenedPdf({
  pdfBytes,
  annotations = [],
  pages = null,
  vnFontBytes = null,
  latinFontBytes = null
}) {
  if (!pdfBytes || !pdfBytes.byteLength) {
    throw new Error('No source PDF bytes available for export.');
  }

  const [{ PDFDocument, StandardFonts, rgb }, fontkitMod] = await Promise.all([
    import('pdf-lib'),
    import('@pdf-lib/fontkit'),
  ]);
  const fontkit = fontkitMod.default || fontkitMod;

  const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const srcCount = srcDoc.getPageCount();
  const srcFirstSize = srcCount > 0 ? srcDoc.getPage(0).getSize() : { width: 595, height: 842 };

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const vnSfnt = vnFontBytes ? await ensureSfntFontBytes(vnFontBytes) : null;
  const latinSfnt = latinFontBytes ? await ensureSfntFontBytes(latinFontBytes) : null;

  const vnFont = vnSfnt ? await pdfDoc.embedFont(vnSfnt) : null;
  const latinFont = latinSfnt
    ? await pdfDoc.embedFont(latinSfnt)
    : await pdfDoc.embedFont(StandardFonts.Helvetica);

  const manifest = Array.isArray(pages) && pages.length > 0
    ? pages.filter((p) => p && !p.hidden)
    : Array.from({ length: srcCount }, (_, idx) => ({
        pageId: `orig-${idx + 1}`,
        kind: 'source',
        sourcePageIndex: idx + 1,
        hidden: false
      }));

  for (const entry of manifest) {
    let page;
    if (entry.kind === 'blank') {
      page = pdfDoc.addPage([srcFirstSize.width, srcFirstSize.height]);
    } else {
      const srcIdx = Number(entry.sourcePageIndex) - 1;
      if (!Number.isInteger(srcIdx) || srcIdx < 0 || srcIdx >= srcCount) continue;
      const [copied] = await pdfDoc.copyPages(srcDoc, [srcIdx]);
      page = pdfDoc.addPage(copied);
    }

    const pageAnns = annotations.filter((a) => (
      a.pageId
        ? a.pageId === entry.pageId
        : (entry.kind === 'source' && a.pageNumber === entry.sourcePageIndex)
    ));

    for (const ann of pageAnns) {
      if (ann.type === 'highlight' && ann.rect) {
        page.drawRectangle({
          x: ann.rect.x,
          y: ann.rect.y,
          width: ann.rect.width,
          height: ann.rect.height,
          color: hexToRgb(rgb, ann.color || '#facc15'),
          opacity: typeof ann.opacity === 'number' ? ann.opacity : 0.35
        });
      } else if (ann.type === 'pen' && Array.isArray(ann.points) && ann.points.length >= 2) {
        const strokeColor = hexToRgb(rgb, ann.color || '#ef4444', { r: 0.94, g: 0.27, b: 0.27 });
        const thickness = typeof ann.strokeWidth === 'number' ? ann.strokeWidth : 2;
        for (let j = 1; j < ann.points.length; j += 1) {
          page.drawLine({
            start: { x: ann.points[j - 1].x, y: ann.points[j - 1].y },
            end: { x: ann.points[j].x, y: ann.points[j].y },
            thickness,
            color: strokeColor,
            opacity: 0.95
          });
        }
      } else if (ann.type === 'text' && ann.rect && ann.text) {
        const { x, y, width, height } = ann.rect;
        const fontSize = typeof ann.fontSize === 'number' ? ann.fontSize : 12;
        const lineHeight = fontSize * 1.25;
        const maxWidth = Math.max(20, width - 4);
        const lines = wrapMixedLines(ann.text, maxWidth, fontSize, vnFont, latinFont);
        let cursorY = y + height - fontSize - 2;
        for (const line of lines) {
          if (cursorY < y + 2) break;
          drawMixedTextLine(page, line, {
            x: x + 2,
            y: cursorY,
            fontSize,
            color: hexToRgb(rgb, ann.color || '#111827', { r: 0.067, g: 0.094, b: 0.153 }),
            vnFont,
            latinFont
          });
          cursorY -= lineHeight;
        }
      } else if (ann.type === 'note' && ann.rect) {
        const { x, y, width, height } = ann.rect;
        page.drawRectangle({
          x,
          y,
          width,
          height,
          color: rgb(0.996, 0.941, 0.541),
          borderColor: rgb(0.918, 0.702, 0.031),
          borderWidth: 1,
          opacity: 0.92
        });

        if (ann.text) {
          const fontSize = 9.5;
          const lineHeight = 12;
          const padding = 6;
          const maxWidth = Math.max(20, width - padding * 2);
          const lines = wrapMixedLines(ann.text, maxWidth, fontSize, vnFont, latinFont);
          let cursorY = y + height - padding - fontSize;

          for (const line of lines) {
            if (cursorY < y + padding) break;
            if (line) {
              drawMixedTextLine(page, line, {
                x: x + padding,
                y: cursorY,
                fontSize,
                color: rgb(0.118, 0.161, 0.231),
                vnFont,
                latinFont
              });
            }
            cursorY -= lineHeight;
          }
        }
      }
    }
  }

  return pdfDoc.save();
}
