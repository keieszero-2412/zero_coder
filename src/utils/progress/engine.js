import { newer } from './resolve.js';

export function createProgress({ backend, scope, cache, active, notify = () => {} }) {
  const rows = new Map();
  const listeners = new Set();
  const timers = new Map();
  const readyKeys = new Set();
  let busy = false;
  let failed = false;
  let cacheError = false;
  let reading = 0;
  let clock = 0;
  const emit = key => {
    if (key) for (const fn of listeners) fn(key);
    notify();
  };
  const persist = (row, ack) => cache.saveRow(scope, row, ack).catch(() => {
    cacheError = true;
    notify();
  });
  function accept(key, cell, ack) {
    const old = rows.get(key);
    if (!cell || (old?.pending && old.id !== ack) || (!ack && !newer(cell, old))) return;
    const row = { ...cell, key, pending: false };
    rows.set(key, row);
    persist(row, ack);
    emit(key);
  }
  async function drain() {
    if (busy || !active()) return;
    busy = true;
    try {
      while (active() && readyKeys.size) {
        const key = readyKeys.values().next().value;
        readyKeys.delete(key);
        const edit = rows.get(key);
        if (!edit?.pending) continue;
        const { remote, conflict, barrier } = await backend.send(edit);
        const current = rows.get(key);
        if (current.id !== edit.id) {
          if (remote?.id === edit.id) {
            current.base = edit.id;
            await persist(current);
          }
          continue;
        }
        if (conflict) {
          const copy = { ...edit, originalKey: key, key: 'conflict_' + edit.id, pending: false };
          rows.set(copy.key, copy);
          await persist(copy);
          if (cacheError) break;
        }
        accept(key, remote ?? { at: barrier, value: null, id: 'reset' }, edit.id);
        failed = false;
      }
    } catch {
      failed = true;
    } finally {
      busy = false;
      notify();
    }
  }
  function flush(key) {
    for (const [k, row] of rows) {
      if (row.pending && (!key || key === k)) {
        clearTimeout(timers.get(k));
        timers.delete(k);
        readyKeys.add(k);
      }
    }
    return drain();
  }
  const ready = cache.readRows(scope).then(saved => {
    for (const row of saved) {
      if (!rows.has(row.key)) {
        rows.set(row.key, row);
        emit(row.key);
      }
    }
    return flush();
  }).catch(() => { cacheError = true; notify(); });

  async function refresh(type = 'summary') {
    reading++;
    notify();
    try {
      await ready;
      if (!active()) return;
      const changes = type === 'summary' ? await backend.readSummary()
        : type === 'playground' ? await backend.readPlayground()
        : { [type]: await backend.readDraft(type) };
      if (!active()) return;
      for (const [key, cell] of Object.entries(changes)) {
        if (key.startsWith('s_') && cell?.id === 'legacy') put(key, true, { legacy: true });
        else accept(key, cell);
      }
      failed = false;
    } catch {
      failed = true;
    } finally {
      reading--;
      notify();
    }
  }
  function put(key, value, { legacy = false, midterm = false, delay = 0 } = {}) {
    const old = rows.get(key);
    if (legacy && old) return;
    if (old && old.value === value && key.startsWith('s_') && value === true && !midterm) return;
    const at = legacy ? 0 : (clock = Math.max(Date.now(), clock + 1));
    const row = { key, value, at, midterm, id: crypto.randomUUID(),
      base: old?.pending ? old.base : old?.id || '', pending: true };
    rows.set(key, row);
    emit(key);
    clearTimeout(timers.get(key));
    readyKeys.delete(key);
    persist(row).then(() => {
      if (rows.get(key) !== row) return;
      if (delay) timers.set(key, setTimeout(() => flush(key), delay));
      else flush(key);
    });
  }
  function value(key) {
    const cell = rows.get(key);
    if (key.startsWith('d_') && (rows.get('r_' + key.slice(2))?.at ?? -1) >= cell?.at) return null;
    return cell?.value;
  }
  return {
    rows, value, put, flush, refresh, ready,
    subscribe(fn) {
      listeners.add(fn);
      for (const key of rows.keys()) fn(key);
      return () => listeners.delete(fn);
    },
    status() {
      if (cacheError || failed) return 'error';
      if (busy || reading || [...rows.values()].some(row => row.pending)) return 'saving';
      return 'synced';
    },
  };
}
