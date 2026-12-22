// Black-box checks. Only the public queue and transport are used, no merge helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createProgress } from '../../src/utils/progress/engine.js';
import { progressBackend } from '../../src/utils/progress/firestore.js';
import { databaseView, importTests } from '../../src/utils/progress/database.js';
import { importWorkspace, playgroundView } from '../../src/utils/progress/playground.js';
import { createSqlMockTestStorage } from '../../src/utils/sql/sqlMockTestStore.js';
import { createSqlWorkspaceStorage } from '../../src/utils/sql/sqlWorkspaceDb.js';

function fixture() {
  const docs = new Map(), disk = new Map(), writes = [], reads = [], faults = {};
  const read = key => { reads.push(key); return {data:()=>structuredClone(docs.get(key))}; };
  const sdk = {
    doc: (...parts)=>parts.join('/'),
    getDocFromServer:read,
    serverTimestamp:()=>1,
    FieldPath:class { constructor(...parts){this.parts=parts;} },
    deleteField:()=>undefined,
    async updateDoc(path,...pairs){
      if(faults.cleanup) throw Error('denied');
      const next=structuredClone(docs.get(path));
      for(let i=0;i<pairs.length;i+=2){
        assert.equal(pairs[i].parts.length,1);
        assert.equal(pairs[i+1],undefined);
        delete next[pairs[i].parts[0]];
      }
      docs.set(path,next);
      writes.push(path);
    },
    runTransaction:(_,fn)=>fn({
      get: read,
      set(path,data,opts){
        const next = opts ? docs.get(path) || {} : {};
        if(opts?.mergeFields) {
          for(const field of opts.mergeFields){
            if(typeof field==='string') next[field]=data[field];
            else {
              const [map,id]=field.parts;
              next[map] ??= {};
              next[map][id]=data[map][id];
            }
          }
        } else Object.assign(next,data);
        docs.set(path,structuredClone(next));
        writes.push(path);
      },
    }),
  };
  function machine(scope, uid='alice', course='database') {
    const backend = progressBackend('demo',uid,course,sdk);
    const online = { active:true };
    const cache = {
      async readRows(s){ return [...(disk.get(s)?.values() || [])].map(x=>structuredClone(x)); },
      async saveRow(s,row){ if(!disk.has(s))disk.set(s,new Map()); disk.get(s).set(row.key,structuredClone(row)); },
      // Same contract as cache.js: all rows or none, fields already on disk win.
      async saveRows(s,rows){
        if(faults.save) throw Error('disk');
        if(!disk.has(s))disk.set(s,new Map());
        for(const row of rows) if(!disk.get(s).has(row.key)) disk.get(s).set(row.key,structuredClone(row));
      },
    };
    return {backend,online,...createProgress({backend,cache,scope:scope+uid+course,active:()=>online.active})};
  }
  return {machine,docs,writes,reads,disk,faults};
}
const event=(key,value,at,base='')=>({key,value,at,id:'op'+at,base,midterm:true});

