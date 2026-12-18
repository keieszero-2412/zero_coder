import { useEffect, useRef } from 'react';

export function PdfThumbnails({ pdfDoc, pages = [], numPages = 0, currentPage, onSelectPage, rotation = 0 }) {
  const rootRef = useRef(null);
  // The mounted canvas is the cache. Keys survive inserting/deleting other pages.
  const cache = useRef(new WeakMap());
  useEffect(() => {
    const root = rootRef.current;
    if (!pdfDoc || !root) return;
    const waiting = new Set();
    const active = new Map();
    let stopped = false;

    async function paint(canvas) {
      const index = Number(canvas.dataset.source);
      const page = await pdfDoc.getPage(index);
      if (stopped) return;
      const base = page.getViewport({ scale: 1, rotation });
      canvas.parentElement.style.aspectRatio = base.width + ' / ' + base.height;
      const viewport = page.getViewport({ scale: 128 / base.width, rotation });
      canvas.width = 128;
      canvas.height = Math.max(1, Math.round(viewport.height));
      const task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      active.set(canvas, task);
      await task.promise;
      if (stopped) return;
      cache.current.set(canvas, { pdfDoc, index, rotation });
      canvas.dataset.state = 'ready';
      observer.unobserve(canvas);
    }

    function drain() {
      while (!stopped && active.size < 3 && waiting.size) {
        const canvas = waiting.values().next().value;
        waiting.delete(canvas);
        active.set(canvas, null);
        canvas.dataset.state = 'rendering';
        paint(canvas).catch(() => {
          if (!stopped) canvas.dataset.state = 'error';
        }).finally(() => {
          active.delete(canvas);
          drain();
        });
      }
    }

    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting && !active.has(target) && target.dataset.state !== 'ready') waiting.add(target);
        else waiting.delete(target);
      }
      drain();
    }, { root, rootMargin: root.clientHeight + 'px ' + root.clientWidth + 'px' });

    for (const canvas of root.querySelectorAll('canvas')) {
      const previous = cache.current.get(canvas);
      if (previous?.pdfDoc === pdfDoc && previous.rotation === rotation &&
          previous.index === Number(canvas.dataset.source)) continue;
      cache.current.delete(canvas);
      canvas.dataset.state = 'pending';
      canvas.parentElement.style.removeProperty('aspect-ratio');
      canvas.width = canvas.height = 1;
      observer.observe(canvas);
    }
    return () => {
      stopped = true;
      observer.disconnect();
      for (const task of active.values()) task?.cancel();
    };
  }, [pdfDoc, rotation, pages, numPages]);

  const entries = pages.length ? pages : Array.from({ length: numPages }, (_, i) => ({
    pageId: 'orig-' + (i + 1), sourcePageIndex: i + 1
  }));
  return (
    <aside ref={rootRef} className="zc-pdf-thumbnails" aria-label="PDF pages list">
      {entries.map((entry, i) => (
        <button
          type="button"
          key={entry.pageId}
          className={`zc-pdf-thumb-item ${currentPage === i + 1 ? 'active' : ''}`}
          onClick={() => onSelectPage(i + 1)}
          aria-current={currentPage === i + 1 ? 'page' : undefined}
          aria-label={`Page ${i + 1}${entry.kind === 'blank' ? ' (Blank)' : ''}`}
        >
          <div className="zc-pdf-thumb-frame">
            {entry.kind === 'blank'
              ? <div className="zc-pdf-thumb-placeholder zc-pdf-thumb-blank">Blank</div>
              : <canvas className="zc-pdf-thumb-canvas" data-source={entry.sourcePageIndex} />}
          </div>
          <span className="zc-pdf-thumb-label">{i + 1}</span>
        </button>
      ))}
    </aside>
  );
}
