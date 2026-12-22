import { createEmptyMockTestPersistedState, applyMockTestStateUpdate } from '../sql/sqlMockTestStore.js';

const maps = { s: 'solvedByQuestion', f: 'flaggedByQuestion', n: 'failedChecksByQuestion', d: 'draftsByQuestion' };
export function databaseView(client) {
  const result = createEmptyMockTestPersistedState();
  for (const key of client.rows.keys()) {
    const map = maps[key[0]];
    if (!map || key[1] !== '_') continue;
    const id = key.slice(2);
    let value = client.value(key);
    if (value == null || value === false) continue;
    if (key.startsWith('d_')) {
      try { value = JSON.parse(value); } catch { continue; }
    }
    result[map][id] = value;
  }
  return result;
}

export function importTests(client, load, midIds) {
  return client.importOnce('tests', async () => {
    const record = await load();
    const edits = [];
    for (const [prefix, map] of Object.entries(maps)) {
      for (const [id, value] of Object.entries(record[map] || {})) {
        if (client.rows.has('r_' + id) && (prefix === 'd' || prefix === 's')) continue;
        edits.push({ key: prefix + '_' + id, value: prefix === 'd' ? JSON.stringify(value) : value,
          midterm: midIds.has(id) });
      }
    }
    return edits;
  });
}

export function changeTest(client, action, midterm) {
  const id = action.questionId;
  const next = applyMockTestStateUpdate(databaseView(client), action);
  switch (action.type) {
    case 'toggle_flag': return client.put('f_' + id, !!next.flaggedByQuestion[id]);
    case 'increment_failed_check': return client.put('n_' + id, next.failedChecksByQuestion[id]);
    case 'mark_solved': return client.put('s_' + id, true);
    case 'set_draft': return client.put('d_' + id, JSON.stringify(action.value), { midterm, delay: midterm ? 0 : 2000 });
    case 'apply_solved_batch':
      for (const q of [...action.markSolvedIds, ...action.unmarkSolvedIds]) {
        client.put('s_' + q, !!next.solvedByQuestion[q], { midterm: true });
      }
      break;
    case 'reset_drafts':
      for (const q of action.questionIds) {
        client.put('r_' + q, true);
        client.put('d_' + q, null, { midterm: true });
      }
      break;
  }
}
