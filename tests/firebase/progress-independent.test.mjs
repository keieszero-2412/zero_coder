// Black-box checks. Only the public queue and transport are used, no merge helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createProgress } from '../../src/utils/progress/engine.js';
import { progressBackend } from '../../src/utils/progress/firestore.js';

function fixture() {
  const docs = new Map(), disk = new Map(), writes = [], reads = [];
  const read = key => { reads.push(key); return {data:()=>structuredClone(docs.get(key))}; };
  const sdk = {
    doc: (...parts)=>parts.join('/'),
    getDocFromServer:read,
    serverTimestamp:()=>1,
    FieldPath:class { constructor(...parts){this.parts=parts;} },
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
    };
    return {backend,online,...createProgress({backend,cache,scope:scope+uid+course,active:()=>online.active})};
  }
  return {machine,docs,writes,reads};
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
test('Programming preserves legacy solved fields and draft path',async()=>{
  const {machine,docs}=fixture();
  docs.set('demo/user_progress/alice',{first:true});
  const a=machine('a','alice','programming');
  await a.refresh(); await tick();
  a.put('s_second',true); a.put('d_first','print(1)'); await tick();
  assert.deepEqual(docs.get('demo/user_progress/alice'),{first:true,second:true});
  assert.equal(docs.get('demo/code_drafts/alice_first').code,'print(1)');
  assert.equal(docs.get('demo/programming_progress/alice').cells.s_first.value,true);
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
    await check('solve + activity',()=>a.put('s_1',true),[1,course==='database'?1:2]);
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
