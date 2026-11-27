import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareOriginal } from '../../src/utils/imageOriginal.js';
const { createImageWorker } = await import('../../workers/images/src/index.js');
const blob=new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'});
function fixture() {
 const records=new Map(),objects=new Map();let writes=0,locked=false,metadataReads=0;
 const repository={authorize:async claims=>({...claims,role:claims.admin?'Admin':'User'}),get:async(owner,id)=>{metadataReads++;return records.get(`${owner}/${id}`);},reserve:async record=>{if(locked)throw new Error('locked');records.set(`${record.ownerUid}/${record.id}`,{...record,blob:undefined,state:'pending'});},ready:async record=>records.set(`${record.ownerUid}/${record.id}`,{...record,blob:undefined,state:'ready'}),
  cleanup:async(owner,id,remove)=>{locked=true;try{const r=records.get(`${owner}/${id}`);if(r.linked)throw Object.assign(new Error('Referenced'),{status:409});if(r.state==='ready'){r.state='detached';r.detachedAt=Date.now();return {state:'detached'};}if(Date.now()-r.detachedAt<7*86400000)throw Object.assign(new Error('Recovery grace period'),{status:409});await remove(r);r.state='deleted';return {state:'deleted'};}finally{locked=false;}}};
 const bucket={head:async key=>objects.get(key)||null,put:async(key,data,options)=>{if(options?.onlyIf&&objects.has(key))return null;writes++;objects.set(key,{size:data.byteLength,customMetadata:options.customMetadata,body:new Blob([data]).stream(),arrayBuffer:async()=>data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)});return objects.get(key);},get:async key=>{const o=objects.get(key);return o?{...o,body:new Blob([await o.arrayBuffer()]).stream()}:null;},delete:async key=>objects.delete(key)};
 const worker=createImageWorker({verifyToken:async token=>{if(token==='invalid')throw new Error('bad token');return {sub:token==='bob'?'bob':token==='admin'?'y2umaD5NGygETtZEnuuUzus6j4i2':token==='rogueAdmin'?'support':'alice',admin:token==='admin'||token==='rogueAdmin'};},makeRepository:()=>repository});
 const env={IMAGES_ENABLED:'true',FIREBASE_PROJECT_ID:'demo-zerocoder',ALLOWED_ORIGINS:'https://app.example',PRIVATE_R2:bucket};
 const request=(path,options={})=>worker.fetch(new Request(`https://images.example/v1/images/${path}`,{...options,headers:{Origin:'https://app.example',Authorization:'Bearer alice',...options.headers}}),env);
 return {records,objects,request,env,worker,writes:()=>writes,metadataReads:()=>metadataReads};
}
async function upload(f,context={ownerUid:'alice',feature:'notes',parentId:'n1'}) {const image=await prepareOriginal(blob,context);const r=await f.request(`${image.id}?feature=${image.feature}&parentId=${image.parentId}`,{method:'PUT',headers:{'Content-Type':blob.type,'X-Image-SHA256':image.sha256},body:blob});return {image,response:r};}
test('private original upload/download is byte-identical, immutable and idempotent',async()=>{
 const f=fixture(),{image,response}=await upload(f);assert.equal(response.status,201);assert.equal((await response.json()).sha256,image.sha256);
 assert.equal((await upload(f)).response.status,201);assert.equal(f.writes(),1);
 const downloaded=await f.request(image.id);assert.equal(downloaded.status,200);assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()),new Uint8Array(await blob.arrayBuffer()));assert.equal(downloaded.headers.get('x-content-type-options'),'nosniff');assert.equal(downloaded.headers.get('cache-control'),'private, no-store');
});
test('missing/invalid auth, disallowed origins, malformed keys and hash mismatch never write objects',async()=>{
 const f=fixture(),image=await prepareOriginal(blob,{ownerUid:'alice',feature:'notes',parentId:'n1'});
 assert.equal((await f.request(image.id,{headers:{Authorization:''}})).status,401);
 assert.equal((await f.request(image.id,{headers:{Authorization:'Bearer invalid'}})).status,401);
 assert.equal((await f.request(image.id,{headers:{Origin:'https://evil.example'}})).status,403);
 assert.equal((await f.request('bad-key')).status,400);
 assert.equal((await f.request(`${image.id}?feature=notes&parentId=n1`,{method:'PUT',headers:{'Content-Type':'image/png','X-Image-SHA256':'0'.repeat(64)},body:blob})).status,400);assert.equal(f.writes(),0);
});
test('another user cannot read originals; only pinned sole admin reads Feedback only',async()=>{
 const f=fixture(),{image}=await upload(f);
 assert.equal((await f.request(`${image.id}?owner=alice`,{headers:{Authorization:'Bearer bob'}})).status,403);
 assert.equal(f.metadataReads(),0,'non-owner denial must precede privileged metadata lookup');
 assert.equal((await f.request(`${image.id}?owner=alice`,{headers:{Authorization:'Bearer admin'}})).status,403);
 const feedback=await upload(f,{ownerUid:'alice',feature:'feedback',parentId:'f1'});
 assert.equal((await f.request(`${feedback.image.id}?owner=alice`,{headers:{Authorization:'Bearer rogueAdmin'}})).status,403);
 assert.equal((await f.request(`${feedback.image.id}?owner=alice`,{headers:{Authorization:'Bearer admin'}})).status,200);
});
test('delete detaches first, refuses linked/recent originals, then purges mature orphan under lock',async()=>{
 const f=fixture(),{image}=await upload(f),record=f.records.get(`alice/${image.id}`);
 record.linked=true;assert.equal((await f.request(image.id,{method:'DELETE'})).status,409);assert.equal(f.objects.size,1);
 record.linked=false;assert.equal((await f.request(image.id,{method:'DELETE'})).status,202);assert.equal(f.objects.size,1);
 assert.equal((await f.request(image.id,{method:'DELETE'})).status,409);
 record.detachedAt=Date.now()-8*86400000;assert.equal((await f.request(image.id,{method:'DELETE'})).status,200);assert.equal(f.objects.size,0);
});
test('migrated R2 objects without customMetadata self-heal when bytes match and reject on corruption',async()=>{
 const f=fixture();
 const valid=await prepareOriginal(blob,{ownerUid:'alice',feature:'feedback',parentId:'fb1'});
 const raw=new Uint8Array(await blob.arrayBuffer());
 await f.records.set(`${valid.ownerUid}/${valid.id}`,{...valid,blob:undefined,state:'ready'});
 f.objects.set(valid.objectKey,{size:raw.byteLength,customMetadata:{},body:new Blob([raw]).stream(),arrayBuffer:async()=>raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)});
 const healedRes=await f.request(valid.id);
 assert.equal(healedRes.status,200);
 assert.deepEqual(new Uint8Array(await healedRes.arrayBuffer()),raw);
 assert.equal(f.objects.get(valid.objectKey).customMetadata.sha256,valid.sha256);
 const corrupt=new Uint8Array([137,80,78,71,13,10,26,99]);
 f.objects.set(valid.objectKey,{size:corrupt.byteLength,customMetadata:{},body:new Blob([corrupt]).stream(),arrayBuffer:async()=>corrupt.buffer.slice(corrupt.byteOffset,corrupt.byteOffset+corrupt.byteLength)});
 assert.equal((await f.request(valid.id)).status,409);
});
test('filename parameter strips ASCII control characters to prevent header injection',async()=>{
 const f=fixture(),image=await prepareOriginal(blob,{ownerUid:'alice',feature:'notes',parentId:'n1'});
 const res=await f.request(`${image.id}?feature=notes&parentId=n1&filename=${encodeURIComponent('note\r\n\x00\x1f\x7f.png')}`,{method:'PUT',headers:{'Content-Type':'image/png','X-Image-SHA256':image.sha256},body:blob});
 assert.equal(res.status,201);
 assert.equal((await res.json()).filename,'note.png');
 const dl=await f.request(image.id);
 assert.equal(dl.headers.get('content-disposition'),"inline; filename*=UTF-8''note.png");
});
test('POST /v1/auth/email-status returns minimal pre-auth access status, validates input/CORS/method, and enforces rate limit (429)',async()=>{
 const preAuthMap={
  'blue@ftu.edu.vn':{accessCode:'Blue',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_BLUE',uid:'secret-uid-leak'},
  'admin@zerocoder.test':{accessCode:'Green',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_GREEN'},
  'gray-new@virtual.local':{accessCode:'Gray',allowedToContinue:true,registrationEligible:true,verificationStatus:'VERIFIED_GRAY'},
  'red@example.com':{accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'VERIFIED_RED'}
 };
 const worker=createImageWorker({
  verifyToken:async()=>({sub:'alice'}),
  makeRepository:()=>({
   authorize:async()=>({role:'User'}),
   resolvePreAuthEmail:async email=>preAuthMap[email]||{accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'VERIFIED_RED'}
  })
 });
 const env={
  IMAGES_ENABLED:'true',FIREBASE_PROJECT_ID:'demo-zerocoder',ALLOWED_ORIGINS:'https://app.example',PRIVATE_R2:{},
  AUTH_STATUS_RATE_LIMIT:'4',AUTH_STATUS_DISTINCT_EMAIL_LIMIT:'3'
 };
 const postStatus=(body,headers={})=>worker.fetch(new Request('https://images.example/v1/auth/email-status',{
  method:'POST',
  headers:{Origin:'https://app.example','Content-Type':'application/json','CF-Connecting-IP':'203.0.113.10',...headers},
  body:typeof body==='string'?body:JSON.stringify(body)
 }),env);

 assert.equal((await worker.fetch(new Request('https://images.example/v1/auth/email-status',{method:'GET',headers:{Origin:'https://app.example'}}),env)).status,405);
 assert.equal((await postStatus({email:'blue@ftu.edu.vn'},{Origin:'https://evil.example'})).status,403);
 assert.equal((await postStatus('{bad-json')).status,400);
 assert.equal((await postStatus({email:'not-an-email'})).status,400);

 const blueRes=await postStatus({email:'  BLUE@FTU.EDU.VN  '});
 assert.equal(blueRes.status,200);
 const blueJson=await blueRes.json();
 assert.deepEqual(Object.keys(blueJson).sort(),['accessCode','allowedToContinue','registrationEligible','verificationStatus']);
 assert.deepEqual(blueJson,{accessCode:'Blue',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_BLUE'});

 const grayRes=await postStatus({email:'gray-new@virtual.local'});
 assert.equal(grayRes.status,200);
 assert.deepEqual(await grayRes.json(),{accessCode:'Gray',allowedToContinue:true,registrationEligible:true,verificationStatus:'VERIFIED_GRAY'});

 const redRes=await postStatus({email:'red@example.com'});
 assert.equal(redRes.status,200);
 assert.deepEqual(await redRes.json(),{accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'VERIFIED_RED'});

 // 4th distinct email from same IP hits distinct-email limit (3) -> 429
 const enumBlocked=await postStatus({email:'probe4@example.com'});
 assert.equal(enumBlocked.status,429);

 // Request count limit (4/min) from another IP -> 429 on 5th call
 for(let i=0;i<4;i++){
  const r=await postStatus({email:'blue@ftu.edu.vn'},{'CF-Connecting-IP':'203.0.113.20'});
  assert.equal(r.status,200);
 }
 const burstBlocked=await postStatus({email:'blue@ftu.edu.vn'},{'CF-Connecting-IP':'203.0.113.20'});
 assert.equal(burstBlocked.status,429);

 // Ungranted email unifies cleanly to VERIFIED_RED
 const noGrantRes=await postStatus({email:'nobody@example.com'},{'CF-Connecting-IP':'203.0.113.30'});
 assert.equal(noGrantRes.status,200);
 assert.deepEqual(await noGrantRes.json(),{accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'VERIFIED_RED'});

 // Client/Worker Firebase project mismatch must fail verification (409), never report Red from the wrong project
 const mismatch=await postStatus({email:'blue@ftu.edu.vn',projectId:'other-project'},{'CF-Connecting-IP':'203.0.113.31'});
 assert.equal(mismatch.status,409);
 assert.match((await mismatch.json()).error,/project mismatch/i);
 const matched=await postStatus({email:'blue@ftu.edu.vn',projectId:'demo-zerocoder'},{'CF-Connecting-IP':'203.0.113.31'});
 assert.equal(matched.status,200);
});
test('POST /v1/auth/email-status fails closed with 503 when credentials are missing or Firebase lookup fails',async()=>{
 const req=()=>new Request('https://images.example/v1/auth/email-status',{method:'POST',headers:{Origin:'https://app.example','Content-Type':'application/json'},body:JSON.stringify({email:'blue@ftu.edu.vn'})});
 // Real createFirestoreMetadata with production project and no service-account secrets
 const noCreds=createImageWorker({verifyToken:async()=>({sub:'alice'})});
 const res=await noCreds.fetch(req(),{IMAGES_ENABLED:'true',FIREBASE_PROJECT_ID:'zerocoder-8cb6b',ALLOWED_ORIGINS:'https://app.example',PRIVATE_R2:{}});
 assert.equal(res.status,503);
 const body=await res.json();
 assert.ok(!('accessCode' in body),'503 must not carry an access code');
 const failing=createImageWorker({verifyToken:async()=>({sub:'alice'}),makeRepository:()=>({resolvePreAuthEmail:async()=>{throw new Error('identitytoolkit down');}})});
 assert.equal((await failing.fetch(req(),{IMAGES_ENABLED:'true',FIREBASE_PROJECT_ID:'demo-zerocoder',ALLOWED_ORIGINS:'https://app.example',PRIVATE_R2:{}})).status,503);
});
test('POST /v1/auth/email-status enforces Turnstile siteverify (valid, missing, invalid, replay, timeout/503) and Rate Limiting API bindings',async()=>{
 const spent=new Set();
 const seenKeys=[];
 const pairCounts=new Map();
 const ipCounts=new Map();
 const worker=createImageWorker({
  verifyToken:async()=>({sub:'alice'}),
  makeRepository:()=>({resolvePreAuthEmail:async()=>({accessCode:'Blue',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_BLUE'})}),
  fetcher:async(url,options)=>{
   assert.match(url,/challenges\.cloudflare\.com\/turnstile\/v0\/siteverify/);
   const params=new URLSearchParams(options.body);
   const token=params.get('response');
   if(token==='timeout-err')throw new Error('network timeout');
   if(token==='http-500')return new Response('err',{status:500});
   if(token==='invalid-tok')return Response.json({success:false,'error-codes':['invalid-input-response']});
   if(token==='expired-tok')return Response.json({success:false,'error-codes':['timeout-or-duplicate']});
   if(spent.has(token))return Response.json({success:false,'error-codes':['timeout-or-duplicate']});
   spent.add(token);
   return Response.json({success:true});
  }
 });
 const env={
  IMAGES_ENABLED:'true',FIREBASE_PROJECT_ID:'demo-zerocoder',ALLOWED_ORIGINS:'https://app.example',PRIVATE_R2:{},
  TURNSTILE_SECRET_KEY:'1x0000000000000000000000000000000AA',
  AUTH_RATE_LIMITER:{limit:async({key})=>{seenKeys.push(key);const n=(ipCounts.get(key)||0)+1;ipCounts.set(key,n);return {success:n<=4};}},
  AUTH_PAIR_LIMITER:{limit:async({key})=>{seenKeys.push(key);const n=(pairCounts.get(key)||0)+1;pairCounts.set(key,n);return {success:n<=2};}}
 };
 const send=(body,ip='198.51.100.50')=>worker.fetch(new Request('https://images.example/v1/auth/email-status',{
  method:'POST',
  headers:{Origin:'https://app.example','Content-Type':'application/json','CF-Connecting-IP':ip},
  body:JSON.stringify(body)
 }),env);

 // Missing, invalid, expired, and siteverify failure never leak accessCode (use distinct IPs so pair rate-limit does not mask Turnstile status)
 assert.equal((await send({email:'blue@ftu.edu.vn'},'198.51.100.51')).status,403);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'invalid-tok'},'198.51.100.52')).status,403);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'expired-tok'},'198.51.100.53')).status,403);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'timeout-err'},'198.51.100.54')).status,503);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'http-500'},'198.51.100.55')).status,503);

 // Same-IP+email pair limiter triggers 429 on 3rd request (after 2 valid tokens from 198.51.100.60)
 const ok1=await send({email:'blue@ftu.edu.vn',turnstileToken:'tok-1'},'198.51.100.60');
 assert.equal(ok1.status,200);
 // Replay of tok-1 is blocked (403) before reaching Firestore
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'tok-1'},'198.51.100.60')).status,403);
 // 3rd request for same ip+email hits AUTH_PAIR_LIMITER -> 429
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'tok-2'},'198.51.100.60')).status,429);
 // Different email from same IP still works until IP limiter (4/min) is exceeded
 assert.equal((await send({email:'other@ftu.edu.vn',turnstileToken:'tok-3'},'198.51.100.60')).status,200);
 assert.equal((await send({email:'third@ftu.edu.vn',turnstileToken:'tok-4'},'198.51.100.60')).status,429);
 assert.ok(seenKeys.some(k=>k.startsWith('ip:198.51.100.60')));
 assert.ok(seenKeys.some(k=>k==='pair:198.51.100.60:blue@ftu.edu.vn'));
});
test('POST /v1/auth/email-status local-stub mode enforces success, replay, reject (403) and timeout (503) without external network calls',async()=>{
 let fetchCalls=0;
 const worker=createImageWorker({
  verifyToken:async()=>({sub:'alice'}),
  makeRepository:()=>({resolvePreAuthEmail:async()=>({accessCode:'Blue',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_BLUE'})}),
  fetcher:async()=>{fetchCalls++;throw new Error('Must not call external siteverify in local-stub mode');}
 });
 const env={
  IMAGES_ENABLED:'true',FIREBASE_PROJECT_ID:'demo-zerocoder-r2',ALLOWED_ORIGINS:'http://127.0.0.1:4175',PRIVATE_R2:{},
  TURNSTILE_SECRET_KEY:'1x0000000000000000000000000000000AA',
  TURNSTILE_SITEVERIFY_URL:'local-stub'
 };
 const send=(body,ip='198.51.100.70')=>worker.fetch(new Request('http://127.0.0.1:8788/v1/auth/email-status',{
  method:'POST',
  headers:{Origin:'http://127.0.0.1:4175','Content-Type':'application/json','CF-Connecting-IP':ip},
  body:JSON.stringify(body)
 }),env);
 assert.equal((await send({email:'blue@ftu.edu.vn'},'198.51.100.71')).status,403);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'TURNSTILE_STUB_REJECT'},'198.51.100.72')).status,403);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'TURNSTILE_STUB_TIMEOUT'},'198.51.100.73')).status,503);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'TURNSTILE_STUB_503'},'198.51.100.74')).status,503);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'local-tok-1'},'198.51.100.75')).status,200);
 assert.equal((await send({email:'blue@ftu.edu.vn',turnstileToken:'local-tok-1'},'198.51.100.75')).status,403);
 assert.equal(fetchCalls,0);
});
