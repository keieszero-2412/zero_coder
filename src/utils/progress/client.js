import { auth, db, envConfig } from '../../config/firebase.js';
import { createProgress } from './engine.js';
import { progressBackend } from './firestore.js';
import * as cache from './cache.js';

const clients = new Map();
const watchers = new Set();
function notify() {
  for (const fn of watchers) fn();
}
export function watchSync(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}
export function userClients(uid) {
  return [...clients.values()].filter(client => client.uid === uid);
}
export function progress(uid, course = 'database') {
  if (!uid) return null;
  const scope = JSON.stringify([envConfig.projectId, uid, course]);
  if (!clients.has(scope)) {
    const client = createProgress({
      backend: progressBackend(db, uid, course), scope, cache,
      active: () => auth.currentUser?.uid === uid && navigator.onLine, notify,
    });
    clients.set(scope, { ...client, uid, course });
  }
  return clients.get(scope);
}

export function observe(client, type, listener) {
  if (!client) return;
  const stop = client.subscribe(listener);
  const refresh = () => client.refresh(type);
  refresh();
  window.addEventListener('focus', refresh);
  window.addEventListener('online', refresh);
  return () => {
    stop();
    window.removeEventListener('focus', refresh);
    window.removeEventListener('online', refresh);
    client.flush();
  };
}
