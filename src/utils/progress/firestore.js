import { collection, doc, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, FieldPath, updateDoc, deleteField } from 'firebase/firestore';
import { decide } from './resolve.js';

function unpack(data) {
  if (!data) return null;
  if ('code' in data) return { value: data.code, at: data.at ?? 0, id: data.revision || 'legacy' };
  return data;
}

const firestore = { collection, doc, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, FieldPath, updateDoc, deleteField };

export function progressBackend(db, uid, course, sdk = firestore) {
  const { collection, doc, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, FieldPath, updateDoc, deleteField } = sdk;
  const summary = doc(db, course + '_progress', uid);
  const programming = course === 'programming';
  let lastActivity = 0;
  const solved = doc(db, 'user_progress', uid);
  const privateDoc = key => programming
    ? doc(db, 'code_drafts', uid + '_' + key.slice(2))
    : doc(summary, key.startsWith('d_') ? 'drafts' : 'playground', key.slice(2));
  return {
    async readSummary() {
      const snapshot = (await getDocFromServer(summary)).data();
      lastActivity = snapshot?.lastActiveAt || 0;
      const cells = snapshot?.cells || {};
      if (programming) {
        const legacy = (await getDocFromServer(solved)).data() || {};
        // Both documents were just read from the server, so a field is dropped from the
        // old one only when its copy is stored. The rest is imported below and dropped
        // on a later read. A failed cleanup is harmless and runs again next time.
        const moved = Object.keys(legacy).filter(key => legacy[key] === true && cells['s_' + key]?.value === true);
        if (moved.length) {
          await updateDoc(solved, ...moved.flatMap(key => [new FieldPath(key), deleteField()])).catch(() => {});
        }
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
    async send(edit) {
      const { key, at, id, value } = edit;
      const qid = key.slice(2);
      const draft = /^[dp]_/.test(key);
      const ref = draft ? privateDoc(key) : summary;
      const outcome = await runTransaction(db, async tx => {
        const data = (await tx.get(ref)).data();
        const remote = draft ? unpack(data) : data?.cells?.[key];
        const needsBarrier = !programming && edit.midterm && key.startsWith('d_');
        const needsActivity = at > 0 && (!lastActivity || at - lastActivity >= 300000);
        const aggregate = !draft ? data : (needsBarrier || needsActivity) ? (await tx.get(summary)).data() : null;
        const cells = aggregate?.cells;
        const barrier = !programming && /^[sd]_/.test(key) ? cells?.['r_' + qid]?.at ?? -1 : -1;
        const result = decide(remote, edit, barrier, draft);
        if (!result.write) return { ...result, remote, barrier };
        const cell = { value, at, id };
        const previous = aggregate?.lastActiveAt || 0;
        const touch = needsActivity && (!previous || at - previous >= 300000);
        if (draft) {
          if (touch) tx.set(summary, { lastActiveAt: at, updatedAt: serverTimestamp() }, { merge: true });
          tx.set(ref, programming ? { uid, problemId: qid, code: value, at, revision: id } : cell);
        } else {
          const patch = { cells: { [key]: cell }, changed: key, updatedAt: serverTimestamp() };
          const fields = [new FieldPath('cells', key), 'changed', 'updatedAt'];
          if (touch) {
            patch.lastActiveAt = at;
            fields.push('lastActiveAt');
          }
          tx.set(ref, patch, { mergeFields: fields });
        }
        return { write: true, remote: cell, activity: touch ? at : previous };
      });
      if (outcome.activity) lastActivity = Math.max(lastActivity, outcome.activity);
      return outcome;
    },
  };
}
