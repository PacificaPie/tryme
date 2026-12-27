// A screenshot of the work for the AI cover, taken out of sight: it is reference material for the image model,
// never shown and never saved. Single files run in an invisible sandboxed frame with the capture window's agent;
// links and repository builds use the server's first-screen capture. Anything that goes wrong gives null.
import {captureDocument,acceptResult,shotDataURL,createServerCapture} from './capture-window.js';
import {CAPTURE_SIZE} from './cover-capture-agent.js';

// In the viewport (only transparent and behind the page), so the browser keeps running the work's animation frames.
const HIDDEN_STYLE=`position:fixed;left:0;top:0;width:${CAPTURE_SIZE.width}px;height:${CAPTURE_SIZE.height}px;opacity:0;pointer-events:none;z-index:-1;border:0`;

function pngBlob(dataURL){
  const bytes=atob(dataURL.slice(dataURL.indexOf(',')+1)),out=new Uint8Array(bytes.length);
  for(let i=0;i<bytes.length;i++)out[i]=bytes.charCodeAt(i);
  return new Blob([out],{type:'image/png'});
}

export async function shootInFrame(file,{phone=false,doc=document,win=window,settleMs=2000,timeoutMs=8000,uuid=()=>crypto.randomUUID()}={}){
  let text;try{text=await file.text();}catch{return null;}
  const size=phone?{width:390,height:520}:CAPTURE_SIZE;
  let docURL;try{docURL=win.URL.createObjectURL(new Blob([captureDocument(text,win.location.origin,size)],{type:'text/html'}));}catch{return null;}
  const id=uuid(),frame=doc.createElement('iframe');
  frame.setAttribute('sandbox','allow-scripts allow-pointer-lock');frame.setAttribute('referrerpolicy','no-referrer');
  frame.setAttribute('aria-hidden','true');frame.setAttribute('tabindex','-1');frame.setAttribute('inert','');
  frame.style.cssText=HIDDEN_STYLE;
  if(phone){frame.style.width='390px';frame.style.height='520px';}
  return new Promise(resolve=>{
    let settle=null,done=false;
    const finish=value=>{
      if(done)return;done=true;
      win.clearTimeout(settle);win.clearTimeout(deadline);win.removeEventListener('message',onMessage);
      frame.remove();win.URL.revokeObjectURL(docURL);resolve(value);
    };
    function onMessage(event){
      if(event.source!==frame.contentWindow)return;
      const d=event.data;if(!d||typeof d!=='object'||d.type!=='tryme-capture-result'||d.id!==id)return;
      const url=shotDataURL(acceptResult(event,frame.contentWindow,id),size);
      let blob=null;if(url)try{blob=pngBlob(url);}catch{blob=null;}
      finish(blob);
    }
    const deadline=win.setTimeout(()=>finish(null),timeoutMs);
    win.addEventListener('message',onMessage);
    // The same order as the capture window: in the page first, so the work sees its real size from its first script.
    doc.body.append(frame);
    frame.addEventListener('load',()=>{if(!done)settle=win.setTimeout(()=>{if(!done)frame.contentWindow?.postMessage({type:'tryme-capture',id},'*');},settleMs);},{once:true});
    frame.src=docURL;
  });
}

export function shootOnServer({api,draft,fetchImage,timers=globalThis,timeoutMs=60000}){
  return new Promise(resolve=>{
    let capture=null,done=false;
    const finish=value=>{if(done)return;done=true;timers.clearTimeout(deadline);capture?.dispose();resolve(value);};
    const deadline=timers.setTimeout(()=>finish(null),timeoutMs);
    capture=createServerCapture({api,draft,fetchImage,timers,onChange:state=>{
      if(state.status==='ready')finish(state.file);
      else if(['failed','limit','busy'].includes(state.status))finish(null);
    }});
    if(!done)capture.start();
  });
}
