import {t,registerMessages,localeNumber} from './i18n.js';
import {creatorCardPreview} from './creator-home.js';

registerMessages({
  '名片':'Cards', '我的名片':'My card', '编辑名片':'Edit card',
  '用自己的作品，做一张有你风格的名片。':'Make a card that feels like you, with your own works.',
  '当前名片':'Current card','历史版本':'Version history',
  '查看':'View','分享':'Share','编辑':'Edit','删除':'Delete',
  '查看名片':'View card','分享名片':'Share card','重新制作':'Make a new card','删除名片':'Delete card',
  '更多操作':'More actions', '名片操作':'Card actions',
  '制作你的第一张名片':'Make your first card',
  '选几件自己的作品，制作一张名片。保存后，你的名片就会出现在这里。':'Choose some of your own works to make a card. Your card will appear here once saved.',
  '制作名片':'Create a card','继续草稿':'Continue draft','发布作品':'Publish work',
  '你有一份未完成的名片草稿。':'You have an unfinished card draft.',
  '继续你的草稿':'Continue your draft',
  '制作中的草稿不会改变这张已保存的名片。':'Your draft does not change this saved card.',
  '白墙画展':'White wall','平铺浏览作品':'An open collection of your works',
  '卡中展厅':'Gallery card','展开名片，进入展厅':'Unfold your card into a gallery',
  '点亮收藏':'Desk collection','桌面卡片，轻触试玩':'A desk of cards, ready to play',
  '名片中有 {count} 件作品':'{count} works in this card',
  '看看我在 TryMe 制作的名片吧！':'Take a look at the card I made on TryMe!',
});

const escape=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const icons={
  view:'M2 12Q12 -4 22 12Q12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  share:'M12 15V3m-4 4 4-4 4 4M5 11H3v10h18V11h-2',
  edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
};
function tool(key,label){
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>${t(label)}`;
}

export function renderCardWorkspace({card,user,esc=escape,safeCover,shareURL='',shareText='',inboxLink=false,hasDraft=false}={}){
  const ownCard=typeof user?.id==='string'&&Boolean(user.id)&&card?.authorId===user.id&&typeof card.id==='string'&&card.id?card:null;
  let current;
  if(ownCard){
    const href='#/card/'+encodeURIComponent(ownCard.id),count=Array.isArray(ownCard.works)?ownCard.works.length:0;
    const share=shareURL?`<button type="button" class="tool-item" aria-label="${esc(t('分享名片'))}" data-share-url="${esc(shareURL)}" data-share-title="${esc(ownCard.name)}" data-share-text="${esc(shareText||t('看看我在 TryMe 制作的名片吧！'))}">${tool('share','分享')}</button>`:'';
    current=`<section class="card-workspace-current" aria-labelledby="card-workspace-current-title"><a class="card-workspace-stage" href="${esc(href)}" aria-label="${esc(t('查看名片'))}">${creatorCardPreview(ownCard,{esc,safeCover})}</a><div class="card-workspace-current-copy"><p class="card-workspace-eyebrow">${t('当前名片')}</p><h2 id="card-workspace-current-title">${esc(ownCard.name)}</h2>${ownCard.headline||ownCard.bio?`<p class="card-workspace-card-intro">${esc(ownCard.headline||ownCard.bio)}</p>`:''}<p class="card-workspace-card-meta">${esc(t('名片中有 {count} 件作品',{count:localeNumber(count)}))}</p><div class="card-workspace-actions card-tools" role="group" aria-label="${esc(t('名片操作'))}">
      <a class="tool-item" aria-label="${esc(t('查看名片'))}" href="${esc(href)}">${tool('view','查看')}</a>
      ${share}
      <a class="tool-item" aria-label="${esc(t('编辑名片'))}" href="#/cards/me?editCard=${encodeURIComponent(ownCard.id)}">${tool('edit','编辑')}</a>
      <details class="draft-more current-card-more">
        <summary class="tool-item" aria-label="${esc(t('更多操作'))}"><svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="16" cy="10" r="1.6"/></svg></summary>
        <div class="draft-options"><button type="button" class="draft-remove" data-delete-card="${esc(ownCard.id)}" data-card-name="${esc(ownCard.name)}">${t('删除名片')}</button></div>
      </details>
      </div>${hasDraft?`<aside class="card-workspace-draft"><div><strong>${t('继续你的草稿')}</strong><p>${t('制作中的草稿不会改变这张已保存的名片。')}</p></div><a class="text-link" href="#/cards/me">${t('继续草稿')}</a></aside>`:''}</div></section>`;
  }else{
    current=`<section class="card-workspace-current card-workspace-empty" aria-labelledby="card-workspace-current-title"><div class="card-workspace-stage" aria-hidden="true"><span class="card-workspace-blank-card"><span>TRYME</span><i></i><i></i><b>＋</b></span></div><div class="card-workspace-current-copy"><h2 id="card-workspace-current-title">${t('制作你的第一张名片')}</h2><p class="card-workspace-empty-description">${t('选几件自己的作品，制作一张名片。保存后，你的名片就会出现在这里。')}</p>${hasDraft?`<p class="card-workspace-draft-note">${t('你有一份未完成的名片草稿。')}</p>`:''}<div class="card-workspace-actions"><a class="button primary" href="#/cards/me">${t(hasDraft?'继续草稿':'制作名片')}</a><a class="button quiet" href="#/publish">${t('发布作品')}</a></div></div></section>`;
  }
  return `<header class="card-workspace-heading"><h1>${t('我的名片')}</h1>
    ${inboxLink?`<div class="card-archives"><a class="draft-nav" href="#/cards?history=1"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5v5h5M3.3 10A9 9 0 1 1 4 16M12 7v5l3 2"/></svg>${t('历史版本')}</a><a class="draft-nav" href="#/cards?inbox=1"><svg class="draft-tray" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g><rect x="5" y="3" width="14" height="11" rx="2"/><path d="M8 7h5M8 10h8"/></g><path fill="var(--surface)" d="M3 12h5l2 3h4l2-3h5v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>${t('草稿箱')}</a></div>`:''}
  </header>${current}`;
}
