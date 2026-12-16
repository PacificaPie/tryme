import {t,getLocale,registerMessages} from './i18n.js';
import {creatorCardPreview} from './creator-home.js';
import {mountCardFacePreview} from './card-face-preview.js';

registerMessages({
  '返回历史版本':'Back to version history','{count} 件作品':'{count} works','暂无历史版本':'No previous versions',
  '基于此版本编辑':'Edit a copy','恢复为当前版本':'Restore as current',
  '恢复此版本？':'Restore this version?',
  '将生成新链接，原有链接仍可访问。':'A new link will be created. Existing links will still work.',
  '已恢复为当前名片':'Version restored','较早版本':'Older versions','最新版本记录':'Recent versions',
  '名片已变化或作品不可用，请刷新后重试。':'The card changed or a work is unavailable. Refresh and retry.',
  '无法打开历史版本，请刷新重试。':'Could not open this version. Refresh and try again.'
});
const endpoint='/api/card-history';
export const readHistory=(api,before)=>api(endpoint+(before?'?before='+encodeURIComponent(before):''),{cache:'no-store'});

function confirmRestore(label){
  const dialog=document.createElement('dialog');
  dialog.className='share-dialog';
  dialog.setAttribute('aria-labelledby','restore-title');
  dialog.innerHTML=`<form method="dialog"><h2 id="restore-title">${t('恢复此版本？')}</h2>
    <strong></strong><p>${t('将生成新链接，原有链接仍可访问。')}</p>
    <div class="share-dialog-actions"><button class="button quiet" autofocus value="cancel">${t('取消')}</button>
    <button class="button primary" value="restore">${t('恢复为当前版本')}</button></div></form>`;
  dialog.querySelector('strong').textContent=label;
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='restore');};
    document.body.append(dialog);dialog.showModal();
  });
}

export function historyEdit(card,head){
  return {ids:card.works.map(w=>w.id),signature:card.signature||'',editingCardId:card.id,
    fromHistory:true,historyHead:head,update:{baseId:card.id,works:card.works,initialSignature:card.signature||''}};
}

export function mountHistory({page,before,owner,stats,apply,esc,safeCover,link,shareText,api,current,edit,go,notify}){
  const {cards,head,next}=page;
  const labels=cards.map(card=>new Date(card.createdAt).toLocaleString(getLocale(),{
    year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'
  })+' · '+t('{count} 件作品',{count:card.works.length}));
  const grid=cards.map((card,i)=>`<article class="history-entry">
    <a class="history-face" href="#/cards/${encodeURIComponent(card.id)}?history=1${before?'&amp;before='+encodeURIComponent(before):''}" aria-label="${esc(labels[i])}">
      ${creatorCardPreview(card,{esc,safeCover})}
    </a>
    <div class="history-caption">
      <span class="draft-art">${card.works.slice(-3).map(w=>safeCover(w.coverUrl)?`<img loading="lazy" alt="" src="${esc(safeCover(w.coverUrl))}">`:'').join('')}</span>
      <span>${esc(labels[i])}</span>
      <details><summary aria-label="${esc(t('更多')+' '+labels[i])}">•••</summary>
        <div class="history-options">
          <button data-share-url="${esc(link(card))}" data-share-title="${esc(card.name)}" data-share-text="${esc(shareText(card))}">${t('分享')}</button>
          <button data-copy>${t('基于此版本编辑')}</button>
          <button class="danger-text" data-history-delete data-delete-card="${esc(card.id)}" data-card-name="${esc(labels[i])}">${t('永久删除')}</button>
          <button data-restore>${t('恢复为当前版本')}</button>
        </div>
      </details>
    </div>
  </article>`).join('');
  if(!apply(`<div class="page card-workspace-page"><a class="back" href="#/cards">← ${t('返回名片')}</a>
    <header class="card-workspace-heading"><h1>${t('历史版本')}</h1></header>
    <div class="history-grid">${grid||`<p>${t('暂无历史版本')}</p>`}</div>
    ${before?`<a class="draft-nav" href="#/cards?history=1">${t('最新版本记录')}</a>`:''}
    ${next?`<a class="draft-nav" href="#/cards?history=1&before=${encodeURIComponent(next)}">${t('较早版本')} →</a>`:''}</div>`))return;
  const entries=[...document.querySelectorAll('.history-entry')];
  const menus=entries.map(el=>el.querySelector('details'));
  const outside=e=>menus.forEach(menu=>{if(!menu.contains(e.target))menu.open=false;});
  document.addEventListener('click',outside);
  let pending=false;
  const faces=entries.map((el,i)=>{
    const card=cards[i],menu=menus[i];
    menu.onkeydown=e=>{if(e.key==='Escape'){menu.open=false;menu.querySelector('summary').focus();}};
    menu.onfocusout=e=>{if(e.relatedTarget&&!menu.contains(e.relatedTarget))menu.open=false;};
    menu.querySelector('[data-share-url]').onclick=()=>{menu.open=false;};
    menu.querySelector('[data-copy]').onclick=()=>{
      if(!pending&&current()&&card.authorId===owner)edit(historyEdit(card,head));
    };
    menu.querySelector('[data-restore]').onclick=async()=>{
      if(!current()||pending||card.authorId!==owner)return;
      pending=true;menu.open=false;menu.querySelector('summary').focus();
      try{
        if(!await confirmRestore(labels[i])||!current())return;
        await api(endpoint,{method:'POST',body:{action:'restore',id:card.id,head}});
        if(current()){go('/cards');notify(t('已恢复为当前名片'));}
      }catch(error){if(current())notify(error.message||t('名片已变化或作品不可用，请刷新后重试。'));}
      finally{pending=false;}
    };
    return mountCardFacePreview(el,{...card,stats});
  });
  return {dispose(){document.removeEventListener('click',outside);faces.forEach(face=>face.dispose());}};
}
