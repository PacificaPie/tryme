import {registerMessages,t} from './i18n.js';
import {safeCover} from './work-tiles.js';

registerMessages({
  '名片内':'On card','添加作品':'Add works','刚加入':'New',
  '搜索可添加的作品':'Search available works','没有匹配的作品':'No matching works',
  '已添加全部作品':'All works added','至少选择一件作品':'Select at least one work',
  '已达 30 件上限，请先移除一件。':'Limit of 30 reached. Remove a work first.',
  '上移':'Move up','下移':'Move down','从名片移除':'Remove from card','添加到名片':'Add to card',
  '应用到预览':'Apply to preview','保存这次更新？':'Save changes to your card?',
  '更新后的名片会有新链接。之前分享的链接仍可打开，展示更新前的作品。':'Your updated card gets a new link. Links you already shared will still show the previous selection.',
  '确认更新':'Confirm update',
});

const icon=path=>`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const paths={up:'m6 15 6-6 6 6',down:'m6 9 6 6 6-6',remove:'M5 12h14',add:'M5 12h14M12 5v14'};
const actions={up:'上移',down:'下移',remove:'从名片移除',add:'添加到名片'};

function showDialog(trigger,kind,content){
  const dialog=document.createElement('dialog');
  dialog.className='card-change '+kind;
  dialog.setAttribute('aria-labelledby','card-change-title');
  if(kind==='update-confirm')dialog.setAttribute('aria-describedby','update-link-note');
  dialog.innerHTML=content;
  trigger.closest('.update-panel').append(dialog);
  const dismiss=()=>{
    dialog.close();
    dialog.remove();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  };
  dialog.oncancel=event=>{event.preventDefault();dismiss();};
  for(const button of dialog.querySelectorAll('[data-dismiss]'))button.onclick=dismiss;
  dialog.showModal();
  return {dialog,dismiss};
}

export function confirmCardUpdate(trigger,save){
  const {dialog,dismiss}=showDialog(trigger,'update-confirm',`
    <h2 id="card-change-title">${t('保存这次更新？')}</h2>
    <p id="update-link-note">${t('更新后的名片会有新链接。之前分享的链接仍可打开，展示更新前的作品。')}</p>
    <div class="change-actions">
      <button type="button" class="button quiet" data-dismiss autofocus>${t('取消')}</button>
      <button type="button" class="button primary" data-save>${t('确认更新')}</button>
    </div>`);
  dialog.querySelector('[data-save]').onclick=()=>{
    if(!dialog.open)return;
    dismiss();
    save();
  };
}

// Work on a private selection until the user explicitly applies it.
export function adjustCardWorks(trigger,{works,selected,workId,esc,apply}){
  const ids=[...selected],byId=new Map(works.map(w=>[w.id,w]));
  const {dialog,dismiss}=showDialog(trigger,'work-picker',`
    <div class="picker-heading">
      <h2 id="card-change-title">${t('调整作品')}</h2>
      <button type="button" class="picker-icon" aria-label="${t('关闭')}" data-dismiss autofocus>${icon('M6 6l12 12M18 6 6 18')}</button>
    </div>
    <div class="picker-modes">
      <button type="button" data-picked>${t('名片内')} <span aria-live="polite"></span></button>
      <button type="button" data-more>${icon(paths.add)}${t('添加作品')}</button>
    </div>
    <input type="search" hidden placeholder="${t('搜索可添加的作品')}" aria-label="${t('搜索可添加的作品')}">
    <ol class="picker-list"></ol>
    <div class="change-actions">
      <button type="button" class="button quiet" data-dismiss>${t('取消')}</button>
      <button type="button" class="button primary" data-apply>${t('应用到预览')}</button>
    </div>`);
  const find=sel=>dialog.querySelector(sel);
  const list=find('ol'),picked=find('[data-picked]'),more=find('[data-more]'),search=find('input'),accept=find('[data-apply]');
  let adding=false,focusId=workId;

  function row(work,i){
    const cover=safeCover(work.coverUrl),name=esc(work.name);
    const button=(action,disabled=false)=>`<button type="button" class="picker-icon" data-move="${action}" ${disabled?'disabled':''}
      title="${t(actions[action])}" aria-label="${t(actions[action])} · ${name}">${icon(paths[action])}</button>`;
    return `<li data-id="${esc(work.id)}">
      ${adding?'':`<span class="picker-number">${i+1}</span>`}
      <span class="picker-cover">${cover?`<img alt="" loading="lazy" src="${esc(cover)}">`:''}</span>
      <span class="picker-caption"><strong>${name}</strong><small>${esc(work.version||'')}
        ${!adding&&work.id===workId?`<span>${t('刚加入')}</span>`:''}</small></span>
      ${adding?button('add'):button('up',i===0)+button('down',i===ids.length-1)+button('remove')}
    </li>`;
  }
  function paint(){
    picked.setAttribute('aria-pressed',String(!adding));
    more.setAttribute('aria-pressed',String(adding));
    picked.querySelector('span').textContent=ids.length;
    search.hidden=!adding;
    const term=search.value.trim().toLowerCase();
    const visible=adding?works.filter(w=>!ids.includes(w.id)&&w.name.toLowerCase().includes(term)):ids.map(id=>byId.get(id));
    const empty=adding?(term?'没有匹配的作品':'已添加全部作品'):'至少选择一件作品';
    const message=adding&&ids.length>=30?'已达 30 件上限，请先移除一件。':!visible.length?empty:null;
    list.innerHTML=message?`<li class="picker-empty" role="status">${t(message)}</li>`:visible.map(row).join('');
    accept.disabled=!ids.length||(ids.length===selected.length&&ids.every((id,i)=>id===selected[i]));
  }
  function reveal(){
    const item=list.children[ids.indexOf(focusId)];
    item?.scrollIntoView({block:'nearest'});
  }
  picked.onclick=()=>{adding=false;paint();reveal();};
  more.onclick=()=>{adding=true;search.value='';paint();list.scrollTop=0;search.focus();};
  search.oninput=()=>{paint();list.scrollTop=0;};
  list.onclick=event=>{
    const button=event.target.closest('[data-move]');
    if(!button||button.disabled)return;
    const action=button.dataset.move,id=button.closest('li').dataset.id;
    const i=ids.indexOf(id),rowIndex=[...list.children].indexOf(button.closest('li'));
    if(adding){
      if(ids.length>=30||i!==-1)return;
      ids.push(id);
      focusId=id;
    }else if(action==='remove'){
      ids.splice(i,1);
      focusId=ids[Math.min(i,ids.length-1)];
    }else{
      const to=i+(action==='up'?-1:1);
      [ids[i],ids[to]]=[ids[to],ids[i]];
      focusId=id;
    }
    paint();
    const index=adding?Math.min(rowIndex,list.children.length-1):ids.indexOf(focusId);
    const next=list.children[index];
    const target=next?.querySelector(`[data-move="${action}"]:enabled`)||next?.querySelector('button:enabled');
    (target||(adding?picked:more)).focus({preventScroll:true});
    next?.scrollIntoView({block:'nearest'});
  };
  accept.onclick=()=>{
    if(!dialog.open||accept.disabled)return;
    dismiss();
    apply(ids,focusId);
  };
  paint();
  reveal();
}
