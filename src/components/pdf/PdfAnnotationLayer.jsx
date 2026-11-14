import { useRef, useState } from 'react';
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

/**
 * Overlay annotation layer rendered in PDF user-space coordinates.
 * All text is rendered strictly as plain text (no innerHTML / dangerouslySetInnerHTML).
 */
export function PdfAnnotationLayer({
  pageNumber,
  pdfWidth,
  pdfHeight,
  scale,
  rotation,
  activeTool,
  activeColor = '#facc15',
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

  if (!pdfWidth || !pdfHeight) return null;

  const pageAnnotations = annotations.filter((a) => a.pageNumber === pageNumber);
  const isInteractive = activeTool && activeTool !== 'pan';

  const getLocalPoint = (e) => {
    const rect = layerRef.current.getBoundingClientRect();
    return {
      vx: e.clientX - rect.left,
      vy: e.clientY - rect.top
    };
  };

  const handlePointerDown = (e) => {
    if (!isInteractive) return;
    if (e.target.closest('[data-ann-control="true"]')) return;

    const { vx, vy } = getLocalPoint(e);

    if (activeTool === 'select') {
      if (e.target === layerRef.current) {
        onSelectAnnotation?.(null);
      }
      return;
    }

    if (activeTool === 'note') {
      const pt = viewportPointToPdf({ vx, vy, pdfWidth, pdfHeight, scale, rotation });
      const width = Math.min(180, pdfWidth * 0.35);
      const height = Math.min(90, pdfHeight * 0.2);
      const newNote = {
        id: makeId(),
        type: 'note',
        pageNumber,
        rect: {
          x: Math.max(0, Math.min(pdfWidth - width, pt.x)),
          y: Math.max(0, Math.min(pdfHeight - height, pt.y - height)),
          width,
          height
        },
        text: '',
        color: '#fef08a'
      };
      onAddAnnotation?.(newNote);
      onSelectAnnotation?.(newNote.id);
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
          pageNumber,
          points,
          color: activeColor === '#facc15' ? '#ef4444' : activeColor,
          strokeWidth: 2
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
      className={`zc-pdf-ann-layer ${isInteractive ? 'interactive' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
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
            strokeWidth={2 * scale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {pageAnnotations
        .filter((a) => (a.type === 'highlight' || a.type === 'note') && a.rect)
        .map((ann) => {
          const vp = pdfRectToViewportRect({
            ...ann.rect,
            pdfWidth,
            pdfHeight,
            scale,
            rotation
          });
          const isSelected = ann.id === selectedId;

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
                  opacity: ann.opacity ?? 0.35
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
                    aria-label="Thay đổi kích thước highlight"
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

          return (
            <div
              key={ann.id}
              className={`zc-pdf-sticky-note ${isSelected ? 'selected' : ''}`}
              style={{
                left: `${vp.vx}px`,
                top: `${vp.vy}px`,
                width: `${Math.max(120, vp.vWidth)}px`,
                minHeight: `${Math.max(64, vp.vHeight)}px`
              }}
              onPointerDown={(e) => {
                if (activeTool === 'eraser') {
                  e.stopPropagation();
                  onDeleteAnnotation?.(ann.id);
                } else if (activeTool === 'select') {
                  e.stopPropagation();
                  onSelectAnnotation?.(ann.id);
                  if (e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
                    const { vx, vy } = getLocalPoint(e);
                    setDragState({ id: ann.id, mode: 'move', startVx: vx, startVy: vy, origRect: ann.rect });
                  }
                }
              }}
            >
              <div className="zc-pdf-note-header">
                <span>Ghi chú</span>
                <button
                  type="button"
                  data-ann-control="true"
                  className="zc-pdf-note-delete"
                  aria-label="Xóa ghi chú"
                  onClick={() => onDeleteAnnotation?.(ann.id)}
                >
                  ×
                </button>
              </div>
              {isSelected ? (
                <textarea
                  data-ann-control="true"
                  className="zc-pdf-note-textarea"
                  value={ann.text || ''}
                  maxLength={4000}
                  placeholder="Nhập ghi chú tiếng Việt..."
                  onChange={(e) => onUpdateAnnotation?.(ann.id, { text: e.target.value })}
                />
              ) : (
                <div className="zc-pdf-note-body">{ann.text || '(Trống)'}</div>
              )}
              {isSelected && activeTool === 'select' && (
                <button
                  type="button"
                  data-ann-control="true"
                  className="zc-pdf-resize-handle"
                  aria-label="Thay đổi kích thước ghi chú"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const { vx, vy } = getLocalPoint(e);
                    setDragState({ id: ann.id, mode: 'resize', startVx: vx, startVy: vy, origRect: ann.rect });
                  }}
                />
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

