import { useCallback, useEffect, useRef, useState } from 'react';
import vnFontUrl from '@fontsource/noto-sans/files/noto-sans-vietnamese-400-normal.woff?url';
import latinFontUrl from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url';
import { openSafePdfDocument, PDF_LIMITS } from '../../utils/pdf/pdfConfig';
import { exportFlattenedPdf } from '../../utils/pdf/pdfExport';
import {
  computePdfSha256,
  exportWorkspaceJson,
  importWorkspaceAtomic,
  loadWorkspaceRecord,
  PDF_SYNC_CHANNEL,
  requestPersistentStorage,
  saveWorkspaceWithRevision
} from '../../utils/pdf/pdfWorkspaceDb';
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
  const fileInputRef = useRef(null);
  const sessionEpochRef = useRef(0);
  const prevUserRef = useRef(userId);
  const tabIdRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const revisionRef = useRef(0);
  const hydratedRef = useRef(false);
  const saveTimerRef = useRef(null);
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);

  const [pdfState, setPdfState] = useState({ pdfDoc: null, pdfjsLib: null, numPages: 0 });
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [baselineFingerprint, setBaselineFingerprint] = useState(null);
  const [baselineNotice, setBaselineNotice] = useState(null);
  const [saveStatus, setSaveStatus] = useState({ state: 'idle', revision: 0, message: 'Chưa có thay đổi' });
  const [conflictState, setConflictState] = useState(null);
  const [storageNotice, setStorageNotice] = useState(null);
  const [ioError, setIoError] = useState(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [hasInProgressStroke, setHasInProgressStroke] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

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

  const updateAnnotations = useCallback((updater, { markDirty = true, recordHistory = true } = {}) => {
    if (markDirty && hydratedRef.current) {
      setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Chưa lưu' }));
    }
    const applyUpdater = (prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (recordHistory && hydratedRef.current && next !== prev) {
        undoStackRef.current = [...undoStackRef.current.slice(-49), prev];
        redoStackRef.current = [];
        setCanUndo(undoStackRef.current.length > 0);
        setCanRedo(false);
      }
      return next;
    };
    if (onAnnotationsChange) {
      onAnnotationsChange(applyUpdater);
    } else {
      setInternalAnnotations(applyUpdater);
    }
  }, [onAnnotationsChange]);

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const previous = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    setCanUndo(undoStackRef.current.length > 0);
    const applyUndo = (current) => {
      redoStackRef.current = [...redoStackRef.current.slice(-49), current];
      setCanRedo(true);
      return previous;
    };
    setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Chưa lưu' }));
    if (onAnnotationsChange) {
      onAnnotationsChange(applyUndo);
    } else {
      setInternalAnnotations(applyUndo);
    }
  }, [onAnnotationsChange]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const nextState = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    setCanRedo(redoStackRef.current.length > 0);
    const applyRedo = (current) => {
      undoStackRef.current = [...undoStackRef.current.slice(-49), current];
      setCanUndo(true);
      return nextState;
    };
    setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Chưa lưu' }));
    if (onAnnotationsChange) {
      onAnnotationsChange(applyRedo);
    } else {
      setInternalAnnotations(applyRedo);
    }
  }, [onAnnotationsChange]);

  const handleStrokeStateChange = useCallback((inProgress) => {
    setHasInProgressStroke(Boolean(inProgress));
    onStrokeStateChange?.(inProgress);
  }, [onStrokeStateChange]);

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

  // Increment session epoch immediately on logout or account switch & clear in-memory state (never delete IndexedDB)
  useEffect(() => {
    if (prevUserRef.current !== userId) {
      sessionEpochRef.current += 1;
      prevUserRef.current = userId;
      clearTimeout(saveTimerRef.current);
      hydratedRef.current = false;
      revisionRef.current = 0;
      undoStackRef.current = [];
      redoStackRef.current = [];
      setCanUndo(false);
      setCanRedo(false);
      setHasInProgressStroke(false);
      setInternalAnnotations([]);
      setSelectedId(null);
      setConflictState(null);
      setBaselineNotice(null);
      setIoError(null);
      setSaveStatus({ state: 'idle', revision: 0, message: 'Chưa có thay đổi' });
      setSearchQuery('');
      setMatchCount(0);
      setActiveMatchIndex(0);
    }
  }, [userId]);

  // Compute baseline SHA-256 & load persisted workspace for (userId, documentId)
  useEffect(() => {
    if (authLoading || !userId || !pdfBytes || !documentId) {
      hydratedRef.current = false;
      return undefined;
    }

    const capturedEpoch = sessionEpochRef.current;
    const context = { userId, documentId, sessionEpoch: capturedEpoch };
    let cancelled = false;

    hydratedRef.current = false;
    setConflictState(null);
    setBaselineNotice(null);
    setIoError(null);

    (async () => {
      try {
        const [fp, persistRes] = await Promise.all([
          computePdfSha256(pdfBytes),
          requestPersistentStorage()
        ]);
        if (cancelled || sessionEpochRef.current !== capturedEpoch) return;
        setBaselineFingerprint(fp);
        setStorageNotice(
          persistRes.supported
            ? (persistRes.persisted ? 'Lưu trữ bền vững: Đã bật' : 'Lưu trữ cục bộ: Tạm thời (best-effort)')
            : 'Lưu trữ cục bộ: Best-effort'
        );

        const loaded = await loadWorkspaceRecord({
          context,
          currentBaselineFingerprint: fp
        });
        if (cancelled || sessionEpochRef.current !== capturedEpoch) return;

        if (loaded.status === 'baseline_mismatch') {
          setBaselineNotice({
            type: 'mismatch',
            message: 'Cảnh báo: Tệp PDF gốc đã thay đổi so với bản đã lưu trước đây. Dữ liệu cũ được giữ nguyên để bạn kiểm tra hoặc xuất JSON.'
          });
        } else if (loaded.status === 'baseline_unverified') {
          setBaselineNotice({
            type: 'unverified',
            message: 'Không thể xác minh SHA-256 của tệp PDF gốc trên trình duyệt này.'
          });
        }

        if (loaded.record) {
          revisionRef.current = loaded.record.revision || 1;
          const loadedAnns = Array.isArray(loaded.record.annotations) ? loaded.record.annotations : [];
          if (onAnnotationsChange) {
            onAnnotationsChange(() => loadedAnns);
          } else {
            setInternalAnnotations(loadedAnns);
          }
          setSaveStatus({
            state: 'saved',
            revision: revisionRef.current,
            message: `Đã tải (rev ${revisionRef.current})`
          });
        } else {
          revisionRef.current = 0;
          if (onAnnotationsChange) {
            onAnnotationsChange(() => []);
          } else {
            setInternalAnnotations([]);
          }
          setSaveStatus({ state: 'idle', revision: 0, message: 'Chưa có thay đổi' });
        }
        hydratedRef.current = true;
      } catch (err) {
        if (!cancelled && sessionEpochRef.current === capturedEpoch) {
          setSaveStatus({ state: 'error', revision: revisionRef.current, message: err?.message || 'Lỗi tải workspace.' });
          hydratedRef.current = true;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, userId, documentId, pdfBytes, onAnnotationsChange]);

  // Debounced transactional autosave
  useEffect(() => {
    if (authLoading || !userId || !documentId || !hydratedRef.current) return undefined;
    if (saveStatus.state !== 'unsaved') return undefined;

    const capturedEpoch = sessionEpochRef.current;
    const context = { userId, documentId, sessionEpoch: capturedEpoch };
    const snapshot = annotations;

    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      if (sessionEpochRef.current !== capturedEpoch) return;
      setSaveStatus((prev) => ({ ...prev, state: 'saving', message: 'Đang lưu...' }));
      try {
        const saved = await saveWorkspaceWithRevision({
          context,
          annotations: snapshot,
          baselineFingerprint,
          expectedRevision: revisionRef.current,
          tabId: tabIdRef.current
        });
        if (sessionEpochRef.current !== capturedEpoch) return;
        revisionRef.current = saved.revision;
        setSaveStatus({
          state: 'saved',
          revision: saved.revision,
          message: `Đã lưu (rev ${saved.revision})`
        });
      } catch (err) {
        if (sessionEpochRef.current !== capturedEpoch) return;
        if (err?.code === 'REVISION_CONFLICT') {
          setConflictState({
            currentRevision: err.currentRevision,
            remoteRecord: err.record || null
          });
          setSaveStatus({
            state: 'conflict',
            revision: revisionRef.current,
            message: `Xung đột phiên bản (tab khác đã lưu rev ${err.currentRevision})`
          });
        } else {
          setSaveStatus({
            state: 'error',
            revision: revisionRef.current,
            message: err?.message || 'Lưu thất bại.'
          });
        }
      }
    }, 550);

    return () => clearTimeout(saveTimerRef.current);
  }, [annotations, authLoading, userId, documentId, baselineFingerprint, saveStatus.state]);

  // Cross-tab BroadcastChannel listener
  useEffect(() => {
    if (authLoading || !userId || !documentId || typeof BroadcastChannel === 'undefined') return undefined;
    const channel = new BroadcastChannel(PDF_SYNC_CHANNEL);
    channel.onmessage = (event) => {
      const msg = event.data;
      if (
        msg?.type === 'WORKSPACE_UPDATED' &&
        msg.userId === userId &&
        msg.documentId === documentId &&
        msg.tabId !== tabIdRef.current &&
        msg.revision > revisionRef.current
      ) {
        setConflictState((prev) => prev || { currentRevision: msg.revision, remoteRecord: null });
        setSaveStatus({
          state: 'conflict',
          revision: revisionRef.current,
          message: `Tab khác vừa cập nhật lên rev ${msg.revision}`
        });
      }
    };
    return () => channel.close();
  }, [authLoading, userId, documentId]);

  // Warn before closing tab if unsaved / saving / conflict
  useEffect(() => {
    const shouldWarn =
      saveStatus.state === 'unsaved' ||
      saveStatus.state === 'saving' ||
      saveStatus.state === 'conflict';
    if (!shouldWarn) return undefined;

    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [saveStatus.state]);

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
          await loadingTask?.destroy?.();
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
      if (typeof activeDoc?.cleanup === 'function') {
        try {
          activeDoc.cleanup();
        } catch {
          // ignore cleanup errors on unmount
        }
      }
      if (typeof activeLoadingTask?.destroy === 'function') {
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

  const handleExportJson = useCallback(() => {
    if (!userId || !documentId) return;
    const json = exportWorkspaceJson({
      userId,
      documentId,
      baselineFingerprint,
      revision: revisionRef.current,
      annotations
    });
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${documentId}-annotations.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [userId, documentId, baselineFingerprint, annotations]);

  const handleImportJsonFile = useCallback(async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !userId || !documentId) return;

    const capturedEpoch = sessionEpochRef.current;
    const context = { userId, documentId, sessionEpoch: capturedEpoch };
    setIoError(null);

    try {
      const rawJson = await file.text();
      if (sessionEpochRef.current !== capturedEpoch) return;
      let nextRecord;
      try {
        nextRecord = await importWorkspaceAtomic({
          context,
          rawJson,
          currentBaselineFingerprint: baselineFingerprint,
          maxPageCount: pdfState.numPages || PDF_LIMITS.MAX_PAGES,
          allowOverwrite: false
        });
      } catch (err) {
        if (err?.code === 'CONFIRM_OVERWRITE_REQUIRED') {
          const confirmed = window.confirm('Workspace hiện tại đang có chú thích. Bạn có chắc muốn ghi đè bằng tệp JSON này không?');
          if (!confirmed || sessionEpochRef.current !== capturedEpoch) return;
          nextRecord = await importWorkspaceAtomic({
            context,
            rawJson,
            currentBaselineFingerprint: baselineFingerprint,
            maxPageCount: pdfState.numPages || PDF_LIMITS.MAX_PAGES,
            allowOverwrite: true
          });
        } else {
          throw err;
        }
      }
      if (sessionEpochRef.current !== capturedEpoch) return;
      revisionRef.current = nextRecord.revision;
      undoStackRef.current = [];
      redoStackRef.current = [];
      setCanUndo(false);
      setCanRedo(false);
      setConflictState(null);
      updateAnnotations(() => nextRecord.annotations, { markDirty: false, recordHistory: false });
      setSaveStatus({
        state: 'saved',
        revision: nextRecord.revision,
        message: `Đã nhập JSON (rev ${nextRecord.revision})`
      });
    } catch (err) {
      if (sessionEpochRef.current === capturedEpoch) {
        setIoError(err?.message || 'Không thể nhập tệp JSON.');
      }
    }
  }, [userId, documentId, baselineFingerprint, pdfState.numPages, updateAnnotations]);

  const handleReloadLatest = useCallback(async () => {
    if (!userId || !documentId) return;
    const capturedEpoch = sessionEpochRef.current;
    const context = { userId, documentId, sessionEpoch: capturedEpoch };
    try {
      const loaded = await loadWorkspaceRecord({
        context,
        currentBaselineFingerprint: baselineFingerprint
      });
      if (sessionEpochRef.current !== capturedEpoch) return;
      const nextAnns = Array.isArray(loaded.record?.annotations) ? loaded.record.annotations : [];
      revisionRef.current = loaded.record?.revision || 0;
      undoStackRef.current = [];
      redoStackRef.current = [];
      setCanUndo(false);
      setCanRedo(false);
      setConflictState(null);
      updateAnnotations(() => nextAnns, { markDirty: false, recordHistory: false });
      setSaveStatus({
        state: 'saved',
        revision: revisionRef.current,
        message: `Đã tải lại (rev ${revisionRef.current})`
      });
    } catch (err) {
      if (sessionEpochRef.current === capturedEpoch) {
        setIoError(err?.message || 'Không thể tải lại bản mới nhất.');
      }
    }
  }, [userId, documentId, baselineFingerprint, updateAnnotations]);

  const handleRestoreOriginal = useCallback(() => {
    if (!annotations.length) return;
    const confirmed = window.confirm('Xóa toàn bộ chú thích trong workspace để khôi phục tài liệu gốc? Tệp PDF gốc không bị thay đổi.');
    if (!confirmed) return;
    setSelectedId(null);
    updateAnnotations(() => [], { markDirty: true });
  }, [annotations.length, updateAnnotations]);

  // Undo / Redo keyboard shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z)
  useEffect(() => {
    const handleKeyDown = (e) => {
      const target = e.target;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo]);

  const handleExportPdf = useCallback(async () => {
    if (!pdfBytes || !userId || hasInProgressStroke || exportingPdf) return;
    setExportingPdf(true);
    setIoError(null);
    try {
      const [vnRes, latinRes] = await Promise.all([
        fetch(vnFontUrl),
        fetch(latinFontUrl)
      ]);
      const vnFontBytes = vnRes.ok ? new Uint8Array(await vnRes.arrayBuffer()) : null;
      const latinFontBytes = latinRes.ok ? new Uint8Array(await latinRes.arrayBuffer()) : null;
      const outBytes = await exportFlattenedPdf({
        pdfBytes,
        annotations,
        vnFontBytes,
        latinFontBytes
      });
      const blob = new Blob([outBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${documentId || 'document'}-annotated.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setIoError(err?.message || 'Không thể xuất tệp PDF.');
    } finally {
      setExportingPdf(false);
    }
  }, [pdfBytes, userId, documentId, annotations, hasInProgressStroke, exportingPdf]);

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
      <button
        type="button"
        className="zc-pdf-btn"
        disabled={!canUndo}
        onClick={handleUndo}
        title="Hoàn tác (Ctrl+Z)"
      >
        Hoàn tác
      </button>
      <button
        type="button"
        className="zc-pdf-btn"
        disabled={!canRedo}
        onClick={handleRedo}
        title="Làm lại (Ctrl+Y)"
      >
        Làm lại
      </button>
      <button
        type="button"
        className="zc-pdf-btn"
        disabled={!pdfBytes || hasInProgressStroke || exportingPdf}
        onClick={handleExportPdf}
        title="Xuất bản PDF đã gộp chú thích"
      >
        {exportingPdf ? 'Đang xuất...' : 'Xuất PDF'}
      </button>
      <button type="button" className="zc-pdf-btn" onClick={handleExportJson} title="Xuất chú thích ra JSON">
        Xuất JSON
      </button>
      <button type="button" className="zc-pdf-btn" onClick={() => fileInputRef.current?.click()} title="Nhập chú thích từ JSON">
        Nhập JSON
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportJsonFile}
        style={{ display: 'none' }}
        aria-hidden="true"
      />
      {annotations.length > 0 && (
        <button type="button" className="zc-pdf-btn" onClick={handleRestoreOriginal} title="Khôi phục bản gốc (xóa chú thích)">
          Bản gốc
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

      {baselineNotice && (
        <div className="zc-pdf-notice-banner" role="status">
          <span>{baselineNotice.message}</span>
        </div>
      )}

      {ioError && (
        <div className="zc-pdf-error-banner" role="alert">
          <span>{ioError}</span>
          <button type="button" className="zc-pdf-btn" onClick={() => setIoError(null)}>Đóng</button>
        </div>
      )}

      {conflictState && (
        <div className="zc-pdf-conflict-banner" role="alert">
          <span>Phát hiện xung đột phiên bản (rev {conflictState.currentRevision}). Dữ liệu chưa lưu của bạn vẫn được giữ trong bộ nhớ tạm.</span>
          <div className="zc-pdf-toolbar-group">
            <button type="button" className="zc-pdf-btn" onClick={handleExportJson}>Xuất JSON cứu dữ liệu</button>
            <button type="button" className="zc-pdf-btn" onClick={handleReloadLatest}>Tải lại bản mới nhất</button>
          </div>
        </div>
      )}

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
                  onStrokeStateChange={handleStrokeStateChange}
                />
              )}
            </PdfPageCanvas>
          )}
        </div>
      </div>

      <footer className="zc-pdf-statusbar" aria-live="polite">
        <span>{saveStatus.message}</span>
        <span>{storageNotice || ''}</span>
        {statusBarContent}
      </footer>
    </section>
  );
}

