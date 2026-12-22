import { MAX_SAVED_QUERIES, sanitizeWorkspaceRecord } from '../sql/sqlWorkspaceDb.js';

// Untouched sample SQL is not user work: skip it instead of reporting a conflict.
export function importWorkspace(client, load, samples) {
  return client.importOnce('playground', async () => {
    const record = await load();
    return [
      ...Object.entries(record.editorTextByDb).filter(([id, sql]) => sql !== samples[id])
        .map(([id, sql]) => ({ key: 'p_editor-' + id, value: sql })),
      ...record.savedQueries.map(query => ({ key: 'p_query-' + query.id, value: JSON.stringify(query) })),
    ].map(edit => ({ ...edit, midterm: false }));
  });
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
