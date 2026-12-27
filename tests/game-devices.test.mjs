import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/router-fixture.mjs';
import {adaptationPrompt,toggleDevice} from '../public/game-devices.js';
test('game support is validated and updated with discovery revision',async t=>{
 const f=fixture(t);
 const publish=devices=>f.publish({category:'game',extra:{devices}});
 assert.equal((await publish('TV')).status,422);
 const {work}=await publish('both');
 assert.equal(work.devices,'both');
 const change=category=>f.api('/api/works/'+work.id+'/discovery',{method:'PATCH',body:{action:'categorize',category,devices:'mobile',expectedRevision:work.discovery.revision}});
 assert.equal((await change('website')).status,422);
 assert.equal((await change('game')).work.devices,'mobile');
 assert.equal((await change('game')).status,409);
 assert.match(adaptationPrompt('desktop',false),/触屏/);
 assert.match(adaptationPrompt('mobile',true),/keyboard/);
});

test('the last device stays selected and switching through both works in either direction',()=>{
 for(const device of ['desktop','mobile']){
  const other=device==='mobile'?'desktop':'mobile';
  assert.equal(toggleDevice(device,device),device);
  assert.equal(toggleDevice(device,other),'both');
  assert.equal(toggleDevice('both',device),other);
 }
});
