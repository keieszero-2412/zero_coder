import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreMetadata } from '../../workers/images/src/metadata.js';
import { SOLE_ADMIN_UID, SOLE_ADMIN_EMAIL } from '../../src/utils/accessPolicy.js';
test('missing IAM configuration fails closed rather than calling anonymous production services',()=>{
 assert.throws(()=>createFirestoreMetadata({FIREBASE_PROJECT_ID:'zerocoder-8cb6b'}),/configuration/i);
 assert.throws(()=>createFirestoreMetadata({FIREBASE_PROJECT_ID:'zerocoder-8cb6b',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'}),/emulator/i);
});
test('demo metadata transport is loopback-only and resolves typed Firestore records',async()=>{
 let calls=0;const repository=createFirestoreMetadata({FIREBASE_PROJECT_ID:'demo-zerocoder-r2',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},async(url,options)=>{calls++;assert.match(url,/^http:\/\/127\.0\.0\.1:8080\/v1\/projects\/demo-zerocoder-r2\//);assert.equal(options.headers.Authorization,'Bearer owner');return Response.json({fields:{ownerUid:{stringValue:'alice'},size:{integerValue:'8'},state:{stringValue:'ready'}}});});
 assert.equal((await repository.get('alice','a'.repeat(64))).size,8);assert.equal(calls,1);
 assert.throws(()=>createFirestoreMetadata({FIREBASE_PROJECT_ID:'demo-zerocoder-r2',FIRESTORE_EMULATOR_HOST:'attacker:8080'}),/loopback/i);
});
test('server-side metadata operations strictly enforce UID ownership and reject path traversals',async()=>{
 const repository=createFirestoreMetadata({FIREBASE_PROJECT_ID:'demo-zerocoder-r2',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},async()=>Response.json({fields:{}}));
 await assert.rejects(async()=>repository.get('../evil','a'.repeat(64)),/invalid owner/i);
 await assert.rejects(async()=>repository.get('alice','not-a-hash'),/invalid owner/i);
 await assert.rejects(async()=>repository.reserve({ownerUid:'../evil',id:'a'.repeat(64)}),/invalid image owner/i);
 await assert.rejects(async()=>repository.reserve({ownerUid:'alice',id:'a'.repeat(64),feature:'illegal',parentId:'p1'}),/invalid image owner or relationship/i);
 await assert.rejects(async()=>repository.ready({ownerUid:'../evil',id:'a'.repeat(64)}),/invalid image owner/i);
 await assert.rejects(async()=>repository.cleanup('../evil','a'.repeat(64),async()=>{}),/invalid owner/i);
});
test('authorize enforces pinned SOLE_ADMIN_UID alongside live Identity Toolkit customAttributes claim',async()=>{
 const makeRepo=(customAttributesByUid)=>{
  const fetcher=async(url,options)=>{
   if(url.includes('accounts:lookup')){
    const body=JSON.parse(options.body);
    const uid=body.localId[0];
    return Response.json({users:[{localId:uid,validSince:'0',emailVerified:false,customAttributes:customAttributesByUid[uid]||'{}'}]});
   }
   return new Response(null,{status:404});
  };
  return createFirestoreMetadata({FIREBASE_PROJECT_ID:'demo-zerocoder-r2',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},fetcher);
 };
 const pinnedRepo=makeRepo({[SOLE_ADMIN_UID]:'{"admin":true}',support:'{"admin":true}'});
 const soleAdmin=await pinnedRepo.authorize({sub:SOLE_ADMIN_UID,admin:true,auth_time:100});
 assert.equal(soleAdmin.role,'Admin');assert.equal(soleAdmin.colorCode,'Green');assert.equal(soleAdmin.admin,true);

 await assert.rejects(()=>pinnedRepo.authorize({sub:'support',admin:true,auth_time:100}),err=>err.status===403);

 const missingServerClaimRepo=makeRepo({[SOLE_ADMIN_UID]:'{}'});
 await assert.rejects(()=>missingServerClaimRepo.authorize({sub:SOLE_ADMIN_UID,admin:true,auth_time:100}),err=>err.status===403);
});
test('resolvePreAuthEmail resolves Green/Blue/Gray/Red, handles virtual email (emailVerified=false), authorized_emails without Auth, revocation, and bypassGrayCode',async()=>{
 const docs={
  'user_access/uid-blue-unv':{code:'Blue'},
  'user_access/uid-gray':{code:'Gray'},
  'user_access/uid-revoked':{code:'Red'},
  'authorized_emails/blue-v%40example.com':{code:'Blue'},
  'authorized_emails/blue-no-auth%40ftu.edu.vn':{code:'Blue'},
  'authorized_emails/uid-revoked%40example.com':{code:'Blue'},
  'settings/auth':{schemaVersion:2,bypassGrayCode:false},
  'authorized_emails/bypass%40zerocoder.admin':{bypassGrayCode:false}
 };
 const accountsByEmail={
  'blue-unv@example.com':{localId:'uid-blue-unv',emailVerified:false,disabled:false},
  'blue-v@example.com':{localId:'uid-blue-v',emailVerified:true,disabled:false},
  'gray@example.com':{localId:'uid-gray',emailVerified:true,disabled:false},
  'existing-ungranted@example.com':{localId:'uid-ungranted',emailVerified:true,disabled:false},
  'uid-revoked@example.com':{localId:'uid-revoked',emailVerified:true,disabled:false},
  'disabled@example.com':{localId:'uid-disabled',emailVerified:true,disabled:true}
 };
 const toFsValue=v=>typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(v)}:{stringValue:String(v)};
 const repo=createFirestoreMetadata({FIREBASE_PROJECT_ID:'demo-zerocoder-r2',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},async(url,options)=>{
  if(url.includes('accounts:lookup')){
   const email=JSON.parse(options.body).email[0];
   const acc=accountsByEmail[email];
   return Response.json({users:acc?[acc]:[]});
  }
  const idx=url.indexOf('/documents/');
  if(idx>=0){
   const docPath=url.slice(idx+'/documents/'.length);
   const data=docs[docPath];
   if(!data)return new Response(null,{status:404});
   return Response.json({fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,toFsValue(v)]))});
  }
  return new Response(null,{status:404});
 });

 const G={accessCode:'Green',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_GREEN'};
 const B={accessCode:'Blue',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_BLUE'};
 const R={accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'VERIFIED_RED'};
 assert.deepEqual(await repo.resolvePreAuthEmail(`  ${SOLE_ADMIN_EMAIL.toUpperCase()}  `),G);
 assert.deepEqual(await repo.resolvePreAuthEmail('blue-unv@example.com'),B);
 assert.deepEqual(await repo.resolvePreAuthEmail('blue-v@example.com'),B);
 assert.deepEqual(await repo.resolvePreAuthEmail('blue-no-auth@ftu.edu.vn'),B);
 assert.deepEqual(await repo.resolvePreAuthEmail('gray@example.com'),{accessCode:'Gray',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_GRAY'});
 assert.deepEqual(await repo.resolvePreAuthEmail('uid-revoked@example.com'),R);
 assert.deepEqual(await repo.resolvePreAuthEmail('disabled@example.com'),R);
 // No grant anywhere with bypass OFF unifies cleanly to VERIFIED_RED
 assert.deepEqual(await repo.resolvePreAuthEmail('new-user@example.com'),R);
 assert.deepEqual(await repo.resolvePreAuthEmail('existing-ungranted@example.com'),R);

 // Toggle bypassGrayCode=true: new account eligible for Gray registration; existing ungranted Gray (registrationEligible=false); revoked stays Red
 docs['settings/auth']={schemaVersion:2,bypassGrayCode:true};
 docs['authorized_emails/bypass%40zerocoder.admin']={bypassGrayCode:true};
 assert.deepEqual(await repo.resolvePreAuthEmail('new-user@example.com'),{accessCode:'Gray',allowedToContinue:true,registrationEligible:true,verificationStatus:'VERIFIED_GRAY'});
 assert.deepEqual(await repo.resolvePreAuthEmail('existing-ungranted@example.com'),{accessCode:'Gray',allowedToContinue:true,registrationEligible:false,verificationStatus:'VERIFIED_GRAY'});
 assert.deepEqual(await repo.resolvePreAuthEmail('uid-revoked@example.com'),R);
 // Anomalous Green grant on non-Sole-Admin or code/accessCode conflict -> INVALID_GRANT
 docs['user_access/uid-green-bad']={code:'Green'};
 accountsByEmail['green-bad@example.com']={localId:'uid-green-bad',emailVerified:true,disabled:false};
 assert.deepEqual(await repo.resolvePreAuthEmail('green-bad@example.com'),{accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'INVALID_GRANT'});
 docs['user_access/uid-conflict']={code:'Red',accessCode:'Blue'};
 accountsByEmail['conflict@example.com']={localId:'uid-conflict',emailVerified:true,disabled:false};
 assert.deepEqual(await repo.resolvePreAuthEmail('conflict@example.com'),{accessCode:'Red',allowedToContinue:false,registrationEligible:false,verificationStatus:'INVALID_GRANT'});
 // bypassGrayCode=false takes priority over a legacy bypassBlueCode=true in canonical schemaVersion 2
 docs['settings/auth']={schemaVersion:2,bypassGrayCode:false,bypassBlueCode:true};
 assert.deepEqual(await repo.resolvePreAuthEmail('new-user@example.com'),R);
 await assert.rejects(()=>repo.resolvePreAuthEmail('../bad@example.com'),/valid email/i);
});
test('resolvePreAuthEmail surfaces Firebase lookup failures as errors (never as Red/NO_GRANT)',async()=>{
 const repo=createFirestoreMetadata({FIREBASE_PROJECT_ID:'demo-zerocoder-r2',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},async(url)=>{
  if(url.includes('accounts:lookup'))return Response.json({error:{status:'PERMISSION_DENIED'}},{status:403});
  return new Response(null,{status:404});
 });
 await assert.rejects(()=>repo.resolvePreAuthEmail('blue@example.com'),err=>err.status===503);
});
