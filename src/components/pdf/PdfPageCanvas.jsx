import { useEffect, useRef, useState } from 'react';
import { computeSafeOutputScale, PDF_LIMITS } from '../../utils/pdf/pdfConfig';
import { searchWithOffsetMapping } from '../../utils/pdf/pdfUnicodeSearch';

export function PdfPageCanvas({
  pdfDoc,
  pdfjsLib,
  pageId,
  kind = 'source',
  pageNumber,
  displayNumber,
  defaultPageSize = { pdfWidth: 595, pdfHeight: 842 },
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
  const [renderState, setRenderState] = useState('idle');
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (kind === 'blank') {
      let cancelled = false;
      setRenderError(null);
      setRenderState('rendering');

      const isQuarterTurn = rotation === 90 || rotation === 270;
      const cssW = (isQuarterTurn ? defaultPageSize.pdfHeight : defaultPageSize.pdfWidth) * scale;
      const cssH = (isQuarterTurn ? defaultPageSize.pdfWidth : defaultPageSize.pdfHeight) * scale;
      setViewportSize({ width: cssW, height: cssH });

      const canvas = canvasRef.current;
      if (canvas && !cancelled) {
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        const outputScale = computeSafeOutputScale(cssW, cssH, dpr);
        canvas.width = Math.max(1, Math.floor(cssW * outputScale));
        canvas.height = Math.max(1, Math.floor(cssH * outputScale));
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        setRenderState('rendered');
      }
      if (onPageDimensions) {
        onPageDimensions({
          pageId,
          pageNumber: displayNumber,
          pdfWidth: defaultPageSize.pdfWidth,
          pdfHeight: defaultPageSize.pdfHeight,
          viewportWidth: cssW,
          viewportHeight: cssH
        });
      }
      return () => {
        cancelled = true;
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      };
    }

    if (!pdfDoc || !pdfjsLib || !pageNumber) return undefined;

    let cancelled = false;
    let renderTask = null;
    let textLayerInstance = null;
    let timeoutId = null;
    const canvasEl = canvasRef.current;

    setRenderError(null);
    setRenderState('rendering');

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const unrotatedViewport = page.getViewport({ scale: 1, rotation: 0 });
        const viewport = page.getViewport({ scale, rotation });

        setViewportSize({ width: viewport.width, height: viewport.height });
        if (onPageDimensions) {
          onPageDimensions({
            pageId,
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
        if (!ctx) throw new Error('Unable to initialize Canvas 2D context.');

        // Solid white surface fill before PDF.js rendering prevents black/transparent lower pages
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.restore();

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;
        renderTask = page.render({ canvasContext: ctx, viewport, transform });

        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = setTimeout(() => {
            try {
              renderTask?.cancel();
            } catch {
              // ignore
            }
            reject(new Error(`Page ${displayNumber || pageNumber} render timed out.`));
          }, PDF_LIMITS.PAGE_RENDER_TIMEOUT_MS);
        });

        await Promise.race([renderTask.promise, timeoutPromise]);
        clearTimeout(timeoutId);
        timeoutId = null;
        if (cancelled) return;

        const textContainer = textLayerRef.current;
        if (textContainer) {
          textContainer.innerHTML = '';
          textContainer.style.width = '';
          textContainer.style.height = '';
          textContainer.removeAttribute('data-main-rotation');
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
        if (!cancelled) {
          setRenderState('rendered');
        }
      } catch (err) {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setRenderState('error');
          setRenderError(err?.message || `Failed to render page ${displayNumber || pageNumber}.`);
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
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
      }
    };
  }, [
    pdfDoc,
    pdfjsLib,
    pageId,
    kind,
    pageNumber,
    displayNumber,
    defaultPageSize.pdfWidth,
    defaultPageSize.pdfHeight,
    scale,
    rotation,
    searchQuery,
    activeMatchIndex,
    onPageDimensions,
    onSearchMatchesCount
  ]);

  const scaleVars = {
    '--scale-factor': scale,
    '--user-unit': 1,
    '--total-scale-factor': scale,
    '--scale-round-x': '1px',
    '--scale-round-y': '1px'
  };

  return (
    <div
      className="zc-pdf-page-stage"
      data-page-id={pageId}
      data-render-state={renderState}
      style={{
        ...scaleVars,
        width: viewportSize.width || 'auto',
        height: viewportSize.height || 'auto'
      }}
    >
      <canvas ref={canvasRef} className="zc-pdf-canvas" />
      {kind !== 'blank' && (
        <div
          ref={textLayerRef}
          className="zc-pdf-text-layer"
          style={scaleVars}
        />
      )}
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
