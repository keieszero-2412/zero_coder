import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageWorker } from '../../workers/images/src/index.js';
import { createFirestoreMetadata } from '../../workers/images/src/metadata.js';
import { resolveAccess, SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';

const env = { FIREBASE_PROJECT_ID:'demo-zerocoder-r2', FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099', ALLOWED_ORIGINS:'http://localhost', PRIVATE_R2:{}, IMAGES_ENABLED:'true' };
const now = Date.now();
const string = stringValue => ({stringValue});
const settings = enabled => ({schemaVersion:{integerValue:'2'}, bypassGrayCode:{booleanValue:enabled}});
const email = 'learner@example.test';
function fixture() {
  const state = {
    account:{localId:'student',email,createdAt:String(now-1000)}, atCreation:true, writes:0,
    claims:{sub:'student',email,auth_time:Math.floor(now/1000)},
    docs:{'settings/auth':settings(true),'users/student':{email:string(email),role:string('User'),colorCode:string('Red')}}
  };
  const path = name => name.split('/documents/')[1];
  const fetcher = async (url, options) => {
    assert.match(url,/^http:\/\/127\.0\.0\.1:/);
    const body = JSON.parse(options.body || '{}');
    if (url.endsWith('accounts:lookup')) return Response.json({users:[state.account]});
    if (url.endsWith(':beginTransaction')) return Response.json({transaction:'tx'});
    if (url.endsWith(':rollback')) return Response.json({});
    if (url.endsWith(':batchGet')) {
      if (body.readTime) assert.equal(Date.parse(body.readTime),Number(state.account.createdAt));
      return Response.json(body.documents.map(name => {
        const key = path(name);
        const fields = body.readTime ? (key==='settings/auth' ? settings(state.atCreation) : null) : state.docs[key];
        return fields ? {found:{name,fields,updateTime:new Date(now-2000).toISOString()}} : {missing:name};
      }));
    }
    if (url.endsWith(':commit')) {
      if (state.failCommit) return Response.json({error:{status:'UNAVAILABLE'}},{status:503});
      for (const w of body.writes) {
        const key = path(w.update.name);
        if (key === 'user_access/student') {
          assert.equal(w.currentDocument.exists,false);
          if (state.docs[key]) return Response.json({error:{status:'ABORTED'}},{status:409});
          state.writes++;
        }
        state.docs[key]={...state.docs[key],...w.update.fields};
      }
      return Response.json({writeResults:body.writes.map(()=>({updateTime:new Date().toISOString()}))});
    }
    const fields=state.docs[decodeURIComponent(path(url))];
    return fields ? Response.json({fields}) : new Response(null,{status:404});
  };
  state.fetcher = fetcher; state.repo = createFirestoreMetadata(env,fetcher);
  const worker = createImageWorker({verifyToken:async()=>state.claims, makeRepository:()=>state.repo});
  state.post = () => worker.fetch(new Request('http://localhost/v1/auth/complete-registration',
    {method:'POST',headers:{Authorization:'Bearer test'}}),env);
  return state;
}

test('new registration survives bypass OFF, reload and repeat requests',async()=>{
  const s=fixture();
  assert.equal((await s.repo.authorize(s.claims)).colorCode,'Gray');
  const result=await s.post();
  s.docs['settings/auth']=settings(false);
  assert.equal((await s.repo.authorize(s.claims)).colorCode,'Gray');
  assert.equal(result.status,200);
  assert.equal((await s.repo.resolvePreAuthEmail(email)).accessCode,'Gray');
  assert.equal(resolveAccess(s.claims,{code:s.docs['user_access/student'].code.stringValue},null,false).colorCode,'Gray');
  assert.equal(s.docs['users/student'].colorCode.stringValue,'Gray');
  assert.equal(s.docs['user_access/student'].grantedBy.stringValue,'bypass');
  assert.equal((await s.post()).status,200);
  assert.equal(s.writes,1);
});
test('creation time controls eligibility even if bypass switches during registration',async()=>{
  const s=fixture();s.docs['settings/auth']=settings(false);
  assert.equal((await s.post()).status,200);
  const denied=fixture();denied.atCreation=false;
  assert.equal((await denied.post()).status,403);
  assert.equal(denied.writes,0);
});
test('preserve grants, revocations and privileged users',async()=>{
  for(const code of ['Red','Blue','Gray','Green']) for(const path of ['user_access/student','authorized_emails/'+email]){
    const s=fixture();s.docs[path]={code:string(code)};
    await s.post();assert.equal(s.writes,0);
    assert.equal(s.docs[path].code.stringValue,code);
  }
  for(const change of [{disabled:true},{customAttributes:'{"accessCode":"Red"}'},{createdAt:'1'},{localId:SOLE_ADMIN_UID}]){
    const s=fixture();Object.assign(s.account,change);
    assert.ok((await s.post()).status>=400);assert.equal(s.writes,0);
  }
});
test('failed commit can retry, concurrent calls produce one grant',async()=>{
  const s=fixture();s.failCommit=true;
  assert.equal((await s.post()).status,503);assert.equal(s.writes,0);
  s.failCommit=false;
  const results=await Promise.all([s.post(),s.post()]);
  assert.deepEqual(results.map(x=>x.status),[200,200]);assert.equal(s.writes,1);
});

test('backfill rejects non-demo targets and missing evidence, defaults to no writes', async()=>{
  const {backfill}=await import('../../tools/firebase/backfill-gray.mjs');
  const rows=[{uid:'student',createdAt:now-1000,openedAt:now-3000,closedAt:now,evidence:'fixture'}];
  await assert.rejects(backfill(rows,{env:{...env,FIREBASE_PROJECT_ID:'live'}}), /loopback/);
  await assert.rejects(backfill([{uid:'student'}],{env}), /evidence/);
  const s=fixture();
  const opts={env,fetcher:s.fetcher};
  assert.equal((await backfill(rows,opts))[0].status,'would-grant');
  assert.equal(s.writes,0);
  assert.equal((await backfill(rows,{...opts,apply:true}))[0].status,'granted');
  assert.equal((await backfill(rows,{...opts,apply:true}))[0].status,'protected');
  assert.equal(s.writes,1);
});
