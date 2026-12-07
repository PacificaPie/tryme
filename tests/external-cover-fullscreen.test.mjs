import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {captureExternalCover,heroReadiness,EXTERNAL_SETTLE} from '../lib/funtrack/external-cover-capture.mjs';

// A full-screen game or app (a canvas in one fixed layer over the whole page, no headline) never looks "ready" to the
// hero check: the layer covers the middle for good. Once everything else is ready and the page's network has been
// quiet, its first screen is what there is to see, so that is shot. An ordinary site that is not ready still fails.

const FULL={ready:false,fullScreen:true},WAIT=5000;
// A clock that only moves when the capture sleeps. The overall deadline (35 s) never fires on its own.
function clock(){
  let at=0;
  return {now:()=>at,timers:{setTimeout(fn,ms){if(ms>=30000)return 0;at+=ms;queueMicrotask(fn);return 0;},clearTimeout(){}}};
}
const dns=()=>Response.json({Status:0,Answer:[{type:1,data:'93.184.216.34'}]});
// hang: resource paths that never answer (a stream that keeps the network busy).
function fetcher({hang=[]}={}){
  return async url=>{
    if(String(url).startsWith('https://cloudflare-dns.com/'))return dns();
    if(hang.some(path=>String(url).endsWith(path)))return new Promise(()=>{});
    return new Response('ok',{headers:{'content-type':'text/plain'}});
  };
}
const request=path=>({url:()=>'https://game.vercel.app'+path,redirectChain:()=>[],method:()=>'GET',resourceType:()=>'script',headers:()=>({}),
  isNavigationRequest:()=>false,frame:()=>null,respond:async()=>{},abort:async()=>{},continue:async()=>{}});
// states(at): what the page reports at that moment. requests(at): requests the page starts then.
function browser(c,{states,requests=()=>[]}){
  let onRequest=null;const shots=[];
  const page={setViewport:async()=>{},setBypassServiceWorker:async()=>{},evaluateOnNewDocument:async()=>{},setRequestInterception:async()=>{},
    on(event,fn){if(event==='request')onRequest=fn;},mainFrame:()=>null,goto:async()=>{},
    async evaluate(){for(const path of requests(c.now()))onRequest(request(path));await new Promise(resolve=>setImmediate(resolve));return states(c.now());},
    async screenshot(){shots.push(c.now());return new Uint8Array([255,216,255,224]);}};
  return {shots,launch:async()=>({newPage:async()=>page,close:async()=>{}})};
}
const capture=(c,b,options)=>captureExternalCover({fetch(){}},'https://game.vercel.app/',{waitMs:WAIT,launch:b.launch,timers:c.timers,now:c.now,...options});

test('a full-screen page whose network is already quiet is shot once the minimum wait is over',async()=>{
  const c=clock(),b=browser(c,{states:()=>FULL});
  const result=await capture(c,b,{fetcher:fetcher()});
  assert.equal(b.shots.length,1);
  assert(b.shots[0]>=WAIT&&b.shots[0]<WAIT+800,'shot at '+b.shots[0]);
  assert.equal(result.ready.by,'network-quiet');
});

test('a full-screen page is shot only after its network has been quiet for two seconds',async()=>{
  // The page checks every 400 ms; it starts a request at each check up to 7.6 s, and none after.
  let lastRequest=0;
  const c=clock(),b=browser(c,{states:()=>FULL,requests:at=>at<8000?(lastRequest=at,['/asset-'+at+'.bin']):[]});
  await capture(c,b,{fetcher:fetcher()});
  assert.equal(lastRequest,7600);
  assert.equal(b.shots.length,1);
  assert(b.shots[0]>=lastRequest+EXTERNAL_SETTLE.quietMs&&b.shots[0]<lastRequest+EXTERNAL_SETTLE.quietMs+800,'shot at '+b.shots[0]);
});

test('a full-screen page whose network never goes quiet is shot as it is when the wait runs out',async()=>{
  const c=clock(),b=browser(c,{states:()=>FULL,requests:at=>at===400?['/stream']:[]});
  const result=await capture(c,b,{fetcher:fetcher({hang:['/stream']})});
  assert.equal(b.shots.length,1);
  assert(b.shots[0]>=EXTERNAL_SETTLE.maxMs,'shot at '+b.shots[0]);
  assert.equal(result.ready.by,'deadline');
});

test('an ordinary page that never gets ready still fails, and a ready page is shot as before',async()=>{
  let c=clock(),b=browser(c,{states:()=>({ready:false})});
  await assert.rejects(capture(c,b,{fetcher:fetcher()}),{code:'CAPTURE_NOT_READY'});
  assert.equal(b.shots.length,0);
  // Not ready at the end for another reason (a picture still loading): no shot, even if it looked full-screen before.
  c=clock();b=browser(c,{states:at=>at<EXTERNAL_SETTLE.maxMs-400?FULL:{ready:false},requests:at=>at===400?['/stream']:[]});
  await assert.rejects(capture(c,b,{fetcher:fetcher({hang:['/stream']})}),{code:'CAPTURE_NOT_READY'});
  assert.equal(b.shots.length,0);
  c=clock();b=browser(c,{states:()=>({ready:true,signature:'[[0,0,1200,700]]'})});
  const result=await capture(c,b,{fetcher:fetcher()});
  assert.equal(b.shots.length,1);assert.equal(result.ready.by,undefined);
});

// The page as heroReadiness sees it: no headline, so the body is the hero, and one fixed layer fills the screen.
function fullScreenPage({overlay=false,loadingImage=false}={}){
  const screen={x:0,y:0,top:0,left:0,right:1200,bottom:750,width:1200,height:750};
  const layer={id:'fscr',tagName:'DIV',parentElement:null,getBoundingClientRect:()=>screen,contains:()=>false};
  const body={tagName:'BODY',innerText:'GATECRASH 按任意键开始',getBoundingClientRect:()=>screen};
  layer.parentElement=body;
  const image={complete:!loadingImage,naturalWidth:loadingImage?0:600,getBoundingClientRect:()=>({...screen,width:400,height:400})};
  const document={readyState:'complete',fonts:{status:'loaded'},documentElement:{dataset:{}},body,images:[image],title:'乱入 GATECRASH',
    querySelectorAll:s=>s.startsWith('.intro')?(overlay?[layer]:[]):[],querySelector:s=>s.includes('canvas')?{}:null,elementFromPoint:()=>layer};
  return vm.runInNewContext('('+heroReadiness.toString()+')()',{document,innerWidth:1200,innerHeight:750,
    getComputedStyle:el=>({visibility:'visible',display:'block',opacity:'1',position:el===layer?'fixed':'static'})});
}

test('the hero check says when a full-screen layer is the only thing it is waiting for',()=>{
  assert.deepEqual({...fullScreenPage()},FULL);
  assert.equal(fullScreenPage({overlay:true}).fullScreen,undefined,'A named loading overlay is still waited for');
  assert.equal(fullScreenPage({loadingImage:true}).fullScreen,undefined,'A picture still loading is still waited for');
});
