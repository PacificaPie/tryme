import {creatorCardPreview} from './creator-home.js';
import {mountCardFacePreview} from './card-face-preview.js';
import {registerMessages,t,getLocale} from './i18n.js';

registerMessages({
  '已选 {count} 件':'{count} selected','编辑于 {time}':'Edited {time}',
  '更多操作':'More actions',
  '无法读取草稿箱。':'Cannot open drafts.',
  '返回名片':'Back to cards','暂无草稿':'No drafts yet','草稿箱':'Drafts','继续编辑':'Keep editing',
  '离开名片编辑？':'Leave the card editor?',
  '存为草稿':'Save draft','放弃修改':'Discard changes',
  '草稿未保存，请检查浏览器存储空间。':'Draft not saved. Check browser storage.',
  '其他页面已修改这份草稿，已另存一份。':'This draft changed elsewhere. Your edits were saved separately.',
  '已保存到草稿箱':'Draft saved',
  '请等待名片保存完成。':'Wait for the card to finish saving.',
  '未命名名片':'Untitled card',
  '已保存名片，但未能移除本地草稿。':'Card saved, but the local draft could not be removed.',
});

// Account identity and portraits belong to the profile, not this edit.
// A generated preview and its save key alone are not user edits.
export function selection(draft){
  return JSON.stringify([draft.ids,draft.signature||'',draft.template,draft.backStyle]);
}

export function beginEdit(owner,draft,preview,id=null){
  const initial=selection(draft);
  return {owner,id,draft:structuredClone(draft),preview:structuredClone(preview),
    changed:value=>initial!==selection(value)};
}

// Serialize read/modify/write across tabs. The callback is synchronous once it holds the lock.
export function withInbox(owner,operation,store=localStorage){
  if(!owner)throw Error('Missing owner');
  const run=()=>operation(inbox(store,owner));
  const locks=globalThis.navigator?.locks;
  return locks?locks.request('funtrack.card.inbox:'+owner,run):run();
}

// Old tabs may have been cloned or independently edited. Remember each imported
// version, so re-opening a clone cannot resurrect a finished draft.
export async function migrateInbox(owner,tab=sessionStorage,store=localStorage){
  const key='funtrack.card.inbox:'+owner;
  const source=tab.getItem(key);
  if(!source)return;
  const old=inbox(tab,owner).list();
  const fingerprints=await Promise.all(old.map(async item=>{
    const bytes=new TextEncoder().encode(JSON.stringify(item));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
  }));
  await withInbox(owner,box=>{
    const items=box.list();
    const imported=new Set(JSON.parse(store.getItem(key+'.imports')||'[]'));
    const incoming=[];
    old.forEach((item,i)=>{
      if(imported.has(fingerprints[i]))return;
      imported.add(fingerprints[i]);
      const existing=items.find(entry=>entry.id===item.id);
      if(existing&&JSON.stringify(existing)===JSON.stringify(item))return;
      incoming.push(existing?{...item,id:crypto.randomUUID()}:item);
    });
    if(incoming.length)store.setItem(key,JSON.stringify([...incoming,...items]));
    store.setItem(key+'.imports',JSON.stringify([...imported]));
  },store);
  if(tab.getItem(key)===source)tab.removeItem(key);
}

export function inbox(store,owner){
  const key='funtrack.card.inbox:'+owner;
  const list=()=>{
    const items=JSON.parse(store.getItem(key)??'[]');
    if(!Array.isArray(items)||items.some(item=>!item?.id||!Array.isArray(item.draft?.ids)||item.preview&&item.preview.authorId!==owner))throw Error('Invalid inbox');
    return items;
  };
  return {
    list,
    save(id,draft,preview,expected){
      const copy=expected!==undefined&&JSON.stringify(list().find(item=>item.id===id))!==expected;
      if(copy)id=crypto.randomUUID();
      if(preview&&preview.authorId!==owner)throw Error('Wrong owner');
      const items=list().filter(item=>item.id!==id);
      store.setItem(key,JSON.stringify([{id,draft,preview},...items]));
      return copy;
    },
    finish(id,previous,expected){
      if(expected!==undefined&&JSON.stringify(list().find(item=>item.id===id))!==expected)return;
      const remaining=list().filter(item=>item.id!==id);
      // Older editors nested their fallback inside the active draft. Promote
      // that fallback before the legacy storage pair can be removed.
      if(previous?.draft){
        if(previous.preview&&previous.preview.authorId!==owner)throw Error('Wrong owner');
        remaining.unshift({id:id+'-previous',draft:previous.draft,preview:previous.preview});
      }
      store.setItem(key,JSON.stringify(remaining));
    }
  };
}

function draftFace({draft,preview},account,works){
  return {...preview,...account,template:draft.template,backStyle:draft.backStyle,
    signature:draft.signature||'',works};
}

export function bindDraftMenus(shelf){
  if(!shelf)return;
  const controller=new AbortController();
  const dismiss=event=>{
    const menu=shelf.querySelector('.draft-more[open]');
    if(!menu)return;
    if(!menu.contains(event.target)){
      menu.open=false;
    }else if(event.type==='click'&&event.target.closest('button')){
      menu.open=false;
      menu.querySelector('summary').focus();
    }
  };
  for(const type of ['click','focusin']){
    document.addEventListener(type,dismiss,{capture:true,signal:controller.signal});
  }
  shelf.addEventListener('keydown',event=>{
    const menu=event.target.closest('.draft-more[open]');
    if(menu&&event.key==='Escape'){
      event.preventDefault();
      menu.open=false;
      menu.querySelector('summary').focus();
    }
  },{signal:controller.signal});
  return controller;
}

