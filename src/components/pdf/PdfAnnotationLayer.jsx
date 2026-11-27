import { useRef, useState } from 'react';
import { StickyNote } from 'lucide-react';
import {
  pdfPointToViewport,
  pdfRectToViewportRect,
  viewportPointToPdf,
  viewportRectToPdfRect
} from '../../utils/pdf/pdfCoordinates';

function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ann-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function pointToSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestAnnotation(ann, pt, scale) {
  const hitPad = 8 / Math.max(0.5, scale);
  if (ann.type === 'pen' && Array.isArray(ann.points) && ann.points.length >= 2) {
    const threshold = Math.max(hitPad, (ann.strokeWidth || 2) * 2.5);
    for (let i = 1; i < ann.points.length; i += 1) {
      const a = ann.points[i - 1];
      const b = ann.points[i];
      if (pointToSegmentDistance(pt.x, pt.y, a.x, a.y, b.x, b.y) <= threshold) {
        return true;
      }
    }
    return false;
  }
  if (ann.rect) {
    const { x, y, width, height } = ann.rect;
    return (
      pt.x >= x - hitPad &&
      pt.x <= x + width + hitPad &&
      pt.y >= y - hitPad &&
      pt.y <= y + height + hitPad
    );
  }
  return false;
}

/**
 * Overlay annotation layer rendered in PDF user-space coordinates, keyed by stable pageId.
 * All text is rendered strictly as plain text (no innerHTML / dangerouslySetInnerHTML).
 */
