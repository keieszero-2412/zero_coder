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