test('two machines change different questions, stale counts and flags lose by edit time',async()=>{
  const {machine,docs}=fixture();
  const a=machine('a'),b=machine('b');
  await a.backend.send(event('s_q1',true,101));
  await b.backend.send(event('s_q2',true,102));
  await b.backend.send(event('n_q1',1,110));
  await a.backend.send(event('n_q1',8,100));
  await b.backend.send(event('f_q2',false,120));
  await a.backend.send(event('f_q2',true,111));
  const cells=docs.get('demo/database_progress/alice').cells;
  assert.deepEqual(Object.fromEntries(Object.entries(cells).map(([k,v])=>[k,v.value])),
    {s_q1:true,s_q2:true,n_q1:1,f_q2:false});
});
test('offline reload, reconnect, clean browser, UID isolation, idempotent import',async()=>{
  const {machine,writes}=fixture();
  const a=machine('a');
  await a.ready;
  a.online.active=false;
  a.put('s_x',true);
  await tick();
  assert.equal(writes.length,0);
  const reload=machine('a');
  await reload.ready;
  const b=machine('fresh');
  await b.refresh();
  assert.equal(b.value('s_x'),true);
  const bob=machine('a','bob');
  await bob.refresh();
  assert.equal(bob.value('s_x'),undefined);
  await b.backend.send(event('s_y',true,0));
  await b.backend.send({...event('s_y',true,0),id:'repeat'});
  await b.backend.send(event('s_x',false,0));
  assert.equal(writes.length,2);
});
test('reset preserves earned solved, blocks late grade and answer, accepts new answer',async()=>{
  const {machine}=fixture();
  const a=machine('a'),b=machine('b');
  await a.backend.send(event('s_q',true,10));
  await a.backend.send(event('d_q','old',11));
  await a.backend.send(event('r_q',true,20));
  await a.backend.send(event('d_q',null,21,'op11'));
  await b.backend.send(event('s_q',false,15));
  await b.backend.send(event('d_q','late',17,'op11'));
  await b.refresh(); await b.refresh('d_q');
  assert.equal(b.value('d_q'),null);
  assert.equal(b.value('s_q'),true);
  await b.backend.send(event('d_q','new',22,'op21'));
  await a.refresh('d_q');
  assert.equal(a.value('d_q'),'new');
});
test('concurrent drafts keep both copies, conflict survives reload',async()=>{
  const {machine}=fixture();
  const a=machine('a'),b=machine('b');
  await Promise.all([a.ready,b.ready]);
  a.put('d_q','one'); await tick();
  b.put('d_q','two'); await tick();
  const reload=machine('b'); await reload.ready;
  assert.equal(reload.value('d_q'),'one');
  assert.ok([...reload.rows.values()].some(r=>r.originalKey==='d_q' && r.value==='two'));
});
test('Programming moves legacy solved fields only after the server holds the copy',async()=>{
  const {machine,docs}=fixture();
  const old='demo/user_progress/alice';
  docs.set(old,{first:true,'dot.id':true,off:false});
  const a=machine('a','alice','programming');
  await a.refresh(); await tick();
  const cells=docs.get('demo/programming_progress/alice').cells;
  assert.equal(cells.s_first.value,true);
  assert.equal(cells['s_dot.id'].value,true);
  assert.deepEqual(docs.get(old),{first:true,'dot.id':true,off:false});
  await a.refresh();
  assert.deepEqual(docs.get(old),{off:false});
  const clean=machine('b','alice','programming');
  await clean.refresh();
  assert.equal(clean.value('s_first'),true);
  assert.equal(clean.value('s_dot.id'),true);
});
test('Programming stops writing the old collection and keeps the draft path',async()=>{
  const {machine,docs}=fixture();
  const a=machine('a','alice','programming');
  await a.refresh();
  a.put('s_second',true); a.put('d_first','print(1)'); await tick();
  assert.equal(docs.get('demo/programming_progress/alice').cells.s_second.value,true);
  assert.equal(docs.has('demo/user_progress/alice'),false);
  assert.equal(docs.get('demo/code_drafts/alice_first').code,'print(1)');
});
test('A solve from a tab on the old version is moved on the next read',async()=>{
  const {machine,docs}=fixture();
  const old='demo/user_progress/alice';
  const a=machine('a','alice','programming');
  docs.set(old,{first:true});
  await a.refresh(); await tick(); await a.refresh();
  docs.set(old,{first:true,late:true});
  await a.refresh(); await tick();
  assert.deepEqual(docs.get(old),{late:true});
  await a.refresh();
  assert.deepEqual(docs.get(old),{});
  assert.equal(docs.get('demo/programming_progress/alice').cells.s_late.value,true);
});
test('A failed cleanup keeps the old data, does not block reading, and is retried',async()=>{
  const {machine,docs,faults}=fixture();
  const old='demo/user_progress/alice';
  docs.set(old,{first:true});
  const a=machine('a','alice','programming');
  await a.refresh(); await tick();
  faults.cleanup=true;
  await a.refresh();
  assert.equal(a.status(),'synced');
  assert.deepEqual(docs.get(old),{first:true});
  faults.cleanup=false;
  await a.refresh();
  assert.deepEqual(docs.get(old),{});
});
test('failed write remains visible after a successful read, retry drains pending edit',async()=>{
  const {machine}=fixture();
  const a=machine('a');
  await a.ready;
  const send=a.backend.send;
  a.backend.send=async()=>{throw Error('unavailable')};
  a.put('n_x',2); await tick();
  await a.refresh();
  assert.equal(a.status(),'error');
  a.backend.send=send;
  await a.flush();
  assert.equal(a.status(),'synced');
});
test('reload cannot drop local draft when server version is newer than device clock',async()=>{
  const {machine}=fixture();
  const a=machine('a');
  await a.ready;
  await a.backend.send(event('d_z','future',Date.now()+100000));
  await a.refresh('d_z');
  a.put('d_z','my edit');
  await tick();
  const b=machine('a'); await b.ready;
  assert.ok([...b.rows.values()].some(row=>row.value==='my edit'));
});

