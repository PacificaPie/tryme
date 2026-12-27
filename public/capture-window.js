import {t,registerMessages} from './i18n.js';
import {gameDocument,gameCspMeta} from './game-document.js';
import {agentSource,CAPTURE_SIZE} from './cover-capture-agent.js';
import {COVER_MAX_BYTES} from './cover-limits.js';
import {createTabShare,workLink,coverCrop,pastedImage} from './tab-capture.js';

export const CAPTURE_MESSAGES={
  '从作品里截一张':'Capture from your work','先玩一下':'Try it first','关闭':'Close','截取当前画面':'Capture this frame','第 {n} 张':'Shot {n}',
  '取消':'Cancel','用这张':'Use this one','重新截图':'Retake screenshot','正在截第一屏…':'Capturing the first screen…',
  '这一刻没截到，换个画面再试':'That moment did not come through. Try another view.',
  '现在截不了，稍后再试，或者上传一张图片':'Capture is not available right now. Try again later, or upload an image.',
  '当前浏览器无法共享标签页，请粘贴作品截图。':'Tab sharing is unavailable. Paste a screenshot of your work.',
  '打开作品':'Open work','共享标签页':'Share the tab','换一个标签页':'Share another tab','让服务器截第一屏':'Capture the first screen for me',
  '先打开作品，再把那个标签页共享到这里。在作品里玩到想要的画面，回到这里按快门。':'Open your work, then share its tab here. Play to the moment you want, come back and press the shutter.',
  '也可以自己截图，按 ⌘V 粘贴或拖到这里。':'Or take a screenshot yourself and paste it with ⌘V, or drop it here.',
  '也可以自己截图，按 Ctrl+V 粘贴或拖到这里。':'Or take a screenshot yourself and paste it with Ctrl+V, or drop it here.',
  '在浏览器弹出的窗口里，选择作品所在的标签页。':'In the window your browser opens, choose the tab your work is in.',
  '正在共享。去作品里玩到想要的画面，回到这里按快门。':'Sharing. Play your work to the moment you want, then come back and press the shutter.',
  '没有共享画面。可以再试一次，或者自己截图后粘贴到这里。':'Nothing was shared. Try again, or paste a screenshot you took yourself.',
  '共享没有成功。可以再试一次，或者自己截图后粘贴到这里。':'Sharing did not work. Try again, or paste a screenshot you took yourself.',
  '已停止共享。可以再共享一次，或者用已经截好的画面。':'Sharing stopped. Share again, or use a shot you already took.',
  '这个浏览器不能共享标签页。可以自己截图后粘贴到这里，或者让服务器截第一屏。':'This browser cannot share a tab. Paste a screenshot you took yourself, or let us capture the first screen.',
  '这张图片用不了，换一张试试。':'This picture cannot be used. Try another one.',
  '最多留 4 张。':'You can keep up to 4 shots.',
};
registerMessages(CAPTURE_MESSAGES);
const BLANK='这一刻没截到，换个画面再试',UNAVAILABLE='现在截不了，稍后再试，或者上传一张图片',RUNNING='正在截第一屏…';
const BAD_PICTURE='这张图片用不了，换一张试试。',FULL='最多留 4 张。';
// What the window says while a tab is (or is not) shared with it.
const SHARE_STATUS={asking:'在浏览器弹出的窗口里，选择作品所在的标签页。',sharing:'正在共享。去作品里玩到想要的画面，回到这里按快门。',
  denied:'没有共享画面。可以再试一次，或者自己截图后粘贴到这里。',failed:'共享没有成功。可以再试一次，或者自己截图后粘贴到这里。',
  ended:'已停止共享。可以再共享一次，或者用已经截好的画面。',unsupported:'这个浏览器不能共享标签页。可以自己截图后粘贴到这里，或者让服务器截第一屏。'};
const MAX_SHOTS=4,SHOT_WAIT_MS=8000,QUALITIES=[0.86,0.78,0.7,0.6,0.5];
// Generous for a 1200×750 PNG (about 3.6 MB of pixels before compression), small enough to decode safely.
export const SHOT_MAX_CHARS=24*1024*1024;
const PNG_PREFIX='data:image/png;base64,';

