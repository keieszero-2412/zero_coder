import test from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../../src/utils/progress/resolve.js';
const v = (at,value,base='') => ({at,value,id:String(at),base});
test('late offline operation loses even with higher failed count',()=>{
  assert.equal(decide(v(8,1),v(4,9)).write,false);
  assert.equal(decide(v(4,9),v(8,1)).write,true);
});
test('reset fences stale solved and answers, migration only fills missing',()=>{
  assert.equal(decide(null,v(2,true),3).write,false);
  assert.equal(decide(null,v(0,true)).write,true);
  assert.equal(decide(v(0,true),v(0,true)).write,false);
  assert.equal(decide(v(5,false),v(0,true)).write,false);
});
test('draft based on another revision is preserved, not overwritten',()=>{
  assert.equal(decide(v(4,'A'),v(5,'B'),-1,true).conflict,true);
  assert.equal(decide(v(4,'A'),v(5,'B','4'),-1,true).write,true);
});

test('Database handles non-string submissions, reset and absolute failures',async()=>{
  const { databaseView, changeTest } = await import('../../src/utils/progress/database.js');
  const m=new Map();
  const client={rows:m,put:(k,v)=>m.set(k,v),value:k=>m.get(k)};
  changeTest(client,{type:'set_draft',questionId:'q',value:['b','a']},true);
  assert.deepEqual(databaseView(client).draftsByQuestion.q,['b','a']);
  changeTest(client,{type:'mark_solved',questionId:'q'},true);
  changeTest(client,{type:'reset_drafts',questionIds:['q']},true);
  assert.equal(databaseView(client).draftsByQuestion.q,undefined);
  assert.equal(databaseView(client).solvedByQuestion.q,true);
  changeTest(client,{type:'increment_failed_check',questionId:'q'});
  assert.equal(databaseView(client).failedChecksByQuestion.q,1);
});

test('Playground imports only editors and saved queries and preserves deletion',async()=>{
  const { importWorkspace, playgroundView } = await import('../../src/utils/progress/playground.js');
  const rows=new Map();
  const client={rows,value:k=>rows.get(k),
    importOnce:async(_,load)=>{for(const edit of await load()) if(!rows.has(edit.key))rows.set(edit.key,edit.value)}};
  const old={editorTextByDb:{db:'select 1'},savedQueries:[{id:'x',dbId:'db',sql:'select 2',savedAt:1}],queryHistory:[{sql:'secret'}]};
  await importWorkspace(client,async()=>old,{});
  assert.equal(rows.size,2);
  assert.equal(playgroundView(client).savedQueries[0].sql,'select 2');
  rows.set('p_query-x',null);
  await importWorkspace(client,async()=>old,{});
  assert.deepEqual(playgroundView(client),{editorTextByDb:{db:'select 1'},savedQueries:[]});
});

test('Programming legacy flags require consent, merge only into missing fields',async()=>{
  const { importFlags, programmingView } = await import('../../src/utils/progress/programming.js');
  const rows=new Map([['f_1',false],['s_2',true]]);
  const client={rows,put:(k,v)=>rows.set(k,v),value:k=>rows.get(k)};
  importFlags(client,{'1':true,'2':true},false);
  assert.deepEqual(programmingView(client).flagged,{});
  importFlags(client,{'1':true,'2':true},true);
  assert.deepEqual(programmingView(client),{flagged:{'2':true},completed:{'2':true}});
});
