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
  let hasLoadedDataset = false;

  const terminateWorker = () => {
    if (worker) {
      try {
        worker.terminate();
      } catch {
        // ignore
      }
      worker = null;
    }
    hasLoadedDataset = false;
  };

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
      terminateWorker();
    };
    return worker;
  };

  const sendRequest = (type, payload, timeoutMs = 30000, transferables = []) => {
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
      const msg = { id, type, payload };
      if (transferables.length > 0) {
        w.postMessage(msg, transferables);
      } else {
        w.postMessage(msg);
      }
    });
  };

  const sendLoadDataset = (bytes, manifestEntry) => {
    const copy = new Uint8Array(bytes);
    const transferables = copy.buffer instanceof ArrayBuffer ? [copy.buffer] : [];
    hasLoadedDataset = true;
    return sendRequest('LOAD_DATASET', { bytes: copy, manifestEntry }, 30000, transferables);
  };

  const enqueue = (fn) => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  async function cancelAndReload() {
    terminateWorker();
    rejectAllPending('Query cancelled by user');
    if (pristineBytes) {
      return sendLoadDataset(pristineBytes, currentManifestEntry);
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
        if (hasLoadedDataset) {
          terminateWorker();
        }
        return sendLoadDataset(pristineBytes, manifestEntry);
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
        if (hasLoadedDataset) {
          terminateWorker();
        }
        return sendLoadDataset(pristineBytes, currentManifestEntry);
      });
    },

    dispose() {
      rejectAllPending('Adapter disposed');
      terminateWorker();
      pristineBytes = null;
      currentManifestEntry = null;
    },
  };
}
