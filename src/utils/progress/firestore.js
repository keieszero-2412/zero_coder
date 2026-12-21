import { collection, doc, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, FieldPath } from 'firebase/firestore';
import { decide } from './resolve.js';

function unpack(data) {
  if (!data) return null;
  if ('code' in data) return { value: data.code, at: data.at ?? 0, id: data.revision || 'legacy' };
  return data;
}

export function progressBackend(db, uid, course) {
  const summary = doc(db, course + '_progress', uid);
  const programming = course === 'programming';
  const solved = doc(db, 'user_progress', uid);
  const privateDoc = key => programming
    ? doc(db, 'code_drafts', uid + '_' + key.slice(2))
    : doc(summary, key.startsWith('d_') ? 'drafts' : 'playground', key.slice(2));
  return {
    async readSummary() {
      const cells = (await getDocFromServer(summary)).data()?.cells || {};
      if (programming) {
        const legacy = (await getDocFromServer(solved)).data() || {};
        for (const [key, value] of Object.entries(legacy)) {
          if (value === true) cells['s_' + key] ??= { value, at: 0, id: 'legacy' };
        }
      }
      return cells;
    },
    async readDraft(key) {
      return unpack((await getDocFromServer(privateDoc(key))).data());
    },
    async readPlayground() {
      const snap = await getDocsFromServer(collection(summary, 'playground'));
      return Object.fromEntries(snap.docs.map(d => ['p_' + d.id, d.data()]));
    },
    send(edit) {
      const { key, at, id, value } = edit;
      const qid = key.slice(2);
      const draft = /^[dp]_/.test(key);
      const ref = draft ? privateDoc(key) : summary;
      return runTransaction(db, async tx => {
        const data = (await tx.get(ref)).data();
        const remote = draft ? unpack(data) : data?.cells?.[key];
        const needsBarrier = !programming && edit.midterm && key.startsWith('d_');
        const cells = needsBarrier ? (await tx.get(summary)).data()?.cells : data?.cells;
        const barrier = !programming && /^[sd]_/.test(key) ? cells?.['r_' + qid]?.at ?? -1 : -1;
        const result = decide(remote, edit, barrier, draft);
        if (!result.write) return { ...result, remote, barrier };
        const cell = { value, at, id };
        if (draft) {
          tx.set(ref, programming ? { uid, problemId: qid, code: value, at, revision: id } : cell);
        } else {
          const patch = { cells: { [key]: cell }, changed: key, updatedAt: serverTimestamp() };
          const fields = [new FieldPath('cells', key), 'changed', 'updatedAt'];
          if (at && at - (data?.lastActiveAt || 0) >= 300000) {
            patch.lastActiveAt = at;
            fields.push('lastActiveAt');
          }
          tx.set(ref, patch, { mergeFields: fields });
          if (programming && at && key.startsWith('s_')) tx.set(solved, { [qid]: true }, { merge: true });
        }
        return { write: true, remote: cell };
      });
    },
  };
}
