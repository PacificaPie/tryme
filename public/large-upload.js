import {t,registerMessages} from './i18n.js';
export const LEGACY_UPLOAD_BYTES=16*1024*1024,UPLOAD_CHUNK_BYTES=8*1024*1024;
const manifests=new WeakMap();
registerMessages({'大文件请在本地浏览器试玩确认，再上传发布。':'Preview large files in your local browser before publishing.','正在校验文件…':'Checking the file…','正在上传 {percent}%':'Uploading {percent}%','正在校验上传结果…':'Verifying the upload…','上传中断，重试会继续已完成的部分。':'Upload interrupted. Retry to resume completed parts.','大文件请手动上传封面，并跳过自动截图和视频。':'For large files, upload a cover manually and skip automatic screenshots and video.','上传暂时繁忙，请稍后重试。':'Uploads are busy. Try again shortly.'});
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
export function fileManifest(file){
  if(!manifests.has(file)){
    const promise=(async()=>{
      if(!file.size||file.size>100000000)throw Error('Invalid upload size');
      const parts=[];
      for(let at=0;at<file.size;at+=UPLOAD_CHUNK_BYTES)parts.push(hex(await crypto.subtle.digest('SHA-256',await file.slice(at,at+UPLOAD_CHUNK_BYTES).arrayBuffer())));
      const fingerprint=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([file.size,parts]))));
      return {parts,fingerprint};
    })();
    manifests.set(file,promise);promise.catch(()=>manifests.delete(file));
  }
  return manifests.get(file);
}
const aborted=()=>new DOMException('Upload cancelled','AbortError');
const delay=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(aborted());return;}
  const done=()=>{signal?.removeEventListener('abort',cancel);resolve();};
  const timer=setTimeout(done,ms),cancel=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);reject(aborted());};
  signal?.addEventListener('abort',cancel,{once:true});
});
export async function ensureUploaded(file,{id,api,signal,onProgress=()=>{}}){
  onProgress(t('正在校验文件…'));const manifest=await fileManifest(file);if(signal?.aborted)throw aborted();
  const call=(path,options={})=>{const parent=options.signal||signal,timeout=AbortSignal.timeout(120000);return api(path,{...options,signal:parent?AbortSignal.any([parent,timeout]):timeout,timeoutMs:120000});};
  let state=await call('/api/uploads',{method:'POST',body:{id,name:file.name,size:file.size,parts:manifest.parts}});
  for(let n=0;state.status==='creating'&&n<15;n++){await delay(2000,signal);state=await call('/api/uploads/'+id);}
  if(state.status==='ready')return state;
  if(!['uploading','verifying'].includes(state.status))throw Error(t('上传暂时繁忙，请稍后重试。'));
  const done=new Set(state.parts),todo=manifest.parts.map((_,i)=>i+1).filter(n=>!done.has(n));let index=0;
  const controller=new AbortController(),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
  const progress=()=>onProgress(t('正在上传 {percent}%',{percent:Math.round(done.size/manifest.parts.length*100)}));
  progress();
  async function worker(){while(index<todo.length){
    const n=todo[index++],body=file.slice((n-1)*UPLOAD_CHUNK_BYTES,Math.min(n*UPLOAD_CHUNK_BYTES,file.size));
    for(let attempt=0;;attempt++){
      if(combined.aborted)throw aborted();
      try{await call(`/api/uploads/${id}/parts/${n}`,{method:'POST',body,headers:{'Content-Type':'application/octet-stream'},signal:combined});break;}
      catch(error){if(combined.aborted||attempt>=1||error.status&&error.status<500&&error.status!==429)throw error;await delay(1500*(attempt+1),combined);}
    }
    done.add(n);progress();
  }}
  const workers=[worker(),worker()];
  try{await Promise.all(workers);}catch(error){controller.abort();await Promise.allSettled(workers);throw error;}
  onProgress(t('正在校验上传结果…'));
  for(let n=0;n<30;n++){
    try{return await call(`/api/uploads/${id}/complete`,{method:'POST',body:{}});}
    catch(error){if(error.code!=='UPLOAD_BUSY')throw error;await delay(2000,signal);}
  }
  throw Error(t('上传中断，重试会继续已完成的部分。'));
}
