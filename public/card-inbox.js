import {registerMessages,t} from './i18n.js';

registerMessages({
  '无法读取草稿箱。':'Cannot open drafts.',
  '草稿箱':'Drafts','继续编辑':'Keep editing',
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

export function inboxMarkup(items,works,esc){
  if(!items.length)return '';
  const names=new Map(works.map(work=>[work.id,work.name]));
  return `<section class="card-inbox"><h2>${t('草稿箱')} <small>${items.length}</small></h2>
    ${items.map(({draft},index)=>{
      const label=draft.ids.map(id=>names.get(id)).filter(Boolean).slice(0,2).join(' · ');
      return `<button type="button" data-open-edit="${index}"><span>${esc(label||draft.signature||t('未命名名片'))}
        <small>${esc(t('名片中有 {count} 件作品',{count:draft.ids.length}))}${label&&draft.signature?' · '+esc(draft.signature):''}</small></span>
        <strong>${t('继续编辑')} →</strong></button>`;
    }).join('')}</section>`;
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
    if(!await onChoice(action)){
      busy=false;
      dialog.querySelector('[role=alert]').textContent=t('草稿未保存，请检查浏览器存储空间。');
      return;
    }
    dialog.close();dialog.remove();
  };
  dialog.addEventListener('cancel',e=>{e.preventDefault();choose('stay');});
  dialog.querySelectorAll('button').forEach(button=>button.onclick=()=>choose(button.dataset.action));
  document.body.append(dialog);dialog.showModal();
}
