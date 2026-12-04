import test from 'node:test';
import assert from 'node:assert/strict';
import {mountCardStats} from '../public/card-stats-refresh.js';
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function fixture(t){
  let clock=0,id=0,current=true;const tasks=new Map(),calls=[],updates=[];
  const button=new EventTarget(),summary={},status={},events=new EventTarget(),visibility=Object.assign(new EventTarget(),{hidden:false});
  const root={isConnected:true,querySelector:selector=>selector.includes('summary')?summary:selector.includes('status')?status:button};
  const timers={setTimeout(callback,delay){const key=++id;tasks.set(key,{callback,at:clock+delay});return key;},clearTimeout(key){tasks.delete(key);}};
  const read=signal=>new Promise((resolve,reject)=>{calls.push({resolve,reject,signal});signal.addEventListener('abort',()=>reject(new Error('Abort')));});
  const panel=mountCardStats(root,{read,initialStats:{works:2,plays:0,favorites:0},onStats:value=>updates.push(value),isCurrent:()=>current,events,visibility,timers,now:()=>clock});
  t.after(()=>panel.dispose());
  return {button,summary,status,calls,updates,panel,tasks,events,visibility,leave(){current=false;},async tick(ms){clock+=ms;for(const [key,task]of [...tasks])if(task.at<=clock){tasks.delete(key);task.callback();}await settle();}};
}
test('counts refresh after a minute and manual reads coalesce; unchanged totals do not rebuild the card',async t=>{
  const f=fixture(t);assert.match(f.summary.textContent,/2.*0.*0/);
  await f.tick(59999);assert.equal(f.calls.length,0);await f.tick(1);assert.equal(f.calls.length,1);
  f.button.dispatchEvent(new Event('click'));assert.equal(f.calls.length,1);
  f.calls[0].resolve({works:2,plays:1,favorites:1});await settle();assert.deepEqual(f.updates,[{works:2,plays:1,favorites:1}]);assert.equal(f.button.disabled,false);
  f.button.dispatchEvent(new Event('click'));f.calls[1].resolve({works:2,plays:1,favorites:1});await settle();assert.equal(f.updates.length,1);
  await f.tick(60000);assert.equal(f.calls.length,3);
});
test('hidden pages stop polling and refresh on return only when counts are due',async t=>{
  const f=fixture(t);f.visibility.hidden=true;f.visibility.dispatchEvent(new Event('visibilitychange'));
  await f.tick(180000);assert.equal(f.calls.length,0);
  f.visibility.hidden=false;f.visibility.dispatchEvent(new Event('visibilitychange'));f.events.dispatchEvent(new Event('focus'));
  assert.equal(f.calls.length,1);f.calls[0].resolve({works:2,plays:2,favorites:1});await settle();
  f.events.dispatchEvent(new Event('focus'));assert.equal(f.calls.length,1);
});
test('failed or timed-out refreshes retain last counts and can retry; unavailable totals do not masquerade as zero',async t=>{
  const f=fixture(t);f.button.dispatchEvent(new Event('click'));await f.tick(15000);
  assert(f.calls[0].signal.aborted);assert.match(f.status.textContent,/失败/);assert.equal(f.button.disabled,false);assert.deepEqual(f.updates,[]);
  f.button.dispatchEvent(new Event('click'));f.calls[1].resolve(null);await settle();assert.match(f.summary.textContent,/暂不可用/);assert.deepEqual(f.updates,[null]);
  f.button.dispatchEvent(new Event('click'));f.calls[2].reject(new Error('Offline'));await settle();assert.match(f.status.textContent,/失败/);
});
test('disposing a route aborts pending reads, cancels timers and removes event handlers',async t=>{
  const f=fixture(t);f.button.dispatchEvent(new Event('click'));f.panel.dispose();assert(f.calls[0].signal.aborted);assert.equal(f.tasks.size,0);
  f.calls[0].resolve({works:999,plays:999,favorites:999});await settle();await f.tick(120000);f.button.dispatchEvent(new Event('click'));f.events.dispatchEvent(new Event('focus'));
  assert.equal(f.calls.length,1);assert.deepEqual(f.updates,[]);assert.equal(f.tasks.size,0);
});
test('account/route changes prevent a late response from replacing the current card',async t=>{
  const f=fixture(t);f.button.dispatchEvent(new Event('click'));f.leave();f.calls[0].resolve({works:999,plays:999,favorites:999});await settle();assert.deepEqual(f.updates,[]);assert.equal(f.tasks.size,0);
});
