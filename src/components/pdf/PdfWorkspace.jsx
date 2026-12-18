import { getPageText, searchPageItems } from '../../utils/pdf/pdfUnicodeSearch';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { openSafePdfDocument, PDF_LIMITS } from '../../utils/pdf/pdfConfig';
import {
  backfillAnnotationsPageId,
  computePdfSha256,
  loadWorkspaceRecord,
  normalizeWorkspacePages,
  PDF_SYNC_CHANNEL,
  requestPersistentStorage,
  saveWorkspaceWithRevision
} from '../../utils/pdf/pdfWorkspaceDb';
import { PdfToolbar } from './PdfToolbar';
import { PdfThumbnails } from './PdfThumbnails';
import { PdfPageCanvas } from './PdfPageCanvas';
import { PdfAnnotationLayer } from './PdfAnnotationLayer';
import '../../styles/pdf-workspace.css';

const TOOL_COLORS = [
  { value: '#facc15', label: 'Yellow' },
  { value: '#14b8a6', label: 'Teal' },
  { value: '#ef4444', label: 'Red' },
  { value: '#3b82f6', label: 'Blue' },
  { value: '#111827', label: 'Ink' }
];

const PEN_WIDTHS = [1, 2, 4];

function makePageId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12);
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function PdfWorkspace({
  pdfBytes,
  documentId,
  documentTitle = 'PDF Document',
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
  const workspaceRef = useRef(null);
  const toolbarWrapRef = useRef(null);
  const viewportRef = useRef(null);
  const fullscreenBtnRef = useRef(null);
  const deletedTriggerRef = useRef(null);
  const deletedMenuRef = useRef(null);
  const deletePageBtnRef = useRef(null);
  const deletedMenuId = useId();

  const slotRefs = useRef(new Map());
  const programScrollRef = useRef(false);
  const sessionEpochRef = useRef(0);
  const prevUserRef = useRef(userId);
  const tabIdRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const revisionRef = useRef(0);
  const hydratedRef = useRef(false);
  const savedPagesRef = useRef(null);
  const saveTimerRef = useRef(null);
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const prevBodyOverflowRef = useRef(null);
  const bodyScrollLockedRef = useRef(false);
  const fullscreenModeRef = useRef('none');

  const [pdfState, setPdfState] = useState({ pdfDoc: null, pdfjsLib: null, numPages: 0 });
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [baselineFingerprint, setBaselineFingerprint] = useState(null);
  const [baselineNotice, setBaselineNotice] = useState(null);
  const [saveStatus, setSaveStatus] = useState({ state: 'idle', revision: 0, message: 'No changes' });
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
  const [showDeletedMenu, setShowDeletedMenu] = useState(false);
  const [fullscreenMode, setFullscreenMode] = useState('none');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [pageBaseSize, setPageBaseSize] = useState(null);
  const [pageDimsMap, setPageDimsMap] = useState({});

  const [activeTool, setActiveTool] = useState('pan');
  const [activeColor, setActiveColor] = useState('#facc15');
  const [activeStrokeWidth, setActiveStrokeWidth] = useState(2);
  const [internalAnnotations, setInternalAnnotations] = useState([]);
  const [pages, setPages] = useState([]);
  const [selectedId, setSelectedId] = useState(null);

  const annotations = controlledAnnotations !== null ? controlledAnnotations : internalAnnotations;
  const visiblePages = useMemo(() => pages.filter((p) => !p.hidden), [pages]);
  const deletedPages = useMemo(() => pages.filter((p) => p.hidden), [pages]);

  const annotationsRef = useRef(annotations);
  const pagesRef = useRef(pages);
  const currentPageRef = useRef(currentPage);
  const showDeletedMenuRef = useRef(showDeletedMenu);
  const selectedIdRef = useRef(selectedId);

  useLayoutEffect(() => {
    annotationsRef.current = annotations;
    pagesRef.current = pages;
    currentPageRef.current = currentPage;
    showDeletedMenuRef.current = showDeletedMenu;
    selectedIdRef.current = selectedId;
    fullscreenModeRef.current = fullscreenMode;
  }, [annotations, pages, currentPage, showDeletedMenu, selectedId, fullscreenMode]);

  const isFullscreen = fullscreenMode !== 'none';

  const pushHistorySnapshot = useCallback((snapshot) => {
    if (!hydratedRef.current) return;
    undoStackRef.current = [...undoStackRef.current.slice(-49), snapshot];
    redoStackRef.current = [];
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(false);
  }, []);

  const applyControlledOrInternalAnnotations = useCallback((nextOrUpdater) => {
    if (onAnnotationsChange) {
      onAnnotationsChange(nextOrUpdater);
    } else {
      setInternalAnnotations(nextOrUpdater);
    }
  }, [onAnnotationsChange]);

  const updateAnnotations = useCallback((updater, { markDirty = true, recordHistory = true } = {}) => {
    const prev = annotationsRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    if (recordHistory && hydratedRef.current && next !== prev) {
      pushHistorySnapshot({
        annotations: prev,
        pages: pagesRef.current,
        currentPage: currentPageRef.current
      });
    }
    if (markDirty && hydratedRef.current) {
      setSaveStatus((s) => ({ ...s, state: 'unsaved', message: 'Unsaved changes' }));
    }
    applyControlledOrInternalAnnotations(next);
  }, [applyControlledOrInternalAnnotations, pushHistorySnapshot]);

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const previous = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    setCanUndo(undoStackRef.current.length > 0);

    const currentSnapshot = {
      annotations: annotationsRef.current,
      pages: pagesRef.current,
      currentPage: currentPageRef.current
    };
    redoStackRef.current = [...redoStackRef.current.slice(-49), currentSnapshot];
    setCanRedo(true);

    applyControlledOrInternalAnnotations(() => previous.annotations);
    if (Array.isArray(previous.pages)) {
      setPages(previous.pages);
      const nextVisible = previous.pages.filter((p) => !p.hidden);
      setCurrentPage(Math.max(1, Math.min(previous.currentPage || 1, Math.max(1, nextVisible.length))));
    }
    setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Unsaved changes' }));
  }, [applyControlledOrInternalAnnotations]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const nextState = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    setCanRedo(redoStackRef.current.length > 0);

    const currentSnapshot = {
      annotations: annotationsRef.current,
      pages: pagesRef.current,
      currentPage: currentPageRef.current
    };
    undoStackRef.current = [...undoStackRef.current.slice(-49), currentSnapshot];
    setCanUndo(true);

    applyControlledOrInternalAnnotations(() => nextState.annotations);
    if (Array.isArray(nextState.pages)) {
      setPages(nextState.pages);
      const nextVisible = nextState.pages.filter((p) => !p.hidden);
      setCurrentPage(Math.max(1, Math.min(nextState.currentPage || 1, Math.max(1, nextVisible.length))));
    }
    setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Unsaved changes' }));
  }, [applyControlledOrInternalAnnotations]);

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

  // Picking a swatch also recolors the selected annotation, not only future ones.
  const handlePickColor = useCallback((value) => {
    setActiveColor(value);
    if (!selectedId) return;
    updateAnnotations((prev) => prev.map((a) => {
      if (a.id !== selectedId) return a;
      if (a.type === 'text') return { ...a, color: value === '#facc15' ? '#111827' : value };
      if (a.type === 'highlight' || a.type === 'note') return { ...a, color: value };
      return a;
    }));
  }, [selectedId, updateAnnotations]);

  const handleDeleteAnnotation = useCallback((id) => {
    updateAnnotations((prev) => prev.filter((a) => a.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
  }, [updateAnnotations]);

  const lockBodyScroll = useCallback(() => {
    if (typeof document === 'undefined' || bodyScrollLockedRef.current) return;
    prevBodyOverflowRef.current = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    bodyScrollLockedRef.current = true;
  }, []);

  const unlockBodyScroll = useCallback(() => {
    if (typeof document === 'undefined' || !bodyScrollLockedRef.current) return;
    document.body.style.overflow = prevBodyOverflowRef.current ?? '';
    prevBodyOverflowRef.current = null;
    bodyScrollLockedRef.current = false;
  }, []);

  const enterFullscreen = useCallback(async () => {
    const el = workspaceRef.current;
    if (!el) return;
    if (typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        if (typeof document !== 'undefined' && document.fullscreenElement === el) {
          setFullscreenMode('native');
          return;
        }
      } catch {
        // Fall through to CSS fallback when blocked/rejected
      }
    }
    lockBodyScroll();
    setFullscreenMode('fallback');
  }, [lockBodyScroll]);

  const exitFullscreen = useCallback(async () => {
    const el = workspaceRef.current;
    if (typeof document !== 'undefined' && el && document.fullscreenElement === el && typeof document.exitFullscreen === 'function') {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore native exit errors and finish state cleanup below
      }
    }
    unlockBodyScroll();
    setFullscreenMode('none');
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => fullscreenBtnRef.current?.focus?.());
    }
  }, [unlockBodyScroll]);

  const handleToggleFullscreen = useCallback(() => {
    if (fullscreenModeRef.current === 'none') {
      enterFullscreen();
    } else {
      exitFullscreen();
    }
  }, [enterFullscreen, exitFullscreen]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleFsChange = () => {
      const el = workspaceRef.current;
      if (el && document.fullscreenElement === el) {
        setFullscreenMode('native');
      } else if (fullscreenModeRef.current === 'native') {
        unlockBodyScroll();
        setFullscreenMode('none');
        requestAnimationFrame(() => fullscreenBtnRef.current?.focus?.());
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      unlockBodyScroll();
    };
  }, [unlockBodyScroll]);

  // Increment session epoch immediately on logout or account switch & clear in-memory state (never delete IndexedDB)
  useEffect(() => {
    if (prevUserRef.current !== userId) {
      sessionEpochRef.current += 1;
      prevUserRef.current = userId;
      clearTimeout(saveTimerRef.current);
      hydratedRef.current = false;
      savedPagesRef.current = null;
      revisionRef.current = 0;
      undoStackRef.current = [];
      redoStackRef.current = [];
      setCanUndo(false);
      setCanRedo(false);
      setHasInProgressStroke(false);
      setInternalAnnotations([]);
      setPages([]);
      setSelectedId(null);
      setShowDeletedMenu(false);
      setConflictState(null);
      setBaselineNotice(null);
      setIoError(null);
      setSaveStatus({ state: 'idle', revision: 0, message: 'No changes' });
      setSearchQuery('');
      setSearchResults(null);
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
    savedPagesRef.current = null;
    undoStackRef.current = [];
    redoStackRef.current = [];
    setCanUndo(false);
    setCanRedo(false);
    setShowDeletedMenu(false);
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
            ? (persistRes.persisted ? 'Persistent storage: Enabled' : 'Local storage: Temporary (best-effort)')
            : 'Local storage: Best-effort'
        );

        const loaded = await loadWorkspaceRecord({
          context,
          currentBaselineFingerprint: fp
        });
        if (cancelled || sessionEpochRef.current !== capturedEpoch) return;

        if (loaded.status === 'baseline_mismatch') {
          setBaselineNotice({
            type: 'mismatch',
            message: 'Warning: The source PDF has changed since your last save. Existing annotations are preserved for review.'
          });
        } else if (loaded.status === 'baseline_unverified') {
          setBaselineNotice({
            type: 'unverified',
            message: 'Unable to verify source PDF SHA-256 in this browser.'
          });
        }

        if (loaded.record) {
          revisionRef.current = loaded.record.revision || 1;
          savedPagesRef.current = Array.isArray(loaded.record.pages) ? loaded.record.pages : null;
          const loadedAnns = backfillAnnotationsPageId(loaded.record.annotations);
          applyControlledOrInternalAnnotations(() => loadedAnns);
          setPages((prev) => {
            const count = prev.filter((p) => p.kind === 'source').length;
            return count > 0 ? normalizeWorkspacePages(savedPagesRef.current, count) : prev;
          });
          setSaveStatus({
            state: 'saved',
            revision: revisionRef.current,
            message: `Loaded (rev ${revisionRef.current})`
          });
        } else {
          revisionRef.current = 0;
          savedPagesRef.current = null;
          applyControlledOrInternalAnnotations(() => []);
          setSaveStatus({ state: 'idle', revision: 0, message: 'No changes' });
        }
        hydratedRef.current = true;
      } catch (err) {
        if (!cancelled && sessionEpochRef.current === capturedEpoch) {
          setSaveStatus({ state: 'error', revision: revisionRef.current, message: err?.message || 'Failed to load workspace.' });
          hydratedRef.current = true;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, userId, documentId, pdfBytes, applyControlledOrInternalAnnotations]);

  // Debounced transactional autosave
  useEffect(() => {
    if (authLoading || !userId || !documentId || !hydratedRef.current) return undefined;
    if (saveStatus.state !== 'unsaved') return undefined;

    const capturedEpoch = sessionEpochRef.current;
    const context = { userId, documentId, sessionEpoch: capturedEpoch };
    const snapshot = annotations;
    const pagesSnapshot = pages;

    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      if (sessionEpochRef.current !== capturedEpoch) return;
      setSaveStatus((prev) => ({ ...prev, state: 'saving', message: 'Saving...' }));
      try {
        const saved = await saveWorkspaceWithRevision({
          context,
          annotations: snapshot,
          pages: pagesSnapshot,
          baselineFingerprint,
          expectedRevision: revisionRef.current,
          tabId: tabIdRef.current
        });
        if (sessionEpochRef.current !== capturedEpoch) return;
        revisionRef.current = saved.revision;
        setSaveStatus({
          state: 'saved',
          revision: saved.revision,
          message: `Saved (rev ${saved.revision})`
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
            message: `Revision conflict (another tab saved rev ${err.currentRevision})`
          });
        } else {
          setSaveStatus({
            state: 'error',
            revision: revisionRef.current,
            message: err?.message || 'Save failed.'
          });
        }
      }
    }, 550);

    return () => clearTimeout(saveTimerRef.current);
  }, [annotations, pages, authLoading, userId, documentId, baselineFingerprint, saveStatus.state]);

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
          message: `Another tab updated to rev ${msg.revision}`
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
      setPages([]);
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
        setPages(normalizeWorkspacePages(savedPagesRef.current, pdfDoc.numPages));
        setLoadingPdf(false);
        if (onDocumentLoaded) {
          onDocumentLoaded({ numPages: pdfDoc.numPages, documentId, userId, sessionEpoch: capturedEpoch });
        }
      } catch (err) {
        if (!cancelled && sessionEpochRef.current === capturedEpoch) {
          setPdfState({ pdfDoc: null, pdfjsLib: null, numPages: 0 });
          setLoadError(err?.message || 'Unable to open PDF document.');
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
        activeLoadingTask.destroy().catch(() => { });
      }
    };
  }, [authLoading, userId, documentId, pdfBytes, onDocumentLoaded]);

  const handlePageDimensions = useCallback((dims) => {
    setPageBaseSize((prev) => prev || { pdfWidth: dims.pdfWidth, pdfHeight: dims.pdfHeight });
    if (dims?.pageId) {
      setPageDimsMap((prev) => {
        const cur = prev[dims.pageId];
        if (cur && cur.pdfWidth === dims.pdfWidth && cur.pdfHeight === dims.pdfHeight) return prev;
        return { ...prev, [dims.pageId]: { pdfWidth: dims.pdfWidth, pdfHeight: dims.pdfHeight } };
      });
    }
    if (onPageDimensions) {
      onPageDimensions(dims);
    }
  }, [onPageDimensions]);

  // Auto-compute scale when fitMode is 'width' or 'page' (re-runs on fullscreen changes too)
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
    const rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(recomputeFit) : null;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recomputeFit) : null;
    if (ro && viewportRef.current) ro.observe(viewportRef.current);
    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [fitMode, pageBaseSize, fullscreenMode]);

  // Sliding-window IntersectionObserver to track visible page during scroll
  useEffect(() => {
    const root = viewportRef.current;
    if (!root || visiblePages.length === 0 || typeof IntersectionObserver === 'undefined') return undefined;

    const ratios = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        if (programScrollRef.current) return;
        for (const entry of entries) {
          const disp = Number(entry.target.getAttribute('data-display-page'));
          if (Number.isFinite(disp)) {
            ratios.set(disp, entry.isIntersecting ? entry.intersectionRatio : 0);
          }
        }
        let bestPage = null;
        let bestRatio = 0;
        for (const [disp, ratio] of ratios.entries()) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestPage = disp;
          }
        }
        if (bestPage !== null && bestRatio > 0) {
          setCurrentPage((prev) => (prev === bestPage ? prev : bestPage));
        }
      },
      { root, threshold: [0, 0.25, 0.5, 0.75] }
    );

    for (const el of slotRefs.current.values()) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [visiblePages]);

  const scrollToPage = useCallback((targetDisplayPage) => {
    const clamped = Math.max(1, Math.min(Math.max(1, visiblePages.length), targetDisplayPage));
    setCurrentPage(clamped);
    const el = slotRefs.current.get(clamped);
    const vp = viewportRef.current;
    if (el && vp) {
      programScrollRef.current = true;
      vp.scrollTop = Math.max(0, el.offsetTop - vp.offsetTop - 12);
      setTimeout(() => {
        programScrollRef.current = false;
      }, 150);
    }
  }, [visiblePages.length]);

  const doc = pdfState.pdfDoc;
  const results = searchResults?.doc === doc && searchResults.pages === visiblePages &&
    searchResults.query === searchQuery ? searchResults : null;
  const matchCount = results?.hits.length ?? 0;
  const selectedHit = results?.hits[activeMatchIndex];

  useEffect(() => {
    if (!doc || !searchQuery.trim()) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      const byPage = new Map();
      const hits = [];
      for (const [index, entry] of visiblePages.entries()) {
        if (stopped) return;
        if (entry.kind === 'blank') continue;
        try {
          const content = await getPageText(doc, entry.sourcePageIndex);
          if (stopped) return;
          const matches = searchPageItems(content.items, searchQuery);
          if (matches.length) {
            byPage.set(entry.pageId, matches);
            matches.forEach((_, local) => hits.push({ page: index + 1, local }));
          }
        } catch {
          // A page without readable text must not prevent searching later pages.
        }
      }
      if (!stopped) {
        setActiveMatchIndex(0);
        setSearchResults({ doc, pages: visiblePages, query: searchQuery, hits, byPage });
      }
    }, 160);
    return () => { stopped = true; clearTimeout(timer); };
  }, [doc, visiblePages, searchQuery]);

  useEffect(() => {
    if (selectedHit) scrollToPage(selectedHit.page);
  }, [selectedHit, scrollToPage]);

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

  const handleAddBlankPage = useCallback(() => {
    if (!pdfState.pdfDoc) return;
    const curPages = pagesRef.current;
    const curVisible = curPages.filter((p) => !p.hidden);
    const curPage = currentPageRef.current;
    pushHistorySnapshot({ annotations: annotationsRef.current, pages: curPages, currentPage: curPage });

    const insertAfterIdx = Math.max(0, Math.min(curVisible.length - 1, curPage - 1));
    const anchor = curVisible[insertAfterIdx];
    const newPage = { pageId: `blank-${makePageId()}`, kind: 'blank', hidden: false };
    const idx = anchor ? curPages.findIndex((p) => p.pageId === anchor.pageId) : curPages.length - 1;
    const nextPages = [...curPages];
    nextPages.splice(idx + 1, 0, newPage);
    setPages(nextPages);

    if (hydratedRef.current) {
      setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Unsaved changes' }));
    }
    const nextDisplay = Math.min(curVisible.length + 1, curPage + 1);
    setTimeout(() => scrollToPage(nextDisplay), 50);
  }, [pdfState.pdfDoc, pushHistorySnapshot, scrollToPage]);

  const handleDeleteCurrentPage = useCallback(() => {
    const curPages = pagesRef.current;
    const curVisible = curPages.filter((p) => !p.hidden);
    if (curVisible.length <= 1) return;
    const curPage = currentPageRef.current;
    const target = curVisible[curPage - 1];
    if (!target) return;

    pushHistorySnapshot({ annotations: annotationsRef.current, pages: curPages, currentPage: curPage });

    if (target.kind === 'blank') {
      setPages(curPages.filter((p) => p.pageId !== target.pageId));
      applyControlledOrInternalAnnotations((prev) => prev.filter((a) => a.pageId !== target.pageId));
      setSelectedId(null);
    } else {
      setPages(curPages.map((p) => (p.pageId === target.pageId ? { ...p, hidden: true } : p)));
    }

    if (hydratedRef.current) {
      setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Unsaved changes' }));
    }
    setCurrentPage((prev) => Math.max(1, Math.min(prev, curVisible.length - 1)));
  }, [applyControlledOrInternalAnnotations, pushHistorySnapshot]);

  const handleRestorePage = useCallback((pageId) => {
    const curPages = pagesRef.current;
    const target = curPages.find((p) => p.pageId === pageId);
    if (!target || !target.hidden) return;

    pushHistorySnapshot({ annotations: annotationsRef.current, pages: curPages, currentPage: currentPageRef.current });

    const nextPages = curPages.map((p) => (p.pageId === pageId ? { ...p, hidden: false } : p));
    setPages(nextPages);
    const remainingHidden = nextPages.filter((p) => p.hidden);
    if (remainingHidden.length === 0) {
      setShowDeletedMenu(false);
      requestAnimationFrame(() => deletePageBtnRef.current?.focus?.());
    }
    if (hydratedRef.current) {
      setSaveStatus((prev) => ({ ...prev, state: 'unsaved', message: 'Unsaved changes' }));
    }
  }, [pushHistorySnapshot]);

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
      const nextAnns = backfillAnnotationsPageId(loaded.record?.annotations);
      savedPagesRef.current = Array.isArray(loaded.record?.pages) ? loaded.record.pages : null;
      if (pdfState.numPages > 0) {
        setPages(normalizeWorkspacePages(savedPagesRef.current, pdfState.numPages));
      }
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
        message: `Reloaded (rev ${revisionRef.current})`
      });
    } catch (err) {
      if (sessionEpochRef.current === capturedEpoch) {
        setIoError(err?.message || 'Unable to reload latest workspace.');
      }
    }
  }, [userId, documentId, baselineFingerprint, pdfState.numPages, updateAnnotations]);

  const handleRestoreOriginal = useCallback(() => {
    if (!annotations.length) return;
    const confirmed = window.confirm('Clear all annotations in this workspace to restore the original document view? The source PDF file is not modified.');
    if (!confirmed) return;
    setSelectedId(null);
    updateAnnotations(() => [], { markDirty: true });
  }, [annotations.length, updateAnnotations]);

  // Deleted menu focus & outside-click management
  useEffect(() => {
    if (!showDeletedMenu) return undefined;
    const rafId = requestAnimationFrame(() => {
      const firstItem = deletedMenuRef.current?.querySelector('[role="menuitem"]');
      firstItem?.focus?.();
    });
    const handleOutside = (e) => {
      if (deletedMenuRef.current?.contains(e.target) || deletedTriggerRef.current?.contains(e.target)) return;
      setShowDeletedMenu(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('pointerdown', handleOutside);
    };
  }, [showDeletedMenu]);

  // Keyboard shortcuts: Esc precedence + Undo/Redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        const active = document.activeElement;
        const insideWorkspace = Boolean(active && workspaceRef.current?.contains(active));
        if (
          insideWorkspace &&
          (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
        ) {
          e.preventDefault();
          active.blur();
          if (active.dataset?.annControl === 'true') {
            setSelectedId(null);
          }
          return;
        }
        if (showDeletedMenuRef.current) {
          e.preventDefault();
          setShowDeletedMenu(false);
          deletedTriggerRef.current?.focus?.();
          return;
        }
        if (selectedIdRef.current) {
          e.preventDefault();
          setSelectedId(null);
          return;
        }
        if (fullscreenModeRef.current === 'fallback') {
          e.preventDefault();
          exitFullscreen();
        }
        return;
      }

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
  }, [handleUndo, handleRedo, exitFullscreen]);

  const handleDeletedMenuKeyDown = useCallback((e) => {
    const items = Array.from(deletedMenuRef.current?.querySelectorAll('[role="menuitem"]') || []);
    if (!items.length) return;
    const curIdx = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(curIdx + 1) % items.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(curIdx - 1 + items.length) % items.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1].focus();
    }
  }, []);

  const handleExportPdf = useCallback(async () => {
    if (!pdfBytes || !userId || hasInProgressStroke || exportingPdf) return;
    setExportingPdf(true);
    setIoError(null);
    try {
      const [{ exportFlattenedPdf }, vnFontMod, latinFontMod] = await Promise.all([
        import('../../utils/pdf/pdfExport'),
        import('@fontsource/noto-sans/files/noto-sans-vietnamese-400-normal.woff?url'),
        import('@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'),
      ]);
      const vnFontUrl = vnFontMod.default;
      const latinFontUrl = latinFontMod.default;
      const [vnRes, latinRes] = await Promise.all([
        fetch(vnFontUrl),
        fetch(latinFontUrl)
      ]);
      const vnFontBytes = vnRes.ok ? new Uint8Array(await vnRes.arrayBuffer()) : null;
      const latinFontBytes = latinRes.ok ? new Uint8Array(await latinRes.arrayBuffer()) : null;
      const outBytes = await exportFlattenedPdf({
        pdfBytes,
        annotations,
        pages,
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
      setIoError(err?.message || 'Unable to export PDF.');
    } finally {
      setExportingPdf(false);
    }
  }, [pdfBytes, userId, documentId, annotations, pages, hasInProgressStroke, exportingPdf]);

  if (authLoading) {
    return <div className="zc-pdf-empty-state" role="status">Verifying account...</div>;
  }

  if (!userId) {
    return <div className="zc-pdf-empty-state" role="alert">Please sign in to open PDF Workspace.</div>;
  }

  const isLastPage = visiblePages.length <= 1;
  const deletePageDesc = isLastPage
    ? 'Cannot delete the last remaining page'
    : 'Delete page from your workspace (hidden for you only; original PDF is unchanged)';
  const showColorOptions = activeTool === 'highlight' || activeTool === 'pen' || activeTool === 'text';

  const annotationToolbar = (
    <div className="zc-pdf-ann-tools">
      <div className="zc-pdf-toolbar-group" role="group" aria-label="Interaction mode">
        {[
          { id: 'pan', label: 'Pan' },
          { id: 'select', label: 'Select' }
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
      </div>

      <span className="zc-pdf-toolbar-sep" role="separator" aria-orientation="vertical" />

      <div className="zc-pdf-toolbar-group" role="group" aria-label="Annotation tools">
        {[
          { id: 'highlight', label: 'Highlight' },
          { id: 'note', label: 'Note' },
          { id: 'text', label: 'Text' },
          { id: 'pen', label: 'Pen' },
          { id: 'eraser', label: 'Eraser' }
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

        {showColorOptions && (
          <span className="zc-pdf-inline-options" role="group" aria-label="Color options">
            {TOOL_COLORS.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                className={`zc-pdf-swatch-btn ${activeColor === swatch.value ? 'active' : ''}`}
                aria-label={`Color ${swatch.label}`}
                aria-pressed={activeColor === swatch.value}
                title={swatch.label}
                style={{ '--swatch-color': swatch.value }}
                onClick={() => handlePickColor(swatch.value)}
              />
            ))}
          </span>
        )}

        {activeTool === 'pen' && (
          <span className="zc-pdf-inline-options" role="group" aria-label="Stroke width">
            {PEN_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                className={`zc-pdf-btn zc-pdf-btn-compact ${activeStrokeWidth === w ? 'active' : ''}`}
                aria-pressed={activeStrokeWidth === w}
                onClick={() => setActiveStrokeWidth(w)}
              >
                {w}px
              </button>
            ))}
          </span>
        )}

        {selectedId && (
          <button
            type="button"
            className="zc-pdf-btn zc-pdf-btn-danger"
            onClick={() => handleDeleteAnnotation(selectedId)}
          >
            Delete
          </button>
        )}
      </div>

      <span className="zc-pdf-toolbar-sep" role="separator" aria-orientation="vertical" />

      <div className="zc-pdf-toolbar-group" role="group" aria-label="History controls">
        <button
          type="button"
          className="zc-pdf-btn"
          disabled={!canUndo}
          onClick={handleUndo}
          title="Undo (Ctrl+Z)"
        >
          Undo
        </button>
        <button
          type="button"
          className="zc-pdf-btn"
          disabled={!canRedo}
          onClick={handleRedo}
          title="Redo (Ctrl+Y)"
        >
          Redo
        </button>
        {annotations.length > 0 && (
          <button type="button" className="zc-pdf-btn" onClick={handleRestoreOriginal} title="Clear all annotations">
            Reset
          </button>
        )}
      </div>

      <div className="zc-pdf-toolbar-group zc-pdf-toolbar-actions-end" role="group" aria-label="Page and export actions">
        <button
          type="button"
          className="zc-pdf-btn"
          disabled={!pdfState.pdfDoc}
          onClick={handleAddBlankPage}
          title="Insert a blank note page after the current page"
        >
          Add Page
        </button>
        <button
          ref={deletePageBtnRef}
          type="button"
          className="zc-pdf-btn"
          disabled={!pdfState.pdfDoc || isLastPage}
          onClick={handleDeleteCurrentPage}
          title={deletePageDesc}
          aria-label={isLastPage ? 'Cannot delete the last remaining page' : 'Delete Page'}
          aria-description={deletePageDesc}
        >
          Delete Page
        </button>
        {deletedPages.length > 0 && (
          <button
            ref={deletedTriggerRef}
            type="button"
            className={`zc-pdf-btn ${showDeletedMenu ? 'active' : ''}`}
            aria-expanded={showDeletedMenu}
            aria-haspopup="menu"
            aria-controls={showDeletedMenu ? deletedMenuId : undefined}
            onClick={() => setShowDeletedMenu((prev) => !prev)}
          >
            Deleted ({deletedPages.length})
          </button>
        )}
        <button
          type="button"
          className="zc-pdf-btn zc-pdf-btn-primary"
          disabled={!pdfBytes || hasInProgressStroke || exportingPdf}
          onClick={handleExportPdf}
          title="Export PDF with flattened annotations"
        >
          {exportingPdf ? 'Exporting...' : 'Export PDF'}
        </button>
        {extraToolbarControls}
      </div>
    </div>
  );

  const deletedMenuPopover = showDeletedMenu && deletedPages.length > 0 ? (
    <div
      ref={deletedMenuRef}
      id={deletedMenuId}
      className="zc-pdf-deleted-menu"
      role="menu"
      aria-label="Deleted pages"
      onKeyDown={handleDeletedMenuKeyDown}
    >
      {deletedPages.map((hp) => {
        const pageLabel = hp.kind === 'blank' ? 'Blank page' : `Source page ${hp.sourcePageIndex}`;
        return (
          <button
            key={hp.pageId}
            type="button"
            role="menuitem"
            className="zc-pdf-deleted-menuitem"
            onClick={() => handleRestorePage(hp.pageId)}
          >
            <span>{pageLabel}</span>
            <span className="zc-pdf-restore-tag">Restore</span>
          </button>
        );
      })}
    </div>
  ) : null;

  const fallbackSize = pageBaseSize || { pdfWidth: 595, pdfHeight: 842 };

  return (
    <section
      ref={workspaceRef}
      className={`zc-pdf-workspace ${fullscreenMode === 'fallback' ? 'is-fullscreen-fallback' : ''} ${isFullscreen ? 'is-fullscreen' : ''}`}
      aria-label={`PDF Workspace: ${documentTitle}`}
    >
      <div ref={toolbarWrapRef} className="zc-pdf-toolbar-wrap">
        <PdfToolbar
          currentPage={currentPage}
          numPages={visiblePages.length || pdfState.numPages}
          scale={scale}
          fitMode={fitMode}
          showThumbnails={showThumbnails}
          isFullscreen={isFullscreen}
          fullscreenBtnRef={fullscreenBtnRef}
          searchQuery={searchQuery}
          matchCount={matchCount}
          activeMatchIndex={activeMatchIndex}
          onPageChange={scrollToPage}
          onZoomChange={(next) => {
            setFitMode('custom');
            setScale(next);
          }}
          onFitModeChange={setFitMode}
          onRotate={() => setRotation((prev) => (prev + 90) % 360)}
          onToggleThumbnails={() => setShowThumbnails((prev) => !prev)}
          onToggleFullscreen={handleToggleFullscreen}
          onSearchQueryChange={handleSearchQueryChange}
          onStepMatch={handleStepMatch}
          extraControls={annotationToolbar}
          toolbarPopover={deletedMenuPopover}
        />
      </div>

      {baselineNotice && (
        <div className="zc-pdf-notice-banner" role="status">
          <span>{baselineNotice.message}</span>
        </div>
      )}

      {ioError && (
        <div className="zc-pdf-error-banner" role="alert">
          <span>{ioError}</span>
          <button type="button" className="zc-pdf-btn" onClick={() => setIoError(null)}>Dismiss</button>
        </div>
      )}

      {conflictState && (
        <div className="zc-pdf-conflict-banner" role="alert">
          <span>Revision conflict detected (rev {conflictState.currentRevision}). Unsaved changes remain in memory.</span>
          <div className="zc-pdf-toolbar-group">
            <button type="button" className="zc-pdf-btn" onClick={handleReloadLatest}>Reload latest</button>
          </div>
        </div>
      )}

      <div className="zc-pdf-body">
        {showThumbnails && pdfState.pdfDoc && (
          <PdfThumbnails
            rotation={rotation}
            pdfDoc={pdfState.pdfDoc}
            pages={visiblePages}
            numPages={visiblePages.length}
            currentPage={currentPage}
            onSelectPage={scrollToPage}
          />
        )}

        <div ref={viewportRef} className="zc-pdf-viewport" tabIndex={0}>
          {loadingPdf && <div className="zc-pdf-empty-state" role="status">Loading PDF...</div>}
          {loadError && <div className="zc-pdf-error-banner" role="alert">{loadError}</div>}
          {!loadingPdf && !loadError && !pdfState.pdfDoc && (
            <div className="zc-pdf-empty-state">No PDF document selected.</div>
          )}
          {!loadingPdf && !loadError && pdfState.pdfDoc && (
            <div className="zc-pdf-pages-stack">
              {visiblePages.map((entry, idx) => {
                const displayNumber = idx + 1;
                const shouldRender = Math.abs(displayNumber - currentPage) <= 2;
                const dims = pageDimsMap[entry.pageId] || fallbackSize;
                const isQuarterTurn = rotation === 90 || rotation === 270;
                const slotW = (isQuarterTurn ? dims.pdfHeight : dims.pdfWidth) * scale;
                const slotH = (isQuarterTurn ? dims.pdfWidth : dims.pdfHeight) * scale;

                return (
                  <div
                    key={entry.pageId}
                    ref={(el) => {
                      if (el) slotRefs.current.set(displayNumber, el);
                      else slotRefs.current.delete(displayNumber);
                    }}
                    className="zc-pdf-page-slot"
                    data-page-id={entry.pageId}
                    data-display-page={displayNumber}
                    style={{ minWidth: `${slotW}px`, minHeight: `${slotH}px` }}
                  >
                    {shouldRender ? (
                      <PdfPageCanvas
                        pdfDoc={pdfState.pdfDoc}
                        pdfjsLib={pdfState.pdfjsLib}
                        pageId={entry.pageId}
                        kind={entry.kind}
                        pageNumber={entry.sourcePageIndex || displayNumber}
                        displayNumber={displayNumber}
                        defaultPageSize={fallbackSize}
                        scale={scale}
                        rotation={rotation}
                        matches={results?.byPage.get(entry.pageId)}
                        activeMatchIndex={selectedHit?.page === displayNumber ? selectedHit.local : -1}
                        onPageDimensions={handlePageDimensions}
                      >
                        <PdfAnnotationLayer
                          pageId={entry.pageId}
                          pageNumber={entry.sourcePageIndex || displayNumber}
                          pdfWidth={dims.pdfWidth}
                          pdfHeight={dims.pdfHeight}
                          scale={scale}
                          rotation={rotation}
                          activeTool={activeTool}
                          activeColor={activeColor}
                          activeStrokeWidth={activeStrokeWidth}
                          annotations={annotations}
                          selectedId={selectedId}
                          onSelectAnnotation={setSelectedId}
                          onAddAnnotation={handleAddAnnotation}
                          onUpdateAnnotation={handleUpdateAnnotation}
                          onDeleteAnnotation={handleDeleteAnnotation}
                          onStrokeStateChange={handleStrokeStateChange}
                        />
                      </PdfPageCanvas>
                    ) : (
                      <div
                        className="zc-pdf-page-placeholder"
                        style={{ width: `${slotW}px`, height: `${slotH}px` }}
                      >
                        Page {displayNumber}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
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