// A single observer keeps off-screen drafts from allocating full-size canvases.
export function mountDraftFaces(buttons,items,account){
  const menus=bindDraftMenus(buttons[0]?.closest(".draft-shelf"));
  const mounted=new Map();
  const paint=button=>{
    if(mounted.has(button))return;
    const item=items[Number(button.dataset.openEdit)];
    if(item)mounted.set(button,mountCardFacePreview(button,draftFace(item,account,[])));
  };
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){paint(entry.target);observer.unobserve(entry.target);}
  }):null;
  buttons.forEach((button,index)=>index<4||!observer?paint(button):observer.observe(button));
  return {dispose(){menus?.abort();observer?.disconnect();mounted.forEach(face=>face.dispose());mounted.clear();}};
}

export function inboxMarkup(items,works,esc,account={},unavailable=false){

  const available=new Map(works.map(work=>[work.id,work]));
  const icon=path=>`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
  const layers=icon('m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5');
  const covers=items.map(({draft})=>{
    const pinned=new Map((draft.update?.works||[]).map(work=>[work.id,work]));
    return draft.ids.map(id=>pinned.get(id)??available.get(id)).filter(Boolean);
  });
  const thumb=work=>{
    const src=work?.coverUrl;
    return typeof src==='string'&&/^\/media\/[\w-]+$/.test(src)
      ?`<img alt="" loading="lazy" src="${esc(src)}">`
      :`<span class="draft-placeholder">${layers}</span>`;
  };
  return `<section class="card-inbox">
    <a class="back" href="#/cards">← ${t('返回名片')}</a>
    <header class="card-workspace-heading"><h1>${t('草稿箱')}</h1></header>
    ${unavailable?`<p role="alert">${t('暂时无法读取账号草稿，请刷新重试。')}</p>`:items.length?'':`<p>${t('暂无草稿')}</p>`}
    <div class="draft-shelf">${items.map(({draft},index)=>{
      const group=covers[index],label=group.map(w=>w.name).join(' · ')||draft.signature||t('未命名名片');
      const count=draft.ids.length;
      const updated=items[index].updatedAt;
      const time=updated&&Number.isFinite(Date.parse(updated))
        ? t('编辑于 {time}',{time:new Date(updated).toLocaleString(getLocale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',...(new Date(updated).getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})})})
        : '';
      const accessible=t('继续编辑')+' '+(index+1)+' · '+label+' · '+t('名片中有 {count} 件作品',{count})+(time?' · '+time:'');
      return `<div class="draft-entry"><button type="button" data-open-edit="${index}" aria-label="${esc(accessible)}">
        ${creatorCardPreview(draftFace(items[index],account,group),{esc,safeCover:src=>typeof src==='string'&&/^\/media\/[\w-]+$/.test(src)?src:''})}
        <span class="draft-info" aria-hidden="true">
          <span class="draft-art">${group.slice(0,3).map(thumb).join('')}</span>
        <span class="draft-badge" aria-hidden="true">${t('已选 {count} 件',{count})}</span></span>
        ${time?`<span class="draft-edited" aria-hidden="true">${esc(time)}</span>`:''}
      </button>
      <details class="draft-more" name="card-draft-actions">
        <summary aria-label="${esc(t('更多操作')+' '+(index+1))}">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="16" cy="10" r="1.6"/></svg>
        </summary>
        <div class="draft-options">
          ${items[index].revision?'':`<button type="button" data-draft-action="${index}">${t('同步到账号')}</button>`}
          <button type="button" class="draft-remove" ${items[index].revision?'data-draft-action':'data-local-remove'}="${index}">${t('删除草稿')}</button>
        </div>
      </details></div>`;
    }).join('')}</div>
  </section>`;
}

export function askToLeave(onChoice){
  const dialog=document.createElement('dialog');
  dialog.className='share-dialog inbox-leave';
  dialog.setAttribute('aria-labelledby','leave-title');
  dialog.innerHTML=`<h2 id="leave-title">${t('离开名片编辑？')}</h2>
    <p class="error" role="alert"></p><div class="share-dialog-actions">
    <button type="button" class="button quiet" data-action="discard">${t('放弃修改')}</button>
    <button type="button" class="button quiet" data-action="stay" autofocus>${t('继续编辑')}</button>
    <button type="button" class="button primary" data-action="save">${t('存为草稿')}</button></div>`;
  let busy=false;
  const choose=async action=>{
    if(!dialog.open||busy)return;
    busy=true;
    const buttons=dialog.querySelectorAll('button');
    buttons.forEach(button=>button.disabled=true);
    if(!await onChoice(action)){
      buttons.forEach(button=>button.disabled=false);
      busy=false;
      dialog.querySelector('[role=alert]').textContent=t('草稿未保存，请稍后重试。');
      return;
    }
    dialog.close();dialog.remove();
  };
  dialog.addEventListener('cancel',e=>{e.preventDefault();choose('stay');});
  dialog.querySelectorAll('button').forEach(button=>button.onclick=()=>choose(button.dataset.action));
  document.body.append(dialog);dialog.showModal();
}
