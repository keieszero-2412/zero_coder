/**
 * Safe PDF.js configuration, input validation, and evidence-based resource limits.
 * Does NOT load pdf.sandbox.mjs or execute embedded PDF JavaScript / XFA.
 */

export const PDF_LIMITS = {
  MAX_FILE_BYTES: 50 * 1024 * 1024, // 50 MiB
  MAX_PAGES: 300,
  MAX_ANNOTATIONS: 5000,
  MAX_WORKSPACE_BYTES: 20 * 1024 * 1024, // 20 MiB
  MAX_IMPORT_BYTES: 10 * 1024 * 1024, // 10 MiB
  MAX_CANVAS_PIXELS: 16_777_216, // 4096 x 4096
  MAX_IMAGE_SIZE: 16_777_216,
  PAGE_RENDER_TIMEOUT_MS: 15_000,
  MIN_ZOOM: 0.5,
  MAX_ZOOM: 2.5
};

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

/**
 * Validates raw PDF bytes before passing them to PDF.js.
 * Checks non-empty, max size, and %PDF- magic header (within first 1024 bytes per PDF spec).
 *
 * @param {Uint8Array | ArrayBuffer} input
 * @returns {Uint8Array}
 */
export function validatePdfBytes(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : null;

  if (!bytes || bytes.byteLength === 0) {
    throw new Error('File PDF rỗng hoặc không hợp lệ.');
  }
  if (bytes.byteLength > PDF_LIMITS.MAX_FILE_BYTES) {
    throw new Error(`File PDF vượt quá giới hạn ${Math.round(PDF_LIMITS.MAX_FILE_BYTES / (1024 * 1024))} MiB.`);
  }

  const scanLimit = Math.min(bytes.byteLength - PDF_MAGIC.length, 1024);
  let foundHeader = false;
  for (let offset = 0; offset <= scanLimit; offset += 1) {
    if (PDF_MAGIC.every((b, idx) => bytes[offset + idx] === b)) {
      foundHeader = true;
      break;
    }
  }
  if (!foundHeader) {
    throw new Error('Nội dung file không có chữ ký PDF hợp lệ (%PDF-).');
  }

  return bytes;
}

let workerConfigured = false;

/**
 * Dynamically imports pdfjs-dist and configures its dedicated module worker
 * without interfering with the Pyodide Shared Web Worker singleton.
 */
export async function loadPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  if (!workerConfigured && typeof window !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    workerConfigured = true;
  }
  return pdfjsLib;
}

/**
 * Opens a PDF document with unsafe features disabled (no XFA, no JS sandbox, bounded image size).
 *
 * @param {Uint8Array} bytes
 */
export async function openSafePdfDocument(bytes) {
  const validated = validatePdfBytes(bytes);
  const pdfjsLib = await loadPdfJs();
  // Pass a copy so PDF.js worker transfer cannot detach the caller's original buffer
  const workerCopy = new Uint8Array(validated);

  const loadingTask = pdfjsLib.getDocument({
    data: workerCopy,
    enableXfa: false,
    maxImageSize: PDF_LIMITS.MAX_IMAGE_SIZE,
    useSystemFonts: false,
    stopAtErrors: true
  });

  const pdfDoc = await loadingTask.promise;
  if (pdfDoc.numPages > PDF_LIMITS.MAX_PAGES) {
    await loadingTask.destroy();
    throw new Error(`Tài liệu có ${pdfDoc.numPages} trang, vượt quá giới hạn ${PDF_LIMITS.MAX_PAGES} trang.`);
  }

  return { pdfDoc, pdfjsLib, loadingTask };
}

/**
 * Computes a clamped pixel ratio so canvas dimensions never exceed MAX_CANVAS_PIXELS.
 */
export function computeSafeOutputScale(cssWidth, cssHeight, desiredDpr) {
  const safeDpr = Number.isFinite(desiredDpr) && desiredDpr > 0 ? desiredDpr : 1;
  const totalCssPixels = Math.max(1, cssWidth * cssHeight);
  const maxDpr = Math.sqrt(PDF_LIMITS.MAX_CANVAS_PIXELS / totalCssPixels);
  return Math.max(0.5, Math.min(safeDpr, maxDpr));
}

