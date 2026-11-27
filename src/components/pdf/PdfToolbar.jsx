import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCw,
  PanelLeft,
  Search,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { PDF_LIMITS } from '../../utils/pdf/pdfConfig';

function ToolbarSeparator() {
  return <span className="zc-pdf-toolbar-sep" role="separator" aria-orientation="vertical" />;
}

export function PdfToolbar({
  currentPage,
  numPages,
  scale,
  fitMode,
  showThumbnails,
  isFullscreen = false,
  fullscreenBtnRef = null,
  searchQuery,
  matchCount,
  activeMatchIndex,
  onPageChange,
  onZoomChange,
  onFitModeChange,
  onRotate,
  onToggleThumbnails,
  onToggleFullscreen,
  onSearchQueryChange,
  onStepMatch,
  extraControls,
  toolbarPopover = null
}) {
  const zoomPercent = Math.round(scale * 100);

  return (
    <div className="zc-pdf-toolbar" role="toolbar" aria-label="PDF Toolbar">
      <div className="zc-pdf-toolbar-row zc-pdf-toolbar-row-primary">
        <div className="zc-pdf-toolbar-group" role="group" aria-label="Page navigation">
          <button
            type="button"
            className={`zc-pdf-btn ${showThumbnails ? 'active' : ''}`}
            onClick={onToggleThumbnails}
            title="Show/Hide thumbnails"
            aria-label="Toggle page thumbnails"
            aria-pressed={showThumbnails}
          >
            <PanelLeft size={16} />
            <span className="zc-pdf-btn-text-desktop">Pages</span>
          </button>

          <button
            type="button"
            className="zc-pdf-btn"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            title="Previous page"
            aria-label="Previous page"
          >
            <ChevronLeft size={16} />
          </button>

          <span className="zc-pdf-page-indicator">
            <input
              type="number"
              min={1}
              max={Math.max(1, numPages)}
              value={currentPage}
              onChange={(e) => {
                const val = Number.parseInt(e.target.value, 10);
                if (Number.isFinite(val) && val >= 1 && val <= numPages) {
                  onPageChange(val);
                }
              }}
              aria-label="Current page number"
              className="zc-pdf-page-input"
            />
            <span>/ {numPages}</span>
          </span>

          <button
            type="button"
            className="zc-pdf-btn"
            disabled={currentPage >= numPages}
            onClick={() => onPageChange(Math.min(numPages, currentPage + 1))}
            title="Next page"
            aria-label="Next page"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <ToolbarSeparator />

        <div className="zc-pdf-toolbar-group" role="group" aria-label="Viewport controls">
          <button
            type="button"
            className="zc-pdf-btn"
            disabled={scale <= PDF_LIMITS.MIN_ZOOM}
            onClick={() => onZoomChange(Math.max(PDF_LIMITS.MIN_ZOOM, Number((scale - 0.15).toFixed(2))))}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut size={16} />
          </button>

          <button
            type="button"
            className="zc-pdf-btn zc-pdf-zoom-label"
            onClick={() => onZoomChange(1)}
            title="Reset zoom to 100%"
            aria-label={`Zoom ${zoomPercent}%, reset to 100%`}
            aria-live="polite"
          >
            {zoomPercent}%
          </button>

          <button
            type="button"
            className="zc-pdf-btn"
            disabled={scale >= PDF_LIMITS.MAX_ZOOM}
            onClick={() => onZoomChange(Math.min(PDF_LIMITS.MAX_ZOOM, Number((scale + 0.15).toFixed(2))))}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn size={16} />
          </button>

          <button
            type="button"
            className={`zc-pdf-btn ${fitMode === 'width' ? 'active' : ''}`}
            onClick={() => onFitModeChange(fitMode === 'width' ? 'custom' : 'width')}
            aria-pressed={fitMode === 'width'}
          >
            Fit Width
          </button>

          <button
            type="button"
            className={`zc-pdf-btn ${fitMode === 'page' ? 'active' : ''}`}
            onClick={() => onFitModeChange(fitMode === 'page' ? 'custom' : 'page')}
            aria-pressed={fitMode === 'page'}
          >
            Fit Page
          </button>
        </div>

        <ToolbarSeparator />

        <div className="zc-pdf-toolbar-group" role="group" aria-label="View mode controls">
          <button
            type="button"
            className="zc-pdf-btn"
            onClick={onRotate}
            title="Rotate 90 degrees"
            aria-label="Rotate page 90 degrees"
          >
            <RotateCw size={16} />
          </button>

          <button
            ref={fullscreenBtnRef}
            type="button"
            className={`zc-pdf-btn ${isFullscreen ? 'active' : ''}`}
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>
        </div>

        <div className="zc-pdf-toolbar-group zc-pdf-search-group zc-pdf-toolbar-right" role="search">
          <Search size={15} />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search PDF..."
            aria-label="Search PDF content"
            className="zc-pdf-search-input"
          />
          {searchQuery && (
            <span className="zc-pdf-match-count">
              {matchCount > 0 ? `${activeMatchIndex + 1}/${matchCount}` : '0'}
            </span>
          )}
          {matchCount > 1 && (
            <>
              <button type="button" className="zc-pdf-btn" onClick={() => onStepMatch(-1)} aria-label="Previous match">
                ↑
              </button>
              <button type="button" className="zc-pdf-btn" onClick={() => onStepMatch(1)} aria-label="Next match">
                ↓
              </button>
            </>
          )}
        </div>
      </div>

      {extraControls && (
        <div className="zc-pdf-toolbar-row zc-pdf-toolbar-row-tools">
          {extraControls}
        </div>
      )}

      {toolbarPopover}
    </div>
  );
}
