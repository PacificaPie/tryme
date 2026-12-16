import {registerMessages,t} from './i18n.js';
registerMessages({
  '已另存一份，其他设备的修改已保留。':'Saved separately. Changes from the other device are intact.',
  '仅保存在本机，请联网后在草稿箱同步。':'Saved on this device only. Sync it from Drafts when online.',
  '同步到账号':'Sync to account',
  '暂时无法读取账号草稿，请刷新重试。':'Account drafts unavailable. Refresh to retry.',
  '删除这份名片草稿？':'Delete this card draft?',
  '永久删除':'Delete permanently',
  '删除草稿':'Delete draft',
  '删除后无法恢复。当前名片和作品不受影响。':'This cannot be undone. Your current card and works will not change.',
  '未能完成操作，请刷新草稿箱重试。':'Could not complete this action. Refresh Drafts and retry.',
  '已同步到账号':'Synced to account',
  '草稿未保存，请稍后重试。':'Draft not saved. Try again later.'
});
const path='/api/card-drafts';
export const readAccountDrafts=async api=>(await api(path,{cache:'no-store'})).drafts;
const send=(api,body)=>api(path,{method:'POST',body,timeoutMs:12000});
export const removeAccountDraft=(api,{id,revision})=>send(api,{action:'delete',id,revision});

export async function saveAccountDraft(api,ref,draft){
  const content={ids:[...draft.ids],signature:draft.signature||'',baseId:draft.update?.baseId,...(draft.fromHistory?{fromHistory:true}:{})};
  if(draft.update?.works){
    content.pins=draft.update.works.filter(w=>draft.ids.includes(w.id)).map(w=>({
      id:w.id,versionId:w.versionId,metadataId:w.metadataId||null,revision:w.revision
    }));
  }
  const save=source=>send(api,{action:'save',...source,draft:content});
  try{return {...await save(ref),copy:false};}
  catch(error){
    if(error.code!=='DRAFT_CHANGED'||!ref.revision)throw error;
    // A second device changed or published this draft. Preserve both edits.
    return {...await save({id:crypto.randomUUID(),revision:0}),copy:true};
  }
}

export function confirmDraftDelete(){
  const dialog=document.createElement('dialog');
  dialog.className='share-dialog card-draft-delete';
  dialog.setAttribute('aria-describedby','draft-delete-copy');
  dialog.setAttribute('aria-labelledby','draft-delete-title');
  dialog.innerHTML=`<form method="dialog"><h2 id="draft-delete-title">${t('删除这份名片草稿？')}</h2>
    <p id="draft-delete-copy">${t('删除后无法恢复。当前名片和作品不受影响。')}</p><div class="share-dialog-actions">
    <button class="button quiet" value="cancel" autofocus>${t('取消')}</button>
    <button class="button danger" value="delete">${t('永久删除')}</button></div></form>`;
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='delete');};
    document.body.append(dialog);dialog.showModal();
  });
}
