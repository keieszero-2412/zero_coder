/**
 * Bidirectional coordinate transforms between viewport (CSS pixels, top-left origin)
 * and PDF user-space (points, bottom-left origin on unrotated page).
 * Ensures annotations preserve exact positions across zoom, rotation, DPR, and export.
 */

export function clampNumber(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function normalizeRotation(rotation) {
  const r = Number(rotation) || 0;
  return ((r % 360) + 360) % 360;
}

/**
 * Converts a viewport CSS-pixel point (vx, vy) to PDF user-space (x, y).
 */
export function viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation }) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const ux = vx / safeScale;
  const uy = vy / safeScale;
  const rot = normalizeRotation(rotation);

  let x = ux;
  let y = pdfHeight - uy;

  if (rot === 90) {
    x = uy;
    y = ux;
  } else if (rot === 180) {
    x = pdfWidth - ux;
    y = uy;
  } else if (rot === 270) {
    x = pdfWidth - uy;
    y = pdfHeight - ux;
  }

  return {
    x: clampNumber(x, 0, pdfWidth),
    y: clampNumber(y, 0, pdfHeight)
  };
}

/**
 * Converts a PDF user-space point (x, y) to viewport CSS pixels (vx, vy).
 */
export function pdfPointToViewport({ x, y, pdfWidth, pdfHeight, scale, rotation }) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const rot = normalizeRotation(rotation);

  let ux = x;
  let uy = pdfHeight - y;

  if (rot === 90) {
    ux = y;
    uy = x;
  } else if (rot === 180) {
    ux = pdfWidth - x;
    uy = y;
  } else if (rot === 270) {
    ux = pdfHeight - y;
    uy = pdfWidth - x;
  }

  return {
    vx: ux * safeScale,
    vy: uy * safeScale
  };
}

/**
 * Converts a viewport rectangle { vx, vy, vWidth, vHeight } to normalized PDF user-space rect { x, y, width, height }.
 */
export function viewportRectToPdfRect({ vx, vy, vWidth, vHeight, pdfWidth, pdfHeight, scale, rotation }) {
  const p1 = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
  const p2 = viewportPointToPdf({
    vx: vx + vWidth,
    vy: vy + vHeight,
    pdfWidth,
    pdfHeight,
    scale,
    rotation
  });

  const x = Math.min(p1.x, p2.x);
  const y = Math.min(p1.y, p2.y);
  const width = Math.abs(p2.x - p1.x);
  const height = Math.abs(p2.y - p1.y);

  return { x, y, width, height };
}

/**
 * Converts a PDF user-space rectangle { x, y, width, height } to viewport CSS-pixel rect { vx, vy, vWidth, vHeight }.
 */
export function pdfRectToViewportRect({ x, y, width, height, pdfWidth, pdfHeight, scale, rotation }) {
  const p1 = pdfPointToViewport({ x, y, pdfWidth, pdfHeight, scale, rotation });
  const p2 = pdfPointToViewport({
    x: x + width,
    y: y + height,
    pdfWidth,
    pdfHeight,
    scale,
    rotation
  });

  return {
    vx: Math.min(p1.vx, p2.vx),
    vy: Math.min(p1.vy, p2.vy),
    vWidth: Math.abs(p2.vx - p1.vx),
    vHeight: Math.abs(p2.vy - p1.vy)
  };
}

