import {t,registerMessages} from './i18n.js';
registerMessages({
 '作品草稿箱':'Work drafts','存为草稿':'Save draft','未命名作品':'Untitled work',
 '暂无作品草稿':'No work drafts yet','更多操作':'More actions',
 '永久删除':'Delete permanently','删除草稿':'Delete draft','删除《{name}》？':'Delete “{name}”?',
 '这份草稿将从账号中永久删除，无法恢复。已发布的作品不受影响。':'This draft will be permanently deleted from your account. Published works are unaffected.',
 '账号中的草稿会永久删除，这台设备上未保存的修改也会一并清除。':'This permanently deletes the account draft and any unsaved edits on this device.',
 '仅删除这台设备上的草稿，账号里的新版会保留。':'Only this device’s copy will be removed. The newer account version will remain.',
 '只删除这台设备上的草稿，无法恢复。':'Only the draft on this device will be deleted. This cannot be undone.',
 '仅此设备':'On this device only','账号草稿':'Saved draft',
 '暂时无法核对账号草稿，请刷新后重试。':'Cannot verify the account draft. Refresh and try again.',
 '账号有新版':'Newer version available','打开账号新版':'Open newer version',
 '打开《{name}》？':'Open “{name}”?',
 '《{name}》在本机未保存的修改将丢失。':'Unsaved edits to “{name}” on this device will be lost.',
 '继续编辑':'Continue editing','打开草稿':'Open draft','请先选择作品或填写内容。':'Choose a work or enter details first.',
 '保存草稿并返回':'Save draft and return',
});
const path='/api/work-inbox';
const fields=['source','name','desc','url','githubURL','category','step','folderPack','githubBuild','githubImport','autoName','autoDesc'];
const pick=draft=>Object.fromEntries(fields.filter(k=>draft[k]!=null).map(k=>[k,draft[k]]));
export function hasUpload(d,file){
  return Boolean(file||d.name?.trim()||d.desc?.trim()||d.githubURL?.trim()||d.url?.trim()||d.inbox);
}
export async function saveUpload(api,d,file,cover){
  if(!hasUpload(d,file)&&!cover)throw Error(t('请先选择作品或填写内容。'));
  const body=new FormData();
  const content=pick(d);
  if(content.githubBuild){
    const {id,status,inputURL,repository,commitSha,artifactBytes}=content.githubBuild;
    content.githubBuild={id,status,inputURL,repository,commitSha,artifactBytes};
  }
  body.set('draft',JSON.stringify(content));
  if(d.inbox){body.set('id',d.inbox.id);body.set('revision',d.inbox.revision);}
  if(file&&d.source!=='url')body.set('game',file);
  if(cover)body.set('cover',cover);
  return api(path,{method:'POST',body});
}
function ask(title,copy,label,esc){
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.className='share-dialog work-inbox-dialog';dialog.setAttribute('aria-describedby','draft-detail');dialog.setAttribute('aria-labelledby','draft-question');
    dialog.innerHTML=`<form method="dialog"><h2 id="draft-question">${esc(title)}</h2><p id="draft-detail">${esc(copy)}</p>
      <div class="draft-actions"><button class="button quiet" autofocus value="cancel">${t('取消')}</button>
      <button class="button danger" value="yes">${label}</button></div></form>`;
    const leave=()=>dialog.close('cancel');
    window.addEventListener('hashchange',leave);
    dialog.onclose=()=>{window.removeEventListener('hashchange',leave);dialog.remove();resolve(dialog.returnValue==='yes');};
    document.body.append(dialog);dialog.showModal();
  });
}
export function inboxRows(local,items){
  if(!local)return items;
  const saved=local.inbox && items.find(item=>item.id===local.inbox.id);
  const paired=saved && saved.revision===local.inbox.revision;
  return [{draft:local,saved,paired},...items.filter(item=>!paired||item!==saved)];
}

export async function deleteInboxRow(row,api,replace,current){
  const target=row.paired?row.saved:row;
  if(target.id){
    await api(path,{method:'POST',body:{action:'delete',id:target.id,revision:target.revision}});
  }
  // Keep the editor intact if the account revision changed or the request failed.
  if(!row.id&&current())await replace(null);
}

