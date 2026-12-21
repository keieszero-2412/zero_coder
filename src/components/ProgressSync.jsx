import { useEffect, useReducer, useState } from 'react';
import { Flag, CloudCheck, CloudOff, CloudAlert, RefreshCw, Download } from 'lucide-react';
import { progress, userClients, watchSync } from '../utils/progress/client';

import { importFlags } from '../utils/progress/programming';
import { envConfig } from '../config/firebase';

const labels = {
  flags: [Flag, 'Import old flags', 'Nhập cờ cũ'],
  offline: [CloudOff, 'Offline', 'Ngoại tuyến'],
  saving: [RefreshCw, 'Saving…', 'Đang lưu…'],
  error: [CloudAlert, 'Sync failed. Retry', 'Lỗi đồng bộ. Thử lại'],
  synced: [CloudCheck, 'Synced', 'Đã đồng bộ'],
  conflict: [Download, 'Download conflicting drafts', 'Tải bản nháp xung đột'],
};

export function ProgressSync({ uid }) {
  const importKey = 'zerocoder-flags-import-' + envConfig.projectId + '-' + uid;
  const [legacy, setLegacy] = useState(() => {
    try {
      if (localStorage.getItem(importKey)) return null;
      const flags = JSON.parse(localStorage.getItem('flagged_problems') || '{}');
      return Object.values(flags).includes(true) ? flags : null;
    } catch { return null; }
  });
  async function confirmFlags() {
    const client = progress(uid, 'programming');
    const consent = window.confirm(navigator.language.startsWith('vi')
      ? 'Cờ cũ có thể thuộc người khác dùng chung trình duyệt. Chỉ nhập nếu tất cả là của bạn. Tiếp tục?'
      : 'Old flags may belong to another browser user. Import only if all are yours. Continue?');
    if (!consent) return;
    await client.ready;
    importFlags(client, legacy, consent);
    setLegacy(null);
    try { localStorage.setItem(importKey, '1'); } catch { /* Scoped cache still deduplicates. */ }
  }
  const [, render] = useReducer(n => n + 1, 0);
  useEffect(() => {
    const stop = watchSync(render);
    const resume = () => {
      for (const course of ['database', 'programming']) progress(uid, course).retry();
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
  return <div className="zc-progress-sync" data-sync={state} aria-live="polite">
    {[state, ...(copies.length ? ['conflict'] : []), ...(legacy ? ['flags'] : [])].map(status => {
      const [Icon, en, vi] = labels[status];
      const label = navigator.language.startsWith('vi') ? vi : en;
      return <button type="button" key={status} title={label} aria-label={label}
        onClick={status === 'flags' ? confirmFlags : status === 'conflict' ? download : () => clients.forEach(c => { c.retry(); c.refresh(); })}>
        <Icon size={16} aria-hidden="true" /><span>{label}</span>
      </button>;
    })}
  </div>;
}
