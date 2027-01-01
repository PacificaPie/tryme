import {t,registerMessages} from './i18n.js';
import {fileManifest,ensureUploaded,LEGACY_UPLOAD_BYTES} from './large-upload.js';
import {withRequestDeadline,UPLOAD_REQUEST_TIMEOUT_MS} from './request-recovery.js';
registerMessages({
 '正在准备上传…':'Preparing upload…', '请选择作品来源。':'Choose your work source.',
 '上传准备失败，请重试。':'Upload preparation failed. Try again.', '上传草稿已失效，请重试。':'The upload draft expired. Try again.',
 '作品已准备好。':'Your work is ready.', '重试上传':'Retry upload',
});

const fingerprints=new WeakMap();
export async function publishSourceKey(input){
 if(input.source==='url'){try{const u=new URL(input.url);return ['https:','http:'].includes(u.protocol)?'url:'+u.href:'';}catch{return '';}}
 if(input.buildId)return 'build:'+input.buildId;
 if(!input.file)return '';
 if(input.file.size>LEGACY_UPLOAD_BYTES)return input.source+':parts-'+(await fileManifest(input.file)).fingerprint;
 if(!fingerprints.has(input.file))fingerprints.set(input.file,input.file.arrayBuffer().then(b=>crypto.subtle.digest('SHA-256',b)).then(b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')));
 return input.source+':'+await fingerprints.get(input.file);
}
export function sourceForm(input){const form=new FormData();form.set('source',input.source==='url'?'url':'html');if(input.source==='url')form.set('url',input.url.trim());else if(input.buildId)form.set('buildId',input.buildId);else if(input.uploadId)form.set('uploadId',input.uploadId);else if(input.file)form.set('file',input.file.type==='text/html'?input.file:new File([input.file],input.file.name,{type:'text/html'}));return form;}

// The persisted request IDs survive refresh and lost responses. A new File is
// hashed before it can reuse a draft ID, even if its name/size match.
export function createPublishDraftController({api,saved,onChange=()=>{},onPersist=()=>{},timers=globalThis,uuid=()=>crypto.randomUUID(),debounceMs=900}){
 let state={status:'empty',key:'',id:''},input={},generation=0,disposed=false,identity='',fileRef,expiryTimer;
 const waits=new Map(),requests=new Set();
 const current=g=>!disposed&&g===generation;
 function emit(){if(!disposed){onPersist({...state});onChange(state);}}
 function stop(){generation++;timers.clearTimeout(expiryTimer);for(const [id,resolve] of waits){timers.clearTimeout(id);resolve();}waits.clear();for(const c of requests)c.abort();requests.clear();}
 function delay(ms){return new Promise(resolve=>{const id=timers.setTimeout(()=>{waits.delete(id);resolve();},ms);waits.set(id,resolve);});}
 async function request(path,{timeoutMs=40000,...options}={}){const c=new AbortController();requests.add(c);try{return await withRequestDeadline(signal=>api(path,{...options,signal}),{signal:options.signal?AbortSignal.any([options.signal,c.signal]):c.signal,timeoutMs,timers});}finally{requests.delete(c);}}
 async function lookup(){try{return await request('/api/publish-drafts/'+encodeURIComponent(state.id));}catch(error){if(error.status===404&&error.code==='DRAFT_EXPIRED')return null;throw error;}}
 async function prepare(g,{reconcile=false}={}){
  await delay(debounceMs);if(!current(g))return;
  state.status='preparing';state.progress='';delete state.errorCode;emit();
  try{
   // A refresh or lost response does not mean the server lost the upload.
   // Check the owned draft before retransmitting any source bytes.
   let result=reconcile?await lookup():null;if(!current(g))return;
   if(!result&&input.file?.size>LEGACY_UPLOAD_BYTES){
    const c=new AbortController();requests.add(c);
    try{await ensureUploaded(input.file,{id:state.id,api:request,signal:c.signal,onProgress:message=>{if(current(g)){state.progress=message;emit();}}});}finally{requests.delete(c);}
    if(!current(g))return;state.uploadId=state.id;
   }
   if(!result){
    const form=sourceForm({...input,uploadId:state.uploadId});form.set('id',state.id);
    for(let n=0;n<2;n++){try{result=await request('/api/publish-drafts',{method:'POST',body:form,timeoutMs:UPLOAD_REQUEST_TIMEOUT_MS});break;}catch(e){
     if(!current(g))return;if(e.status||e.code==='REQUEST_CANCELLED')throw e;
     result=await lookup();if(!current(g))return;if(result)break;if(n)throw e;
    }}
   }
   if(!current(g))return;if(result.id!==state.id)throw Error('Invalid draft');
   if(result.uploadId)state.uploadId=result.uploadId;
   state.status='ready';state.manualMediaOnly=result.manualMediaOnly===true;state.expiresAt=result.expiresAt;state.progress='';
   timers.clearTimeout(expiryTimer);expiryTimer=timers.setTimeout(()=>{if(current(g)){state.status='expired';emit();}},Math.max(0,Date.parse(result.expiresAt)-Date.now()));
   emit();
  }catch(error){if(current(g)){state.status=['DRAFT_EXPIRED','UPLOAD_EXPIRED','UPLOAD_RETRY_EXHAUSTED'].includes(error.code)?'expired':'failed';state.errorCode=error.status===401?'AUTH_REQUIRED':error.code;state.progress=error.status===401?'登录已过期，请重新登录后继续；请保留源文件和封面。':error.message||t('上传中断，重试会继续已完成的部分。');emit();}}
 }
 return {
  get state(){return state;},
  get canPublish(){return state.status==='ready'&&Date.parse(state.expiresAt)>Date.now();},
  // Compatibility with the existing publication API. Choices are derived from
  // the selected file; no persisted capture, candidate or video gates publishing.
  choices(hasCover){return {draftId:state.id,coverChoice:hasCover?'manual':'skip',videoChoice:'skip'};},
  sync(next){
   const ident=JSON.stringify([next.source,next.url||'',next.buildId||'']);if(ident===identity&&next.file===fileRef)return;
   // Reselecting a file creates a new File object even when its bytes have not
   // changed. Keep the resumable draft until its content fingerprint is known.
   // A different fingerprint starts a new draft.
   const previous=state.key?{...state}:null;
   identity=ident;fileRef=next.file;input=next;stop();const g=generation;
   state={status:'preparing',key:'',id:''};emit();
   void publishSourceKey(next).then(key=>{if(!current(g))return;if(!key){state.status='empty';emit();return;}
    const restore=previous?.key===key?previous:saved?.key===key?saved:null;saved=null;state={key,id:restore?.id||uuid(),status:'preparing'};emit();void prepare(g,{reconcile:Boolean(restore?.id)});
   }).catch(()=>{if(current(g)){state.status='failed';emit();}});
  },
  retry(){if(!['failed','expired'].includes(state.status))return;stop();const expired=state.status==='expired';if(expired){state.id=uuid();delete state.uploadId;}void prepare(generation,{reconcile:!expired});},
  dispose(){disposed=true;stop();},
 };
}

export function mountPublishDraft(root,{api,saved,onPersist,onChange,signinURL}){
 let controller;
 function render(){
  const state=controller?.state||{status:'empty'};
  root.replaceChildren();
  const status=document.createElement('p');status.setAttribute('role','status');
  if(state.status==='ready'&&!state.progress)status.className='upload-ready';
  status.textContent=t(state.progress||({ready:'作品已准备好。',empty:'请选择作品来源。',failed:'上传准备失败，请重试。',expired:'上传草稿已失效，请重试。'})[state.status]||'正在准备上传…');root.append(status);
  if(state.errorCode==='AUTH_REQUIRED'&&signinURL){const link=document.createElement('a');link.href=signinURL();link.target='_top';link.className='text-link';link.textContent=t('重新登录');root.append(link);}
  if(['failed','expired'].includes(state.status)){
   const retry=document.createElement('button');retry.type='button';retry.className='button quiet small';retry.dataset.uploadRetry='';retry.textContent=t('重试上传');retry.onclick=()=>controller.retry();root.append(retry);
  }
  onChange?.();
 }
 controller=createPublishDraftController({api,saved,onPersist,onChange:render});render();return controller;
}
