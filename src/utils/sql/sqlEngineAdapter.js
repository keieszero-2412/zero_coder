/**
 * Main-thread SQLite WASM engine adapter managing a dedicated module Web Worker.
 * Stores immutable dataset bytes only in memory for clean reset() and cancel() recovery.
 */

export function createSqlEngineAdapter({
  createWorker = () => new Worker(new URL('./sql.worker.js', import.meta.url), { type: 'module' }),
} = {}) {
  let worker = null;
  let reqSeq = 0;
  let pending = new Map();
  let queue = Promise.resolve();
  let pristineBytes = null;
  let currentManifestEntry = null;

  const rejectAllPending = (reason) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pending.clear();
  };

  const ensureWorker = () => {
    if (worker) return worker;
    worker = createWorker();
    worker.onmessage = (event) => {
      const { id, ok, data, error } = event.data || {};
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      clearTimeout(entry.timer);
      if (ok) entry.resolve(data);
      else entry.reject(new Error(error || 'Worker execution failed'));
    };
    worker.onerror = (event) => {
      const msg = event?.message || 'SQLite worker error';
      rejectAllPending(msg);
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        worker = null;
      }
    };
    return worker;
  };

  const sendRequest = (type, payload, timeoutMs = 30000) => {
    return new Promise((resolve, reject) => {
      const w = ensureWorker();
      const id = ++reqSeq;
      const timer = timeoutMs > 0
        ? setTimeout(async () => {
          pending.delete(id);
          reject(new Error(`Query timed out after ${timeoutMs}ms; worker restarted.`));
          await cancelAndReload().catch(() => {});
        }, timeoutMs)
        : null;
      pending.set(id, { resolve, reject, timer });
      w.postMessage({ id, type, payload });
    });
  };

  const enqueue = (fn) => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  async function cancelAndReload() {
    if (worker) {
      try {
        worker.terminate();
      } catch {
        // ignore
      }
      worker = null;
    }
    rejectAllPending('Query cancelled by user');
    if (pristineBytes) {
      const copy = new Uint8Array(pristineBytes);
      return sendRequest('LOAD_DATASET', { bytes: copy, manifestEntry: currentManifestEntry }, 30000);
    }
    return { reloaded: false };
  }

  return {
    init() {
      return enqueue(() => sendRequest('INIT', {}, 30000));
    },

    loadDataset(bytes, manifestEntry = null) {
      const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      pristineBytes = new Uint8Array(src);
      currentManifestEntry = manifestEntry;
      return enqueue(() => {
        const copy = new Uint8Array(pristineBytes);
        return sendRequest('LOAD_DATASET', { bytes: copy, manifestEntry }, 30000);
      });
    },

    listObjects() {
      return enqueue(() => sendRequest('LIST_OBJECTS', {}, 15000));
    },

    describeObject(name) {
      return enqueue(() => sendRequest('DESCRIBE_OBJECT', { name }, 15000));
    },

    execute(sql, { timeoutMs = 15000, maxRows = 1000 } = {}) {
      return enqueue(() => sendRequest('EXECUTE', { sql, maxRows }, timeoutMs));
    },

    cancel() {
      return cancelAndReload();
    },

    reset() {
      if (!pristineBytes) {
        return Promise.reject(new Error('No dataset loaded to reset.'));
      }
      return enqueue(() => {
        const copy = new Uint8Array(pristineBytes);
        return sendRequest('LOAD_DATASET', { bytes: copy, manifestEntry: currentManifestEntry }, 30000);
      });
    },

    dispose() {
      rejectAllPending('Adapter disposed');
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        worker = null;
      }
      pristineBytes = null;
      currentManifestEntry = null;
    },
  };
}
