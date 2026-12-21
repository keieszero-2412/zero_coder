import { useEffect, useReducer } from 'react';
import { CloudCheck, CloudOff, CloudAlert, RefreshCw, Download } from 'lucide-react';
import { progress, userClients, watchSync } from '../utils/progress/client';

const labels = {
  offline: [CloudOff, 'Offline', 'Ngoại tuyến'],
  saving: [RefreshCw, 'Saving…', 'Đang lưu…'],
  error: [CloudAlert, 'Sync failed. Retry', 'Lỗi đồng bộ. Thử lại'],
  synced: [CloudCheck, 'Synced', 'Đã đồng bộ'],
  conflict: [Download, 'Download conflicting drafts', 'Tải bản nháp xung đột'],
};

export function ProgressSync({ uid }) {
  const [, render] = useReducer(n => n + 1, 0);
  useEffect(() => {
    const stop = watchSync(render);
    const resume = () => {
      for (const course of ['database', 'programming']) progress(uid, course).flush();
      render();
    };
    resume();
    window.addEventListener('online', resume);
    window.addEventListener('offline', render);
    window.addEventListener('pagehide', resume);
    return () => {
      stop();
      window.removeEventListener('online', resume);
      window.removeEventListener('offline', render);
      window.removeEventListener('pagehide', resume);
    };
  }, [uid]);
  const clients = userClients(uid);
  const copies = clients.flatMap(c => [...c.rows.values()]
    .filter(r => r.key.startsWith('conflict_')).map(r => ({ course: c.course, ...r })));
  const states = clients.map(c => c.status());
  const state = !navigator.onLine ? 'offline' : states.includes('error') ? 'error'
    : states.includes('saving') ? 'saving' : 'synced';
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(copies, null, 2)], { type: 'application/json' }));
    link.download = 'zerocoder-conflicts.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <div className="zc-progress-sync" aria-live="polite">
    {[state, ...(copies.length ? ['conflict'] : [])].map(status => {
      const [Icon, en, vi] = labels[status];
      const label = navigator.language.startsWith('vi') ? vi : en;
      return <button type="button" key={status} title={label} aria-label={label}
        onClick={status === 'conflict' ? download : () => clients.forEach(c => { c.flush(); c.refresh(); })}>
        <Icon size={16} aria-hidden="true" /><span>{label}</span>
      </button>;
    })}
  </div>;
}
