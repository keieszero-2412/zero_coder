import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, FileText, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { listPublishedDatabaseLectures } from '../../utils/databaseLectures';
import { pdfApi } from '../../utils/pdfService';
import { getDefaultPdfCacheLifecycle } from '../../utils/pdfCacheLifecycle';

const PdfWorkspaceLazy = lazy(() =>
  import('../pdf/PdfWorkspace').then((m) => ({ default: m.PdfWorkspace }))
);

export function createSessionLecturesStore() {
  const byUid = new Map();
  return {
    get(uid) {
      if (!uid) return null;
      return byUid.has(uid) ? byUid.get(uid) : null;
    },
    set(uid, items) {
      if (!uid) return;
      byUid.set(uid, Array.isArray(items) ? items : []);
    },
    clear(uid) {
      if (!uid) byUid.clear();
      else byUid.delete(uid);
    },
  };
}

const defaultSessionLecturesStore = createSessionLecturesStore();

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DatabaseLecturesView({
  term = null,
  listLectures = listPublishedDatabaseLectures,
  downloadPdf = (lectureId, opts) => pdfApi.downloadPdf(lectureId, opts),
  onOpenLecture = null,
  sessionStore = defaultSessionLecturesStore,
  cacheLifecycle = getDefaultPdfCacheLifecycle(),
}) {
  const { currentUser, loading: authLoading } = useAuth();
  const currentUid = currentUser?.uid || null;
  const sessionKey = currentUid ? `${currentUid}:${term || 'all'}` : null;

  const [lecturesState, setLecturesState] = useState(() => {
    const cached = sessionKey ? sessionStore.get(sessionKey) : null;
    return {
      ownerKey: sessionKey,
      items: cached || [],
      loading: !cached,
      error: '',
    };
  });
  const [search, setSearch] = useState('');

  const [pdfState, setPdfState] = useState({
    uid: null,
    lecture: null,
    bytes: null,
    loadingId: '',
    progressText: '',
    error: '',
  });
  const loadRequestRef = useRef(0);

  // Invalidate any in-flight PDF download immediately on logout or account switch.
  useEffect(() => {
    loadRequestRef.current += 1;
  }, [currentUid]);

  const lectures = useMemo(
    () => (lecturesState.ownerKey === sessionKey ? lecturesState.items : (sessionKey ? sessionStore.get(sessionKey) || [] : [])),
    [lecturesState, sessionKey, sessionStore]
  );
  const loading = lecturesState.ownerKey === sessionKey ? lecturesState.loading : !(sessionKey && sessionStore.get(sessionKey));
  const error = lecturesState.ownerKey === sessionKey ? lecturesState.error : '';

  const isSameOwner = Boolean(currentUid && pdfState.uid === currentUid);
  const activeLecture = isSameOwner ? pdfState.lecture : null;
  const activePdfBytes = isSameOwner ? pdfState.bytes : null;
  const loadingPdfId = isSameOwner ? pdfState.loadingId : '';
  const loadingProgressText = isSameOwner ? pdfState.progressText : '';
  const pdfError = pdfState.uid === currentUid ? pdfState.error : '';

  useEffect(() => {
    let cancelled = false;
    const capturedUid = currentUid;
    const capturedKey = sessionKey;
    const capturedGen = cacheLifecycle?.getPdfCacheContext?.().generation ?? 0;
    const cached = capturedKey ? sessionStore.get(capturedKey) : null;
    setLecturesState({
      ownerKey: capturedKey,
      items: cached || [],
      loading: !cached,
      error: '',
    });

    listLectures({ term })
      .then(async (items) => {
        if (cancelled) return;
        if (capturedKey) sessionStore.set(capturedKey, items);
        if (capturedUid && cacheLifecycle?.registerPublishedLectures) {
          await cacheLifecycle.registerPublishedLectures(capturedUid, capturedGen, items);
        }
        if (!cancelled) {
          setLecturesState({ ownerKey: capturedKey, items, loading: false, error: '' });
        }
      })
      .catch(async (err) => {
        if (cancelled) return;
        if (capturedUid && cacheLifecycle?.handleLecturesListError) {
          await cacheLifecycle.handleLecturesListError(capturedUid, capturedGen, err);
        }
        if (!cancelled) {
          setLecturesState((prev) => ({
            ownerKey: capturedKey,
            items: prev.ownerKey === capturedKey ? prev.items : [],
            loading: false,
            error: err?.message || 'Failed to load published database lectures.',
          }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [term, listLectures, currentUid, sessionKey, sessionStore, cacheLifecycle]);

  const handleRefresh = useCallback(async () => {
    const capturedUid = currentUid;
    const capturedKey = sessionKey;
    const capturedGen = cacheLifecycle?.getPdfCacheContext?.().generation ?? 0;
    setLecturesState((prev) => ({ ...prev, ownerKey: capturedKey, loading: true, error: '' }));
    try {
      const items = await listLectures({ term });
      if (capturedKey) sessionStore.set(capturedKey, items);
      if (capturedUid && cacheLifecycle?.registerPublishedLectures) {
        await cacheLifecycle.registerPublishedLectures(capturedUid, capturedGen, items);
      }
      setLecturesState({ ownerKey: capturedKey, items, loading: false, error: '' });
    } catch (err) {
      if (capturedUid && cacheLifecycle?.handleLecturesListError) {
        await cacheLifecycle.handleLecturesListError(capturedUid, capturedGen, err);
      }
      setLecturesState((prev) => ({
        ownerKey: capturedKey,
        items: prev.ownerKey === capturedKey ? prev.items : [],
        loading: false,
        error: err?.message || 'Failed to load published database lectures.',
      }));
    }
  }, [term, listLectures, currentUid, sessionKey, sessionStore, cacheLifecycle]);

  const filteredLectures = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return lectures;
    return lectures.filter((lec) =>
      [lec.title, lec.chapter, lec.description, lec.lectureId]
        .some((field) => String(field || '').toLowerCase().includes(q))
    );
  }, [lectures, search]);

  const handleOpen = async (lecture) => {
    if (typeof onOpenLecture === 'function') {
      onOpenLecture(lecture);
      return;
    }
    if (!currentUid) {
      setPdfState({
        uid: null,
        lecture: null,
        bytes: null,
        loadingId: '',
        error: 'Sign in to open published Database PDFs.',
      });
      return;
    }

    const requestId = ++loadRequestRef.current;
    const capturedUid = currentUid;
    setPdfState((prev) => ({
      uid: capturedUid,
      lecture: prev.uid === capturedUid ? prev.lecture : null,
      bytes: prev.uid === capturedUid ? prev.bytes : null,
      loadingId: lecture.lectureId,
      progressText: 'Loading PDF...',
      error: '',
    }));

    try {
      const result = await downloadPdf(lecture.lectureId, {
        expectedSha256: lecture.sha256 || '',
        expectedVersion: lecture.version || null,
        onProgress: (prog) => {
          if (loadRequestRef.current !== requestId || capturedUid !== currentUid) return;
          if (prog?.stage === 'downloading' && Number.isFinite(prog.loadedBytes)) {
            const total = prog.totalBytes || lecture.byteSize;
            const text = total
              ? `Loading ${formatBytes(prog.loadedBytes)} / ${formatBytes(total)}`
              : `Loading ${formatBytes(prog.loadedBytes)}`;
            setPdfState((prev) => (prev.uid === capturedUid && prev.loadingId === lecture.lectureId ? { ...prev, progressText: text } : prev));
          }
        },
      });
      if (loadRequestRef.current !== requestId || capturedUid !== currentUid) {
        return;
      }
      if (lecture.sha256 && result.sha256 && lecture.sha256 !== result.sha256) {
        throw new Error('Lecture PDF checksum mismatch with Firestore metadata.');
      }
      if (lecture.version && result.reportedVersion && Number(lecture.version) !== Number(result.reportedVersion)) {
        throw new Error('Lecture PDF version mismatch with Firestore metadata.');
      }
      setPdfState({
        uid: capturedUid,
        lecture,
        bytes: result.bytes,
        loadingId: '',
        progressText: '',
        error: '',
      });
    } catch (err) {
      if (loadRequestRef.current === requestId) {
        setPdfState((prev) => ({
          uid: capturedUid,
          lecture: prev.uid === capturedUid ? prev.lecture : null,
          bytes: prev.uid === capturedUid ? prev.bytes : null,
          loadingId: '',
          progressText: '',
          error: err?.message || 'Failed to download PDF lecture.',
        }));
      }
    }
  };

  const handleClosePdf = () => {
    loadRequestRef.current += 1;
    setPdfState({
      uid: currentUid,
      lecture: null,
      bytes: null,
      loadingId: '',
      progressText: '',
      error: '',
    });
  };

  if (activeLecture && activePdfBytes) {
    return (
      <div data-testid="database-pdf-workspace-shell" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <div
          className="glass-panel"
          style={{
            padding: '0.75rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <button
            type="button"
            onClick={handleClosePdf}
            className="button-secondary"
            style={{ padding: '0.45rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}
          >
            <ArrowLeft size={15} />
            <span>Back to Lectures</span>
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.92rem' }}>
            <FileText size={16} style={{ color: 'var(--accent-primary)' }} />
            <span>{activeLecture.title || activeLecture.lectureId}</span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
              {activeLecture.chapter || 'General'} · v{activeLecture.version}
            </span>
          </div>
        </div>

        <Suspense
          fallback={
            <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', borderRadius: 'var(--radius-md)' }}>
              Loading PDF Workspace...
            </div>
          }
        >
          <PdfWorkspaceLazy
            pdfBytes={activePdfBytes}
            documentId={activeLecture.lectureId}
            documentTitle={activeLecture.title || activeLecture.lectureId}
            userId={currentUid}
            authLoading={authLoading}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div data-testid="database-lectures-view" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '420px' }}>
          <Search size={15} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
          <input
            type="search"
            aria-label="Search database lectures"
            placeholder="Search lectures by title or chapter..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: '100%',
              padding: '0.55rem 0.75rem 0.55rem 2.25rem',
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-md)',
              fontSize: '0.875rem',
            }}
          />
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={loading}
          className="button-secondary"
          style={{ padding: '0.5rem 0.9rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
        >
          <RefreshCw size={14} />
          <span>Refresh</span>
        </button>
      </div>

      {(error || pdfError) && (
        <div role="alert" style={{ padding: '0.85rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--error)', backgroundColor: 'rgba(239, 68, 68, 0.08)', color: 'var(--error)', fontSize: '0.875rem' }}>
          {pdfError || error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
          Loading published Database lectures...
        </div>
      ) : filteredLectures.length === 0 ? (
        <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border-color)' }}>
          <BookOpen size={28} style={{ color: 'var(--text-tertiary)', marginBottom: '0.75rem' }} />
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
            {lectures.length === 0 ? 'No published Database lectures yet' : 'No matching lectures'}
          </div>
          <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            {lectures.length === 0
              ? 'Published Database PDF lectures will appear here automatically once uploaded by the administrator.'
              : 'Try clearing or adjusting your search query.'}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1rem' }}>
          {filteredLectures.map((lecture) => {
            const isOpening = loadingPdfId === lecture.lectureId;
            return (
              <article
                key={lecture.lectureId}
                data-testid={`database-lecture-card-${lecture.lectureId}`}
                className="glass-panel"
                style={{
                  padding: '1.15rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.9rem',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    <span>{lecture.chapter || 'General'}</span>
                    <span>#{lecture.order} · v{lecture.version}</span>
                  </div>
                  <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <FileText size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                    <span>{lecture.title || lecture.lectureId}</span>
                  </h3>
                  {lecture.description && (
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {lecture.description}
                    </p>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '0.5rem', borderTop: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-tertiary)' }}>
                    PDF · {formatBytes(lecture.byteSize)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpen(lecture)}
                    disabled={Boolean(loadingPdfId)}
                    className="button-primary"
                    style={{ padding: '0.42rem 0.9rem', fontSize: '0.82rem', opacity: isOpening ? 0.65 : 1 }}
                  >
                    {isOpening ? (loadingProgressText || 'Loading PDF...') : 'Open PDF'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
