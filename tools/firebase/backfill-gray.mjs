// Only an explicit, reviewed list of emulator identities. No live mode.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { SOLE_ADMIN_UID, SOLE_ADMIN_EMAIL } from '../../src/utils/accessPolicy.js';

export async function backfill(rows, {env=process.env, apply=false, fetcher=fetch}={}) {
  const project = 'demo-zerocoder-r2';
  if (env.FIREBASE_PROJECT_ID !== project ||
      env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' ||
      env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
      ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT'].some(k => env[k] && env[k] !== project) ||
      env.GOOGLE_APPLICATION_CREDENTIALS || env.FIREBASE_PRIVATE_KEY || env.FIREBASE_CONFIG) {
    throw Error('Only explicit loopback demo emulators without live credentials are allowed.');
  }
  if (!Array.isArray(rows) || !rows.length || new Set(rows.map(r=>r.uid)).size !== rows.length ||
      rows.some(r => !/^[A-Za-z0-9_-]{1,128}$/.test(r.uid) || typeof r.uid !== 'string' ||
        !Number.isSafeInteger(r.openedAt) || !Number.isSafeInteger(r.closedAt) ||
        !Number.isSafeInteger(r.createdAt) || !(0 < r.openedAt && r.openedAt <= r.createdAt && r.createdAt < r.closedAt) ||
        typeof r.evidence !== 'string' || !r.evidence.trim())) throw Error('Missing or ambiguous bypass evidence.');
  const resource = 'projects/' + project + '/databases/(default)/documents';
  const base = 'http://127.0.0.1:8080/v1/' + resource;
  const post = async (url, body) => {
    const res = await fetcher(url, {method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify(body)});
    if (!res.ok) throw Error('Emulator request failed: ' + res.status);
    return res.json();
  };
  const results = [];
  for (const {uid,createdAt} of rows) {
    const report = status => results.push({uid,status});
    if (uid === SOLE_ADMIN_UID) { report('protected'); continue; }
    const {users} = await post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/' + project + '/accounts:lookup',{localId:[uid]});
    const user = users?.[0], email = user?.email?.toLowerCase();
    if (user?.localId !== uid || user.disabled || Number(user.createdAt) !== createdAt ||
        !email || email === SOLE_ADMIN_EMAIL || !/^[^\s@/\\]+@[^\s@/\\]+$/.test(email) ||
        Object.keys(JSON.parse(user.customAttributes || '{}')).length) { report('ineligible'); continue; }
    const [profile,grant,byEmail] = ['users/'+uid,'user_access/'+uid,'authorized_emails/'+email].map(p=>resource+'/'+p);
    const {transaction} = await post(base+':beginTransaction',{options:{readWrite:{}}});
    if (!transaction) throw Error('Missing transaction.');
    let committed = false;
    try {
      const docs = await post(base+':batchGet',{transaction,documents:[profile,grant,byEmail]});
      const fields = docs.find(d=>d.found?.name===profile)?.found?.fields;
      if (!docs.some(d=>d.missing===grant) || !docs.some(d=>d.missing===byEmail) ||
          fields?.role?.stringValue !== 'User' || fields.colorCode?.stringValue !== 'Red' ||
          fields.email?.stringValue?.toLowerCase() !== email) { report('protected'); continue; }
      if (!apply) { report('would-grant'); continue; }
      const gray = {stringValue:'Gray'};
      const result = await post(base+':commit',{transaction,writes:[
        {update:{name:grant,fields:{code:gray,accessCode:gray,grantedBy:{stringValue:'bypass'},
          grantedAt:{integerValue:String(Date.now())}}},currentDocument:{exists:false}},
        {update:{name:profile,fields:{colorCode:gray}},updateMask:{fieldPaths:['colorCode']},currentDocument:{exists:true}}
      ]});
      if (result.writeResults?.length !== 2) throw Error('Commit not confirmed.');
      committed = true;
      report('granted');
    } finally {
      if (!committed) await post(base+':rollback',{transaction});
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , file, mode='--dry-run', ...extra] = process.argv;
  if (!file || extra.length || !['--dry-run','--apply-emulator'].includes(mode)) throw Error('Expected evidence.json [--dry-run|--apply-emulator]');
  console.table(await backfill(JSON.parse(readFileSync(file,'utf8')), {apply:mode==='--apply-emulator'}));
}