// The work runs in a frame with its own CSP meta (a meta tag is all a blob document can carry),
// then the platform's script, then the capture agent, then the work itself.
export function captureDocument(html,parentOrigin,size=CAPTURE_SIZE){
  const head='<!doctype html><meta charset="utf-8">',doc=gameDocument('<script>'+agentSource(size)+'</script>\n'+html,parentOrigin);
  if(!doc.startsWith(head))throw new Error('Unexpected game document');
  return head+gameCspMeta()+doc.slice(head.length);
}
// The work shares the agent's frame, so it can post a result too: only the frame, the shot asked for, and a picture count.
export function acceptResult(event,frameWindow,id){
  const d=event?.data;
  if(!frameWindow||event.source!==frameWindow||!d||typeof d!=='object'||d.type!=='tryme-capture-result'||d.id!==id||d.ok!==true)return null;
  return typeof d.dataURL==='string'&&d.dataURL.startsWith('data:image/')?d.dataURL:null;
}
// Before anything decodes it: a base64 PNG, bounded in length, whose header says exactly 1200×750.
export function shotDataURL(url,size=CAPTURE_SIZE){
  if(typeof url!=='string'||!url.startsWith(PNG_PREFIX)||url.length>SHOT_MAX_CHARS)return null;
  let head;try{head=atob(url.slice(PNG_PREFIX.length,PNG_PREFIX.length+32));}catch{return null;}
  if(head.length<24||head.slice(1,4)!=='PNG'||head.slice(12,16)!=='IHDR')return null;
  const word=at=>((head.charCodeAt(at)<<24)|(head.charCodeAt(at+1)<<16)|(head.charCodeAt(at+2)<<8)|head.charCodeAt(at+3))>>>0;
  return word(16)===size.width&&word(20)===size.height?url:null;
}
const coverFile=blob=>new File([blob],'work-capture.jpg',{type:'image/jpeg'});
export async function toCoverFile(encode,{target=1048576,max=COVER_MAX_BYTES}={}){
  let best=null;
  for(const quality of QUALITIES){
    const blob=await encode(quality);
    if(blob.size<=target)return coverFile(blob);
    if(blob.size<=max&&(!best||blob.size<best.size))best=blob;
  }
  if(best)return coverFile(best);
  throw new Error('COVER_TOO_LARGE');
}

// The server shoots the first screen of the prepared draft. Every wait is bounded; dispose stops them all.
export function createServerCapture({api,draft,fetchImage,timers=globalThis,uuid=()=>crypto.randomUUID(),onChange=()=>{}}){
  let state={status:'preparing',file:null,retryable:false},generation=0,timer=null,deadline=null,abort=null,disposed=false;
  const set=next=>{state={...state,...next};if(!disposed)onChange(state);};
  const live=token=>!disposed&&token===generation;
  const later=(token,fn,ms)=>{timers.clearTimeout(timer);timer=timers.setTimeout(()=>{timer=null;if(live(token))fn();},ms);};
  function stop(){generation++;timers.clearTimeout(timer);timer=null;timers.clearTimeout(deadline);deadline=null;abort?.abort();abort=null;}
  function waitForDraft(token,polls){
    const d=draft();
    if(d?.status==='ready'&&d.id){void shoot(token,String(d.id),uuid(),0,0);return;}
    if(polls>=60){set({status:'failed',retryable:true});return;}
    later(token,()=>waitForDraft(token,polls+1),1000);
  }
  async function shoot(token,draftId,id,busy,polls){
    set({status:'running'});
    const controller=new AbortController();abort=controller;
    timers.clearTimeout(deadline);deadline=timers.setTimeout(()=>controller.abort(),45000);
    try{
      const result=await api('/api/publish-drafts/'+encodeURIComponent(draftId)+'/capture',{method:'POST',body:{kind:'cover',id,waitMs:5000},signal:controller.signal});
      if(!live(token))return;
      if(!result||result.id!==id||result.kind!=='cover'||!['running','ready','failed'].includes(result.status))throw new Error('Invalid capture');
      if(result.status==='running'){if(polls<25)later(token,()=>shoot(token,draftId,id,busy,polls+1),2000);else set({status:'failed',retryable:true});return;}
      if(result.status==='failed'){set({status:'failed',retryable:true});return;}
      const url='/api/publish-drafts/'+encodeURIComponent(draftId)+'/media/'+encodeURIComponent(id);
      if(result.url!==url)throw new Error('Invalid capture');
      const blob=await fetchImage(url);
      if(!live(token))return;
      if(!(blob instanceof Blob)||blob.type!=='image/jpeg'||!blob.size||blob.size>COVER_MAX_BYTES)throw new Error('Invalid cover');
      set({status:'ready',file:coverFile(blob),retryable:true});
    }catch(error){
      if(!live(token))return;
      if(error?.code==='CAPTURE_BUSY'){if(busy<12)later(token,()=>shoot(token,draftId,id,busy+1,polls),2000);else set({status:'busy',retryable:true});return;}
      if(error?.code==='CAPTURE_LIMIT'||error?.code==='LARGE_UPLOAD_MANUAL_MEDIA')set({status:'limit',retryable:false});
      else set({status:'failed',retryable:true});
    }finally{if(abort===controller){timers.clearTimeout(deadline);deadline=null;abort=null;}}
  }
  function start(){if(disposed)return;stop();set({status:'preparing',file:null,retryable:false});waitForDraft(generation,0);}
  return {start,retake:start,dispose(){if(disposed)return;stop();disposed=true;},get state(){return state;}};
}

