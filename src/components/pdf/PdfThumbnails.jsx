import { useEffect, useRef, useState } from 'react';

function ThumbnailItem({ pdfDoc, pageNumber, isActive, onSelect }) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsVisible(entry.isIntersecting);
      },
      { rootMargin: '200px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!isVisible || !pdfDoc || !canvas) return undefined;

    let cancelled = false;
    let renderTask = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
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
  }, [isVisible, pdfDoc, pageNumber]);

  return (
    <button
      ref={containerRef}
      type="button"
      className={`zc-pdf-thumb-item ${isActive ? 'active' : ''}`}
      onClick={() => onSelect(pageNumber)}
      aria-current={isActive ? 'page' : undefined}
      aria-label={`Trang ${pageNumber}`}
    >
      <div className="zc-pdf-thumb-frame">
        {isVisible ? <canvas ref={canvasRef} className="zc-pdf-thumb-canvas" /> : <div className="zc-pdf-thumb-placeholder" />}
      </div>
      <span className="zc-pdf-thumb-label">{pageNumber}</span>
    </button>
  );
}

export function PdfThumbnails({ pdfDoc, numPages, currentPage, onSelectPage }) {
  return (
    <aside className="zc-pdf-thumbnails" aria-label="Danh sách trang PDF">
      {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNumber) => (
        <ThumbnailItem
          key={pageNumber}
          pdfDoc={pdfDoc}
          pageNumber={pageNumber}
          isActive={pageNumber === currentPage}
          onSelect={onSelectPage}
        />
      ))}
    </aside>
  );
}

