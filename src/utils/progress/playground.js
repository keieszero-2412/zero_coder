import { MAX_SAVED_QUERIES, sanitizeWorkspaceRecord } from '../sql/sqlWorkspaceDb.js';

export function importWorkspace(client, record) {
  for (const [id, sql] of Object.entries(record.editorTextByDb)) {
    client.put('p_editor-' + id, sql, { legacy: true });
  }
  for (const query of record.savedQueries) {
    client.put('p_query-' + query.id, JSON.stringify(query), { legacy: true });
  }
}

export function playgroundView(client) {
  const editors = {};
  const saved = [];
  for (const key of client.rows.keys()) {
    const value = client.value(key);
    if (typeof value !== 'string') continue;
    if (key.startsWith('p_editor-')) editors[key.slice(9)] = value;
    if (key.startsWith('p_query-')) {
      try {
        const query = JSON.parse(value);
        if (query?.id === key.slice(8)) saved.push(query);
      } catch { /* Ignore malformed legacy entries. */ }
    }
  }
  saved.sort((a, b) => b.savedAt - a.savedAt);
  const { editorTextByDb, savedQueries } = sanitizeWorkspaceRecord(client.uid || 'local', {
    editorTextByDb: editors, savedQueries: saved.slice(0, MAX_SAVED_QUERIES),
  });
  return { editorTextByDb, savedQueries };
}