test('first draft activity touches summary once, no draft content enters summary',async()=>{
  const {machine,docs,writes}=fixture();
  const a=machine('a');
  await a.ready;
  await a.backend.send(event('p_editor-a','private',1000000));
  await a.backend.send(event('p_editor-b','other',1000010));
  const summary=docs.get('demo/database_progress/alice');
  assert.equal(summary.lastActiveAt,1000000);
  assert.equal(JSON.stringify(summary).includes('private'),false);
  assert.equal(writes.filter(k=>k==='demo/database_progress/alice').length,1);
});
test('reset arriving after a newer answer cannot clear that answer',async()=>{
  const {machine}=fixture();
  const a=machine('a');
  await a.ready;
  await a.backend.send(event('d_q','new',30));
  await a.backend.send(event('r_q',true,20));
  await a.backend.send(event('d_q',null,21));
  await a.refresh('d_q');
  assert.equal(a.value('d_q'),'new');
});

test('mock SDK operation counts per action, excluding retries and rules',async()=>{
  for(const course of ['database','programming']){
    const {machine,reads,writes}=fixture();
    const a=machine('a','alice',course);
    await a.ready;
    async function check(label,action,expected){
      reads.length=0;
      writes.length=0;
      await action();
      await tick();
      assert.equal(a.status(),'synced');
      assert.deepEqual([reads.length,writes.length],expected,course+' '+label);
      console.log('MOCK',course,label,reads.length,writes.length);
    }
    await check('list',()=>a.refresh(),[course==='database'?1:2,0]);
    await check('open draft',()=>a.refresh('d_1'),[1,0]);
    await check('solve + activity',()=>a.put('s_1',true),[1,1]);
    await check('repeat solve',()=>a.put('s_1',true),[0,0]);
    await check('flag',()=>a.put('f_1',true),[1,1]);
    await check('unflag',()=>a.put('f_1',false),[1,1]);
    await check('failed',()=>a.put('n_1',1),[1,1]);
    await check('typing + back',async()=>{
      for(const value of ['s','se','sel']) a.put('d_1',value,{delay:2000});
      await tick(); await a.flush();
    },[1,1]);
    if(course==='database'){
      await check('midterm',()=>a.put('d_mid','"x"',{midterm:true}),[2,1]);
      await check('playground',()=>a.put('p_editor-x','select 1'),[1,1]);
    }
  }
});

// Upgrade from 94d477a. "old" is the record kept by the previous IndexedDB store.
const old=(drafts={},solved=[],flags=[],failed={})=>({draftsByQuestion:drafts,failedChecksByQuestion:failed,
  solvedByQuestion:Object.fromEntries(solved.map(id=>[id,true])),flaggedByQuestion:Object.fromEntries(flags.map(id=>[id,true]))});
const upgrade=(client,record,mid=[])=>importTests(client,async()=>record,new Set(mid));
const copies=client=>[...client.rows.values()].filter(r=>r.key.startsWith('conflict_')).map(r=>[r.originalKey,r.value]);
const settle=async()=>{ for(let i=0;i<5;i++) await tick(); };

