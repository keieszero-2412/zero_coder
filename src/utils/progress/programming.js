export function programmingView(client) {
  const completed = {};
  const flagged = {};
  for (const key of client.rows.keys()) {
    if (client.value(key) !== true) continue;
    if (key.startsWith('s_')) completed[key.slice(2)] = true;
    if (key.startsWith('f_')) flagged[key.slice(2)] = true;
  }
  return { completed, flagged };
}

export function importFlags(client, flags, consent) {
  if (!consent) return;
  for (const [id, flag] of Object.entries(flags)) {
    if (flag === true && /^[A-Za-z0-9_.-]{1,160}$/.test(id) && !client.rows.has('f_' + id)) {
      client.put('f_' + id, true, { legacy: true });
    }
  }
}
