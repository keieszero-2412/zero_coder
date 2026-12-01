import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, RefreshCw, Trash2, AlertTriangle, CheckCircle2, FileText } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SOLE_ADMIN_UID } from '../../utils/accessPolicy';
import {
  buildDatabaseLectureUploadQueue,
  LECTURE_ID_PATTERN,
  listAllDatabaseLectures,
  parseDatabaseLectureMetaFromFilename,
} from '../../utils/databaseLectures';
import { pdfApi, MAX_PDF_BYTES } from '../../utils/pdfService';

const DEFAULT_LECTURE_TERM = 'mid-term';

const INITIAL_FORM = {
  lectureId: '',
  title: '',
  description: '',
  chapter: 'Chapter 1',
  order: '1',
  status: 'draft',
};

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminPdfManager({ api = pdfApi, listLectures = listAllDatabaseLectures }) {
  const { currentUser } = useAuth();
  const isVerifiedSoleAdmin =
    currentUser?.uid === SOLE_ADMIN_UID &&
    currentUser?.role === 'Admin' &&
    currentUser?.adminClaimVerified === true;

  const [lectures, setLectures] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [form, setForm] = useState(INITIAL_FORM);
  const [selectedFile, setSelectedFile] = useState(null);
  const [batchItems, setBatchItems] = useState([]);
  const [busyKey, setBusyKey] = useState('');
  const [progressMsg, setProgressMsg] = useState('');
  const [errorBanner, setErrorBanner] = useState(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editForm, setEditForm] = useState({ title: '', description: '', term: 'mid-term', chapter: 'General', order: '1', expectedUpdateTime: '' });
  const uploadFileRef = useRef(null);

  const loadLecturesWithMeta = useCallback(async () => {
    const [items, metaItems] = await Promise.all([
      listLectures(),
      api.isConfigured() && typeof api.listPdfMetadata === 'function'
        ? api.listPdfMetadata()
        : Promise.resolve([]),
    ]);
    if (!Array.isArray(metaItems) || metaItems.length === 0) return items;
    const updateTimeById = new Map(
      metaItems
        .filter((m) => m?.lectureId && typeof m.updateTime === 'string')
        .map((m) => [m.lectureId, m.updateTime])
    );
    return items.map((item) => (
      updateTimeById.has(item.lectureId)
        ? { ...item, updateTime: updateTimeById.get(item.lectureId) }
        : item
    ));
  }, [api, listLectures]);

  const refreshLectures = useCallback(async () => {
    if (!isVerifiedSoleAdmin) return;
    setLoadingList(true);
    try {
      const items = await loadLecturesWithMeta();
      setLectures(items);
    } catch (err) {
      setErrorBanner({ status: err?.status || 0, message: err?.message || 'Failed to load database_lectures.' });
    } finally {
      setLoadingList(false);
    }
  }, [isVerifiedSoleAdmin, loadLecturesWithMeta]);

  useEffect(() => {
    if (!isVerifiedSoleAdmin) return undefined;
    let cancelled = false;
    loadLecturesWithMeta()
      .then((items) => {
        if (!cancelled) setLectures(items);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorBanner({ status: err?.status || 0, message: err?.message || 'Failed to load database_lectures.' });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isVerifiedSoleAdmin, loadLecturesWithMeta]);

  if (!isVerifiedSoleAdmin) return null;

  const updateBatchItem = (key, patch) => {
    setBatchItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  const clearBatchQueue = () => {
    setBatchItems([]);
    setSelectedFile(null);
    if (uploadFileRef.current) uploadFileRef.current.value = '';
  };

  const handleFileSelectionChange = (e) => {
    const files = Array.from(e.target.files || []);
    setErrorBanner(null);
    setSuccessMsg('');
    if (files.length === 0) {
      setSelectedFile(null);
      setBatchItems([]);
      return;
    }
    if (files.length === 1) {
      const file = files[0];
      setSelectedFile(file);
      setBatchItems([]);
      const parsed = parseDatabaseLectureMetaFromFilename(file.name, Number(form.order) || 1, form.chapter || 'Chapter 1');
      setForm((prev) => ({
        ...prev,
        lectureId: prev.lectureId.trim() ? prev.lectureId : (parsed.hasNumber ? parsed.lectureId : prev.lectureId),
        title: prev.title.trim() ? prev.title : parsed.title,
        chapter: prev.title.trim() ? prev.chapter : parsed.chapter,
        order: prev.title.trim() ? prev.order : String(parsed.order),
      }));
      return;
    }
    setSelectedFile(null);
    setBatchItems(buildDatabaseLectureUploadQueue(files, { defaultChapter: form.chapter.trim() || 'Chapter 1' }));
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    setErrorBanner(null);
    setSuccessMsg('');

    if (batchItems.length > 1) {
      setBusyKey('batch-upload');
      let uploadedCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      const snapshot = [...batchItems];

      try {
        for (let i = 0; i < snapshot.length; i += 1) {
          const item = snapshot[i];
          if (item.status === 'success') {
            skippedCount += 1;
            continue;
          }

          const cleanId = String(item.lectureId || '').trim();
          const cleanTitle = String(item.title || '').trim();
          const cleanChapter = String(item.chapter || '').trim() || 'General';
          const cleanOrder = Number(item.order);

          if (!LECTURE_ID_PATTERN.test(cleanId)) {
            failedCount += 1;
            updateBatchItem(item.key, {
              status: 'error',
              progressMessage: '',
              errorMessage: 'Invalid Lecture ID (3-64 lowercase alphanumeric or hyphen characters).',
            });
            continue;
          }
          if (!cleanTitle) {
            failedCount += 1;
            updateBatchItem(item.key, {
              status: 'error',
              progressMessage: '',
              errorMessage: 'Title is required.',
            });
            continue;
          }
          if (!Number.isInteger(cleanOrder) || cleanOrder < 0 || cleanOrder > 10000) {
            failedCount += 1;
            updateBatchItem(item.key, {
              status: 'error',
              progressMessage: '',
              errorMessage: 'Order must be an integer between 0 and 10000.',
            });
            continue;
          }

          updateBatchItem(item.key, {
            status: 'uploading',
            progressMessage: 'Preparing PDF...',
            errorMessage: '',
          });
          setProgressMsg(`Uploading ${i + 1}/${snapshot.length}: ${item.file.name}...`);

          try {
            const created = await api.uploadPdf({
              file: item.file,
              metadata: {
                lectureId: cleanId,
                title: cleanTitle,
                description: form.description.trim(),
                term: DEFAULT_LECTURE_TERM,
                chapter: cleanChapter,
                order: cleanOrder,
                status: form.status,
              },
              onProgress: ({ message }) => updateBatchItem(item.key, { progressMessage: message || 'Uploading...' }),
            });
            uploadedCount += 1;
            updateBatchItem(item.key, {
              status: 'success',
              progressMessage: `Uploaded v${created.version}`,
              errorMessage: '',
              version: created.version,
            });
          } catch (err) {
            failedCount += 1;
            updateBatchItem(item.key, {
              status: 'error',
              progressMessage: '',
              errorMessage: err?.message || 'Upload failed.',
            });
          }
        }

        const totalHandled = uploadedCount + skippedCount;
        if (failedCount === 0 && uploadFileRef.current) {
          uploadFileRef.current.value = '';
        }
        if (uploadedCount > 0) {
          setProgressMsg('Refreshing lecture list from Firestore...');
          await refreshLectures();
        }
        if (uploadedCount > 0) {
          setSuccessMsg(`Uploaded ${uploadedCount} PDF${uploadedCount === 1 ? '' : 's'} (${totalHandled}/${snapshot.length} complete, status: ${form.status}).`);
        }
        if (failedCount > 0) {
          setErrorBanner({
            status: 0,
            message: `${failedCount} of ${snapshot.length} files failed. Review row errors and click Upload to retry remaining files.`,
          });
        }
      } finally {
        setBusyKey('');
        setProgressMsg('');
      }
      return;
    }

    if (!selectedFile) {
      setErrorBanner({ status: 400, message: 'Select a PDF file before uploading.' });
      return;
    }
    if (!form.title.trim()) {
      setErrorBanner({ status: 400, message: 'Title is required.' });
      return;
    }

    setBusyKey('upload');
    try {
      const metadata = {
        ...(form.lectureId.trim() ? { lectureId: form.lectureId.trim() } : {}),
        title: form.title.trim(),
        description: form.description.trim(),
        term: DEFAULT_LECTURE_TERM,
        chapter: form.chapter.trim() || 'General',
        order: Number(form.order) || 1,
        status: form.status,
      };
      const created = await api.uploadPdf({
        file: selectedFile,
        metadata,
        onProgress: ({ message }) => setProgressMsg(message),
      });
      setForm(INITIAL_FORM);
      setSelectedFile(null);
      if (uploadFileRef.current) uploadFileRef.current.value = '';
      setSuccessMsg(`Uploaded "${created.title}" (${created.lectureId}, v${created.version}).`);
      setProgressMsg('Refreshing lecture list from Firestore...');
      await refreshLectures();
    } catch (err) {
      setErrorBanner({ status: err?.status || 0, message: err?.message || 'Upload failed.' });
    } finally {
      setBusyKey('');
      setProgressMsg('');
    }
  };

  const handleReplace = async (lecture, file) => {
    if (!file) return;
    setErrorBanner(null);
    setSuccessMsg('');
    setBusyKey(`replace:${lecture.lectureId}`);
    try {
      const updated = await api.replacePdf(lecture.lectureId, {
        file,
        metadata: { status: lecture.status },
        onProgress: ({ message }) => setProgressMsg(message),
      });
      setSuccessMsg(`Replaced "${updated.title}" -> v${updated.version}.`);
      setProgressMsg('Refreshing lecture list from Firestore...');
      await refreshLectures();
    } catch (err) {
      setErrorBanner({ status: err?.status || 0, message: err?.message || 'Replace failed.' });
      await refreshLectures();
    } finally {
      setBusyKey('');
      setProgressMsg('');
    }
  };

  const handleDelete = async (lectureId) => {
    setErrorBanner(null);
    setSuccessMsg('');
    setConfirmDeleteId('');
    setBusyKey(`delete:${lectureId}`);
    try {
      await api.deletePdf(lectureId, {
        onProgress: ({ message }) => setProgressMsg(message),
      });
      setSuccessMsg(`Deleted lecture "${lectureId}".`);
      setProgressMsg('Refreshing lecture list from Firestore...');
      await refreshLectures();
    } catch (err) {
      setErrorBanner({ status: err?.status || 0, message: err?.message || 'Delete failed.' });
      await refreshLectures();
    } finally {
      setBusyKey('');
      setProgressMsg('');
    }
  };

  const handleStatusChange = async (lecture, nextStatus) => {
    setErrorBanner(null);
    setSuccessMsg('');
    setBusyKey(`status:${lecture.lectureId}`);
    try {
      const updated = await api.updatePdfMetadata(lecture.lectureId, {
        expectedUpdateTime: lecture.updateTime,
        metadata: { status: nextStatus },
        onProgress: ({ message }) => setProgressMsg(message),
      });
      if (updated?.updateTime) {
        setLectures((prev) => prev.map((item) => (
          item.lectureId === lecture.lectureId ? { ...item, ...updated } : item
        )));
      }
      setSuccessMsg(`Updated "${updated.title || lecture.lectureId}" status -> ${updated.status}.`);
      setProgressMsg('Refreshing lecture list from Firestore...');
      await refreshLectures();
    } catch (err) {
      setErrorBanner({
        status: err?.status || 0,
        message: err?.status === 409
          ? (err?.message || 'Conflict (409): This lecture was modified by another session. Reload and retry.')
          : (err?.message || 'Status update failed.'),
      });
      await refreshLectures();
    } finally {
      setBusyKey('');
      setProgressMsg('');
    }
  };

  const handleReconcile = async (lectureId) => {
    setErrorBanner(null);
    setSuccessMsg('');
    setBusyKey(`reconcile:${lectureId}`);
    try {
      await api.reconcilePdf(lectureId, {
        onProgress: ({ message }) => setProgressMsg(message),
      });
      setSuccessMsg(`Reconciled orphan R2 objects for "${lectureId}".`);
      setProgressMsg('Refreshing lecture list from Firestore...');
      await refreshLectures();
    } catch (err) {
      setErrorBanner({ status: err?.status || 0, message: err?.message || 'Reconciliation failed.' });
      await refreshLectures();
    } finally {
      setBusyKey('');
      setProgressMsg('');
    }
  };

  const startEdit = (lec) => {
    setEditingId(lec.lectureId);
    setEditForm({
      title: lec.title || '',
      description: lec.description || '',
      term: lec.term || 'mid-term',
      chapter: lec.chapter || 'General',
      order: String(lec.order ?? 1),
      expectedUpdateTime: lec.updateTime || '',
    });
  };

  const handleEditSave = async (e, lectureId) => {
    e.preventDefault();
    if (!editForm.title.trim()) {
      setErrorBanner({ status: 400, message: 'Title is required.' });
      return;
    }
    setErrorBanner(null);
    setSuccessMsg('');
    setBusyKey(`edit:${lectureId}`);
    try {
      const updated = await api.updatePdfMetadata(lectureId, {
        expectedUpdateTime: editForm.expectedUpdateTime,
        metadata: {
          title: editForm.title.trim(),
          description: editForm.description.trim(),
          term: editForm.term,
          chapter: editForm.chapter.trim() || 'General',
          order: Number(editForm.order) || 1,
        },
        onProgress: ({ message }) => setProgressMsg(message),
      });
      if (updated?.updateTime) {
        setLectures((prev) => prev.map((item) => (
          item.lectureId === lectureId ? { ...item, ...updated } : item
        )));
      }
      setEditingId('');
      setSuccessMsg(`Saved metadata for "${updated.title || lectureId}".`);
      setProgressMsg('Refreshing lecture list from Firestore...');
      await refreshLectures();
    } catch (err) {
      setErrorBanner({
        status: err?.status || 0,
        message: err?.status === 409
          ? (err?.message || 'Conflict (409): This lecture was modified by another session. Reload and retry.')
          : (err?.message || 'Metadata update failed.'),
      });
    } finally {
      setBusyKey('');
      setProgressMsg('');
    }
  };

  const fieldStyle = {
    width: '100%',
    padding: '0.55rem 0.75rem',
    backgroundColor: 'var(--bg-base)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-md)',
    fontSize: '0.875rem',
  };

  return (
    <div data-testid="admin-pdf-manager" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {!api.isConfigured() && (
        <div style={{ padding: '0.85rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-surface-elevated)', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
          PDF Worker API is not configured (`VITE_IMAGES_WORKER_URL` / `VITE_IMAGES_ENABLED`). Mutations require an active Worker endpoint.
        </div>
      )}

      {errorBanner && (
        <div role="alert" style={{ padding: '0.85rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--error)', backgroundColor: 'rgba(239, 68, 68, 0.08)', color: 'var(--error)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', fontSize: '0.875rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertTriangle size={16} />
            <span>{errorBanner.status ? `[HTTP ${errorBanner.status}] ` : ''}{errorBanner.message}</span>
          </div>
          <button type="button" onClick={() => setErrorBanner(null)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontWeight: 600 }}>Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div role="status" style={{ padding: '0.85rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--success)', backgroundColor: 'rgba(16, 185, 129, 0.1)', color: 'var(--success)', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem' }}>
          <CheckCircle2 size={16} />
          <span>{successMsg}</span>
        </div>
      )}

      {progressMsg && (
        <div aria-live="polite" style={{ padding: '0.65rem 1rem', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-surface-elevated)', color: 'var(--accent-primary)', fontSize: '0.85rem', fontWeight: 500 }}>
          {progressMsg}
        </div>
      )}

      <form onSubmit={handleUpload} style={{ padding: '1.25rem', backgroundColor: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
          Upload Database Lecture PDF (max {Math.round(MAX_PDF_BYTES / (1024 * 1024))} MiB provisional)
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
          <input
            aria-label="Lecture ID"
            placeholder={batchItems.length > 1 ? 'Auto-parsed per file below' : 'Lecture ID (e.g. db-sql-01, optional)'}
            value={form.lectureId}
            disabled={batchItems.length > 1}
            onChange={(e) => setForm((f) => ({ ...f, lectureId: e.target.value }))}
            style={{ ...fieldStyle, opacity: batchItems.length > 1 ? 0.55 : 1 }}
          />
          <input
            aria-label="Title"
            placeholder={batchItems.length > 1 ? 'Auto-parsed per file below' : 'Title *'}
            required={batchItems.length <= 1}
            disabled={batchItems.length > 1}
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            style={{ ...fieldStyle, opacity: batchItems.length > 1 ? 0.55 : 1 }}
          />
          <input
            aria-label="Chapter"
            placeholder="Chapter (e.g. Chapter 1)"
            disabled={batchItems.length > 1}
            value={form.chapter}
            onChange={(e) => setForm((f) => ({ ...f, chapter: e.target.value }))}
            style={{ ...fieldStyle, opacity: batchItems.length > 1 ? 0.55 : 1 }}
          />
          <input
            aria-label="Order"
            type="number"
            min="1"
            placeholder="Order"
            disabled={batchItems.length > 1}
            value={form.order}
            onChange={(e) => setForm((f) => ({ ...f, order: e.target.value }))}
            style={{ ...fieldStyle, opacity: batchItems.length > 1 ? 0.55 : 1 }}
          />
          <select aria-label="Status" value={form.status} disabled={Boolean(busyKey)} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} style={fieldStyle}>
            <option value="draft">draft</option>
            <option value="published">published</option>
            <option value="archived">archived</option>
          </select>
        </div>
        <input aria-label="Description" placeholder="Description (optional, shared for batch)" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} style={fieldStyle} />

        {batchItems.length > 1 && (
          <div
            data-testid="admin-pdf-batch-list"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.55rem',
              padding: '0.75rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-base)',
              maxHeight: '320px',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                Batch Queue ({batchItems.length} PDFs · Status: <code>{form.status}</code>)
              </span>
              <button
                type="button"
                onClick={clearBatchQueue}
                disabled={Boolean(busyKey)}
                className="button-secondary"
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
              >
                Clear Queue
              </button>
            </div>
            {batchItems.map((item, idx) => {
              const isLocked = Boolean(busyKey) || item.status === 'success';
              const badgeColor =
                item.status === 'success'
                  ? 'var(--success)'
                  : item.status === 'error'
                    ? 'var(--error)'
                    : item.status === 'uploading'
                      ? 'var(--accent-primary)'
                      : 'var(--text-secondary)';
              const badgeLabel =
                item.status === 'success'
                  ? `Uploaded v${item.version || 1}`
                  : item.status === 'error'
                    ? 'Failed'
                    : item.status === 'uploading'
                      ? (item.progressMessage || 'Uploading...')
                      : 'Queued';

              return (
                <div
                  key={item.key}
                  data-testid={`admin-pdf-batch-item-${idx}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.45rem',
                    padding: '0.6rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-surface-elevated)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                      {item.file.name} <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>({formatBytes(item.file.size)})</span>
                    </span>
                    <span
                      data-testid={`admin-pdf-batch-status-${idx}`}
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        padding: '0.1rem 0.45rem',
                        borderRadius: '99px',
                        border: `1px solid ${badgeColor}`,
                        color: badgeColor,
                      }}
                    >
                      {badgeLabel}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.45rem' }}>
                    <input
                      aria-label={`Batch Lecture ID ${idx + 1}`}
                      value={item.lectureId}
                      disabled={isLocked}
                      onChange={(e) => updateBatchItem(item.key, { lectureId: e.target.value })}
                      style={{ ...fieldStyle, padding: '0.35rem 0.55rem', fontSize: '0.78rem' }}
                    />
                    <input
                      aria-label={`Batch Title ${idx + 1}`}
                      value={item.title}
                      disabled={isLocked}
                      onChange={(e) => updateBatchItem(item.key, { title: e.target.value })}
                      style={{ ...fieldStyle, padding: '0.35rem 0.55rem', fontSize: '0.78rem' }}
                    />
                    <input
                      aria-label={`Batch Chapter ${idx + 1}`}
                      value={item.chapter}
                      disabled={isLocked}
                      onChange={(e) => updateBatchItem(item.key, { chapter: e.target.value })}
                      style={{ ...fieldStyle, padding: '0.35rem 0.55rem', fontSize: '0.78rem' }}
                    />
                    <input
                      aria-label={`Batch Order ${idx + 1}`}
                      type="number"
                      min="1"
                      value={item.order}
                      disabled={isLocked}
                      onChange={(e) => updateBatchItem(item.key, { order: e.target.value })}
                      style={{ ...fieldStyle, padding: '0.35rem 0.55rem', fontSize: '0.78rem' }}
                    />
                  </div>
                  {item.errorMessage && (
                    <div style={{ fontSize: '0.74rem', color: 'var(--error)' }}>{item.errorMessage}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
          <input
            ref={uploadFileRef}
            aria-label="Select PDF file"
            type="file"
            accept="application/pdf,.pdf"
            multiple
            onChange={handleFileSelectionChange}
            style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}
          />
          <button type="submit" disabled={Boolean(busyKey)} className="button-primary" style={{ padding: '0.6rem 1.25rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem', opacity: busyKey ? 0.6 : 1 }}>
            <Upload size={16} />
            <span>
              {busyKey === 'batch-upload'
                ? 'Uploading Batch...'
                : busyKey === 'upload'
                  ? 'Uploading...'
                  : batchItems.length > 1
                    ? `Upload ${batchItems.filter((item) => item.status !== 'success').length || batchItems.length} PDFs`
                    : 'Upload PDF'}
            </span>
          </button>
        </div>
      </form>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
            Lectures in Firestore ({lectures.length})
          </h3>
          <button type="button" onClick={refreshLectures} disabled={loadingList || Boolean(busyKey)} className="button-secondary" style={{ padding: '0.4rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem' }}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
        </div>

        {loadingList ? (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Loading lectures from Firestore...</p>
        ) : lectures.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>No database lectures uploaded yet.</p>
        ) : (
          lectures.map((lec) => {
            const isDeleting = lec.status === 'deleting';
            const isRowBusy =
              busyKey === `replace:${lec.lectureId}` ||
              busyKey === `delete:${lec.lectureId}` ||
              busyKey === `status:${lec.lectureId}` ||
              busyKey === `reconcile:${lec.lectureId}` ||
              busyKey === `edit:${lec.lectureId}`;
            const isEditing = editingId === lec.lectureId;
            return (
              <div key={lec.lectureId} data-testid={`admin-lecture-row-${lec.lectureId}`} style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', color: 'var(--text-primary)', fontWeight: 600 }}>
                      <FileText size={16} />
                      <span>{lec.title || lec.lectureId}</span>
                      <span style={{ fontSize: '0.75rem', padding: '0.1rem 0.45rem', borderRadius: '99px', backgroundColor: 'var(--bg-base)', border: '1px solid var(--border-color)', color: lec.status === 'published' ? 'var(--accent-primary)' : 'var(--text-secondary)' }}>
                        {lec.status}
                      </span>
                      {lec.reconcileRequired && (
                        <span style={{ fontSize: '0.75rem', color: 'var(--error)', fontWeight: 600 }}>reconcileRequired</span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      <code>{lec.lectureId}</code> · {lec.term} · {lec.chapter || '—'} · #{lec.order} · v{lec.version} · {formatBytes(lec.byteSize)}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    {!isDeleting && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(lec, lec.status === 'published' ? 'draft' : 'published')}
                        disabled={Boolean(busyKey)}
                        className={lec.status === 'published' ? 'button-secondary' : 'button-primary'}
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', opacity: isRowBusy ? 0.6 : 1 }}
                      >
                        {lec.status === 'published' ? 'Unpublish' : 'Publish'}
                      </button>
                    )}

                    {!isDeleting && lec.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(lec, 'archived')}
                        disabled={Boolean(busyKey)}
                        className="button-secondary"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', opacity: isRowBusy ? 0.6 : 1 }}
                      >
                        Archive
                      </button>
                    )}

                    {!isDeleting && (
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId('') : startEdit(lec))}
                        disabled={Boolean(busyKey)}
                        className="button-secondary"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
                      >
                        {isEditing ? 'Close Edit' : 'Edit'}
                      </button>
                    )}

                    {lec.reconcileRequired && !isDeleting && (
                      <button
                        type="button"
                        onClick={() => handleReconcile(lec.lectureId)}
                        disabled={Boolean(busyKey)}
                        className="button-secondary"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', color: 'var(--error)', borderColor: 'var(--error)' }}
                      >
                        Reconcile Orphans
                      </button>
                    )}

                    <label className="button-secondary" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', cursor: isRowBusy || isDeleting ? 'not-allowed' : 'pointer', opacity: isRowBusy || isDeleting ? 0.5 : 1 }}>
                      Replace PDF
                      <input
                        type="file"
                        aria-label={`Replace PDF for ${lec.lectureId}`}
                        accept="application/pdf,.pdf"
                        disabled={Boolean(busyKey) || isDeleting}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) handleReplace(lec, file);
                        }}
                        style={{ display: 'none' }}
                      />
                    </label>

                    {confirmDeleteId === lec.lectureId ? (
                      <>
                        <button type="button" onClick={() => handleDelete(lec.lectureId)} disabled={Boolean(busyKey)} className="button-primary" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', backgroundColor: 'var(--error)', color: 'var(--text-on-accent)' }}>
                          Confirm Delete
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId('')} className="button-secondary" style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setConfirmDeleteId(lec.lectureId)} disabled={Boolean(busyKey)} className="button-secondary" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', color: 'var(--error)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Trash2 size={14} />
                        <span>{isDeleting ? 'Retry Cleanup' : 'Delete'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <form onSubmit={(e) => handleEditSave(e, lec.lectureId)} style={{ paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.6rem' }}>
                      <input aria-label={`Edit Title ${lec.lectureId}`} placeholder="Title *" required value={editForm.title} onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))} style={fieldStyle} />
                      <input aria-label={`Edit Chapter ${lec.lectureId}`} placeholder="Chapter" value={editForm.chapter} onChange={(e) => setEditForm((f) => ({ ...f, chapter: e.target.value }))} style={fieldStyle} />
                      <input aria-label={`Edit Order ${lec.lectureId}`} type="number" min="0" placeholder="Order" value={editForm.order} onChange={(e) => setEditForm((f) => ({ ...f, order: e.target.value }))} style={fieldStyle} />
                      <select aria-label={`Edit Term ${lec.lectureId}`} value={editForm.term} onChange={(e) => setEditForm((f) => ({ ...f, term: e.target.value }))} style={fieldStyle}>
                        <option value="mid-term">mid-term</option>
                        <option value="final-term">final-term</option>
                      </select>
                    </div>
                    <input aria-label={`Edit Description ${lec.lectureId}`} placeholder="Description (optional)" value={editForm.description} onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))} style={fieldStyle} />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                      <button type="button" onClick={() => setEditingId('')} className="button-secondary" style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}>
                        Cancel
                      </button>
                      <button type="submit" disabled={Boolean(busyKey)} className="button-primary" style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}>
                        Save Changes
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