export function PdfAnnotationLayer({
  pageId,
  pageNumber,
  pdfWidth,
  pdfHeight,
  scale,
  rotation,
  activeTool,
  activeColor = '#facc15',
  activeStrokeWidth = 2,
  annotations = [],
  selectedId,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onStrokeStateChange
}) {
  const layerRef = useRef(null);
  const [draftRect, setDraftRect] = useState(null);
  const [draftPen, setDraftPen] = useState(null);
  const [dragState, setDragState] = useState(null);
  const [erasing, setErasing] = useState(false);

  if (!pdfWidth || !pdfHeight) return null;

  const pageAnnotations = annotations.filter((a) => (
    a.pageId ? a.pageId === pageId : a.pageNumber === pageNumber
  ));
  // In 'select' and 'pan' modes, the background layer lets pointer events pass through to PDF.js TextLayer.
  const isLayerInteractive = activeTool === 'highlight' || activeTool === 'pen' || activeTool === 'note' || activeTool === 'text' || activeTool === 'eraser';
  const isDrawingSurface = activeTool === 'highlight' || activeTool === 'pen' || activeTool === 'eraser' || Boolean(dragState);

  const getLocalPoint = (e) => {
    const rect = layerRef.current.getBoundingClientRect();
    return {
      vx: e.clientX - rect.left,
      vy: e.clientY - rect.top
    };
  };

  const eraseAtViewportPoint = (vx, vy) => {
    const pt = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
    for (let i = pageAnnotations.length - 1; i >= 0; i -= 1) {
      const ann = pageAnnotations[i];
      if (hitTestAnnotation(ann, pt, scale)) {
        onDeleteAnnotation?.(ann.id);
        return true;
      }
    }
    return false;
  };

  const handlePointerDown = (e) => {
    if (!isLayerInteractive) return;
    if (e.target.closest('[data-ann-control="true"]')) return;

    const { vx, vy } = getLocalPoint(e);

    if (activeTool === 'eraser') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setErasing(true);
      eraseAtViewportPoint(vx, vy);
      return;
    }

    if (activeTool === 'note') {
      const pt = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
      const pinSize = 24;
      const newNote = {
        id: makeId(),
        type: 'note',
        pageId,
        pageNumber,
        rect: {
          x: Math.max(0, Math.min(pdfWidth - pinSize, pt.x - pinSize / 2)),
          y: Math.max(0, Math.min(pdfHeight - pinSize, pt.y - pinSize / 2)),
          width: pinSize,
          height: pinSize
        },
        text: '',
        color: '#fef08a'
      };
      onAddAnnotation?.(newNote);
      onSelectAnnotation?.(newNote.id);
      return;
    }

    if (activeTool === 'text') {
      const pt = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
      const width = Math.min(200, Math.max(120, pdfWidth * 0.3));
      const height = 42;
        const newText = {
        id: makeId(),
        type: 'text',
        pageId,
        pageNumber,
        rect: {
          x: Math.max(0, Math.min(pdfWidth - width, pt.x)),
          y: Math.max(0, Math.min(pdfHeight - height, pt.y - height / 2)),
          width,
          height
        },
        text: '',
        fontSize: 12,
        color: activeColor === '#facc15' ? '#111827' : activeColor
      };
      onAddAnnotation?.(newText);
      onSelectAnnotation?.(newText.id);
      return;
    }

    if (activeTool === 'highlight') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDraftRect({ startVx: vx, startVy: vy, curVx: vx, curVy: vy });
      return;
    }

    if (activeTool === 'pen') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const pt = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
      setDraftPen({ points: [pt] });
      onStrokeStateChange?.(true);
    }
  };

  const handlePointerMove = (e) => {
    const { vx, vy } = getLocalPoint(e);

    if (erasing && activeTool === 'eraser') {
      eraseAtViewportPoint(vx, vy);
      return;
    }

    if (draftRect) {
      setDraftRect((prev) => (prev ? { ...prev, curVx: vx, curVy: vy } : null));
      return;
    }

    if (draftPen) {
      const pt = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
      setDraftPen((prev) => (prev ? { points: [...prev.points, pt] } : null));
      return;
    }

    if (dragState) {
      const ann = pageAnnotations.find((a) => a.id === dragState.id);
      if (!ann || !ann.rect) return;
      const startPdf = viewportPointToPdf({
        vx: dragState.startVx,
        vy: dragState.startVy,
        pdfWidth,
        pdfHeight,
        scale,
        rotation
      });
      const curPdf = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
      const dx = curPdf.x - startPdf.x;
      const dy = curPdf.y - startPdf.y;

      if (dragState.mode === 'move') {
        onUpdateAnnotation?.(ann.id, {
          rect: {
            ...dragState.origRect,
            x: Math.max(0, Math.min(pdfWidth - dragState.origRect.width, dragState.origRect.x + dx)),
            y: Math.max(0, Math.min(pdfHeight - dragState.origRect.height, dragState.origRect.y + dy))
          }
        });
      } else if (dragState.mode === 'resize') {
        const nextW = Math.max(20, Math.min(pdfWidth - dragState.origRect.x, dragState.origRect.width + dx));
        const nextH = Math.max(14, Math.min(pdfHeight - dragState.origRect.y, dragState.origRect.height - dy));
        onUpdateAnnotation?.(ann.id, {
          rect: {
            ...dragState.origRect,
            width: nextW,
            height: nextH
          }
        });
      }
    }
  };

  const handlePointerUp = () => {
    if (erasing) {
      setErasing(false);
    }

    if (draftRect) {
      const vx = Math.min(draftRect.startVx, draftRect.curVx);
      const vy = Math.min(draftRect.startVy, draftRect.curVy);
      const vWidth = Math.abs(draftRect.curVx - draftRect.startVx);
      const vHeight = Math.abs(draftRect.curVy - draftRect.startVy);
      setDraftRect(null);

      if (vWidth >= 6 && vHeight >= 6) {
        const rect = viewportRectToPdfRect({
          vx,
          vy,
          vWidth,
          vHeight,
          pdfWidth,
          pdfHeight,
          scale,
          rotation
        });
        const newHighlight = {
          id: makeId(),
          type: 'highlight',
          pageId,
          pageNumber,
          rect,
          color: activeColor,
          opacity: 0.35
        };
        onAddAnnotation?.(newHighlight);
        onSelectAnnotation?.(newHighlight.id);
      }
    }

    if (draftPen) {
      const points = draftPen.points;
      setDraftPen(null);
      onStrokeStateChange?.(false);
      if (points.length >= 2) {
        const newStroke = {
          id: makeId(),
          type: 'pen',
          pageId,
          pageNumber,
          points,
          color: activeColor === '#facc15' ? '#ef4444' : activeColor,
          strokeWidth: activeStrokeWidth
        };
        onAddAnnotation?.(newStroke);
        onSelectAnnotation?.(newStroke.id);
      }
    }

    if (dragState) {
      setDragState(null);
    }
  };

  return (
    <div
      ref={layerRef}
      className={`zc-pdf-ann-layer ${isLayerInteractive ? 'interactive' : ''} ${isDrawingSurface ? 'interactive-draw' : ''} ${activeTool === 'eraser' ? 'eraser-mode' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
      onBlur={handlePointerUp}
      data-testid="pdf-annotation-layer"
    >
      <svg className="zc-pdf-pen-svg" width="100%" height="100%">
        {pageAnnotations
          .filter((a) => a.type === 'pen' && Array.isArray(a.points) && a.points.length >= 2)
          .map((stroke) => {
            const d = stroke.points
              .map((pt, idx) => {
                const { vx, vy } = pdfPointToViewport({
                  x: pt.x,
                  y: pt.y,
                  pdfWidth,
                  pdfHeight,
                  scale,
                  rotation
                });
                return `${idx === 0 ? 'M' : 'L'} ${vx.toFixed(2)} ${vy.toFixed(2)}`;
              })
              .join(' ');
            const isSelected = stroke.id === selectedId;
            return (
              <path
                key={stroke.id}
                d={d}
                fill="none"
                stroke={stroke.color || '#ef4444'}
                strokeWidth={(stroke.strokeWidth || 2) * scale}
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`zc-pdf-pen-path ${isSelected ? 'selected' : ''}`}
                style={{ pointerEvents: activeTool === 'eraser' || activeTool === 'select' ? 'stroke' : 'none' }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeTool === 'eraser') onDeleteAnnotation?.(stroke.id);
                  else if (activeTool === 'select') onSelectAnnotation?.(stroke.id);
                }}
              />
            );
          })}

        {draftPen && draftPen.points.length >= 2 && (
          <path
            d={draftPen.points
              .map((pt, idx) => {
                const { vx, vy } = pdfPointToViewport({
                  x: pt.x,
                  y: pt.y,
                  pdfWidth,
                  pdfHeight,
                  scale,
                  rotation
                });
                return `${idx === 0 ? 'M' : 'L'} ${vx.toFixed(2)} ${vy.toFixed(2)}`;
              })
              .join(' ')}
            fill="none"
            stroke={activeColor === '#facc15' ? '#ef4444' : activeColor}
            strokeWidth={activeStrokeWidth * scale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {pageAnnotations
        .filter((a) => (a.type === 'highlight' || a.type === 'note' || a.type === 'text') && a.rect)
        .map((ann) => {
          const vp = pdfRectToViewportRect({
            ...ann.rect,
            pdfWidth,
            pdfHeight,
            scale,
            rotation
          });
          const isSelected = ann.id === selectedId;
          const itemPointerEvents = activeTool === 'pan' ? 'none' : 'auto';

          if (ann.type === 'highlight') {
            return (
              <div
                key={ann.id}
                className={`zc-pdf-highlight ${isSelected ? 'selected' : ''}`}
                style={{
                  left: `${vp.vx}px`,
                  top: `${vp.vy}px`,
                  width: `${vp.vWidth}px`,
                  height: `${vp.vHeight}px`,
                  backgroundColor: ann.color || '#facc15',
                  opacity: ann.opacity ?? 0.35,
                  pointerEvents: itemPointerEvents
                }}
                onPointerDown={(e) => {
                  if (activeTool === 'eraser') {
                    e.stopPropagation();
                    onDeleteAnnotation?.(ann.id);
                  } else if (activeTool === 'select') {
                    e.stopPropagation();
                    onSelectAnnotation?.(ann.id);
                    const { vx, vy } = getLocalPoint(e);
                    setDragState({ id: ann.id, mode: 'move', startVx: vx, startVy: vy, origRect: ann.rect });
                  }
                }}
              >
                {isSelected && activeTool === 'select' && (
                  <button
                    type="button"
                    data-ann-control="true"
                    className="zc-pdf-resize-handle"
                    aria-label="Resize highlight"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const { vx, vy } = getLocalPoint(e);
                      setDragState({ id: ann.id, mode: 'resize', startVx: vx, startVy: vy, origRect: ann.rect });
                    }}
                  />
                )}
              </div>
            );
          }

          if (ann.type === 'text') {
            return (
              <div
                key={ann.id}
                data-testid="pdf-free-text"
                className={`zc-pdf-free-text ${isSelected ? 'selected' : ''}`}
                style={{
                  left: `${vp.vx}px`,
                  top: `${vp.vy}px`,
                  width: `${Math.max(120, vp.vWidth)}px`,
                  minHeight: `${Math.max(36, vp.vHeight)}px`,
                  color: ann.color || '#111827',
                  pointerEvents: itemPointerEvents
                }}
                onPointerDown={(e) => {
                  if (activeTool === 'eraser') {
                    e.stopPropagation();
                    onDeleteAnnotation?.(ann.id);
                  } else if (activeTool === 'select' || activeTool === 'text') {
                    e.stopPropagation();
                    onSelectAnnotation?.(ann.id);
                    if (e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && activeTool === 'select') {
                      const { vx, vy } = getLocalPoint(e);
                      setDragState({ id: ann.id, mode: 'move', startVx: vx, startVy: vy, origRect: ann.rect });
                    }
                  }
                }}
              >
                {isSelected ? (
                  <div className="zc-pdf-free-text-edit" data-ann-control="true">
                    <textarea
                      data-ann-control="true"
                      className="zc-pdf-free-text-input"
                      value={ann.text || ''}
                      maxLength={2000}
                      autoFocus
                      placeholder="Enter text..."
                      aria-label="Free text annotation"
                      onChange={(e) => onUpdateAnnotation?.(ann.id, { text: e.target.value })}
                    />
                    <button
                      type="button"
                      data-ann-control="true"
                      className="zc-pdf-note-delete"
                      aria-label="Delete text annotation"
                      onClick={() => onDeleteAnnotation?.(ann.id)}
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <div className="zc-pdf-free-text-display">{ann.text || 'Text'}</div>
                )}
              </div>
            );
          }

          // Compact sticky note: <= 32x32 pin badge + <= 280px popover when selected
          const pagePixelWidth = pdfWidth * scale;
          const popoverOnLeft = vp.vx + 280 > pagePixelWidth;

          return (
            <div
              key={ann.id}
              className="zc-pdf-sticky-anchor"
              style={{
                left: `${vp.vx}px`,
                top: `${vp.vy}px`,
                pointerEvents: 'auto'
              }}
            >
              <button
                type="button"
                data-testid="pdf-sticky-pin"
                data-ann-control="true"
                className={`zc-pdf-sticky-pin ${isSelected ? 'selected' : ''}`}
                aria-label={ann.text ? `Sticky note: ${ann.text.slice(0, 40)}` : 'Sticky note'}
                aria-expanded={isSelected}
                onPointerDown={(e) => {
                  if (activeTool === 'eraser') {
                    e.stopPropagation();
                    onDeleteAnnotation?.(ann.id);
                  } else if (activeTool === 'select') {
                    e.stopPropagation();
                    onSelectAnnotation?.(isSelected ? null : ann.id);
                    const { vx, vy } = getLocalPoint(e);
                    setDragState({ id: ann.id, mode: 'move', startVx: vx, startVy: vy, origRect: ann.rect });
                  } else if (activeTool === 'note' || activeTool === 'pan') {
                    e.stopPropagation();
                    onSelectAnnotation?.(isSelected ? null : ann.id);
                  }
                }}
              >
                <StickyNote size={14} />
              </button>

              {isSelected && (
                <div
                  data-testid="pdf-sticky-popover"
                  data-ann-control="true"
                  className={`zc-pdf-sticky-popover ${popoverOnLeft ? 'align-right' : ''}`}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div className="zc-pdf-note-header">
                    <span>Note</span>
                    <button
                      type="button"
                      data-ann-control="true"
                      className="zc-pdf-note-delete"
                      aria-label="Delete note"
                      onClick={() => onDeleteAnnotation?.(ann.id)}
                    >
                      ×
                    </button>
                  </div>
                  <textarea
                    data-ann-control="true"
                    className="zc-pdf-note-textarea"
                    value={ann.text || ''}
                    maxLength={4000}
                    autoFocus
                    placeholder="Write a note..."
                    aria-label="Sticky note text"
                    onChange={(e) => onUpdateAnnotation?.(ann.id, { text: e.target.value })}
                  />
                </div>
              )}
            </div>
          );
        })}

      {draftRect && (
        <div
          className="zc-pdf-highlight draft"
          style={{
            left: `${Math.min(draftRect.startVx, draftRect.curVx)}px`,
            top: `${Math.min(draftRect.startVy, draftRect.curVy)}px`,
            width: `${Math.abs(draftRect.curVx - draftRect.startVx)}px`,
            height: `${Math.abs(draftRect.curVy - draftRect.startVy)}px`,
            backgroundColor: activeColor,
            opacity: 0.3
          }}
        />
      )}
    </div>
  );
}
