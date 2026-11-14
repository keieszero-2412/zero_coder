import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCw, PanelLeft, Search } from 'lucide-react';
import { PDF_LIMITS } from '../../utils/pdf/pdfConfig';

export function PdfToolbar({
  currentPage,
  numPages,
  scale,
  fitMode,
  showThumbnails,
  searchQuery,
  matchCount,
  activeMatchIndex,
  onPageChange,
  onZoomChange,
  onFitModeChange,
  onRotate,
  onToggleThumbnails,
  onSearchQueryChange,
  onStepMatch,
  extraControls
}) {
  const zoomPercent = Math.round(scale * 100);

  return (
    <div className="zc-pdf-toolbar" role="toolbar" aria-label="Thanh công cụ PDF">
      <div className="zc-pdf-toolbar-group">
        <button
          type="button"
          className={`zc-pdf-btn ${showThumbnails ? 'active' : ''}`}
          onClick={onToggleThumbnails}
          title="Hiện/Ẩn trang thu nhỏ"
          aria-label="Hiện hoặc ẩn danh sách trang thu nhỏ"
          aria-pressed={showThumbnails}
        >
          <PanelLeft size={16} />
        </button>

        <button
          type="button"
          className="zc-pdf-btn"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          title="Trang trước"
          aria-label="Trang trước"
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
            aria-label="Số trang hiện tại"
            className="zc-pdf-page-input"
          />
          <span>/ {numPages}</span>
        </span>

        <button
          type="button"
          className="zc-pdf-btn"
          disabled={currentPage >= numPages}
          onClick={() => onPageChange(Math.min(numPages, currentPage + 1))}
          title="Trang sau"
          aria-label="Trang sau"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      <div className="zc-pdf-toolbar-group">
        <button
          type="button"
          className="zc-pdf-btn"
          disabled={scale <= PDF_LIMITS.MIN_ZOOM}
          onClick={() => onZoomChange(Math.max(PDF_LIMITS.MIN_ZOOM, Number((scale - 0.15).toFixed(2))))}
          title="Thu nhỏ"
          aria-label="Thu nhỏ"
        >
          <ZoomOut size={16} />
        </button>

        <span className="zc-pdf-zoom-label" aria-live="polite">{zoomPercent}%</span>

        <button
          type="button"
          className="zc-pdf-btn"
          disabled={scale >= PDF_LIMITS.MAX_ZOOM}
          onClick={() => onZoomChange(Math.min(PDF_LIMITS.MAX_ZOOM, Number((scale + 0.15).toFixed(2))))}
          title="Phóng to"
          aria-label="Phóng to"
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

        <button
          type="button"
          className="zc-pdf-btn"
          onClick={onRotate}
          title="Xoay 90°"
          aria-label="Xoay trang 90 độ"
        >
          <RotateCw size={16} />
        </button>
      </div>

      <div className="zc-pdf-toolbar-group zc-pdf-search-group">
        <Search size={15} />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          placeholder="Tìm tiếng Việt..."
          aria-label="Tìm kiếm nội dung trong PDF"
          className="zc-pdf-search-input"
        />
        {searchQuery && (
          <span className="zc-pdf-match-count">
            {matchCount > 0 ? `${activeMatchIndex + 1}/${matchCount}` : '0'}
          </span>
        )}
        {matchCount > 1 && (
          <>
            <button type="button" className="zc-pdf-btn" onClick={() => onStepMatch(-1)} aria-label="Kết quả trước">
              ↑
            </button>
            <button type="button" className="zc-pdf-btn" onClick={() => onStepMatch(1)} aria-label="Kết quả tiếp theo">
              ↓
            </button>
          </>
        )}
      </div>

      {extraControls && <div className="zc-pdf-toolbar-group">{extraControls}</div>}
    </div>
  );
}

