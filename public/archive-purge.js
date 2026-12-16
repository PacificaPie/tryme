import {t,registerMessages} from './i18n.js';
registerMessages({
  '永久删除':'Delete permanently','永久删除《{name}》？':'Permanently delete “{name}”?',
  '将从 {cards} 张名片和 {drafts} 份名片草稿移除。':'Removed from {cards} cards and {drafts} card drafts.',
  '原链接失效，所有版本、存档和互动将被删除，无法恢复。':'Links will stop working. All versions, saves and interactions will be permanently lost.',
  '已永久删除作品':'Work permanently deleted',
  '作品有关联的运营记录，暂时无法永久删除。':'Operations records prevent permanent deletion.',
  '请刷新后重试。':'Refresh and try again.',
});
export async function confirmPurge(work,h){
  if(!work?.archivedAt||document.querySelector('#archive-dialog'))return;
  const path='/api/works/'+encodeURIComponent(work.id)+'/purge';
  let impact;
  try{impact=await h.api(path,{cache:'no-store'});}
  catch(e){if(h.isCurrent())h.notify(e.code==='AUDIT_LOCKED'?t('作品有关联的运营记录，暂时无法永久删除。'):t('请刷新后重试。'));return;}
  if(!h.isCurrent()||document.querySelector('#archive-dialog'))return;
  if(impact.revision!==work.revision)return h.reload();
  const dialog=document.createElement('dialog');
  dialog.id='archive-dialog';dialog.className='share-dialog archive-dialog';
  dialog.setAttribute('aria-labelledby','purge-title');
  dialog.innerHTML=`<h2 id="purge-title">${h.esc(t('永久删除《{name}》？',{name:work.name}))}</h2>
    <p>${t('将从 {cards} 张名片和 {drafts} 份名片草稿移除。',impact)}</p>
    <p>${t('原链接失效，所有版本、存档和互动将被删除，无法恢复。')}</p>
    <p role="alert" class="error"></p><div class="form-footer">
      <button type="button" class="button quiet" autofocus>${t('取消')}</button>
      <button type="button" class="button danger" data-confirm>${t('永久删除')}</button></div>`;
  const [cancel,confirm]=dialog.querySelectorAll('button');
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(confirm.disabled&&cancel.disabled)e.preventDefault();};
  dialog.onclose=()=>dialog.remove();
  confirm.onclick=async()=>{
    if(!h.isCurrent()||confirm.disabled)return;
    confirm.disabled=cancel.disabled=true;
    try{
      await h.api(path,{method:'POST',body:{...impact,action:'purge'}});
      dialog.close();
      if(h.isCurrent()){h.onChanged();h.notify(t('已永久删除作品'));h.reload();}
    }catch{
      cancel.disabled=false;
      dialog.querySelector('[role=alert]').textContent=t('请刷新后重试。');
    }
  };
  document.body.append(dialog);dialog.showModal();
}
