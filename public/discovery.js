import {FEED_CARDS_ENABLED} from './feed-policy.js';
import {feedCardTile,feedItemKey} from './feed-card.js';
import {WORK_CATEGORIES} from './work-categories.js';
import { mountFeedLayout } from './feed-layout.js';
import { mountFeedImpressions } from './feed-impressions.js';
import { createFeedMediaRefresh, mergeGeneratedMedia } from './feed-media-refresh.js';
import { emptyState, loadingMark } from './empty-state.js';
import { t, getLocale, registerMessages } from './i18n.js';
import './discovery-messages.js';
import './experience.messages.js';
import { mountFeedShelves, clearFeedShelves, isShelfView } from './feed-shelves.js';
import { mountFeedDots } from './feed-dots.js';
registerMessages({'还没有公开名片':'No public cards yet','关注的人还没有公开名片':'No public cards from followed creators yet'});

// Page-sized server queries; keep the current visit when returning from a work.
const visits = new Map();
// Feed categories: 游戏 first, then 网站灵感. 趣味互动 is no longer a Feed category.
const FEED_CATEGORY_ORDER = ['game','website'];
// 看全部 shows its works a page at a time, with numbers; every other list keeps 加载更多.
const PAGE_SIZE = 12, MAX_PAGE = 1000;
const pageParam = value => { const page = Number(value); return Number.isInteger(page) && page > 1 && page <= MAX_PAGE ? String(page) : undefined; };
// The first and last page, the current one and its neighbours; a gap stands for two or more pages left out.
export function pageNumbers(current, count) {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  let from = Math.max(2, current - 1), to = Math.min(count - 1, current + 1);
  if (current <= 4) { from = 2; to = 5; }
  if (current >= count - 3) { from = count - 4; to = count - 1; }
  return [1, ...(from > 2 ? ['…'] : []), ...Array.from({ length: to - from + 1 }, (_, i) => from + i), ...(to < count - 1 ? ['…'] : []), count];
}
export function clearDiscovery(){ visits.clear(); clearFeedShelves(); }
export function updateDiscoveryWork(id,patch){for(const visit of visits.values())visit.works=visit.works.map(work=>work.type!=='card'&&work.id===id?{...work,...patch}:work);}
export async function mountDiscovery(root, options) {
  const { api, esc, workTile, workHero, syncSocial, userId, authorId = '', authorCard = null, worksOnly = false, mixed = false, initial = {}, onQuery, restoreScroll, onSignIn, search = null, shelves = false, dots = mountFeedDots } = options;
  const guest=!userId;
  const screen=shelves&&globalThis.matchMedia?.('(max-width: 720px)');
  const compact=()=>Boolean(screen?.matches);
  const desktopHome=()=>shelves&&!compact()&&isShelfView(query);
  // The Feed has no order menu: its pages follow 推荐, so an old link's order or 只看关注 is not kept.
  const fixed=shelves?{sort:'recommended',following:'0'}:{};
  // 看全部 is one category at a time; a link to 看全部 without one opens 游戏, the first tab.
  if(shelves&&initial.view==='all'&&!FEED_CATEGORY_ORDER.includes(initial.category))fixed.category=FEED_CATEGORY_ORDER[0];
  let query={q:initial.q||'',source:'all',category:FEED_CATEGORY_ORDER.includes(initial.category)?initial.category:'all',sort:['recommended','newest','likes','comments'].includes(initial.sort)?initial.sort:authorId?'newest':'recommended',following:!authorId&&initial.following==='1'?'1':'0',...shelves&&initial.view==='all'?{view:'all',...pageParam(initial.page)?{page:pageParam(initial.page)}:{}}:{},...fixed};
  const paged=()=>shelves&&!compact()&&query.view==='all',currentPage=()=>Number(query.page||1),offset=()=>paged()?(currentPage()-1)*PAGE_SIZE:0;
  // When card discovery is enabled, the Feed has works and creator-card views; phase one keeps only works.
  // The former mixed "全部内容" view is no longer offered; a link that still asks for it opens works.
  if(mixed&&!authorId)query.type=FEED_CARDS_ENABLED&&initial.type==='cards'&&query.category==='all'&&!['likes','comments'].includes(query.sort)?'cards':'works';
  let works=[],cursor=null,total=0,pending=false,loaded=false,error='',request=0,timer,slowTimer,slow=false,controller=null,composing=false,disposed=false;
  let grid=null,layout=null,impressions=null,tileState=new Map(),restored=false,pagerHTML='';
  let mediaPages=[];
  const alive=()=>!disposed&&root.isConnected;
  const cacheKey=()=>JSON.stringify([FEED_CARDS_ENABLED,userId,authorId,compact(),query]);
  const mediaRefresh=createFeedMediaRefresh({api,getWorks:()=>works,onMedia:fresh=>{
    if(!alive()||pending)return;
    const byId=new Map(fresh.map(work=>[work.id,work]));let changed=false;
    works=works.map(work=>{
      const tile=tileState.get(feedItemKey(work))?.element;
      if(tile?.contains?.(document.activeElement))return work;
      const next=mergeGeneratedMedia(work,byId.get(work.id));if(next!==work)changed=true;return next;
    });
    if(changed){const cached=visits.get(cacheKey());if(cached)cached.works=[...works];draw();}
  }});
  const resumeMedia=()=>{if(alive())mediaRefresh.wake();};
  document.addEventListener?.('visibilitychange',resumeMedia);
  const authorName=authorCard?.name||t('创作者');
  const sortOptions=[['recommended','推荐'],['newest','最新发布'],['likes','最多点赞'],['comments','最多讨论']];
  const sortLabel=()=>t(sortOptions.find(([id])=>id===query.sort)[1]);
  // The menu holds the order and the 只看关注 scope; its button names both. The creator-card view has no order.
  const sortSummary=()=>query.type==='cards'?t(query.following==='1'?'只看关注':'全部'):query.following==='1'?t('{sort} · 关注',{sort:sortLabel()}):sortLabel();
  const chevron='<svg class="sort-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg>';
  const check='<svg class="sort-check" viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8"/></svg>';
  root.innerHTML=authorId?`<a class="back" href="#/cards">${t('← 名片')}</a><div class="author-heading"><span class="large-avatar" aria-hidden="true">${esc([...authorName][0])}</span><div><h1 id="author-name">${esc(authorName)}</h1>${authorCard?.bio?`<p>${esc(authorCard.bio)}</p>`:''}</div>${authorCard?`<a class="button" href="#/card/${encodeURIComponent(authorCard.id)}">${t('查看名片')}</a>`:''}</div>`:`${shelves?`<button type="button" class="feed-back" data-feed-home>${t('← 发现')}</button>`:''}<div class="feed-controls feed-toolbar"><h1 class="skip-label" id="feed-title">${t(mixed?'发现内容':'发现作品')}</h1>${mixed&&FEED_CARDS_ENABLED?`<div class="feed-types" role="group" aria-label="${esc(t('内容类型'))}">${[['works','作品'],['cards','名片']].map(([type,label])=>`<button type="button" class="filter" data-feed-type="${type}" aria-pressed="${query.type===type}">${t(label)}</button>`).join('')}</div>`:''}<div class="filters" aria-label="${esc(t('作品类型'))}">${shelves?'':`<button class="filter ${query.category==='all'?'active':''}" data-filter="all" aria-pressed="${query.category==='all'}">${t('全部')}</button>`}${FEED_CATEGORY_ORDER.map(id=>WORK_CATEGORIES.find(category=>category.id===id)).map(({id,short})=>`<button class="filter ${query.category===id?'active':''}" data-filter="${id}" aria-pressed="${query.category===id}">${t(short)}</button>`).join('')}</div>${shelves?'':`<div class="feed-sort"><details class="feed-sort-menu" data-action-menu><summary id="work-sort" aria-label="${esc(t('作品排序：{sort}',{sort:sortSummary()}))}"><span id="work-sort-label">${esc(sortSummary())}</span>${chevron}</summary><div class="action-menu-panel feed-sort-options" role="group" aria-label="${esc(t('作品排序'))}">${sortOptions.map(([id,label])=>`<button type="button" data-sort="${id}" aria-pressed="${query.sort===id}"><span>${t(label)}</span>${check}</button>`).join('')}<span class="feed-sort-divider" role="separator"></span><button type="button" class="feed-following" data-feed-scope="1" aria-pressed="${query.following==='1'}"><span>${t('只看关注')}</span>${check}</button></div></details></div>`}</div>`;
  if(worksOnly)root.innerHTML='';

  root.insertAdjacentHTML('beforeend',`${shelves?'<section class="feed-shelves" hidden></section>':''}<div id="discovery-results"></div><p class="feed-status" role="status" aria-live="polite"></p><div class="feed-pagination"><button class="button" id="load-works" hidden>${t('加载更多')}</button><nav class="feed-pages" aria-label="${esc(t('页码'))}" hidden></nav></div>`);
  const results=root.querySelector('#discovery-results'),status=root.querySelector('.feed-status'),more=root.querySelector('#load-works'),pager=root.querySelector('.feed-pages');
  // Every page of the Feed (the front page and the ones behind 看全部) wears the card's dot matrix: dust behind it,
  // a halo round a work, and the city at its foot. feed-dots.js draws them; without it the pages are the same pages.
  root.classList?.toggle('feed-dots',shelves);
  if(shelves)root.insertAdjacentHTML('beforeend','<div class="feed-city" aria-hidden="true"><canvas></canvas></div>');
  let stopDots=()=>{};
  if(shelves)try{stopDots=dots(root)||stopDots;}catch{/* decoration only */}
  // The front page has no categories or order; 看全部 opens the page that has them.
  const browse=next=>{change({category:'all',source:'all',view:'all',...mixed?{type:'works'}:{},...next});window.scrollTo?.({top:0});};
  const shelfPanel=shelves?mountFeedShelves(root.querySelector('.feed-shelves'),{api,guest,userId,workTile,workHero,syncSocial,esc,onCategory:id=>browse({category:id}),onReady:(ready,{pending:waiting=false}={})=>{root.classList.toggle('feed-home-ready',ready);root.classList.toggle('feed-home-pending',waiting);if(!ready&&!waiting&&desktopHome()&&!loaded&&!pending)void load(false,true);}}):null;
  function resetLayout(){impressions?.dispose();impressions=null;layout?.dispose();layout=null;grid=null;tileState.clear();}
  function createTile(work,index){
    const template=document.createElement('template');template.innerHTML=(work.type==='card'?feedCardTile(work,{esc}):workTile(work,{social:!guest,feed:true})).trim();
    const tile=template.content.firstElementChild;if(work.type==='card')tile.dataset.cardId=work.id;else tile.dataset.workId=work.id;tile.setAttribute('role','listitem');tile.setAttribute('aria-posinset',String(offset()+index+1));tile.setAttribute('aria-setsize',String(total));
    if(!restored&&!tileState.has(feedItemKey(work))){tile.classList.add('feed-arriving');tile.style.setProperty('--enter-index',Math.min(index%12,5));}
    return tile;
  }
  function draw(){
    if(!alive())return;
    results.setAttribute('aria-busy',String(pending));
    const count=root.querySelector('.feed-count');if(count)count.hidden=!loaded||!works.length;
    more.setAttribute('aria-busy',String(pending));
    status.textContent=error||(pending?t(slow?'还在加载，请稍候或重试。':'正在加载作品…'):'');
    status.classList.toggle('skip-label',!error);
    if(!loaded){
      resetLayout();
      if(error)results.innerHTML=`<div class="empty-state"><h2>${t('暂时没能加载作品')}</h2><button class="button" data-retry>${t('重试')}</button></div>`;
      else {
        if(!results.querySelector('.feed-skeleton'))results.innerHTML=`<div class="feed-loading-caption">${loadingMark()}<span class="feed-wait-text"></span><button class="button quiet small" data-retry hidden>${t('重试')}</button></div><div class="store-grid feed-skeleton" aria-hidden="true">${Array.from({length:8},()=>'<div class="skeleton-work"><div></div><span></span></div>').join('')}</div>`;
        results.querySelector('.feed-wait-text').textContent=t(slow?'还在加载，请稍候或重试。':'正在加载作品…');
        results.querySelector('[data-retry]').hidden=!slow;
      }
      more.hidden=true;pager.hidden=true;return;
    }
    if(!works.length){
      resetLayout();const filtered=Boolean(query.q)||query.category!=='all';const cardsView=mixed&&query.type==='cards';
      results.innerHTML=emptyState({
        kind:filtered?'search':cardsView?'cards':'works',
        title:t(filtered?(cardsView?'没有找到名片':'没有找到作品'):authorId?'还没有公开作品':cardsView?(query.following==='1'?'关注的人还没有公开名片':'还没有公开名片'):query.following==='1'?'关注的人还没有公开作品':'还没有作品'),
        // The Feed says it in one line with one way out: no drawing, no explanation.
        art:false,
        action:filtered?`<button class="button primary" data-clear>${t('清除筛选')}</button>`:authorId?'':cardsView?`<a class="button primary" href="#/feed">${t('去看作品')}</a>`:query.following==='1'?`<a class="button primary" href="#/feed">${t('发现作品')}</a>`:`<a class="button primary" href="#/publish">${t('发布作品')}</a>`,
      });
      more.hidden=true;pager.hidden=true;return;
    }
    if(!grid){
      results.innerHTML=`${authorId||worksOnly?`<div class="catalog-heading">${authorId?`<h2>${t('全部作品')}</h2>`:''}<span class="feed-count"></span></div>`:''}<div class="store-grid feed-grid" role="list" aria-label="${esc(t(mixed?'发现内容列表':'作品列表'))}"></div>`;
      grid=results.querySelector('.feed-grid');
    }
    const resultCount=root.querySelector('.feed-count');if(resultCount){resultCount.hidden=false;resultCount.textContent=mixed&&query.type==='cards'?(total===1?t('1 张名片'):t('{count} 张名片',{count:total.toLocaleString(getLocale())})):total===1?t('1 件作品'):t('{count} 件作品',{count:total.toLocaleString(getLocale())});}
    const nextIds=new Set(works.map(feedItemKey));let changed=false;
    for(const [id,record] of tileState)if(!nextIds.has(id)){record.element.remove();tileState.delete(id);changed=true;}
    works.forEach((work,index)=>{
      const signature=JSON.stringify(work),existing=tileState.get(feedItemKey(work));let tile=existing?.element;
      if(!tile||existing.signature!==signature){const next=createTile(work,index);if(tile)tile.replaceWith(next);tile=next;tileState.set(feedItemKey(work),{element:tile,signature});changed=true;}
      tile.setAttribute('aria-posinset',String(offset()+index+1));tile.setAttribute('aria-setsize',String(total));
      if(grid.children[index]!==tile){grid.insertBefore(tile,grid.children[index]||null);changed=true;}
    });
    if(!layout)layout=mountFeedLayout(grid,{host:root});else if(changed)layout.refresh();
    if(!guest&&!authorId&&query.following!=='1'){if(!impressions)impressions=mountFeedImpressions(grid,{api,userId,sort:query.sort,host:root});else impressions.refresh();}
    more.hidden=paged()||!cursor;more.disabled=pending;more.textContent=t(pending?'正在加载…':error?'重试加载':'加载更多');
    const pages=Math.min(Math.ceil(total/PAGE_SIZE),MAX_PAGE);pager.hidden=!paged()||pages<=1;
    if(!pager.hidden){const html=pagerMarkup(currentPage(),pages);if(html!==pagerHTML){pager.innerHTML=html;pagerHTML=html;}}
  }
  // Numbers only: the pages beside the current one are always shown, so they are the steps back and forward.
  function pagerMarkup(current,count){
    return pageNumbers(current,count).map(page=>page==='…'?'<span class="feed-page-gap" aria-hidden="true">…</span>':`<button type="button" data-page="${page}"${page===current?' aria-current="page"':''} aria-label="${esc(t('第 {page} 页',{page}))}">${page}</button>`).join('');
  }
  async function load(append=false,fallback=false){
    if(desktopHome()&&!fallback)return;
    if(append&&(pending||!cursor))return;
    if(!append){mediaRefresh.reset();mediaPages=[];}
    controller?.abort();controller=new AbortController();clearTimeout(slowTimer);
    const version=++request,requestedAt=performance.now(),key=cacheKey();pending=true;slow=false;error='';draw();
    slowTimer=setTimeout(()=>{if(alive()&&version===request&&pending){slow=true;draw();}},6500);
    const params=new URLSearchParams({...query,limit:String(PAGE_SIZE)});if(authorId)params.set('author',authorId);if(append)params.set('cursor',cursor);
    if(compact())params.delete('page');
    if(shelves&&!query.q&&query.sort==='recommended')params.set('device',compact()?'mobile':'desktop');
    if(guest)params.delete('following');params.delete('view');
    try{
      const data=await api((guest?'/api/public/discover?':'/api/discover?')+params,{signal:controller.signal});if(!alive()||version!==request)return;
      const incoming=FEED_CARDS_ENABLED?(data.items||data.works):data.works;
      if(!guest)incoming.filter(work=>work.type!=='card').forEach(work=>syncSocial(work,requestedAt));
      if(append){const ids=new Set(works.map(feedItemKey));works.push(...incoming.filter(work=>{const key=feedItemKey(work);if(ids.has(key))return false;ids.add(key);return true;}));}else works=[...new Map(incoming.map(work=>[feedItemKey(work),work])).values()];
      cursor=data.nextCursor;total=data.total;loaded=true;
      // Works were taken down since this page's link was made: show the last page there is.
      const last=Math.ceil(total/PAGE_SIZE);if(paged()&&!append&&!works.length&&last>0&&last<currentPage()){change({page:pageParam(last)});return;}
      if(authorId&&!authorCard&&!worksOnly&&works[0]){root.querySelector('#author-name').textContent=works[0].authorName;root.querySelector('.large-avatar').textContent=[...(works[0].authorName||t('创作者'))][0];}
      const mediaURL=(guest?'/api/public/discover?':'/api/discover?')+params;
      mediaPages.push({url:mediaURL,ids:data.works.map(work=>work.id)});mediaRefresh.watch(mediaURL,data.works);
      visits.delete(key);visits.set(key,{works:[...works],cursor,total,mediaPages:[...mediaPages],at:Date.now()});while(visits.size>8)visits.delete(visits.keys().next().value);
    }catch(e){if(alive()&&version===request)error=t(e.message);}
    finally{if(alive()&&version===request){clearTimeout(slowTimer);pending=false;slow=false;draw();}}
  }
  function updateTypeControls(){
    root.querySelectorAll('[data-feed-type]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.feedType===query.type)));
    root.querySelectorAll('[data-sort],.feed-sort-divider').forEach(item=>item.hidden=query.type==='cards');
    root.querySelectorAll('[data-feed-scope]').forEach(button=>button.setAttribute('aria-pressed',String(query.following==='1')));
    const filters=root.querySelector('.filters');if(filters)filters.hidden=mixed&&query.type!=='works';
    const label=root.querySelector('#work-sort-label');if(label)label.textContent=sortSummary();
    root.querySelector('#work-sort')?.setAttribute('aria-label',t('作品排序：{sort}',{sort:sortSummary()}));
    root.querySelectorAll('[data-sort]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.sort===query.sort)));
    if(shelves){
      // 看全部 shows ← 发现 and the tabs; the page title is for screen readers, since the selected tab says it.
      root.classList.toggle('phone-feed',compact());
      root.querySelectorAll('[data-phone-feed]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.phoneFeed===query.category)));
      const home=isShelfView(query),title=root.querySelector('#feed-title');
      root.classList.toggle('feed-home',home);
      title.textContent=home?t(mixed?'发现内容':'发现作品'):query.category==='all'?t('全部作品'):t(WORK_CATEGORIES.find(category=>category.id===query.category).short);
    }
  }
  if(shelves&&root.prepend){
    const tabs=document.createElement('div');
    tabs.className='phone-feed-tabs';
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label',t('作品类型'));
    tabs.innerHTML=['all','game','website'].map(id=>{
      const label=id==='all'?(getLocale()==='en'?'For you':'推荐'):t(WORK_CATEGORIES.find(item=>item.id===id).short);
      return `<button type="button" data-phone-feed="${id}">${esc(label)}</button>`;
    }).join('');
    root.prepend?.(tabs);
    tabs.onclick=event=>{
      const id=event.target.closest('button')?.dataset.phoneFeed;
      if(!id||id===query.category)return;
      change({category:id,view:id==='all'?'':'all',type:'works'});
      window.scrollTo({top:0});
    };
  }
  updateTypeControls();
  shelfPanel?.update(compact()?{...query,view:'all'}:query);
  if(mixed&&!FEED_CARDS_ENABLED&&initial.type&&initial.type!=='works')onQuery?.(query);
  function change(next){
    clearTimeout(timer);restored=false;query={...query,...(search?{q:search.value}:{}),...next};query.q=query.q.trim();if(query.view!=='all')delete query.view;
    // Any other change starts again at page 1.
    if(!('page' in next)||!query.page||!paged())delete query.page;
    onQuery(query);request++;controller?.abort();clearTimeout(slowTimer);loaded=false;works=[];cursor=null;total=0;pending=false;
    root.querySelectorAll('[data-filter]').forEach(button=>{const selected=button.dataset.filter===query.category;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));});updateTypeControls();shelfPanel?.update(compact()?{...query,view:'all'}:query);load();
  }
  // The search box lives in the site header and outlives this panel, so its listeners go with dispose().
  const listeners=new AbortController(),{signal}=listeners;
  screen?.addEventListener?.('change',()=>{
    resetLayout();
    // Desktop shelves may skip the results request. Never retain tiles from the other viewport.
    results.replaceChildren();
    change({});
  },{signal});
  const endObserver=screen&&typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    if(compact()&&alive()&&!error&&entries.some(e=>e.isIntersecting))void load(true);
  },{rootMargin:'300px'}):null;
  endObserver?.observe(more);
  if(search)search.value=query.q;
  const schedule=()=>{if(composing)return;clearTimeout(timer);timer=setTimeout(()=>{if(alive())change({q:search.value});},250);};
  search?.addEventListener('input',schedule,{signal});search?.addEventListener('compositionstart',()=>composing=true,{signal});search?.addEventListener('compositionend',()=>{composing=false;schedule();},{signal});
  const sortMenu=root.querySelector('.feed-sort-menu'),sortTrigger=root.querySelector('#work-sort');
  root.querySelectorAll('[data-sort]').forEach(button=>button.addEventListener('click',()=>{
    sortMenu.open=false;sortTrigger.focus();
    // Reselecting the current order is a dismissal, not another network request.
    if(button.dataset.sort===query.sort)return;
    change({sort:button.dataset.sort,...mixed&&['likes','comments'].includes(button.dataset.sort)?{type:'works'}:{}});
    root.querySelector('#work-sort-label').textContent=sortSummary();
    sortTrigger.setAttribute('aria-label',t('作品排序：{sort}',{sort:sortSummary()}));
    root.querySelectorAll('[data-sort]').forEach(option=>option.setAttribute('aria-pressed',String(option.dataset.sort===query.sort)));
  }));
  // "全部作品" is a real choice: picking it again does nothing. Picking the active category again still returns to it.
  root.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{
    const id=button.dataset.filter;if(id==='all'&&query.category==='all')return;
    // On the Feed one category is always picked, so picking it again does nothing.
    if(shelves&&id===query.category)return;
    change({category:id==='all'||query.category===id?'all':id,source:'all',...shelves?{view:'all'}:{},...mixed?{type:'works'}:{}});
  }));
  root.querySelectorAll('[data-feed-type]').forEach(button=>button.addEventListener('click',()=>change({type:button.dataset.feedType,category:'all',sort:['likes','comments'].includes(query.sort)?'recommended':query.sort})));
  root.querySelectorAll('[data-feed-scope]').forEach(button=>button.addEventListener('click',()=>{
    if(sortMenu){sortMenu.open=false;sortTrigger?.focus();}
    if(guest&&button.dataset.feedScope==='1'){onSignIn?.();return;}
    const following=query.following==='1'?'0':'1';
    button.setAttribute('aria-pressed',String(following==='1'));
    change({following});
  }));
  root.querySelector('[data-feed-home]')?.addEventListener('click',()=>{if(search)search.value='';change({q:'',category:'all',source:'all',sort:'recommended',following:'0',view:'',...mixed?{type:'works'}:{}});window.scrollTo?.({top:0});});
  results.addEventListener('click',event=>{if(event.target.closest('[data-retry]'))load(false,true);if(event.target.closest('[data-clear]')){if(search)search.value='';change({q:'',source:'all',category:'all'});}});
  more.addEventListener('click',()=>load(true,true));
  pager.addEventListener('click',event=>{
    const button=event.target.closest('[data-page]');if(!button||button.disabled||button.getAttribute('aria-current')==='page')return;
    change({page:pageParam(button.dataset.page)});window.scrollTo?.({top:0});
    // The button goes while the page loads: the list keeps the keyboard where the new works start.
    results.setAttribute('tabindex','-1');results.focus?.({preventScroll:true});
  });
  const cached=visits.get(cacheKey());
  if(cached){restored=true;works=[...cached.works];cursor=cached.cursor;total=cached.total;mediaPages=[...(cached.mediaPages||[])];loaded=true;if(authorId&&!authorCard&&!worksOnly&&works[0]){root.querySelector('#author-name').textContent=works[0].authorName;root.querySelector('.large-avatar').textContent=[...(works[0].authorName||t('创作者'))][0];}draw();for(const page of mediaPages)mediaRefresh.watch(page.url,works.filter(work=>page.ids.includes(work.id)));requestAnimationFrame(()=>{if(alive())restoreScroll();});}
  // Return disposal immediately, including while the first request is pending.
  else void load();
  return {dispose(){if(disposed)return;disposed=true;listeners.abort();endObserver?.disconnect();stopDots();shelfPanel?.dispose();request++;controller?.abort();mediaRefresh.dispose();document.removeEventListener?.('visibilitychange',resumeMedia);clearTimeout(timer);clearTimeout(slowTimer);resetLayout();}};
}
