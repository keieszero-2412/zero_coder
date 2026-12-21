// Event time belongs to the edit, never the reconnect. Zero is reserved for imports.
export function newer(a, b) {
  return !b || a.at > b.at || (a.at === b.at && a.id > b.id);
}

export function decide(remote, edit, resetAt = -1, draft = false) {
  if (edit.at <= resetAt || remote?.id === edit.id) return { write: false };
  if (draft && remote && remote.at > resetAt && (edit.base !== remote.id || !newer(edit, remote)) &&
      JSON.stringify(remote.value) !== JSON.stringify(edit.value)) {
    return { write: false, conflict: true };
  }
  return { write: !remote || (edit.at > 0 && newer(edit, remote)) };
}
