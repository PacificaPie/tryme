import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {CAPTURE_SIZE,isBlankPixels,CAPTURE_AGENT_SOURCE} from '../public/cover-capture-agent.js';

const W=32,H=20;
function sample(fill){const d=new Uint8ClampedArray(W*H*4);for(let i=0;i<W*H;i++){const [r,g,b]=fill(i%W,Math.floor(i/W));d.set([r,g,b,255],i*4);}return d;}

test('the capture is 1200 by 750',()=>{
  assert.deepEqual(CAPTURE_SIZE,{width:1200,height:750});
});
test('a uniform picture is blank',()=>{
  assert.equal(isBlankPixels(sample(()=>[0,0,0])),true);
  assert.equal(isBlankPixels(sample(()=>[255,255,255])),true);
});
test('noise is not blank',()=>{
  let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)%256;
  assert.equal(isBlankPixels(sample(()=>[rnd(),rnd(),rnd()])),false);
});
test('a small white block on black is not blank',()=>{
  assert.equal(isBlankPixels(sample((x,y)=>x>=10&&x<14&&y>=8&&y<12?[255,255,255]:[0,0,0])),false);
});
test('the agent source is a self-contained script without network calls',()=>{
  assert.doesNotThrow(()=>new Function(CAPTURE_AGENT_SOURCE));
  assert.doesNotMatch(CAPTURE_AGENT_SOURCE,/fetch\(|XMLHttpRequest|import\(/);
});
test('the agent source can sit inside an inline script',()=>{
  assert.doesNotMatch(CAPTURE_AGENT_SOURCE,/<\/script|<!--/i);
});
test('names the work declares later cannot cut the agent off from the page',()=>{
  const posted=[],frames=[],listeners=[],page={postMessage:(m,o)=>posted.push([m,o])};
  const ctx=vm.createContext({parent:page,document:{},setTimeout,clearTimeout,
    requestAnimationFrame:cb=>frames.push(cb),addEventListener:(t,f)=>t==='message'&&listeners.push(f)});
  ctx.window=ctx;
  vm.runInContext(CAPTURE_AGENT_SOURCE,ctx);
  vm.runInContext('let parent=null;setTimeout=null;getComputedStyle=null;Image=null;XMLSerializer=null;Object.assign=null;',ctx);
  listeners.forEach(f=>f({source:page,data:{type:'tryme-capture',id:'a'}}));
  frames.splice(0).forEach(cb=>cb(0));
  assert.deepEqual(JSON.parse(JSON.stringify(posted)),[[{type:'tryme-capture-result',id:'a',ok:false,reason:'error'},'*']]);
});
