import { registerMessages, t } from './i18n.js';
import { isCardId, isPublicWorkId } from './public-card-links.js';
import { additionBack } from './card-draft-flow.js';
import { planCardAddition } from './card-addition.js';
import { previewReferences } from './versioning-state.js';
import { adjustCardWorks, confirmCardUpdate } from './card-adjustment.js';
import { earlierTemplateNotice } from './card-templates.js';

registerMessages({
  '恢复之前的草稿？':'Restore the previous draft?',
  '本次作品选择、顺序、签名和预览将丢失。已保存的名片、账号资料和形象不变。':'This discards the current selection, order, signature and preview. Saved cards, profile and portrait stay unchanged.',
  '继续编辑':'Keep editing', '确认恢复':'Restore draft',
  '请先保存或取消形象调整，处理完成后再恢复草稿。':'Finish or cancel portrait adjustments before restoring the draft.',
  '更新当前名片':'Update current card',
  '保存更新':'Save update',
  '未能应用调整，请返回名片选择后重试。':'Could not apply changes. Go back to card options and try again.',
  '作品与原名片相同':'Same works as the current card',
  '调整作品':'Adjust works',
  '当前名片已变化，请返回重新选择。':'Your current card has changed. Go back and choose again.',
  '这件作品已在名片中，无需重复加入。':'This work is already on your card.',
  '当前名片已有 30 件作品，请先调整作品。':'Your current card has 30 works. Edit the selection first.',
  '有作品不可用或版本信息不完整。请先检查当前名片，原内容已保留。':'A work is unavailable or its version is missing. Check your current card. Nothing has been removed.',
  '名片预览':'Card preview',
  '资料与形象':'Profile & portrait',
  '原名片作品保留原版本。移除后重新选中也不会升级。':'Original works keep their saved versions, even if removed and reselected.',
  '允许编辑共享资料和形象。保存资料、保存或移除形象会立即影响所有名片，退出本次编辑也不会撤销。':'Enable shared profile and portrait editing. Saving or removing them affects all cards immediately, even if you leave this editor.',
  '当前名片已变化，未保存此次更新。请检查最新名片后重新选择。':'Your current card changed. Nothing was saved. Check the latest card and try again.',
  '无法安全恢复，请检查浏览器存储空间。':'Could not safely restore the draft. Check browser storage.',
  '草稿未能安全保存，未切换编辑内容。':'Could not safely store the draft. The editor has not been switched.',
  '正在保存…':'Saving…', '重试保存':'Retry save',
});

const changed='当前名片已变化，请返回重新选择。';
const unavailable='有作品不可用或版本信息不完整。请先检查当前名片，原内容已保留。';

// The server projects live profile and portrait fields onto /cards/me. Keep those
// and the saved versions. Only the additional work comes from the active list.
export function planCardUpdate({card,baseId,workId,works,owner}) {
  if (!owner || !isCardId(baseId) || card?.id!==baseId || card.authorId!==owner) return {error:changed};
  if (!isPublicWorkId(workId)) return {error:unavailable};
  const plan=planCardAddition({card,workId,works,ownerId:owner,source:'card'});
  if (plan.error==='CARD_FULL') return {error:'当前名片已有 30 件作品，请先调整作品。'};
  if (plan.error || plan.removedCount || !card.works?.length) return {error:unavailable};
  const pinned=new Map(card.works.map(work=>[work.id,work]));
  if (pinned.has(workId)) return {error:'这件作品已在名片中，无需重复加入。'};
  if (plan.draft.ids.length!==card.works.length+1) return {error:unavailable};
  const selected=plan.draft.ids.map(id=>id===workId?works.find(w=>w.id===id):pinned.get(id));
  if (selected.some(w=>!w?.versionId || w.authorId!==owner || (!w.metadataId && !(Number.isInteger(w.revision)&&w.revision>0)))) return {error:unavailable};
  const draft={...plan.draft,editingCardId:baseId,update:{baseId,works:structuredClone(selected),initialSignature:plan.draft.signature}};
  return {draft,preview:{...card,id:'preview',template:draft.template,backStyle:draft.backStyle,
    workIds:[...draft.ids],works:structuredClone(selected),payloadSchema:3}};
}

// Bind the editor to the same snapshots as the update preview. Never
// substitute a live version if the selection or its source is no longer valid.
export function editorWorks(draft,active,owner){
  if(!draft.update)return active;
  const {baseId,works}=draft.update;
  if(!isCardId(baseId)||baseId!==draft.editingCardId||!Array.isArray(works)||!works.length)return null;
  const pinned=new Map(works.map(w=>[w.id,w]));
  const available=new Set(active.filter(w=>w.authorId===owner&&!w.archivedAt).map(w=>w.id));
  if(draft.ids.some(id=>!available.has(id))||works.some(w=>w.authorId!==owner||!w.versionId||(!w.metadataId&&!(w.revision>0))))return null;
  return active.map(w=>pinned.get(w.id)??w);
}

