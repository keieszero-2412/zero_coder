import { resolveAccess, basicAccessEnabled, SOLE_ADMIN_UID, SOLE_ADMIN_EMAIL } from '../../../src/utils/accessPolicy.js';
import { assertImageContext } from '../../../src/utils/imageOriginal.js';
const tokens = new WeakMap();
const fail = (status,message) => Object.assign(new Error(message),{status});
const validOwner = owner => typeof owner === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(owner);
const validId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
const base64url = bytes => btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const encode = value => value === null ? {nullValue:null} : Array.isArray(value) ? {arrayValue:{values:value.map(encode)}}
  : typeof value === 'string' ? {stringValue:value} : typeof value === 'boolean' ? {booleanValue:value}
    : typeof value === 'number' ? {integerValue:String(value)} : {mapValue:{fields:fields(value)}};
const fields = value => Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([key,v])=>[key,encode(v)]));
function decode(value) {
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('timestampValue' in value) return Date.parse(value.timestampValue);
  if ('arrayValue' in value) return (value.arrayValue.values||[]).map(decode);
  if ('mapValue' in value) return fromFields(value.mapValue.fields||{});
  return null;
}
const fromFields = value => Object.fromEntries(Object.entries(value).map(([key,v])=>[key,decode(v)]));
export function createFirestoreMetadata(env, fetcher = fetch) {
  const project=env.FIREBASE_PROJECT_ID,host=env.FIRESTORE_EMULATOR_HOST;
  if (host && project !== 'demo-zerocoder-r2') throw new Error('Production/emulator configuration is refused.');
  if (host && !/^127\.0\.0\.1:\d+$/.test(host)) throw new Error('Demo transport requires loopback.');
  if (!host && (!['zerocoder-8cb6b', 'zerocoder-staging'].includes(project) || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY)) throw new Error('Trusted Firestore IAM configuration is missing.');
  const resource=`projects/${project}/databases/(default)/documents`,base=`${host?`http://${host}`:'https://firestore.googleapis.com'}/v1/${resource}`;
  async function accessToken() {
    if (host) return 'owner';
    const cached=tokens.get(env);if(cached?.expires>Date.now()+60000)return cached.token;
    const seconds=Math.floor(Date.now()/1000),header=base64url(JSON.stringify({alg:'RS256',typ:'JWT'}));
    const body=base64url(JSON.stringify({iss:env.FIREBASE_CLIENT_EMAIL,scope:'https://www.googleapis.com/auth/cloud-platform',aud:'https://oauth2.googleapis.com/token',iat:seconds,exp:seconds+3600}));
    const pem=env.FIREBASE_PRIVATE_KEY.replace(/\\n/g,'\n').replace(/-----[^-]+-----|\s/g,'');
    const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
    const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(`${header}.${body}`));
    const response=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${header}.${body}.${base64url(new Uint8Array(signature))}`})});
    if(!response.ok)throw fail(503,'Metadata credentials unavailable.');const token=await response.json();
    if(!token.access_token)throw fail(503,'Metadata credentials unavailable.');tokens.set(env,{token:token.access_token,expires:Date.now()+Math.min(3600,Number(token.expires_in)||300)*1000});return token.access_token;
  }
  async function call(url,body) {
    const response=await fetcher(url,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${await accessToken()}`,...(body?{'Content-Type':'application/json'}:{})},signal:AbortSignal.timeout(15000),...(body?{body:JSON.stringify(body)}:{})});
    if(response.status===404)return null;
    const data=await response.json();if(!response.ok){const st=data.error?.status;const httpStatus=response.status===429?429:(st==='ALREADY_EXISTS'||st==='FAILED_PRECONDITION'||st==='ABORTED'||response.status===409)?409:503;throw Object.assign(fail(httpStatus,httpStatus===409?'Metadata conflict; retry operation.':'Image metadata operation failed. Retry without discarding the original.'),{code:st});}return data;
  }
  const get=async(path,transaction)=>{
    // batchGet reports missing documents without the Emulator's transactional GET hang.
    const response=transaction?await call(`${base}:batchGet`,{documents:[`${resource}/${path}`],transaction}):null;
    const document=transaction?response?.find(item=>item.found)?.found:await call(`${base}/${path}`);
    return document?fromFields(document.fields||{}):null;
  };
  const getWithMeta=async(path,transaction)=>{
    const response=transaction?await call(`${base}:batchGet`,{documents:[`${resource}/${path}`],transaction}):null;
    const document=transaction?response?.find(item=>item.found)?.found:await call(`${base}/${path}`);
    return document?{data:fromFields(document.fields||{}),updateTime:document.updateTime}:null;
  };
  async function transaction(work, confirmWrites = false) {
    for(let attempt=0;attempt<5;attempt++){
      const started=await call(`${base}:beginTransaction`,{options:{readWrite:{}}}),writes=[];
      try {
        const result=await work({
          get:path=>get(path,started.transaction),
          readRequired:async paths=>{
            if (!started?.transaction) throw fail(503, 'Transaction unavailable.');
            const documents = paths.map(path => resource + '/' + path);
            const rows = await call(base + ':batchGet', {documents,transaction:started.transaction});
            return documents.map(name => {
              const row = rows?.find(item => item.found?.name === name || item.missing === name);
              if (!row) throw fail(503, 'Incomplete registration snapshot.');
              return row.found ? fromFields(row.found.fields || {}) : null;
            });
          },
          getWithMeta:path=>getWithMeta(path,started.transaction),
          set:(path,data,currentDocument)=>writes.push({update:{name:`${resource}/${path}`,fields:fields(data)},...(currentDocument?{currentDocument}:{})}),
          patchColor:path=>writes.push({
            update:{name:resource+'/'+path,fields:fields({colorCode:'Gray'})},
            updateMask:{fieldPaths:['colorCode']},currentDocument:{exists:true}
          }),
          remove:(path,currentDocument)=>writes.push({delete:`${resource}/${path}`,...(currentDocument?{currentDocument}:{})})
        });
        const commitRes=await call(`${base}:commit`,{transaction:started.transaction,writes});
        if(confirmWrites && writes.length && commitRes?.writeResults?.length !== writes.length) throw fail(503,'Commit was not confirmed.');
        if(result&&typeof result==='object'&&!Array.isArray(result)&&commitRes?.writeResults?.[0]?.updateTime&&result.updateTime===undefined){
          return {...result,updateTime:commitRes.writeResults[0].updateTime};
        }
        return result;
      } catch(error) {
        await call(`${base}:rollback`,{transaction:started.transaction}).catch(()=>{});
        if(error.code!=='ABORTED'||attempt===4)throw error;
        await new Promise(resolve=>setTimeout(resolve,20*(attempt+1)));
      }
    }
  }
  const imagePath=(owner,id)=>`users/${owner}/images/${id}`;
  const pdfPath=lectureId=>`database_lectures/${lectureId}`;
  const lockPath=owner=>`users/${owner}/maintenance/image_cleanup`;
  async function* documents(path) {
    let pageToken='';
    for(let page=0;page<1000;page++){
      const result=await call(`${base}/${path}?pageSize=10${pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:''}`);
      for(const doc of result?.documents||[])yield fromFields(doc.fields||{});
      pageToken=result?.nextPageToken;if(!pageToken)return;
    }
    throw fail(503,'Reference scan limit reached. No original deleted.');
  }
  async function referenced(owner,id) {
    for(const name of ['notes','note_revisions','migrations'])for await(const document of documents(`users/${owner}/${name}`))if(JSON.stringify(document).includes(id))return true;
    let cursor;
    for(let page=0;page<1000;page++){
      const results=await call(`${base}:runQuery`,{structuredQuery:{from:[{collectionId:'feedbacks'}],select:{fields:[{fieldPath:'imageIds'},{fieldPath:'imageMigration'}]},where:{fieldFilter:{field:{fieldPath:'userId'},op:'EQUAL',value:{stringValue:owner}}},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:10,...(cursor?{startAt:{values:[{referenceValue:cursor}],before:false}}:{})}});
      const docs=(results||[]).filter(item=>item.document).map(item=>item.document);
      for(const document of docs)if(JSON.stringify(document.fields||{}).includes(id))return true;
      if(docs.length<10)return false;cursor=docs.at(-1).name;
    }
    throw fail(503,'Feedback reference scan incomplete. No original deleted.');
  }
  return {
    get:(owner,id)=>{if(!validOwner(owner)||!validId(id))throw fail(400,'Invalid owner or image identity.');return get(imagePath(owner,id));},
    async authorize(claims) {
      const authHost=env.FIREBASE_AUTH_EMULATOR_HOST||'127.0.0.1:9099';
      if(host&&!/^127\.0\.0\.1:\d+$/.test(authHost))throw fail(503,'Auth test endpoint must be loopback.');
      const account=await call(`${host?`http://${authHost}/identitytoolkit.googleapis.com`:'https://identitytoolkit.googleapis.com'}/v1/projects/${project}/accounts:lookup`,{localId:[claims.sub]});
      const current=account?.users?.[0];if(!current||current.disabled||claims.auth_time<Number(current.validSince||0))throw fail(401,'Session was revoked or disabled.');
      let custom={};try{custom=JSON.parse(current.customAttributes||'{}');}catch{/* Invalid current claims never confer administrator rights. */}
      if(claims.sub!==SOLE_ADMIN_UID&&(claims.admin===true||custom.admin===true))throw fail(403,'Invalid administrator claim.');
      const effective={...claims,accessCode:custom.accessCode,admin:claims.sub===SOLE_ADMIN_UID&&claims.admin===true&&custom.admin===true,email_verified:claims.email_verified===true&&current.emailVerified===true&&current.email?.toLowerCase()===claims.email?.toLowerCase()};
      const [uidGrant,emailGrant,canonical,legacy]=await Promise.all([get(`user_access/${claims.sub}`),effective.email_verified&&claims.email?get(`authorized_emails/${encodeURIComponent(claims.email.toLowerCase())}`):null,get('settings/auth'),get('authorized_emails/bypass@zerocoder.admin')]);
      const resolved=resolveAccess(effective,uidGrant,emailGrant,basicAccessEnabled(canonical,legacy));
      if(resolved.invalidGrant)throw fail(403,'Invalid access grant.');
      if(claims.sub===SOLE_ADMIN_UID&&!effective.admin)throw fail(403,'Administrator claim is missing.');
      return {...effective,...resolved};
    },
    async completeRegistration(claims) {
      const uid = claims.sub;
      const email = claims.email?.trim().toLowerCase();
      const denied = () => fail(403, 'Registration is not eligible for a Gray grant.');
      if (!validOwner(uid) || uid === SOLE_ADMIN_UID || claims.admin || claims.accessCode ||
          !email || email === SOLE_ADMIN_EMAIL || email === 'bypass@zerocoder.admin' ||
          !/^[^\s@/\\]+@[^\s@/\\]+$/.test(email) || email.includes('..')) throw denied();
      const authHost = env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
      if (host && !/^127\.0\.0\.1:\d+$/.test(authHost)) throw denied();
      const service = host ? 'http://' + authHost + '/identitytoolkit.googleapis.com' : 'https://identitytoolkit.googleapis.com';
      const lookup = await call(service + '/v1/projects/' + project + '/accounts:lookup', {localId:[uid]});
      const user = lookup?.users?.[0];
      if (!user || user.localId !== uid || user.disabled || user.email?.toLowerCase() !== email ||
          !Number.isFinite(claims.auth_time) || claims.auth_time < Number(user.validSince || 0)) throw denied();
      const custom = JSON.parse(user.customAttributes || '{}');
      if (custom.admin || custom.accessCode) throw denied();
      const created = Number(user.createdAt);
      const grantPath = 'user_access/' + uid;
      const profilePath = 'users/' + uid;
      const emailPath = 'authorized_emails/' + email;
      return transaction(async tx => {
        const [grant, profile, byEmail] = await tx.readRequired([grantPath, profilePath, emailPath]);
        if (grant) {
          if (grant.code === 'Gray' && grant.grantedBy === 'bypass' &&
              resolveAccess(claims, grant).colorCode === 'Gray') return {accessCode:'Gray'};
          throw denied();
        }
        if (byEmail || profile?.role !== 'User' || profile.colorCode !== 'Red' ||
            profile.email?.toLowerCase() !== email || !Number.isSafeInteger(created) ||
            created > Date.now() || Date.now() - created >= 3600000) throw denied();

        // Use Firebase Auth's creation time, never a client date or the flag at retry.
        const paths = ['settings/auth','authorized_emails/bypass@zerocoder.admin',grantPath,emailPath];
        const documents = paths.map(p => resource + '/' + p);
        const snapshot = await call(base + ':batchGet', { documents, readTime:new Date(created).toISOString() });
        const [canonical, legacy, oldGrant, oldEmail] = documents.map(name => {
          const item = snapshot?.find(row => row.found?.name === name || row.missing === name);
          if (!item || (item.found && !(Date.parse(item.found.updateTime) <= created))) throw denied();
          return item.found ? fromFields(item.found.fields || {}) : null;
        });
        if (oldGrant || oldEmail || !basicAccessEnabled(canonical, legacy)) throw denied();
        tx.set(grantPath, {code:'Gray', accessCode:'Gray', grantedBy:'bypass', grantedAt:Date.now()}, {exists:false});
        tx.patchColor(profilePath);
        return {accessCode:'Gray'};
      }, true);
    },
    async resolvePreAuthEmail(rawEmail) {
      const email=String(rawEmail||'').trim().toLowerCase();
      const hasControlChar=Array.from(email).some(ch=>{const code=ch.charCodeAt(0);return code<32||code===127;});
      if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||hasControlChar||email.includes('/')||email.includes('\\')||email.includes('..')){
        throw fail(400,'A valid email address is required.');
      }
      const authHost=env.FIREBASE_AUTH_EMULATOR_HOST||'127.0.0.1:9099';
      if(host&&!/^127\.0\.0\.1:\d+$/.test(authHost))throw fail(503,'Auth test endpoint must be loopback.');
      const account=await call(`${host?`http://${authHost}/identitytoolkit.googleapis.com`:'https://identitytoolkit.googleapis.com'}/v1/projects/${project}/accounts:lookup`,{email:[email]});
      const current=account?.users?.[0]||null;
      if(current?.disabled){
        return {accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'VERIFIED_RED'};
      }
      const uid=current?.localId&&validOwner(current.localId)?current.localId:null;
      if(email===SOLE_ADMIN_EMAIL&&(!uid||uid===SOLE_ADMIN_UID)){
        return {accessCode:'Green',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_GREEN'};
      }
      const [uidGrant,emailGrantEncoded,canonical,legacy]=await Promise.all([
        uid?get(`user_access/${uid}`):null,
        email!=='bypass@zerocoder.admin'?get(`authorized_emails/${encodeURIComponent(email)}`):null,
        get('settings/auth'),
        get('authorized_emails/bypass@zerocoder.admin')
      ]);
      const emailGrantRaw=emailGrantEncoded??(
        email!=='bypass@zerocoder.admin'&&encodeURIComponent(email)!==email
          ?await get(`authorized_emails/${email}`)
          :null
      );
      const emailGrant=emailGrantRaw||null;
      let custom={};try{custom=JSON.parse(current?.customAttributes||'{}');}catch{/* ignore */}
      const effectiveClaims={
        sub:uid||'',
        email,
        admin:custom.admin===true,
        accessCode:custom.accessCode,
        email_verified:current?Boolean(current.emailVerified):true
      };
      const bypass=basicAccessEnabled(canonical,legacy);
      const resolved=resolveAccess(effectiveClaims,uidGrant,emailGrant,bypass);
      if(resolved.invalidGrant){
        return {
          accessCode:'Red',
          allowedToContinue:false,
          registrationEligible:false,
          verificationStatus:'INVALID_GRANT'
        };
      }
      const accessCode=resolved.colorCode;
      const allowedToContinue=accessCode!=='Red'&&resolved.role!=='Unauthorized';
      const registrationEligible=Boolean(allowedToContinue&&accessCode==='Gray'&&!current);
      return {
        accessCode,
        allowedToContinue,
        registrationEligible,
        verificationStatus:`VERIFIED_${accessCode.toUpperCase()}`
      };
    },
    async reserve(record) {
      if(!record||!validOwner(record.ownerUid)||!validId(record.id))throw fail(400,'Invalid image owner or identity.');
      assertImageContext({ownerUid:record.ownerUid,feature:record.feature,parentId:record.parentId});
      await transaction(async tx=>{
        const path=imagePath(record.ownerUid,record.id);
        const [previous,quota,global,lock]=await Promise.all([tx.get(path),tx.get(`image_quotas/${record.ownerUid}`),tx.get('image_budgets/global'),tx.get(lockPath(record.ownerUid))]);
        if(lock?.active)throw fail(409,'Images are under cleanup. Retry after it finishes.');
        if(previous&&(previous.sha256!==record.sha256||previous.objectKey!==record.objectKey))throw fail(409,'Image metadata identity conflict.');
        const fresh=!previous||previous.state==='deleted',now=Date.now();
        const bytes=(quota?.bytes||0)+(fresh?record.size:0),count=(quota?.count||0)+(fresh?1:0),total=(global?.bytes||0)+(fresh?record.size:0);
        const start=quota?.windowStart||0,uploads=now-start<3600000?(quota?.uploads||0)+1:1;
        if(bytes>100*1024*1024||count>1000||total>1024*1024*1024||uploads>20)throw fail(429,'Image storage/upload quota reached. Ask the owner to review usage.');
        tx.set(`image_quotas/${record.ownerUid}`,{bytes,count,uploads,windowStart:now-start<3600000?start:now});
        if(fresh)tx.set('image_budgets/global',{bytes:total});
        tx.set(path,{...previous,...record,state:previous?.state==='ready'?'ready':'pending',createdAt:previous?.createdAt||now,reservedAt:now});
      });
    },
    async ready(record) {
      if(!record||!validOwner(record.ownerUid)||!validId(record.id))throw fail(400,'Invalid image owner or identity.');
      await transaction(async tx=>{
        const [current,lock]=await Promise.all([tx.get(imagePath(record.ownerUid,record.id)),tx.get(lockPath(record.ownerUid))]);
        if(lock?.active||!current||!['pending','ready'].includes(current.state))throw fail(409,'Upload verification interrupted by cleanup. Retry with the original.');
        tx.set(imagePath(record.ownerUid,record.id),{...current,state:'ready',verifiedAt:Date.now()});
      });
    },
    async cleanup(owner,id,remove) {
      if(!validOwner(owner)||!validId(id))throw fail(400,'Invalid owner or image identity.');
      const runId=crypto.randomUUID(),lock=lockPath(owner),path=imagePath(owner,id);
      await transaction(async tx=>{const old=await tx.get(lock);if(old?.active&&old.runId!==runId)throw fail(409,'Cleanup active or interrupted. Owner must verify the old job before releasing its lock.');tx.set(lock,{active:true,runId,startedAt:Date.now()});});
      let preserveLock=false;
      try {
        const current=await get(path);if(!current)throw fail(404,'Image not found.');if(current.state==='deleted')return {state:'deleted'};
        if(current.ownerUid&&current.ownerUid!==owner)throw fail(403,'Image belongs to another account.');
        if(await referenced(owner,id))throw fail(409,'Image is referenced by current data, history or migration recovery.');
        const now=Date.now();if(now-(current.reservedAt||current.createdAt||now)<86400000)throw fail(409,'Recent original/upload is retained for recovery.');
        if(current.state!=='detached'){
          await transaction(async tx=>{const old=await tx.get(path);tx.set(`users/${owner}/image_cleanup_history/${runId}`,{before:old,action:'detach',at:now});tx.set(path,{...old,state:'detached',detachedAt:now});});return {state:'detached'};
        }
        if(now-current.detachedAt<7*86400000)throw fail(409,'Detached original is still in its seven-day recovery period.');
        // Once physical deletion is attempted, an ambiguous failure requires reconciliation.
        preserveLock=true;
        await remove(current);
        await transaction(async tx=>{const [q,g]=await Promise.all([tx.get(`image_quotas/${owner}`),tx.get('image_budgets/global')]);tx.set(`users/${owner}/image_cleanup_history/${runId}`,{before:current,action:'delete',at:now});tx.set(path,{...current,state:'deleted',deletedAt:now});tx.set(`image_quotas/${owner}`,{...q,bytes:Math.max(0,(q?.bytes||0)-current.size),count:Math.max(0,(q?.count||0)-1)});tx.set('image_budgets/global',{bytes:Math.max(0,(g?.bytes||0)-current.size)});});
        preserveLock=false;return {state:'deleted'};
      } finally {
        if(!preserveLock)await transaction(async tx=>{const current=await tx.get(lock);if(current?.runId===runId)tx.set(lock,{...current,active:false,finishedAt:Date.now()});});
      }
    },
    getPdf:lectureId=>get(pdfPath(lectureId)),
    getPdfWithMeta:lectureId=>getWithMeta(pdfPath(lectureId)),
    async listPdfsWithMeta() {
      const items=[];
      let pageToken='';
      for(let page=0;page<100;page++){
        const result=await call(`${base}/database_lectures?pageSize=100${pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:''}`);
        for(const doc of result?.documents||[]){
          items.push({...fromFields(doc.fields||{}),updateTime:doc.updateTime});
        }
        pageToken=result?.nextPageToken;
        if(!pageToken)return items;
      }
      return items;
    },
    async createPdf(record) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(record.lectureId));
        if(existing)throw fail(409,'PDF lecture already exists.');
        tx.set(pdfPath(record.lectureId),record,{exists:false});
        return record;
      });
    },
    async acquirePdfLock(lectureId,{lockToken,ttlMs=60000,expectedUpdateTime}={}) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing)throw fail(404,'PDF lecture is unavailable.');
        const now=Date.now(),doc=existing.data;
        if(doc.status==='deleting')throw fail(409,'PDF lecture is currently being deleted.');
        if(doc.lockToken&&Number(doc.lockExpiresAt||0)>now)throw fail(409,'PDF lecture is locked by another operation.');
        if(expectedUpdateTime!==undefined&&existing.updateTime!==expectedUpdateTime){
          throw Object.assign(fail(409,'PDF lecture metadata was modified by another session. Reload and retry.'),{code:'STALE_UPDATE_TIME',currentUpdateTime:existing.updateTime});
        }
        tx.set(pdfPath(lectureId),{...doc,lockToken,lockExpiresAt:now+ttlMs,updatedAt:now},{updateTime:expectedUpdateTime!==undefined?expectedUpdateTime:existing.updateTime});
        return doc;
      });
    },
    async commitPdfReplace(lectureId,{lockToken,expectedVersion,newR2Key,sha256,byteSize,metadataPatch={},operationId=null}) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing)throw fail(404,'PDF lecture is unavailable.');
        const doc=existing.data;
        if(doc.status==='deleting')throw fail(409,'PDF lecture is currently being deleted.');
        if(doc.lockToken!==lockToken)throw fail(409,'PDF lecture lock was lost or taken over.');
        if(doc.version!==expectedVersion)throw fail(409,'PDF lecture version conflict.');
        const oldKey=doc.r2Key,now=Date.now();
        const orphanR2Keys=Array.from(new Set([...(doc.orphanR2Keys||[]),oldKey].filter(Boolean)));
        const safePatch={};
        for(const k of ['title','description','term','chapter','order','status'])if(metadataPatch[k]!==undefined)safePatch[k]=metadataPatch[k];
        const next={...doc,...safePatch,lectureId,version:expectedVersion+1,r2Key:newR2Key,previousR2Key:oldKey,sha256,byteSize,mimeType:'application/pdf',lockToken:null,lockExpiresAt:null,orphanR2Keys,reconcileRequired:orphanR2Keys.length>0,lastOperationId:operationId,updatedBy:SOLE_ADMIN_UID,updatedAt:now};
        tx.set(pdfPath(lectureId),next,{updateTime:existing.updateTime});
        return next;
      });
    },
    async commitPdfMetadata(lectureId,{lockToken,metadataPatch={},operationId=null}) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing)throw fail(404,'PDF lecture is unavailable.');
        const doc=existing.data;
        if(doc.status==='deleting')throw fail(409,'PDF lecture is currently being deleted.');
        if(doc.lockToken!==lockToken)throw fail(409,'PDF lecture lock was lost or taken over.');
        const now=Date.now(),safePatch={};
        for(const k of ['title','description','term','chapter','order','status'])if(metadataPatch[k]!==undefined)safePatch[k]=metadataPatch[k];
        const next={...doc,...safePatch,lectureId,lockToken:null,lockExpiresAt:null,lastOperationId:operationId,updatedBy:SOLE_ADMIN_UID,updatedAt:now};
        tx.set(pdfPath(lectureId),next,{updateTime:existing.updateTime});
        return next;
      });
    },
    async releasePdfLock(lectureId,lockToken) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing||existing.data.lockToken!==lockToken)return false;
        tx.set(pdfPath(lectureId),{...existing.data,lockToken:null,lockExpiresAt:null},{updateTime:existing.updateTime});
        return true;
      });
    },
    async clearPdfOrphans(lectureId,cleanedKeys,{releaseLockToken=null}={}) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing)return null;
        const doc=existing.data;
        if(releaseLockToken&&doc.lockToken!==releaseLockToken)throw fail(409,'PDF lecture lock was lost or taken over.');
        const cleaned=new Set(cleanedKeys);
        const remaining=(doc.orphanR2Keys||[]).filter(k=>!cleaned.has(k));
        const next={...doc,orphanR2Keys:remaining,reconcileRequired:remaining.length>0,...(releaseLockToken?{lockToken:null,lockExpiresAt:null,updatedAt:Date.now()}:{})};
        tx.set(pdfPath(lectureId),next,{updateTime:existing.updateTime});
        return next;
      });
    },
    async startPdfDelete(lectureId,{lockToken,ttlMs=60000}) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing)throw fail(404,'PDF lecture is unavailable.');
        const now=Date.now(),doc=existing.data;
        if(doc.lockToken&&Number(doc.lockExpiresAt||0)>now)throw fail(409,'PDF lecture is locked by another operation.');
        const keysToDelete=Array.from(new Set([doc.r2Key,doc.previousR2Key,...(doc.orphanR2Keys||[])].filter(Boolean)));
        tx.set(pdfPath(lectureId),{...doc,status:'deleting',lockToken,lockExpiresAt:now+ttlMs,updatedAt:now},{updateTime:existing.updateTime});
        return {doc,keysToDelete};
      });
    },
    async markPdfDeleteReconcile(lectureId,{lockToken,failedKeys}) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing||existing.data.lockToken!==lockToken)return false;
        tx.set(pdfPath(lectureId),{...existing.data,status:'deleting',orphanR2Keys:failedKeys,reconcileRequired:true,lockToken:null,lockExpiresAt:null,updatedAt:Date.now()},{updateTime:existing.updateTime});
        return true;
      });
    },
    async finishPdfDelete(lectureId,{lockToken}) {
      return transaction(async tx=>{
        const existing=await tx.getWithMeta(pdfPath(lectureId));
        if(!existing)return true;
        if(existing.data.lockToken!==lockToken)throw fail(409,'PDF lecture lock was lost during delete.');
        tx.remove(pdfPath(lectureId),{updateTime:existing.updateTime});
        return true;
      });
    }
  };
}
