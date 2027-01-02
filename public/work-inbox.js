import {t,registerMessages} from './i18n.js';
registerMessages({
 '作品草稿箱':'Work drafts','存为草稿':'Save draft','未命名作品':'Untitled work',
 '还没有草稿':'No drafts yet',
 '暂时无法加载账号草稿，请刷新重试。':'Couldn’t load your saved drafts. Refresh to try again.','更多操作':'More actions',
 '永久删除':'Delete permanently','删除草稿':'Delete draft','永久删除草稿《{name}》？':'Permanently delete the draft “{name}”?',
 '这份草稿将从账号中永久删除，无法恢复。已发布的作品不受影响。':'This draft will be permanently deleted from your account. Published works are unaffected.',
 '账号中的草稿会永久删除，这台设备上未保存的修改也会一并清除。':'This permanently deletes the account draft and any unsaved edits on this device.',
 '仅删除这台设备上的草稿，账号里的新版会保留。':'Only this device’s copy will be removed. The newer account version will remain.',
 '只删除这台设备上的草稿，无法恢复。':'Only the draft on this device will be deleted. This cannot be undone.',
 '仅保存在本机':'On this device only','账号草稿':'Saved draft',
 '暂时无法核对账号草稿，请刷新后重试。':'Cannot verify the account draft. Refresh and try again.',
 '账号中有更新的草稿':'Newer version available','打开最新草稿':'Open latest draft',
 '打开《{name}》？':'Open “{name}”?',
 '《{name}》在本机未保存的修改将丢失。':'Unsaved edits to “{name}” on this device will be lost.',
 '继续编辑':'Continue editing','放弃修改并打开':'Discard changes and open','请先选择作品或填写内容。':'Choose a work or enter details first.',
 '保存草稿并返回':'Save draft and return',
});
const path='/api/work-inbox';
const fields=['suggestions','splitCovers','source','name','desc','url','githubURL','category','confirmGame','devices','gameplay','gameplayAI','gameplayManual','coverOrigin','phoneOrigin','step','folderPack','githubBuild','githubImport','autoName','autoDesc'];
const pick=draft=>Object.fromEntries(fields.filter(k=>draft[k]!=null).map(k=>[k,draft[k]]));
export function hasUpload(d,file){
  return Boolean(file||d.name?.trim()||d.desc?.trim()||d.githubURL?.trim()||d.url?.trim()||(typeof d.html==='string'&&d.html.trim())||d.inbox);
}
export async function saveUpload(api,d,file,cover,portrait=null){
  if(!hasUpload(d,file)&&!cover&&!portrait)throw Error(t('请先选择作品或填写内容。'));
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
  if(portrait)body.set('portrait',portrait);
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
    <div class="page-head"><h1>${t(globalThis.document?.documentElement?.hasAttribute?.('data-phone')?'草稿箱':'作品草稿箱')}</h1></div>
    ${cloud?'':`<p role="alert">${t('暂时无法加载账号草稿，请刷新重试。')}</p>`}
    ${!items.length&&cloud?`<div class="draft-empty">
      <svg aria-hidden="true" width="136" height="108" viewBox="0 0 136 108" fill="none" stroke-linejoin="round" stroke-linecap="round">
        <defs>
          <linearGradient id="tray-face" x2="0" y2="1"><stop stop-color="#55534e"/><stop offset="1" stop-color="#2a2927"/></linearGradient>
          <linearGradient id="tray-paper" x2="0" y2="1"><stop stop-color="#f2eee4"/><stop offset="1" stop-color="#9e9b93"/></linearGradient>
        </defs>
        <ellipse cx="68" cy="94" rx="46" ry="5" fill="#000" opacity=".18"/>
        <path d="M20 79V33q0-6 6-6h23l9 8h51q7 0 7 7v37Z" fill="#363530" stroke="#716e66"/>
        <g class="draft-sheets">
          <rect x="37" y="16" width="54" height="64" rx="5" transform="rotate(-12 64 48)" fill="#88857e" stroke="#b3afa4"/>
          <g transform="rotate(8 74 48)"><rect x="47" y="18" width="54" height="64" rx="5" fill="url(#tray-paper)" stroke="#fff" stroke-opacity=".5"/>
          <path d="M57 30h15m-15 7h32m-32 7h23" stroke="#77746e" stroke-width="2.6"/></g>
        </g>
        <path d="M15 53q0-4 4-4h30l9 9h20l9-9h30q4 0 4 4l-6 32q-1 6-8 6H29q-7 0-8-6Z" fill="url(#tray-face)" stroke="#86827b"/>
        <path d="M60 70h16" stroke="#1d1c1b" stroke-width="4"/>
      </svg><h2>${t('还没有草稿')}</h2>
      <a class="button small" href="#/publish?from=inbox"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 2v12M2 8h12"/></svg>${t('发布游戏')}</a>
    </div>`:''}
    <div class="work-inbox">${items.map(({draft,id,updatedAt,saved,paired},i)=>{
      const newer=id && id===local?.inbox?.id;
      const meta=!cloud&&draft.inbox?[]:id||paired?[t('账号草稿'),date(id?updatedAt:saved.updatedAt)]:[t('仅保存在本机'),saved?t('账号中有更新的草稿'):null];
      return `<article data-inbox-row="${i}">
        <button type="button" data-open>
          <span class="draft-kind">${esc(draft.source?.toUpperCase()||'—')}</span>
          <span class="draft-name"><strong>${esc(title(draft))}</strong><small>${esc(meta.filter(Boolean).join(' · '))}</small></span>
          <span class="draft-edit">${t(newer?'打开最新草稿':'继续编辑')}</span>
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
          const question=t('永久删除草稿《{name}》？',{name:title(draft)});
          const detail=paired?t('账号中的草稿会永久删除，这台设备上未保存的修改也会一并清除。'):
            id?t('这份草稿将从账号中永久删除，无法恢复。已发布的作品不受影响。'):
            t(saved?'仅删除这台设备上的草稿，账号里的新版会保留。':'只删除这台设备上的草稿，无法恢复。');
          if(!await ask(question,detail,t('永久删除'),esc)||!current())return;
          await deleteInboxRow(item,api,replace,current);
          if(current())go('/studio/works?inbox=1');
        }else{
          if(id){
            if(local&&(!await ask(t('打开《{name}》？',{name:title(draft)}),t('《{name}》在本机未保存的修改将丢失。',{name:title(local)}),t('放弃修改并打开'),esc)||!current()))return;
            const read=async part=>{
              const info=files[part];if(!info)return null;
              const blob=await download(path+'?'+new URLSearchParams({part,id,revision}));
              return new File([blob],info.name,{type:info.type});
            };
            const [game,cover,portrait]=await Promise.all([read('game'),read('cover'),read('portrait')]);
            if(current())await replace({...pick(draft),inbox:{id,revision}},game,cover,portrait);
          }
          if(current())go('/publish?from=inbox');
        }
      }catch(e){if(current())notify(e.message);}
      finally{pending=false;button.disabled=false;}
    };
  });
}