test('T1 old store fills an empty Firestore with every field',async()=>{
  const {machine,docs}=fixture();
  const a=machine('a');
  await upgrade(a,old({q:'select 1'},['s1'],['f1'],{n1:4})); await settle();
  const cells=docs.get('demo/database_progress/alice').cells;
  assert.deepEqual(Object.fromEntries(Object.entries(cells).map(([k,v])=>[k,v.value])),{s_s1:true,f_f1:true,n_n1:4});
  assert.equal(docs.get('demo/database_progress/alice/drafts/q').value,'"select 1"');
  assert.equal(a.status(),'synced');
  assert.equal(JSON.stringify([...docs]).includes('imported_'),false);
  assert.deepEqual(Object.keys(databaseView(a).draftsByQuestion),['q']);
});
test('T2 two old stores merge to the union of solved questions',async()=>{
  const {machine}=fixture();
  const a=machine('a'),b=machine('b');
  await upgrade(a,old({},['q1','q3'])); await settle();
  await upgrade(b,old({},['q2','q3'])); await settle();
  await a.refresh(); await b.refresh();
  for(const m of [a,b]) assert.deepEqual(Object.keys(databaseView(m).solvedByQuestion).sort(),['q1','q2','q3']);
});
for(const [name,cloudFirst] of [['T3 old store first',false],['T4 cloud first',true]]){
  test(name+': different draft keeps cloud plus exactly one conflict copy',async()=>{
    const {machine}=fixture();
    const a=machine('a'),b=machine('b');
    await upgrade(a,old({q:'A',same:'S'})); await settle();
    if(cloudFirst){ await b.refresh('d_q'); await b.refresh('d_same'); }
    await upgrade(b,old({q:'B',same:'S'})); await settle();
    assert.equal(b.value('d_q'),'"A"');
    assert.deepEqual(copies(b),[['d_q','"B"']]);
    const again=machine('b'); await again.ready;
    assert.deepEqual(copies(again),[['d_q','"B"']]);
  });
}
test('T5 editing after the upgrade never creates a false conflict on reopen',async()=>{
  const {machine}=fixture();
  const record=old({q:'old'});
  let b=machine('b');
  await upgrade(b,record); await settle();
  b.put('d_q','"new"'); await settle();
  for(let i=0;i<3;i++){
    b=machine('b');
    await upgrade(b,record); await b.refresh('d_q'); await settle();
    assert.equal(b.value('d_q'),'"new"');
    assert.deepEqual(copies(b),[]);
  }
});
test('T6 interrupted import leaves no trace, next open imports everything once',async()=>{
  const {machine,disk,faults}=fixture();
  const a=machine('a'); await upgrade(a,old({q:'A'})); await settle();
  const record=old({q:'B',r:'R'},['s']);
  const broken=machine('b'); await broken.refresh('d_q');
  faults.save=true;
  await upgrade(broken,record);
  assert.equal(broken.status(),'error');
  assert.equal([...disk.get('balicedatabase').keys()].some(key=>key!=='d_q'),false);
  assert.equal(broken.rows.has('imported_tests'),false);
  faults.save=false;
  const b=machine('b');
  await upgrade(b,record); await settle();
  assert.equal(b.value('d_r'),'"R"'); assert.equal(b.value('s_s'),true);
  assert.deepEqual(copies(b),[['d_q','"B"']]);
  // Retry in the same page works too.
  broken.retry(); await settle();
  assert.equal(broken.rows.has('imported_tests'),true);
  assert.deepEqual(copies(broken),[['d_q','"B"']]);
});
test('T7 text typed while the old store is loading stays in the editor',async()=>{
  const {machine}=fixture();
  const a=machine('a'); await a.ready;
  let release;
  const running=importTests(a,()=>new Promise(r=>{release=r}),new Set());
  await tick();
  a.put('d_q','"typing"',{delay:2000});
  release(old({q:'old'}));
  await running; await a.flush(); await settle();
  assert.equal(a.value('d_q'),'"typing"');
  assert.deepEqual(copies(a),[['d_q','"old"']]);
});
test('T8 first open offline, reopen, reconnect uploads the old data',async()=>{
  const {machine,writes,docs}=fixture();
  const a=machine('a'); a.online.active=false;
  await upgrade(a,old({q:'A'},['s'])); await settle();
  assert.equal(writes.length,0);
  const reopened=machine('a');
  await reopened.ready; await settle();
  assert.equal(docs.get('demo/database_progress/alice/drafts/q').value,'"A"');
  assert.equal(docs.get('demo/database_progress/alice').cells.s_s.value,true);
});
test('T9 each UID imports its own record and keeps its own marker',async()=>{
  const {machine}=fixture();
  const alice=machine('pc','alice'),bob=machine('pc','bob');
  await upgrade(alice,old({q:'alice'})); await settle();
  await bob.ready;
  assert.equal(bob.rows.has('imported_tests'),false);
  await upgrade(bob,old({q:'bob'})); await settle();
  assert.equal(alice.value('d_q'),'"alice"'); assert.equal(bob.value('d_q'),'"bob"');
  assert.deepEqual([...copies(alice),...copies(bob)],[]);
});
for(const cloudFirst of [false,true]){
  test('T10 Playground keeps both editors and same-ID queries, ignores samples, cloud first '+cloudFirst,async()=>{
    const {machine}=fixture();
    const query=sql=>({id:'x',dbId:'db',title:'t',sql,savedAt:1});
    const samples={db:'sample',other:'sample 2'};
    const load=(client,db,sql)=>importWorkspace(client,async()=>({editorTextByDb:{db,other:'sample 2'},savedQueries:[query(sql)]}),samples);
    const a=machine('a'),b=machine('b'),c=machine('c');
    a.backend.readPlayground=b.backend.readPlayground=c.backend.readPlayground=async()=>Object.fromEntries(
      (await Promise.all(['p_editor-db','p_query-x'].map(async k=>[k,await a.backend.readDraft(k)]))));
    await load(a,'mine A','one'); await settle();
    if(cloudFirst) await b.refresh('playground');
    await load(b,'mine B','two'); await settle();
    assert.equal(playgroundView(b).editorTextByDb.db,'mine A');
    assert.equal(playgroundView(b).savedQueries[0].sql,'one');
    assert.deepEqual(copies(b).map(x=>x[0]).sort(),['p_editor-db','p_query-x']);
    if(cloudFirst) await c.refresh('playground');
    await load(c,'sample','one'); await c.refresh('playground'); await settle();
    assert.equal(playgroundView(c).editorTextByDb.db,'mine A');
    assert.deepEqual(copies(c),[]);
  });
}
for(const cloudFirst of [false,true,'draft only']){
  test('T11 answers reset on another machine stay reset, cloud first '+cloudFirst,async()=>{
    const {machine,docs}=fixture();
    const a=machine('a'),b=machine('b'); await a.ready;
    a.put('r_q',true); a.put('d_q',null,{midterm:true}); await settle();
    if(cloudFirst===true) await b.refresh();
    if(cloudFirst) await b.refresh('d_q');
    await upgrade(b,old({q:'stale'},['q']),['q']); await settle();
    await b.refresh(); await b.refresh('d_q');
    assert.equal(b.value('d_q')??null,null);
    assert.equal(docs.get('demo/database_progress/alice/drafts/q')?.value??null,null);
    assert.deepEqual(copies(b),[]);
  });
}
for(const [name,createStore,run] of [
  ['tests',createSqlMockTestStorage,(c,s)=>importTests(c,()=>s.load('alice',{strict:true}),new Set())],
  ['playground',createSqlWorkspaceStorage,(c,s)=>importWorkspace(c,()=>s.loadWorkspace('alice',{strict:true}),{})],
]){
  test('T12 unreadable old store shows an error, retry imports it: '+name,async()=>{
    const {machine}=fixture();
    let broken=true;
    const record={uid:'alice',draftsByQuestion:{q:'A'},editorTextByDb:{db:'A'}};
    const indexedDb={open(){
      const req={};
      queueMicrotask(()=>{
        if(broken){ req.error=Error('read failed'); req.onerror(); return; }
        req.result={close(){},transaction(){
          const tx={objectStore:()=>({transaction:tx,get(){
            const get={}; queueMicrotask(()=>{ get.result=record; get.onsuccess(); queueMicrotask(()=>tx.oncomplete?.()); }); return get;
          }})};
          return tx;
        }};
        req.onsuccess();
      });
      return req;
    }};
    const store=createStore({indexedDb});
    const a=machine('a');
    await run(a,store); await settle();
    assert.equal(a.status(),'error');
    assert.equal(a.rows.has('imported_'+name),false);
    broken=false;
    a.retry(); await settle(); await settle();
    assert.equal(a.status(),'synced');
    assert.equal(a.value(name==='tests'?'d_q':'p_editor-db'),name==='tests'?'"A"':'A');
    // Other callers still get the forgiving behaviour.
    broken=true;
    const plain=await (name==='tests'?createStore({indexedDb}).load('alice'):createStore({indexedDb}).loadWorkspace('alice'));
    assert.equal(plain.uid,'alice');
  });
}
