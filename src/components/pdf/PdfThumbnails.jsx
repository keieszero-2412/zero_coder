import { useEffect, useRef } from 'react';

function ThumbnailItem({ pdfDoc, pageEntry, displayNumber, isActive, shouldRenderCanvas, onSelect }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!shouldRenderCanvas || !pdfDoc || !canvas || pageEntry.kind === 'blank') return undefined;

    let cancelled = false;
    let renderTask = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageEntry.sourcePageIndex);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = 128;
        const scale = targetWidth / Math.max(1, baseViewport.width);
        const viewport = page.getViewport({ scale });

        if (cancelled) return;
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') {
          // Thumbnail failure should not crash the workspace
        }
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [shouldRenderCanvas, pdfDoc, pageEntry.kind, pageEntry.sourcePageIndex]);

  return (
    <button
      type="button"
      className={`zc-pdf-thumb-item ${isActive ? 'active' : ''}`}
      onClick={() => onSelect(displayNumber)}
      aria-current={isActive ? 'page' : undefined}
      aria-label={`Page ${displayNumber}${pageEntry.kind === 'blank' ? ' (Blank)' : ''}`}
    >
      <div className="zc-pdf-thumb-frame">
        {pageEntry.kind === 'blank' ? (
          <div className="zc-pdf-thumb-placeholder zc-pdf-thumb-blank">Blank</div>
        ) : shouldRenderCanvas ? (
          <canvas ref={canvasRef} className="zc-pdf-thumb-canvas" />
        ) : (
          <div className="zc-pdf-thumb-placeholder">{displayNumber}</div>
        )}
      </div>
      <span className="zc-pdf-thumb-label">{displayNumber}</span>
    </button>
  );
}

export function PdfThumbnails({ pdfDoc, pages = [], numPages = 0, currentPage, onSelectPage }) {
  const entries = pages.length > 0
    ? pages
    : Array.from({ length: numPages }, (_, idx) => ({
        pageId: `orig-${idx + 1}`,
        kind: 'source',
        sourcePageIndex: idx + 1
      }));

  return (
    <aside className="zc-pdf-thumbnails" aria-label="PDF pages list">
      {entries.map((entry, idx) => {
        const displayNumber = idx + 1;
        const shouldRenderCanvas = displayNumber === currentPage;
        return (
          <ThumbnailItem
            key={entry.pageId}
            pdfDoc={pdfDoc}
            pageEntry={entry}
            displayNumber={displayNumber}
            isActive={displayNumber === currentPage}
            shouldRenderCanvas={shouldRenderCanvas}
            onSelect={onSelectPage}
          />
        );
      })}
    </aside>
  );
}
