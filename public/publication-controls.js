import {t,registerMessages} from './i18n.js';
import {PICKABLE_CATEGORIES,isPickableCategory} from './work-categories.js';
import './discovery-messages.js';
import './publication.messages.js';
import { isArchived, archivedWorkPath, hasPendingArchiveControl, disposeArchiveControls } from './archive-controls.js';

registerMessages({
  '保留原类型':'Keep original type',
  '仅通过链接或名片分享，不进入游戏发现页':'Shared by link or card only. Not listed in game discovery.',
  '该类型不进入游戏发现页，链接和名片仍可分享。':'This type stays out of game discovery. Links and cards still work.',
  '展示设置已恢复':'Listing preference restored',
  '公开展示':'Public listing','在首页、搜索和个人主页展示':'Show on the home page, in search and on your profile',
  '仅通过链接或名片访问':'Accessible via links or cards only',
  '关闭公开展示':'Turn off public listing','开启公开展示':'Turn on public listing',
  '运营已下架':'Hidden by operations','作品仍由运营下架；此次只恢复你的展示设置。':'Operations has hidden this work. This only restores your own discovery preference.','作者展示设置已恢复，运营下架仍生效':'Your discovery preference was restored; the operations restriction still applies.'});
const q=(selector,root=document)=>root.querySelector(selector);
let pending=0;
export const hasPendingPublicationControl=()=>pending>0||hasPendingArchiveControl();
export const discoveryPath=id=>'/studio/works/'+encodeURIComponent(id)+'/discovery';
export function discoveryState(work){
  if(isArchived(work))return {listed:false,canHide:false,canRestore:false,label:'已归档'};
  const listed=work.discovery?.visibility==='listed';
  return {listed,canHide:listed,canRestore:!listed,label:work.discovery?.operationsHidden?'运营已下架':listed?work.category&&work.category!=='game'?'仅通过链接或名片分享，不进入游戏发现页':'已进入 Feed':'已从 Feed 隐藏'};
}
export function publicationFailureMessage(error){
  if(error?.code==='DUPLICATE_WORK'&&isArchived(error.existingWork))return '这份内容已在归档作品中。请恢复已有作品，无需重复上传。';
  if(error?.code==='WORK_ARCHIVED')return '这件作品已归档，请先恢复再继续。';
  if(error?.code==='DUPLICATE_WORK')return '你已上传过这份内容。可打开已有作品，或为它更新版本。';
  if(error?.code==='VERSION_UNCHANGED')return '游戏文件与当前版本相同。修改名称、介绍或封面，请使用编辑作品信息。';
  if(error?.code==='VERSION_ALREADY_EXISTS')return '这份文件已在版本历史中。可查看该版本并切换，无需重复上传。';
  return error?.message||'';
}
export function publicationFailureActions(error,{esc,workId}={}){
  const existing=error?.existingWork;
  if(error?.code==='DUPLICATE_WORK'&&existing?.id){
    const id=encodeURIComponent(existing.id);
    if(isArchived(existing))return `<a class="button small" href="#${archivedWorkPath(existing.id)}">${t('前往归档恢复')}${existing.name?' · '+esc(existing.name):''}</a><a class="button quiet small" href="#/work/${id}">${t('打开已有作品')}</a>`;
    return `<a class="button small" href="#/work/${id}">${esc(t('打开已有作品'))}${existing.name?' · '+esc(existing.name):''}</a>${existing.source==='html'?`<a class="button quiet small" href="#/studio/works/${id}/update">${t('上传新版本')}</a>`:''}`;
  }
  if(error?.code==='WORK_ARCHIVED'&&workId)return `<a class="button small" href="#${archivedWorkPath(workId)}">${t('前往归档恢复')}</a>`;
  if(error?.code==='VERSION_UNCHANGED'&&workId)return `<a class="button small" href="#/studio/works/${encodeURIComponent(workId)}/edit">${t('编辑作品信息')}</a>`;
  if(error?.code==='VERSION_ALREADY_EXISTS'&&workId&&error.existingVersion?.id)return `<a class="button small" href="#/studio/works/${encodeURIComponent(workId)}/versions/${encodeURIComponent(error.existingVersion.id)}">${esc(t('查看历史版本'))}${error.existingVersion.version?' · '+esc(error.existingVersion.version):''}</a>`;
  return '';
}
export function disposePublicationControls(){q('#visibility-dialog')?.remove();disposeArchiveControls();}
export function changeVisibility(work,action,h){
  if(isArchived(work)){h.notify(t('这件作品已归档，请先恢复再继续。'));return;}
  disposePublicationControls();const dialog=document.createElement('dialog');dialog.id='visibility-dialog';dialog.className='studio-confirm';
  const label=action==='hide'?'关闭公开展示':'开启公开展示';
  dialog.setAttribute('aria-labelledby','listing-title');
  dialog.setAttribute('aria-describedby','listing-description');
  dialog.innerHTML=`<div class="confirm-copy"><h2 id="listing-title">${h.esc(t(label))}</h2>
    <strong class="listing-work">${h.esc(work.name)}</strong>
    <p id="listing-description">${t(work.category&&work.category!=='game'?'该类型不进入游戏发现页，链接和名片仍可分享。':action==='hide'?'作品将退出 Feed、搜索和作者作品列表。原链接、名片与历史数据保留；持有链接的人仍可访问。':work.discovery?.operationsHidden?'作品仍由运营下架；此次只恢复你的展示设置。':'作品将重新出现在 Feed、搜索和作者作品列表。')}</p>
    <p class="error" role="alert"></p></div>
    <div class="confirm-actions"><button class="button" data-back autofocus>${t('取消')}</button><button class="button primary" data-confirm>${t(label)}</button></div>`;
  dialog.addEventListener('cancel',event=>{if(q('[data-confirm]',dialog).disabled)event.preventDefault();});
  document.body.appendChild(dialog);q('[data-back]',dialog).onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  q('[data-confirm]',dialog).onclick=async()=>{
    const button=q('[data-confirm]',dialog);if(button.disabled)return;button.disabled=true;q('[data-back]',dialog).disabled=true;pending++;
    try{const result=await h.api('/api/works/'+encodeURIComponent(work.id)+'/discovery',{method:'PATCH',body:{action,expectedRevision:work.discovery.revision}});h.onChanged();dialog.close();h.notify(t(action==='hide'?'已从 Feed 隐藏':result.work?.discovery?.operationsHidden?'作者展示设置已恢复，运营下架仍生效':work.category&&work.category!=='game'?'展示设置已恢复':'已恢复到 Feed'));if(h.isCurrent())h.onVisibility(result.work);}
    catch(error){if(dialog.isConnected){q('.error',dialog).textContent=t(error.message);if(error.code==='DISCOVERY_CONFLICT'){button.textContent=t('刷新状态');button.onclick=()=>{dialog.close();if(h.isCurrent())h.reload();};}}}
    finally{pending--;if(dialog.isConnected){button.disabled=false;q('[data-back]',dialog).disabled=false;}}
  };
  dialog.showModal();q('[data-back]',dialog).focus();
}
export function mountEditDiscovery(root,work,h){
  root.innerHTML=`<div class="edit-visibility">
    <div><label for="listing-toggle">${t('公开展示')}</label><small id="listing-scope"></small></div>
    <button id="listing-toggle" type="button" role="switch" aria-checked="false" aria-describedby="listing-scope" aria-haspopup="dialog" data-visibility><span></span></button>
  </div>`;
  const visibility=q('[data-visibility]',root);
  function syncVisibility(){
    const state=discoveryState(work);
    q('#listing-scope',root).textContent=t(work.discovery?.operationsHidden?state.label:state.listed?work.category&&work.category!=='game'?state.label:'在首页、搜索和个人主页展示':'仅通过链接或名片访问');
    visibility.dataset.visibility=state.canHide?'hide':'restore';
    visibility.setAttribute('aria-checked',String(state.listed));
    visibility.disabled=!state.canHide&&!state.canRestore;
  }
  syncVisibility();
  visibility.onclick=()=>changeVisibility(work,visibility.dataset.visibility,{
    ...h,
    onVisibility(updated){
      work.discovery=updated.discovery;
      h.onVisibilityChange(updated.discovery.revision);
      syncVisibility();
      visibility.focus({preventScroll:true});
    },
  });
}

export function categoryField(work,selected){
  if(work.category==='game')return '<div class="field" hidden><input id="work-category" type="hidden" value="game"></div>';
  const options=PICKABLE_CATEGORIES.map(({id,label})=>`<option value="${id}" ${selected===id?'selected':''}>${t(label)}</option>`).join('');
  return `<div class="field"><label for="work-category">${t('作品类型')}</label>
    <select id="work-category">${isPickableCategory(work.category)?'':`<option value="${work.category==='website'?'website':'other'}" ${!isPickableCategory(selected)?'selected':''}>${t('保留原类型')}</option>`}${options}</select></div>`;
}