// Pinned entries preserve the original order independently of editable ids.
export function changedSinceAppend(draft,preview){
  const base=draft.update;
  if(!Array.isArray(base?.works)||typeof base.initialSignature!=='string')return true;
  if(draft.signature!==base.initialSignature||draft.ids.length!==base.works.length||
    draft.ids.some((id,i)=>base.works[i].id!==id))return true;
  // A separately generated preview can pin different versions or carry a retry key.
  return Boolean(preview);
}

export function confirmRestore(trigger,restore){
  const dialog=document.createElement('dialog');
  dialog.className='share-dialog';
  dialog.setAttribute('aria-labelledby','restore-title');
  dialog.setAttribute('aria-describedby','restore-note');
  dialog.innerHTML=`<h2 id="restore-title">${t('恢复之前的草稿？')}</h2>
    <p id="restore-note">${t('本次作品选择、顺序、签名和预览将丢失。已保存的名片、账号资料和形象不变。')}</p>
    <div class="share-dialog-actions"><button type="button" class="button quiet" autofocus data-keep-current>${t('继续编辑')}</button>
    <button type="button" class="button primary" data-confirm-restore>${t('确认恢复')}</button></div>`;
  trigger.parentElement.append(dialog);
  const dismiss=()=>{
    dialog.close();
    dialog.remove();
    if(trigger.isConnected)trigger.focus();
  };
  dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
  dialog.querySelector('[data-keep-current]').onclick=dismiss;
  dialog.querySelector('[data-confirm-restore]').onclick=()=>{
    if(!dialog.open)return;
    dismiss();
    restore();
  };
  dialog.showModal();
}

// A quota failure must not replace a recoverable editor state with half a pair.
export function switchDraft(storage,keys,draft,preview){
  let oldPreview;
  try{
    const next=JSON.stringify(draft),view=JSON.stringify(preview);
    oldPreview=storage.getItem(keys.preview);
    storage.setItem(keys.preview,view);
    try{storage.setItem(keys.card,next);}
    catch{
      if(oldPreview===null)storage.removeItem(keys.preview);
      else storage.setItem(keys.preview,oldPreview);
      return false;
    }
    return true;
  }catch{return false;}
}

export function sharedIdentityGate(form){
  const consent=form.querySelector('[data-share-changes]');
  if(!consent)return;
  const tools=form.querySelectorAll('.card-face-portrait,[data-edit-profile]');
  const refresh=()=>{for(const tool of tools)tool.inert=!consent.checked;};
  consent.addEventListener('change',refresh);
  refresh();
}

// A work opened from this preview must not come from the unrelated editor draft.
// Rebuild on reload only if the original card is still current.
export async function updatePreviewWork(from,id,{snapshot,owner,api,readMine}){
  const params=new URLSearchParams(from.split('?')[1]);
  const baseId=params.get('baseCard'),workId=params.get('append');
  if(!owner||!isCardId(baseId)||!isPublicWorkId(workId)||!isPublicWorkId(id))return;
  if(snapshot?.from===from&&snapshot.card.authorId===owner)return snapshot.card.works.find(w=>w.id===id);
  const [{card},works]=await Promise.all([api('/api/cards/me',{cache:'no-store'}),readMine()]);
  return planCardUpdate({card,baseId,workId,works,owner}).preview?.works.find(w=>w.id===id);
}

function positionFor(view,id,added=false){
  const index=view.workIds.indexOf(id);
  const focusWorkId=index<0?view.workIds.at(-1):id;
  return {v:2,face:'front',open:true,focusWorkId,pageSize:9,
    page:Math.floor(view.workIds.indexOf(focusWorkId)/9),addedWorkId:added&&index>=0?id:null};
}

// The same pinned pool is used for reordering and for removing/re-adding a work.
function selectionFrom(pool,ids){
  if(!ids.length||ids.length>30||new Set(ids).size!==ids.length)return null;
  const works=ids.map(id=>pool.get(id));
  if(works.some(w=>!w?.versionId||(!w.metadataId&&!(Number.isInteger(w.revision)&&w.revision>0))))return null;
  return {workIds:[...ids],works};
}

