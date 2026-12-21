// One row per field. Acknowledging an older send must not erase a newer edit.
let connection;
function open() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const req = indexedDB.open('zerocoder_progress_v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('fields');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return connection;
}

export async function readRows(scope) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction('fields').objectStore('fields')
      .getAll(IDBKeyRange.bound([scope, ''], [scope, '\uffff']));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveRow(scope, row, ack) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('fields', 'readwrite');
    const store = tx.objectStore('fields');
    const key = [scope, row.key];
    const req = store.get(key);
    req.onsuccess = () => {
      const old = req.result;
      if (old?.pending && !row.pending && old.id !== ack) return;
      if (!row.pending && old && old.at > row.at && old.id !== ack) return;
      store.put(row, key);
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
