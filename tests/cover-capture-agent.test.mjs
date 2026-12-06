import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {CAPTURE_SIZE,BLANK_SAMPLE,isBlankPixels,CAPTURE_AGENT_SOURCE} from '../public/cover-capture-agent.js';

const W=128,H=80;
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
test('a shot is judged on 128 by 80 samples',()=>{
  assert.deepEqual(BLANK_SAMPLE,{width:128,height:80});
  assert.match(CAPTURE_AGENT_SOURCE,/blank\.width/);
});
test('a small white block on black is not blank',()=>{
  // 16 by 16 of 128 by 80 samples: 2.5% differ.
  assert.equal(isBlankPixels(sample((x,y)=>x>=40&&x<56&&y>=32&&y<48?[255,255,255]:[0,0,0])),false);
});
// Measured in the browser: a plain text page differs from its background in about 0.7 to 1% of samples,
// a dark frame with only a score in 0.1 to 0.35%. Blank means at least 99.5% within 6 levels of the first sample.
const sparse=fraction=>{const every=Math.round(1/fraction);return sample((x,y)=>(y*W+x)%every===every-1?[20,20,20]:[250,250,250]);};
test('a sparse text page is not blank',()=>{
  assert.equal(isBlankPixels(sparse(0.01)),false);
  assert.equal(isBlankPixels(sparse(0.007)),false);
});
test('a frame with almost nothing on it is blank',()=>{
  assert.equal(isBlankPixels(sparse(0.003)),true);
  assert.equal(isBlankPixels(sparse(0.001)),true);
});
test('small noise within 6 levels still counts as one colour',()=>{
  assert.equal(isBlankPixels(sample((x,y)=>{const v=x||y?100+((x*7+y*3)%13)-6:100;return [v,v,v];})),true);
  assert.equal(isBlankPixels(sample((x,y)=>(x+y)%2?[107,100,100]:[100,100,100])),false);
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