export async function renderCardUpdate(r,{api,readMine,owner,current,render,esc,markup,mount,saved,profile,
  resume,applySelection,refresh,pending=()=>{},adjust=adjustCardWorks,confirm=confirmCardUpdate}){
  const baseId=r.params.get('baseCard'),workId=r.params.get('append');
  if(!isCardId(baseId)||!isPublicWorkId(workId))throw Object.assign(Error(t(changed)),{status:404});
  const readCurrent=()=>api('/api/cards/me',{cache:'no-store'}).catch(error=>{
    if(error.status===404)return {card:null};
    throw error;
  });
  const [{card},works]=await Promise.all([readCurrent(),readMine()]);
  if(!current())return;
  const plan=planCardUpdate({card,baseId,workId,works,owner});
  const choice=additionBack(workId,r.params,true);
  const back=`<a class="back" href="${esc(choice.href)}">← ${t(choice.label)}</a>`;
  const draft=resume||plan.draft;
  const available=!plan.error&&draft.update?.baseId===baseId&&editorWorks(draft,works,owner);
  const pool=new Map((available||[]).filter(w=>w.authorId===owner&&!w.archivedAt).map(w=>[w.id,w]));
  const selection=available&&selectionFrom(pool,draft.ids);
  if(!selection){
    render(`${back}<p class="card-save-note" role="alert">${esc(t(plan.error||unavailable))}</p><a class="text-link" href="#/cards">${t('返回名片管理')}</a>`);
    return;
  }
  const view={...plan.preview,...selection},notice=earlierTemplateNotice(card);

  const icon=path=>`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  if(!render(`<div class="card-update-review update-panel">
    ${back}
    <div class="update-tools">
      <h1>${t('名片预览')}</h1>
      <button type="button" data-adjust="works" aria-haspopup="dialog">${icon('M3 5h8m4 0h6M3 12h3m4 0h11M3 19h11m4 0h3M11 3v4M6 10v4M14 17v4')}${t('调整作品')}</button>
      <button type="button" id="confirm-update" class="button primary" aria-haspopup="dialog">${t('保存更新')}</button>
    </div>
    <p id="update-state" role="status" hidden>${t('作品与原名片相同')}</p>
    ${notice?`<p>${esc(notice)}</p>`:''}
    <p id="update-error" role="alert" class="error"></p></div>${markup(view)}`))return;
  mount(view,positionFor(view,workId,!resume));
  const save=document.querySelector('#confirm-update'),error=document.querySelector('#update-error');
  const adjustButton=document.querySelector('[data-adjust="works"]'),state=document.querySelector('#update-state');
  let busy=false,done=false,request=null;
  function syncSave(){
    const same=card.works.length===view.works.length&&card.works.every((w,i)=>w.id===view.workIds[i]);
    save.disabled=same;
    state.hidden=!same;
    save.textContent=t(request?'重试保存':'保存更新');
  }
  syncSave();
  adjustButton.addEventListener('click',()=>{
    if(!current()||busy||done)return;
    adjust(adjustButton,{works:[...pool.values()],selected:[...view.workIds],workId,esc,apply(ids,focusId){
      if(!current()||busy||done)return;
      const next=selectionFrom(pool,ids);
      if(!next){error.textContent=t(unavailable);return;}
      // Keep original pins even for deselected works. On a return trip from
      // work details the active version of the appended work may have changed.
      const original=plan.draft.ids;
      const pins=[...original.map(id=>pool.get(id)),...next.works.filter(w=>!original.includes(w.id))];
      if(!applySelection(plan.draft,next.workIds,pins)){
        error.textContent=t('未能应用调整，请返回名片选择后重试。');
        return;
      }
      Object.assign(view,next);
      request=null;
      error.textContent='';
      syncSave();
      refresh(view,positionFor(view,focusId));
    }});
  });
  async function perform(){
    if(!current()||save.disabled||busy||done)return;
    busy=true;error.textContent='';
    save.disabled=adjustButton.disabled=true;
    save.textContent=t('正在保存…');
    pending(true);
    try{
      // A lost reply may already have advanced the head. Only retry the
      // exact payload with its original key. New selections start over.
      if(!request){
        const {card:latest}=await readCurrent();
        if(!current())return;
        if(latest?.id!==baseId||latest.authorId!==owner)throw Error(t(changed));
        request={method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:{
          expectedCardId:baseId,workIds:view.workIds,workRefs:previewReferences(view),
          template:view.template,name:view.name,bio:view.bio,...profile(view),avatarUrl:view.avatarUrl||''}};
      }
      const response=await api('/api/cards',request);
      done=true;
      if(current())saved(response.card);
    }catch(e){
      if(current())error.textContent=t(e.message);
    }finally{
      pending(false);
      busy=false;
      if(!done&&current()){
        adjustButton.disabled=false;
        syncSave();
        save.focus();
      }
    }
  }
  save.addEventListener('click',()=>{
    if(current()&&!busy&&!done&&!save.disabled)return confirm(save,perform);
  });
}
