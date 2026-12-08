// A page may not read another site's screen. Sharing a browser tab is the one way it can: the creator opens their
// work in a tab, shares that tab with the capture window, plays to the moment they want and presses the shutter.
// Nothing leaves the browser until they use a shot; closing the window stops the share.
import {CAPTURE_SIZE} from './cover-capture-agent.js';

// A browser tab only, without sound, never this page's own tab or a whole screen. Browsers that do not know an
// option ignore it, and the picker still lets the creator choose.
export const SHARE_OPTIONS=Object.freeze({video:Object.freeze({displaySurface:'browser'}),audio:false,selfBrowserSurface:'exclude',surfaceSwitching:'include',monitorTypeSurfaces:'exclude'});
export const canShareTab=(media=globalThis.navigator?.mediaDevices)=>typeof media?.getDisplayMedia==='function';

// Only an http(s) address is opened, in a new tab that cannot reach back to this page.
export function workLink(value){
  try{const url=new URL(String(value??'').trim());return url.protocol==='https:'||url.protocol==='http:'?url.href:null;}catch{return null;}
}

// The middle of the picture at the cover's 16:10: the same part the window shows with object-fit: cover.
export function coverCrop(width,height,target=CAPTURE_SIZE){
  if(!(width>0&&height>0))return null;
  const ratio=target.width/target.height;
  if(width/height>ratio){const w=height*ratio;return {x:(width-w)/2,y:0,width:w,height};}
  const h=width/ratio;return {x:0,y:(height-h)/2,width,height:h};
}

// status: unsupported | idle | asking | sharing | denied | failed | ended. stream: the shared tab, while it is shared.
export function createTabShare({media=globalThis.navigator?.mediaDevices,onChange=()=>{}}={}){
  let state={status:canShareTab(media)?'idle':'unsupported',stream:null},token=0,asking=false,disposed=false;
  const set=next=>{state={...state,...next};if(!disposed)onChange(state);};
  const release=stream=>{for(const track of stream?.getTracks?.()||[])try{track.stop();}catch{/* Already stopped. */}};
  async function share(){
    if(disposed||asking||state.status==='unsupported')return;
    const mine=++token,previous=state.stream;asking=true;
    set({status:'asking'});
    let stream;
    try{stream=await media.getDisplayMedia({...SHARE_OPTIONS,video:{...SHARE_OPTIONS.video}});}
    catch(error){
      asking=false;if(disposed||mine!==token)return;
      // Cancelling the browser's picker is a refusal too; a tab already shared stays shared.
      if(previous)set({status:'sharing'});else set({status:error?.name==='NotAllowedError'||error?.name==='AbortError'?'denied':'failed'});
      return;
    }
    asking=false;
    if(disposed||mine!==token){release(stream);return;}
    const track=stream?.getVideoTracks?.()[0];
    if(!track){release(stream);set(previous?{status:'sharing'}:{status:'failed',stream:null});return;}
    if(previous&&previous!==stream)release(previous);
    track.addEventListener?.('ended',()=>{if(!disposed&&state.stream===stream)set({status:'ended',stream:null});},{once:true});
    set({status:'sharing',stream});
  }
  function dispose(){if(disposed)return;disposed=true;token++;release(state.stream);state={...state,stream:null};}
  return {share,dispose,get state(){return state;}};
}

// A picture pasted or dropped into the window: the creator's own screenshot of the work.
export const PASTE_MAX_BYTES=20*1024*1024;
const RASTER=/^image\/(png|jpeg|webp|gif)$/;
export function pastedImage(data){
  const files=[...(data?.files||[])];
  for(const item of data?.items||[])if(item?.kind==='file'){const file=item.getAsFile?.();if(file)files.push(file);}
  return files.find(file=>RASTER.test(file?.type||'')&&file.size>0&&file.size<=PASTE_MAX_BYTES)||null;
}