// The work must see its real size from its first script, and only the work's own load may count.
// Inserting a frame without a src loads about:blank at once, so the listener is attached after the insert, before the src.
export function loadFrame(view,frame,src,{fit,onLoad}){
  view.append(frame);fit();void frame.offsetWidth;
  frame.addEventListener('load',onLoad,{once:true});
  frame.src=src;
}

function el(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;}
function button(className,text){const node=el('button',className,text);node.type='button';return node;}
function closeIcon(){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  for(const [k,v] of Object.entries({width:'14',height:'14',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'2','aria-hidden':'true'}))svg.setAttribute(k,v);
  path.setAttribute('d','M6 6l12 12M18 6 6 18');svg.append(path);return svg;
}
// Draws the agent's PNG into a page canvas and re-encodes it as a JPEG cover. The string only ever becomes an image source.
async function shotToFile(dataURL,size){
  const image=new Image();image.decoding='async';image.src=dataURL;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,0,canvas.width,canvas.height);
  return toCoverFile(quality=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?.type==='image/jpeg'?resolve(blob):reject(new Error('ENCODE_FAILED')),'image/jpeg',quality)));
}

// Any picture (the shared tab's video, a pasted screenshot) as a cover: its middle at 16:10, re-encoded as a JPEG.
async function pictureToFile(source,width,height,size){
  const crop=coverCrop(width,height,size);if(!crop)throw new Error('NO_PICTURE');
  const canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(source,crop.x,crop.y,crop.width,crop.height,0,0,canvas.width,canvas.height);
  return toCoverFile(quality=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?.type==='image/jpeg'?resolve(blob):reject(new Error('ENCODE_FAILED')),'image/jpeg',quality)));
}

