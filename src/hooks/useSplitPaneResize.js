import { useCallback, useState } from 'react';

function clampValue(val, min, max) {
  const safeMax = Math.max(min, max);
  return Math.max(min, Math.min(safeMax, val));
}

/**
 * In-memory split pane resize hook with pointer drag, keyboard arrow/Home/End,
 * and double-click reset. Strictly session-only (no localStorage/IndexedDB).
 */
export function useSplitPaneResize({
  orientation = 'horizontal',
  initialSize,
  defaultSize = initialSize,
  min = 160,
  max = 640,
  reverse = false,
  getBounds = null,
} = {}) {
  const [size, setSize] = useState(initialSize);
  const [isDragging, setIsDragging] = useState(false);

  const resolveBounds = useCallback(() => {
    const dynamic = typeof getBounds === 'function' ? getBounds() : null;
    const minBound = Number.isFinite(dynamic?.min) ? dynamic.min : min;
    const maxBound = Number.isFinite(dynamic?.max) ? Math.max(minBound, dynamic.max) : Math.max(minBound, max);
    return { min: minBound, max: maxBound };
  }, [getBounds, min, max]);

  const clampedSize = (() => {
    const b = resolveBounds();
    return clampValue(size, b.min, b.max);
  })();

  const resetSize = useCallback(() => {
    const b = resolveBounds();
    setSize(clampValue(defaultSize, b.min, b.max));
  }, [defaultSize, resolveBounds]);

  const onPointerDown = useCallback(
    (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      const target = e.currentTarget;
      const startPos = orientation === 'vertical' ? e.clientY : e.clientX;
      const startSize = clampedSize;
      setIsDragging(true);

      const handleMove = (moveEvent) => {
        const currentPos = orientation === 'vertical' ? moveEvent.clientY : moveEvent.clientX;
        const delta = (currentPos - startPos) * (reverse ? -1 : 1);
        const b = resolveBounds();
        setSize(clampValue(startSize + delta, b.min, b.max));
      };

      const handleUp = () => {
        setIsDragging(false);
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
      };

      try {
        target.setPointerCapture?.(e.pointerId);
      } catch {
        // Synthetic mouse events in automation may lack active pointerId
      }
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleUp);
    },
    [orientation, clampedSize, reverse, resolveBounds]
  );

  const onKeyDown = useCallback(
    (e) => {
      const b = resolveBounds();
      const step = 16;
      const decKey = orientation === 'vertical' ? 'ArrowUp' : (reverse ? 'ArrowRight' : 'ArrowLeft');
      const incKey = orientation === 'vertical' ? 'ArrowDown' : (reverse ? 'ArrowLeft' : 'ArrowRight');

      if (e.key === decKey) {
        e.preventDefault();
        setSize((prev) => clampValue(prev - step, b.min, b.max));
      } else if (e.key === incKey) {
        e.preventDefault();
        setSize((prev) => clampValue(prev + step, b.min, b.max));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setSize(b.min);
      } else if (e.key === 'End') {
        e.preventDefault();
        setSize(b.max);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        resetSize();
      }
    },
    [orientation, reverse, resolveBounds, resetSize]
  );

  const bounds = resolveBounds();

  return {
    size: clampedSize,
    setSize,
    isDragging,
    resetSize,
    bounds,
    handleProps: {
      role: 'separator',
      tabIndex: 0,
      'aria-orientation': orientation === 'vertical' ? 'horizontal' : 'vertical',
      'aria-valuenow': Math.round(clampedSize),
      'aria-valuemin': Math.round(bounds.min),
      'aria-valuemax': Math.round(bounds.max),
      onPointerDown,
      onKeyDown,
      onDoubleClick: resetSize,
    },
  };
}
