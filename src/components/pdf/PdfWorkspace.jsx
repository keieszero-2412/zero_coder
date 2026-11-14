import { useCallback, useEffect, useRef, useState } from 'react';
import { openSafePdfDocument, PDF_LIMITS } from '../../utils/pdf/pdfConfig';
import { PdfToolbar } from './PdfToolbar';
import { PdfThumbnails } from './PdfThumbnails';
import { PdfPageCanvas } from './PdfPageCanvas';
import { PdfAnnotationLayer } from './PdfAnnotationLayer';
import '../../styles/pdf-workspace.css';

export function PdfWorkspace({
  pdfBytes,
  documentId,
  documentTitle = 'Tài liệu PDF',
  userId,
  authLoading = false,
  annotations: controlledAnnotations = null,
  onAnnotationsChange = null,
  onStrokeStateChange = null,
  extraToolbarControls = null,
  statusBarContent = null,
  onDocumentLoaded = null,
  onPageDimensions = null
}) {
  const viewportRef = useRef(null);
  const sessionEpochRef = useRef(0);
  const prevUserRef = useRef(userId);

  const [pdfState, setPdfState] = useState({ pdfDoc: null, pdfjsLib: null, numPages: 0 });
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.1);
  const [fitMode, setFitMode] = useState('width');
  const [rotation, setRotation] = useState(0);
  const [showThumbnails, setShowThumbnails] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [pageBaseSize, setPageBaseSize] = useState(null);

  const [activeTool, setActiveTool] = useState('pan');
  const [internalAnnotations, setInternalAnnotations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);

  const annotations = controlledAnnotations !== null ? controlledAnnotations : internalAnnotations;

  const updateAnnotations = useCallback((updater) => {
    if (onAnnotationsChange) {
      onAnnotationsChange(updater);
    } else {
      setInternalAnnotations(updater);
    }
  }, [onAnnotationsChange]);

  const handleAddAnnotation = useCallback((ann) => {
    updateAnnotations((prev) => {
      if (prev.length >= PDF_LIMITS.MAX_ANNOTATIONS) return prev;
      return [...prev, ann];
    });
  }, [updateAnnotations]);

  const handleUpdateAnnotation = useCallback((id, patch) => {
    updateAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }, [updateAnnotations]);

  const handleDeleteAnnotation = useCallback((id) => {
    updateAnnotations((prev) => prev.filter((a) => a.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
  }, [updateAnnotations]);

  // Increment session epoch immediately on logout or account switch
  useEffect(() => {
    if (prevUserRef.current !== userId) {
      sessionEpochRef.current += 1;
      prevUserRef.current = userId;
      setSearchQuery('');
      setMatchCount(0);
      setActiveMatchIndex(0);
    }
  }, [userId]);

  // Open & validate PDF document cleanly, destroying previous document on change/unmount
  useEffect(() => {
    if (authLoading || !userId || !pdfBytes || !documentId) {
      setPdfState({ pdfDoc: null, pdfjsLib: null, numPages: 0 });
      return undefined;
    }

    const capturedEpoch = sessionEpochRef.current;
    let cancelled = false;
    let activeDoc = null;
    let activeLoadingTask = null;

    setLoadingPdf(true);
    setLoadError(null);
    setCurrentPage(1);

    (async () => {
      try {
        const { pdfDoc, pdfjsLib, loadingTask } = await openSafePdfDocument(pdfBytes);
        activeLoadingTask = loadingTask;
        if (cancelled || sessionEpochRef.current !== capturedEpoch) {
          await pdfDoc.destroy();
          return;
        }
        activeDoc = pdfDoc;
        setPdfState({ pdfDoc, pdfjsLib, numPages: pdfDoc.numPages });
        setLoadingPdf(false);
        if (onDocumentLoaded) {
          onDocumentLoaded({ numPages: pdfDoc.numPages, documentId, userId, sessionEpoch: capturedEpoch });
        }
      } catch (err) {
        if (!cancelled && sessionEpochRef.current === capturedEpoch) {
          setPdfState({ pdfDoc: null, pdfjsLib: null, numPages: 0 });
          setLoadError(err?.message || 'Không thể mở tài liệu PDF.');
          setLoadingPdf(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (activeDoc) {
        activeDoc.destroy().catch(() => {});
      } else if (activeLoadingTask) {
        activeLoadingTask.destroy().catch(() => {});
      }
    };
  }, [authLoading, userId, documentId, pdfBytes, onDocumentLoaded]);

  const handlePageDimensions = useCallback((dims) => {
    setPageBaseSize({ pdfWidth: dims.pdfWidth, pdfHeight: dims.pdfHeight });
    if (onPageDimensions) {
      onPageDimensions(dims);
    }
  }, [onPageDimensions]);

  // Auto-compute scale when fitMode is 'width' or 'page'
  useEffect(() => {
    if (fitMode === 'custom' || !pageBaseSize || !viewportRef.current) return undefined;

    const recomputeFit = () => {
      const container = viewportRef.current;
      if (!container) return;
      const availW = Math.max(240, container.clientWidth - 48);
      const availH = Math.max(240, container.clientHeight - 48);
      let nextScale = 1.1;
      if (fitMode === 'width') {
        nextScale = availW / Math.max(1, pageBaseSize.pdfWidth);
      } else if (fitMode === 'page') {
        nextScale = Math.min(availW / Math.max(1, pageBaseSize.pdfWidth), availH / Math.max(1, pageBaseSize.pdfHeight));
      }
      const clamped = Math.max(PDF_LIMITS.MIN_ZOOM, Math.min(PDF_LIMITS.MAX_ZOOM, Number(nextScale.toFixed(2))));
      setScale(clamped);
    };

    recomputeFit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recomputeFit) : null;
    if (ro && viewportRef.current) ro.observe(viewportRef.current);
    return () => ro?.disconnect();
  }, [fitMode, pageBaseSize]);

  const handleSearchQueryChange = useCallback((q) => {
    setSearchQuery(q);
    setActiveMatchIndex(0);
  }, []);

  const handleStepMatch = useCallback((delta) => {
    setActiveMatchIndex((prev) => {
      if (matchCount <= 0) return 0;
      return (prev + delta + matchCount) % matchCount;
    });
  }, [matchCount]);

  if (authLoading) {
    return <div className="zc-pdf-empty-state" role="status">Đang xác thực tài khoản...</div>;
  }

  if (!userId) {
    return <div className="zc-pdf-empty-state" role="alert">Vui lòng đăng nhập để mở PDF Workspace.</div>;
  }

  const annotationToolbar = (
    <div className="zc-pdf-ann-tools" role="group" aria-label="Công cụ chú thích">
      {[
        { id: 'pan', label: 'Đọc' },
        { id: 'select', label: 'Chọn' },
        { id: 'highlight', label: 'Highlight' },
        { id: 'note', label: 'Ghi chú' },
        { id: 'pen', label: 'Bút vẽ' },
        { id: 'eraser', label: 'Tẩy' }
      ].map((tool) => (
        <button
          key={tool.id}
          type="button"
          className={`zc-pdf-btn ${activeTool === tool.id ? 'active' : ''}`}
          aria-pressed={activeTool === tool.id}
          onClick={() => setActiveTool(tool.id)}
        >
          {tool.label}
        </button>
      ))}
      {selectedId && (
        <button
          type="button"
          className="zc-pdf-btn zc-pdf-btn-danger"
          onClick={() => handleDeleteAnnotation(selectedId)}
        >
          Xóa
        </button>
      )}
      {extraToolbarControls}
    </div>
  );

  return (
    <section className="zc-pdf-workspace" aria-label={`PDF Workspace: ${documentTitle}`}>
      <PdfToolbar
        currentPage={currentPage}
        numPages={pdfState.numPages}
        scale={scale}
        fitMode={fitMode}
        showThumbnails={showThumbnails}
        searchQuery={searchQuery}
        matchCount={matchCount}
        activeMatchIndex={activeMatchIndex}
        onPageChange={setCurrentPage}
        onZoomChange={(next) => {
          setFitMode('custom');
          setScale(next);
        }}
        onFitModeChange={setFitMode}
        onRotate={() => setRotation((prev) => (prev + 90) % 360)}
        onToggleThumbnails={() => setShowThumbnails((prev) => !prev)}
        onSearchQueryChange={handleSearchQueryChange}
        onStepMatch={handleStepMatch}
        extraControls={annotationToolbar}
      />

      <div className="zc-pdf-body">
        {showThumbnails && pdfState.pdfDoc && (
          <PdfThumbnails
            pdfDoc={pdfState.pdfDoc}
            numPages={pdfState.numPages}
            currentPage={currentPage}
            onSelectPage={setCurrentPage}
          />
        )}

        <div ref={viewportRef} className="zc-pdf-viewport" tabIndex={0}>
          {loadingPdf && <div className="zc-pdf-empty-state" role="status">Đang tải PDF...</div>}
          {loadError && <div className="zc-pdf-error-banner" role="alert">{loadError}</div>}
          {!loadingPdf && !loadError && !pdfState.pdfDoc && (
            <div className="zc-pdf-empty-state">Chưa chọn tài liệu PDF.</div>
          )}
          {!loadingPdf && !loadError && pdfState.pdfDoc && (
            <PdfPageCanvas
              pdfDoc={pdfState.pdfDoc}
              pdfjsLib={pdfState.pdfjsLib}
              pageNumber={currentPage}
              scale={scale}
              rotation={rotation}
              searchQuery={searchQuery}
              activeMatchIndex={activeMatchIndex}
              onPageDimensions={handlePageDimensions}
              onSearchMatchesCount={setMatchCount}
            >
              {pageBaseSize && (
                <PdfAnnotationLayer
                  pageNumber={currentPage}
                  pdfWidth={pageBaseSize.pdfWidth}
                  pdfHeight={pageBaseSize.pdfHeight}
                  scale={scale}
                  rotation={rotation}
                  activeTool={activeTool}
                  annotations={annotations}
                  selectedId={selectedId}
                  onSelectAnnotation={setSelectedId}
                  onAddAnnotation={handleAddAnnotation}
                  onUpdateAnnotation={handleUpdateAnnotation}
                  onDeleteAnnotation={handleDeleteAnnotation}
                  onStrokeStateChange={onStrokeStateChange}
                />
              )}
            </PdfPageCanvas>
          )}
        </div>
      </div>

      {statusBarContent && <footer className="zc-pdf-statusbar">{statusBarContent}</footer>}
    </section>
  );
}

