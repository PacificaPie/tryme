import test from 'node:test';
import assert from 'node:assert/strict';
import {workLink,coverCrop,createTabShare,pastedImage,SHARE_OPTIONS,PASTE_MAX_BYTES} from '../public/tab-capture.js';

test('only an http or https address is opened',()=>{
  assert.equal(workLink(' https://stars.example.test/play '),'https://stars.example.test/play');
  assert.equal(workLink('http://stars.example.test'),'http://stars.example.test/');
  for(const value of ['javascript:alert(1)','data:text/html,x','stars.example.test','',null,undefined,'file:///etc/hosts'])assert.equal(workLink(value),null,String(value));
});

test('the shot is the middle of the screen at 16:10, the part the window shows',()=>{
  assert.deepEqual(coverCrop(1600,800),{x:160,y:0,width:1280,height:800});
  assert.deepEqual(coverCrop(1000,1000),{x:0,y:187.5,width:1000,height:625});
  assert.deepEqual(coverCrop(1200,750),{x:0,y:0,width:1200,height:750});
  assert.equal(coverCrop(0,750),null);assert.equal(coverCrop(1200,undefined),null);
});

function fakeTrack(){
  const track={stopped:false,listeners:{},stop(){track.stopped=true;},addEventListener(type,fn){track.listeners[type]=fn;}};
  return track;
}
const fakeStream=(track=fakeTrack())=>({track,getTracks:()=>[track],getVideoTracks:()=>[track]});
function fakeMedia(...answers){
  const asked=[];
  return {asked,getDisplayMedia(options){asked.push(options);const next=answers.shift();return typeof next==='function'?next():next instanceof Error?Promise.reject(next):Promise.resolve(next);}};
}
const named=name=>Object.assign(new Error(name),{name});

test('a browser without tab sharing says so and never asks',async()=>{
  const seen=[];const share=createTabShare({media:{},onChange:state=>seen.push(state.status)});
  assert.equal(share.state.status,'unsupported');await share.share();assert.deepEqual(seen,[]);
  assert.equal(createTabShare({media:undefined}).state.status,'unsupported');
});

test('sharing asks for a browser tab only, without sound, and never for this tab or a whole screen',async()=>{
  const stream=fakeStream(),media=fakeMedia(stream),seen=[];
  const share=createTabShare({media,onChange:state=>seen.push(state.status)});
  assert.equal(share.state.status,'idle');
  await share.share();
  assert.deepEqual(media.asked[0],SHARE_OPTIONS);
  assert.equal(SHARE_OPTIONS.video.displaySurface,'browser');assert.equal(SHARE_OPTIONS.audio,false);
  assert.equal(SHARE_OPTIONS.selfBrowserSurface,'exclude');assert.equal(SHARE_OPTIONS.monitorTypeSurfaces,'exclude');
  assert.deepEqual(seen,['asking','sharing']);assert.equal(share.state.stream,stream);
  // The creator stops sharing from the browser's own bar.
  stream.track.listeners.ended();
  assert.equal(share.state.status,'ended');assert.equal(share.state.stream,null);
});

test('a refused or failed share is told apart, and nothing is left running',async()=>{
  const refused=createTabShare({media:fakeMedia(named('NotAllowedError'))});await refused.share();assert.equal(refused.state.status,'denied');
  const closed=createTabShare({media:fakeMedia(named('AbortError'))});await closed.share();assert.equal(closed.state.status,'denied');
  const broken=createTabShare({media:fakeMedia(named('NotReadableError'))});await broken.share();assert.equal(broken.state.status,'failed');
  // A stream without a picture is stopped and counts as a failure.
  const track=fakeTrack(),silent={getTracks:()=>[track],getVideoTracks:()=>[]};
  const empty=createTabShare({media:fakeMedia(silent)});await empty.share();
  assert.equal(empty.state.status,'failed');assert.equal(track.stopped,true);assert.equal(empty.state.stream,null);
});

test('choosing another tab replaces the first; cancelling the choice keeps it',async()=>{
  const first=fakeStream(),second=fakeStream();
  const share=createTabShare({media:fakeMedia(first,named('NotAllowedError'),second)});
  await share.share();assert.equal(share.state.stream,first);
  await share.share();assert.equal(share.state.status,'sharing');assert.equal(share.state.stream,first);assert.equal(first.track.stopped,false);
  await share.share();assert.equal(share.state.stream,second);assert.equal(first.track.stopped,true);assert.equal(second.track.stopped,false);
  // The first tab ending later changes nothing.
  first.track.listeners.ended();assert.equal(share.state.status,'sharing');assert.equal(share.state.stream,second);
});

test('closing the window stops the share, and a share granted after closing is stopped at once',async()=>{
  const live=fakeStream(),share=createTabShare({media:fakeMedia(live)});
  await share.share();share.dispose();assert.equal(live.track.stopped,true);assert.equal(share.state.stream,null);
  let grant;const late=fakeStream(),seen=[];
  const pending=createTabShare({media:fakeMedia(()=>new Promise(resolve=>{grant=resolve;})),onChange:state=>seen.push(state.status)});
  const asking=pending.share();pending.dispose();grant(late);await asking;
  assert.equal(late.track.stopped,true);assert.deepEqual(seen,['asking']);assert.equal(pending.state.stream,null);
});

test('a second press while the browser is asking does not ask twice',async()=>{
  let grant;const media=fakeMedia(()=>new Promise(resolve=>{grant=resolve;}));
  const share=createTabShare({media});
  const one=share.share();await share.share();assert.equal(media.asked.length,1);
  grant(fakeStream());await one;assert.equal(share.state.status,'sharing');
});

test('a pasted or dropped picture is taken only when it is a raster image of bounded size',()=>{
  const png=new File([new Uint8Array(8)],'shot.png',{type:'image/png'});
  assert.equal(pastedImage({files:[png]}),png);
  assert.equal(pastedImage({files:[],items:[{kind:'string',getAsFile:()=>null},{kind:'file',getAsFile:()=>png}]}),png);
  const text=new File(['x'],'a.txt',{type:'text/plain'}),svg=new File(['<svg/>'],'a.svg',{type:'image/svg+xml'}),blank=new File([],'a.png',{type:'image/png'});
  assert.equal(pastedImage({files:[text,svg,blank]}),null);
  const huge={type:'image/jpeg',size:PASTE_MAX_BYTES+1,name:'huge.jpg'};assert.equal(pastedImage({files:[huge]}),null);
  assert.equal(pastedImage(null),null);assert.equal(pastedImage({}),null);
});