// mode 'frame': the creator's own work runs here and they choose the moment. mode 'server': the server shoots the first screen.
// mode 'site': a work at an address. The creator opens it in a tab and shares that tab here, or pastes a screenshot of
// their own; the server's first screen is there when they ask for it.
// `title` names the window and its frame: 「先玩一下」 opens this same window to play the work before publishing.
export function openCaptureWindow({phone=false,mode,file,link='',server,onUse,returnFocus,title='从作品里截一张'}){
  const size=phone?{width:390,height:520}:CAPTURE_SIZE;
  const urls=new Set(),track=url=>{urls.add(url);return url;};
  let closed=false,docURL='',frame=null,inFlight=null,shots=[],picked=-1,capture=null,resize=null;
  const site=mode==='site',address=site?workLink(link):null;
  let share=null,video=null,grabbing=false,serverShot=null,note='';
  const titleId='capture-window-title-'+Math.random().toString(36).slice(2);
  const dialog=el('dialog','capture-window');dialog.setAttribute('aria-labelledby',titleId);dialog.dataset.mode=mode;
  const panel=el('div','capture-window-panel'),head=el('header','capture-window-head'),heading=el('h2','',t(title));heading.id=titleId;
  const close=button('capture-window-close');close.setAttribute('aria-label',t('关闭'));close.append(closeIcon());head.append(heading,close);
  const wrap=el('div','capture-stage-wrap'),stage=el('div',phone?'capture-stage phone-shot':'capture-stage'),view=el('div','capture-view'),corners=el('span','capture-corners'),flash=el('div','capture-flash');
  for(let i=0;i<4;i++)corners.append(el('i'));stage.append(view,corners,flash);wrap.append(stage);
  const status=el('p','capture-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const foot=el('footer','capture-window-foot'),strip=el('div','capture-strip'),shutter=button('capture-shutter'),actions=el('div','capture-actions');
  shutter.setAttribute('aria-label',t('截取当前画面'));shutter.append(el('i'));
  const retake=button('button quiet small',t('重新截图')),cancel=button('button quiet small',t('取消')),use=button('button primary small',t('用这张'));
  retake.dataset.capture='retake';cancel.dataset.capture='cancel';use.dataset.capture='use';
  use.disabled=true;
  if(mode==='server')actions.append(retake);actions.append(cancel,use);
  foot.append(strip,shutter,actions);panel.append(head,wrap,status,foot);dialog.append(panel);
  const say=key=>{status.textContent=key?t(key):'';};
  const tools=el('div','capture-site-tools'),openWork=button('button quiet small',t('打开作品')),shareTab=button('button small',t('共享标签页')),firstScreen=button('button quiet small',t('让服务器截第一屏'));
  const guide=el('div','capture-guide');
  if(site){
    const mac=/Mac|iPhone|iPad/.test(globalThis.navigator?.platform||'');
    guide.append(el('p','',t('先打开作品，再把那个标签页共享到这里。在作品里玩到想要的画面，回到这里按快门。')),el('p','capture-guide-hint',t(mac?'也可以自己截图，按 ⌘V 粘贴或拖到这里。':'也可以自己截图，按 Ctrl+V 粘贴或拖到这里。')));
    if(address)tools.append(openWork);tools.append(shareTab);if(server)tools.append(firstScreen);panel.insertBefore(tools,status);
  }

  function renderFrame(){
    if(strip.children.length!==shots.length)strip.replaceChildren(...shots.map((shot,i)=>{
      const b=button('capture-thumb');b.setAttribute('aria-label',t('第 {n} 张',{n:i+1}));
      const img=el('img');img.alt='';img.src=shot.url;b.append(img);b.onclick=()=>{picked=i;renderFrame();};return b;
    }));
    [...strip.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===picked)));
    const live=site?Boolean(share?.state.stream&&video?.videoWidth)&&!grabbing:Boolean(frame?.dataset.ready)&&!inFlight;
    shutter.disabled=!live||shots.length>=MAX_SHOTS;
    use.disabled=picked<0;
    if(site)renderSite();
  }
  // One more shot in the strip, picked. origin: 'capture' for the creator's own, 'server' for the first screen.
  function addShot(file,origin){
    if(shots.length>=MAX_SHOTS){note=FULL;renderFrame();return;}
    shots.push({file,origin,url:track(URL.createObjectURL(file))});picked=shots.length-1;renderFrame();
  }
  // The stage shows the shared tab while it is shared, else the shot picked, else how to begin.
  function renderSite(){
    if(closed)return;
    const state=share.state,stream=state.stream;
    if(stream){
      if(!video){
        video=el('video','capture-live');video.muted=true;video.playsInline=true;video.setAttribute('playsinline','');
        video.addEventListener('loadedmetadata',renderFrame);video.addEventListener('resize',renderFrame);
      }
      if(video.srcObject!==stream){video.srcObject=stream;void video.play?.()?.catch?.(()=>{});}
      if(view.firstChild!==video)view.replaceChildren(video);
    }else{
      if(video?.srcObject)video.srcObject=null;
      const shot=shots[picked];
      if(shot){if(view.firstChild?.dataset?.url!==shot.url){const img=el('img','capture-result');img.alt='';img.src=shot.url;img.dataset.url=shot.url;view.replaceChildren(img);}}
      else if(view.firstChild!==guide)view.replaceChildren(guide);
    }
    shareTab.hidden=state.status==='unsupported';shareTab.disabled=state.status==='asking';
    shareTab.textContent=t(stream?'换一个标签页':'共享标签页');
    const first=capture?.state.status;firstScreen.disabled=first==='preparing'||first==='running'||first==='limit';
    say(note||(!server&&state.status==='unsupported'?'当前浏览器无法共享标签页，请粘贴作品截图。':SHARE_STATUS[state.status])||'');
  }
  async function grab(){
    if(closed||grabbing||!video?.videoWidth||shots.length>=MAX_SHOTS)return;
    grabbing=true;note='';renderFrame();
    flash.classList.remove('go');void flash.offsetWidth;flash.classList.add('go');
    try{const shot=await pictureToFile(video,video.videoWidth,video.videoHeight,size);if(!closed)addShot(shot,'capture');}
    catch{if(!closed)note=UNAVAILABLE;}
    finally{grabbing=false;if(!closed)renderFrame();}
  }
  async function takePicture(picture){
    let bitmap=null;
    try{bitmap=await createImageBitmap(picture);const shot=await pictureToFile(bitmap,bitmap.width,bitmap.height,size);if(!closed){note='';addShot(shot,'capture');}}
    catch{if(!closed){note=BAD_PICTURE;renderFrame();}}
    finally{bitmap?.close?.();}
  }
  // A screenshot pasted or dropped while the window is open. Text pastes are left alone.
  function receive(data,event){
    if(closed||!data)return;
    const hasFile=[...(data.files||[])].length>0||[...(data.items||[])].some(item=>item?.kind==='file');
    if(!hasFile)return;
    event.preventDefault();
    const picture=pastedImage(data);
    if(picture)void takePicture(picture);else{note=BAD_PICTURE;renderFrame();}
  }
  const onPaste=event=>receive(event.clipboardData,event);
  function onServerShot(state){
    if(closed)return;
    if(state.status==='preparing'||state.status==='running')note=RUNNING;
    else if(state.status==='ready'){note='';if(state.file&&state.file!==serverShot){serverShot=state.file;addShot(state.file,'server');return;}}
    else note=UNAVAILABLE;
    renderFrame();
  }
  function settle(key){
    if(!inFlight)return;clearTimeout(inFlight.timer);inFlight=null;say(key);renderFrame();
  }
  async function keep(dataURL){
    const id=inFlight?.id;
    try{
      const shot=await shotToFile(dataURL,size);
      if(closed||inFlight?.id!==id)return;
      shots.push({file:shot,origin:'capture',url:track(URL.createObjectURL(shot))});picked=shots.length-1;settle('');
    }catch{if(!closed&&inFlight?.id===id)settle(UNAVAILABLE);}
  }
  function onMessage(event){
    if(!frame||!inFlight||inFlight.decoding||event.source!==frame.contentWindow)return;
    const d=event.data;if(!d||typeof d!=='object'||d.type!=='tryme-capture-result'||d.id!==inFlight.id)return;
    const url=shotDataURL(acceptResult(event,frame.contentWindow,inFlight.id),size);
    // The agent has answered; the page's own decoding gets a fresh guard of its own.
    if(url){const id=inFlight.id;inFlight.decoding=true;clearTimeout(inFlight.timer);inFlight.timer=setTimeout(()=>{if(inFlight?.id===id)settle(UNAVAILABLE);},SHOT_WAIT_MS);void keep(url);}
    else settle(d.ok===false&&d.reason==='blank'?BLANK:UNAVAILABLE);
  }
  function shoot(){
    if(closed||!frame?.contentWindow||inFlight||shots.length>=MAX_SHOTS)return;
    const id=crypto.randomUUID();
    inFlight={id,decoding:false,timer:setTimeout(()=>{if(inFlight?.id===id)settle(UNAVAILABLE);},SHOT_WAIT_MS)};
    say('');renderFrame();
    flash.classList.remove('go');void flash.offsetWidth;flash.classList.add('go');
    // The frame has an opaque origin, so '*' is the only target that reaches it; the request carries nothing private.
    frame.contentWindow.postMessage({type:'tryme-capture',id},'*');
  }
  function fit(){if(frame)frame.style.transform='scale('+(stage.clientWidth/size.width)+')';}

  async function openFrame(){
    renderFrame();
    let text;try{text=await file.text();}catch{if(!closed)say(UNAVAILABLE);return;}
    if(closed)return;
    docURL=track(URL.createObjectURL(new Blob([captureDocument(text,location.origin,size)],{type:'text/html'})));
    frame=el('iframe','capture-frame');
    frame.setAttribute('sandbox','allow-scripts allow-pointer-lock');
    frame.setAttribute('referrerpolicy','no-referrer');frame.title=t(title);
    frame.width=String(size.width);frame.height=String(size.height);
    loadFrame(view,frame,docURL,{fit,onLoad:()=>{if(closed||!frame||frame.dataset.ready)return;frame.dataset.ready='1';renderFrame();}});
  }
  function renderServer(s){
    const busy=s.status==='preparing'||s.status==='running';
    say(busy?RUNNING:s.status==='ready'?'':UNAVAILABLE);
    retake.disabled=busy||!s.retryable;use.disabled=s.status!=='ready';
    const shown=view.querySelector('img');
    if(s.status==='ready'&&s.file){if(shown?.dataset.file!==s.file.name+s.file.size+s.file.lastModified){const img=el('img','capture-result');img.alt='';img.src=track(URL.createObjectURL(s.file));img.dataset.file=s.file.name+s.file.size+s.file.lastModified;view.replaceChildren(img);}}
    else view.replaceChildren();
  }

  function finish(){
    if(closed)return;closed=true;
    window.removeEventListener('message',onMessage);
    if(inFlight)clearTimeout(inFlight.timer);inFlight=null;
    capture?.dispose();resize?.disconnect?.();window.removeEventListener('resize',fit);
    share?.dispose();if(video){video.srcObject=null;video=null;}dialog.removeEventListener('paste',onPaste);
    frame?.remove();frame=null;
    for(const url of urls)URL.revokeObjectURL(url);urls.clear();shots=[];
    dialog.remove();
    if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
  }
  const dismiss=()=>{if(dialog.open)dialog.close();else finish();};
  dialog.addEventListener('close',finish);
  close.onclick=dismiss;cancel.onclick=dismiss;
  shutter.onclick=()=>{if(site)void grab();else shoot();};
  retake.onclick=()=>capture?.retake();
  use.onclick=()=>{
    const chosen=mode==='server'?(capture?.state.status==='ready'?{file:capture.state.file,origin:'server'}:null):shots[picked];
    if(!chosen?.file||closed)return;
    dismiss();onUse(chosen.file,chosen.origin||'capture');
  };
  if(site){
    openWork.onclick=()=>{if(address)window.open(address,'_blank','noopener,noreferrer');};
    shareTab.onclick=()=>void share?.share();
    firstScreen.onclick=()=>{if(!capture)capture=createServerCapture({...server,onChange:onServerShot});capture.start();};
    dialog.addEventListener('paste',onPaste);
    stage.addEventListener('dragover',event=>{if([...(event.dataTransfer?.items||[])].some(item=>item.kind==='file')){event.preventDefault();stage.classList.add('drag');}});
    stage.addEventListener('dragleave',()=>stage.classList.remove('drag'));
    stage.addEventListener('drop',event=>{stage.classList.remove('drag');receive(event.dataTransfer,event);});
  }

  document.body.append(dialog);dialog.showModal();close.focus();
  if(typeof ResizeObserver==='function'){resize=new ResizeObserver(fit);resize.observe(stage);}else window.addEventListener('resize',fit);
  if(mode==='server'){
    shutter.hidden=true;
    capture=createServerCapture({...server,onChange:renderServer});renderServer(capture.state);capture.start();
  }else if(site){
    share=createTabShare({onChange:()=>{note='';renderFrame();}});renderFrame();
  }else{
    window.addEventListener('message',onMessage);void openFrame();
  }
  return {dialog,close:dismiss,get closed(){return closed;}};
}