export async function showWorkInbox({api,download,local,render,esc,current,notify,go,replace,date}){
  const cloud=await api(path,{cache:'no-store'}).catch(()=>null);
  if(!current())return;
  const items=inboxRows(local,cloud?.items||[]);
  const title=d=>d.name||d.url||d.githubURL||t('未命名作品');
  render(`<a class="back" href="#/studio/works">← ${t('我的作品')}</a>
    <div class="page-head"><h1>${t('作品草稿箱')}</h1></div>
    ${cloud?'':`<p role="alert">${t('无法读取草稿箱。')}</p>`}
    ${!items.length&&cloud?`<p>${t('暂无作品草稿')}</p>`:''}
    <div class="work-inbox">${items.map(({draft,id,updatedAt,saved,paired},i)=>{
      const newer=id && id===local?.inbox?.id;
      const meta=!cloud&&draft.inbox?[]:id||paired?[t('账号草稿'),date(id?updatedAt:saved.updatedAt)]:[t('仅此设备'),saved?t('账号有新版'):null];
      return `<article data-inbox-row="${i}">
        <button type="button" data-open>
          <span class="draft-kind">${esc(draft.source?.toUpperCase()||'—')}</span>
          <span class="draft-name"><strong>${esc(title(draft))}</strong><small>${esc(meta.filter(Boolean).join(' · '))}</small></span>
          <span class="draft-edit">${t(newer?'打开账号新版':'继续编辑')}</span>
        </button>
        ${newer?'':`<details><summary aria-label="${esc(t('更多操作')+' '+title(draft))}">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="16" cy="10" r="1.6"/></svg>
        </summary>
        <button type="button" data-remove>${t('删除草稿')}</button></details>`}
      </article>`;
    }).join('')}</div>`);
  const list=document.querySelector('.work-inbox');
  function dismiss(event){
    const menu=list.querySelector('details[open]');
    if(menu&&!menu.contains(event.target))menu.open=false;
  }
  const controller=new AbortController();
  const {signal}=controller;
  document.addEventListener('click',dismiss,{signal,capture:true});
  document.addEventListener('focusin',dismiss,{signal});
  window.addEventListener('hashchange',()=>controller.abort(),{once:true});
  list.onkeydown=event=>{
    const menu=event.target.closest('details[open]');
    if(menu&&event.key==='Escape'){
      event.preventDefault();menu.open=false;menu.querySelector('summary').focus();
    }
  };
  let pending=false;
  document.querySelectorAll('[data-inbox-row]').forEach(row=>{
    const item=items[Number(row.dataset.inboxRow)];
    const {id,revision,draft,files,saved,paired}=item;
    row.onclick=async event=>{
      const button=event.target.closest('button');
      if(!button||pending||!current())return;
      pending=true;button.disabled=true;
      try{
        if(button.hasAttribute('data-remove')){
          const menu=button.closest('details');
          menu.open=false;menu.querySelector('summary').focus();
          if(id&&local?.inbox?.id===id)return;
          if(!cloud&&draft.inbox)return notify(t('暂时无法核对账号草稿，请刷新后重试。'));
          const question=t('删除《{name}》？',{name:title(draft)});
          const detail=paired?t('账号中的草稿会永久删除，这台设备上未保存的修改也会一并清除。'):
            id?t('这份草稿将从账号中永久删除，无法恢复。已发布的作品不受影响。'):
            t(saved?'仅删除这台设备上的草稿，账号里的新版会保留。':'只删除这台设备上的草稿，无法恢复。');
          if(!await ask(question,detail,t('永久删除'),esc)||!current())return;
          await deleteInboxRow(item,api,replace,current);
          if(current())go('/studio/works?inbox=1');
        }else{
          if(id){
            if(local&&(!await ask(t('打开《{name}》？',{name:title(draft)}),t('《{name}》在本机未保存的修改将丢失。',{name:title(local)}),t('打开草稿'),esc)||!current()))return;
            const read=async part=>{
              const info=files[part];if(!info)return null;
              const blob=await download(path+'?'+new URLSearchParams({part,id,revision}));
              return new File([blob],info.name,{type:info.type});
            };
            const [game,cover]=await Promise.all([read('game'),read('cover')]);
            if(current())await replace({...pick(draft),inbox:{id,revision}},game,cover);
          }
          if(current())go('/publish');
        }
      }catch(e){if(current())notify(e.message);}
      finally{pending=false;button.disabled=false;}
    };
  });
}
