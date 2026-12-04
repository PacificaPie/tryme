import test from 'node:test';
import assert from 'node:assert/strict';
import {transportError,withRequestDeadline} from '../public/request-recovery.js';

test('deadline, user cancellation and network loss stay distinguishable even when fetch masks AbortError',async()=>{
 let fire,cleared=0;const timers={setTimeout(fn){fire=fn;return 1;},clearTimeout(){cleared++;}};
 const run=signal=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new TypeError('Failed to fetch')),{once:true}));
 const timed=withRequestDeadline(run,{timers});fire();await assert.rejects(timed,{code:'REQUEST_TIMEOUT',status:0});assert.equal(cleared,1);
 const controller=new AbortController(),cancelled=withRequestDeadline(run,{timers,signal:controller.signal});controller.abort();await assert.rejects(cancelled,{code:'REQUEST_CANCELLED',status:0});assert.equal(cleared,2);
 assert.equal(transportError(new TypeError('Failed to fetch')).code,'NETWORK');
 assert.equal(transportError(new DOMException('timeout','TimeoutError')).code,'REQUEST_TIMEOUT');
});

test('successful requests and server auth errors clear the deadline without reclassification',async()=>{
 let clears=0;const timers={setTimeout(){return 1;},clearTimeout(){clears++;}},auth=Object.assign(new Error('Sign in'),{status:401,code:'AUTH_REQUIRED'});
 assert.equal(await withRequestDeadline(async()=>42,{timers}),42);
 await assert.rejects(withRequestDeadline(async()=>{throw auth;},{timers}),error=>error===auth);assert.equal(clears,2);
});
