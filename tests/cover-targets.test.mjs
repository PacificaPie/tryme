import test from 'node:test';
import assert from 'node:assert/strict';
import {targets} from '../public/cover-targets.js';
test('game cover targets depend on selected devices, not browser width',()=>{
 for(const devices of ['desktop','mobile','both']){
  assert.deepEqual(targets({category:'game',devices}),devices==='both'?['desktop','mobile']:[devices]);
  assert.deepEqual(targets({category:'website',devices}),[]);
 }
});
