import { useEffect, useRef, useState } from 'react';
import { computeSafeOutputScale, PDF_LIMITS } from '../../utils/pdf/pdfConfig';
import { searchWithOffsetMapping } from '../../utils/pdf/pdfUnicodeSearch';

export function PdfPageCanvas({
  pdfDoc,
  pdfjsLib,
  pageNumber,
  scale,
  rotation,
  searchQuery,
  activeMatchIndex,
  onPageDimensions,
  onSearchMatchesCount,
  children
}) {
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const [renderError, setRenderError] = useState(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!pdfDoc || !pdfjsLib || !pageNumber) return undefined;

    let cancelled = false;
    let renderTask = null;
    let textLayerInstance = null;
    let timeoutId = null;

    setRenderError(null);

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const unrotatedViewport = page.getViewport({ scale: 1, rotation: 0 });
        const viewport = page.getViewport({ scale, rotation });

        setViewportSize({ width: viewport.width, height: viewport.height });
        if (onPageDimensions) {
          onPageDimensions({
            pageNumber,
            pdfWidth: unrotatedViewport.width,
            pdfHeight: unrotatedViewport.height,
            viewportWidth: viewport.width,
            viewportHeight: viewport.height
          });
        }

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        const outputScale = computeSafeOutputScale(viewport.width, viewport.height, dpr);

        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Không khởi tạo được Canvas 2D context.');

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;
        renderTask = page.render({ canvasContext: ctx, viewport, transform });

        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = setTimeout(() => {
            try {
              renderTask?.cancel();
            } catch {
              // ignore
            }
            reject(new Error(`Render trang ${pageNumber} quá thời gian cho phép.`));
          }, PDF_LIMITS.PAGE_RENDER_TIMEOUT_MS);
        });

        await Promise.race([renderTask.promise, timeoutPromise]);
        clearTimeout(timeoutId);
        timeoutId = null;
        if (cancelled) return;

        const textContainer = textLayerRef.current;
        if (textContainer) {
          textContainer.innerHTML = '';
          const textContent = await page.getTextContent();
          if (cancelled) return;

          textLayerInstance = new pdfjsLib.TextLayer({
            textContentSource: textContent,
            container: textContainer,
            viewport
          });
          await textLayerInstance.render();

          if (!cancelled && searchQuery) {
            applySearchHighlights(textContainer, searchQuery, activeMatchIndex, onSearchMatchesCount);
          } else if (!cancelled && onSearchMatchesCount) {
            onSearchMatchesCount(0);
          }
        }
      } catch (err) {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setRenderError(err?.message || `Lỗi khi render trang ${pageNumber}.`);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
      if (textLayerInstance) {
        try {
          textLayerInstance.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pdfjsLib, pageNumber, scale, rotation, searchQuery, activeMatchIndex, onPageDimensions, onSearchMatchesCount]);

  return (
    <div
      className="zc-pdf-page-stage"
      style={{ width: viewportSize.width || 'auto', height: viewportSize.height || 'auto' }}
    >
      <canvas ref={canvasRef} className="zc-pdf-canvas" />
      <div
        ref={textLayerRef}
        className="zc-pdf-text-layer textLayer"
        style={{ '--scale-factor': scale }}
      />
      <div className="zc-pdf-overlay-layer">{children}</div>
      {renderError && (
        <div className="zc-pdf-page-error" role="alert">
          {renderError}
        </div>
      )}
    </div>
  );
}

function applySearchHighlights(container, query, activeMatchIndex, onSearchMatchesCount) {
  const spans = Array.from(container.querySelectorAll('span'));
  let totalMatches = 0;

  for (const span of spans) {
    const raw = span.textContent || '';
    if (!raw) continue;
    const matches = searchWithOffsetMapping(raw, query);
    if (!matches.length) continue;

    const fragment = document.createDocumentFragment();
    let cursor = 0;

    for (const match of matches) {
      if (match.origStart > cursor) {
        fragment.appendChild(document.createTextNode(raw.slice(cursor, match.origStart)));
      }
      const mark = document.createElement('mark');
      mark.className = totalMatches === activeMatchIndex ? 'zc-pdf-search-mark active' : 'zc-pdf-search-mark';
      mark.textContent = raw.slice(match.origStart, match.origEnd);
      fragment.appendChild(mark);
      cursor = match.origEnd;
      totalMatches += 1;
    }

    if (cursor < raw.length) {
      fragment.appendChild(document.createTextNode(raw.slice(cursor)));
    }

    span.textContent = '';
    span.appendChild(fragment);
  }

  if (onSearchMatchesCount) {
    onSearchMatchesCount(totalMatches);
  }
}

