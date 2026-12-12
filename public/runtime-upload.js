import {makeRuntimePackage,parseRuntimeHeader,RUNTIME_HEADER_BYTES,NETWORK_KINDS} from './runtime-package.js';
import {splitFolderRoot,isIgnoredPath} from './folder-pack.js';
import {pickedEntries} from './folder-upload.js';
import {uploadMaxBytes,sizeMiB} from './import-status.js';
import {sourceForm} from './publish-draft.js';
import {ensureUploaded,LEGACY_UPLOAD_BYTES} from './large-upload.js';
import {t,registerMessages} from './i18n.js';
registerMessages({'联网作品':'Connected work','联网功能尚未开放。':'Connected works are not enabled yet.','读取联网配置失败，请刷新重试。':'Could not load network settings. Refresh to retry.','选择 HTML 或构建完成的文件夹，保留动态文件读取。':'Choose HTML or a built folder to preserve dynamic file loading.','使用相对资源路径（例如 ./assets/）；Vite 项目请设置 base: \'./\' 后构建。':'Use relative resource paths (such as ./assets/); build Vite projects with base: \'./\'.','选择文件夹':'Choose folder','选择 HTML':'Choose HTML','入口页面':'Entry page','准备联网作品':'Prepare connected work','预览联网作品':'Preview connected work','允许连接的服务':'Allowed external services','只选择作品实际需要的服务。外部服务会收到访客发出的请求；模型密钥应留在作者的后端。':'Select only services your work needs. External services receive visitor requests; keep model keys on your backend.','关闭预览':'Close preview','正在准备文件…':'Preparing files…','请先准备作品文件。':'Prepare your work first.','文件已准备，可继续填写介绍。':'Files are ready. Continue to the description.','正在准备预览…':'Preparing preview…','更新文件或连接设置后，请重新准备作品。':'Prepare the work again after changing files or network settings.'});
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={connect:'API / WebSocket',script:'JavaScript CDN',style:'CSS',img:'Images',font:'Fonts',media:'Audio / Video'};
export const runtimeUploadMarkup=()=>`<section id="runtime-field" class="field"><p>${t('选择 HTML 或构建完成的文件夹，保留动态文件读取。')}</p><p>${t("使用相对资源路径（例如 ./assets/）；Vite 项目请设置 base: './' 后构建。")}</p><div data-runtime-controls hidden><label>${t('选择文件夹')}<input type="file" webkitdirectory multiple data-runtime-folder></label><label>${t('选择 HTML')}<input type="file" accept=".html,.htm,text/html" data-runtime-html></label><label>${t('入口页面')}<select data-runtime-entry></select></label><fieldset><legend>${t('允许连接的服务')}</legend><div data-runtime-network></div><small>${t('只选择作品实际需要的服务。外部服务会收到访客发出的请求；模型密钥应留在作者的后端。')}</small></fieldset><button type="button" class="button" data-runtime-pack>${t('准备联网作品')}</button><button type="button" class="button quiet" data-runtime-preview>${t('预览联网作品')}</button></div><p data-runtime-status role="status"></p></section>`;
const previewIds=new WeakMap();
export async function isRuntimeFile(file){return Boolean(file&&parseRuntimeHeader(new Uint8Array(await file.slice(0,RUNTIME_HEADER_BYTES).arrayBuffer()),file.size));}
export async function previewRuntime(file,api,{isCurrent=()=>true,draftId}={}){
  if(!file)throw Error(t('请先准备作品文件。'));
  let id=draftId||previewIds.get(file);if(!id){id=crypto.randomUUID();previewIds.set(file,id);}
  if(!draftId){let uploadId;if(file.size>LEGACY_UPLOAD_BYTES){await ensureUploaded(file,{id,api});uploadId=id;}
  const form=sourceForm({source:'html',file,uploadId});form.set('id',id);
  await api('/api/publish-drafts',{method:'POST',body:form});}
  const result=await api('/api/game-runtime/preview',{method:'POST',body:{draftId:id}});
  if(!isCurrent())return;
  const url=new URL(result.gameUrl),origin=result.runtime?.origin;
  if(result.runtime?.mode!=='isolated'||url.origin!==origin||url.protocol!=='https:'||origin===location.origin)throw Error('Invalid preview origin');
  const bridge=crypto.randomUUID();url.hash='bridge='+bridge;
  const dialog=document.createElement('dialog');dialog.className='version-preview-dialog';
  dialog.innerHTML=`<div class="game-tools"><span>${t('预览联网作品')}</span><button type="button" class="button quiet small">${t('关闭预览')}</button></div><iframe title="${t('预览联网作品')}" sandbox="allow-scripts allow-same-origin allow-pointer-lock" referrerpolicy="no-referrer"></iframe>`;
  const frame=dialog.querySelector('iframe');
  const receive=e=>{const m=e.data;if(e.source!==frame.contentWindow||e.origin!==origin||m?.channel!=='funtrack-game'||m.version!==1||m.bridge!==bridge||m.type!=='runtime-init')return;frame.contentWindow.postMessage({channel:'funtrack-game',version:1,bridge,type:'runtime-init-data',save:null},origin);};
  window.addEventListener('message',receive);dialog.addEventListener('close',()=>{window.removeEventListener('message',receive);frame.src='about:blank';dialog.remove();},{once:true});
  dialog.querySelector('button').onclick=()=>dialog.close();document.body.append(dialog);frame.src=url.href;dialog.showModal();
  return ()=>dialog.close();
}
export function mountRuntimeUpload(root,{api,getFile,getDraftId=()=>null,canPreview=()=>true,isBusy=()=>false,onPrepared,onInvalidate=()=>{},onAvailable=()=>{}}){
  let entries=[],disposed=false,epoch=0,busy=false,enabled=false,closePreview;
  const q=s=>root.querySelector(s),notice=text=>q('[data-runtime-status]').textContent=text;
  function invalidate(){epoch++;onInvalidate();notice(t('更新文件或连接设置后，请重新准备作品。'));}
  function pick(files){
    const usable=pickedEntries(files).filter(x=>!isIgnoredPath(x.path)),{paths}=splitFolderRoot(usable.map(x=>x.path));
    entries=usable.map((x,i)=>({...x,path:paths[i]}));
    const choices=paths.filter(p=>/\.html?$/i.test(p));q('[data-runtime-entry]').innerHTML=choices.map(p=>`<option value="${esc(p)}" ${p==='index.html'?'selected':''}>${esc(p)}</option>`).join('');invalidate();
  }
  q('[data-runtime-folder]').onchange=e=>pick(e.target.files);q('[data-runtime-html]').onchange=e=>pick(e.target.files);
  q('[data-runtime-entry]').onchange=invalidate;q('[data-runtime-network]').onchange=invalidate;
  q('[data-runtime-pack]').onclick=async()=>{
    if(busy||isBusy()||!enabled)return;busy=true;const current=++epoch;notice(t('正在准备文件…'));refresh();
    try{const network=Object.fromEntries(NETWORK_KINDS.map(kind=>[kind,[...root.querySelectorAll(`input[data-kind="${kind}"]:checked`)].map(x=>x.value)]));const file=await makeRuntimePackage(entries,{entry:q('[data-runtime-entry]').value,network,maxBytes:uploadMaxBytes()});if(disposed||current!==epoch)return;await onPrepared(file);notice(t('文件已准备，可继续填写介绍。')+' '+sizeMiB(file.size)+' MiB');}
    catch(e){if(!disposed&&current===epoch)notice(e.message);}finally{busy=false;refresh();}
  };
  q('[data-runtime-preview]').onclick=async()=>{if(busy||isBusy()||!canPreview())return;busy=true;const current=++epoch;notice(t('正在准备预览…'));refresh();try{closePreview=await previewRuntime(getFile(),api,{isCurrent:()=>!disposed&&current===epoch,draftId:getDraftId()});if(!disposed&&current===epoch)notice(t('文件已准备，可继续填写介绍。'));}catch(e){if(!disposed)notice(e.message);}finally{busy=false;refresh();}};
  function refresh(){if(disposed)return;const locked=busy||isBusy()||!enabled;root.querySelectorAll('input,select,button').forEach(el=>el.disabled=locked);q('[data-runtime-pack]').disabled=locked||!entries.length;q('[data-runtime-preview]').disabled=locked||!getFile()||!canPreview();}
  api('/api/game-runtime/capabilities').then(data=>{if(disposed)return;enabled=data.enabled;onAvailable(enabled);q('[data-runtime-controls]').hidden=!enabled;notice(enabled?'':t('联网功能尚未开放。'));q('[data-runtime-network]').innerHTML=NETWORK_KINDS.map(kind=>data.network[kind]?.length?`<div><strong>${labels[kind]}</strong>${data.network[kind].map(origin=>`<label><input type="checkbox" data-kind="${kind}" value="${esc(origin)}">${esc(origin)}</label>`).join('')}</div>`:'').join('');refresh();}).catch(()=>{if(!disposed)notice(t('读取联网配置失败，请刷新重试。'));});
  return {refresh,invalidatePending(){epoch++;closePreview?.();},dispose(){disposed=true;epoch++;closePreview?.();}};
}
