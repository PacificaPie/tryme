import test from 'node:test';
import assert from 'node:assert/strict';
import {mountFeedShelves,isShelfView,clearFeedShelves} from '../public/feed-shelves.js';

const settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
const works=(prefix,count)=>Array.from({length:count},(_,i)=>({id:`${prefix}-${i}`,name:`${prefix} ${i}`}));
function host(){
  const listeners=[];
  return {html:'',hidden:false,listeners,grids:[],
    set innerHTML(value){this.html=value;this.grids=[...value.matchAll(/data-feed-sort="([^"]+)"/g)].map(match=>({dataset:{feedSort:match[1]}}));},get innerHTML(){return this.html;},
    querySelectorAll(selector){return selector==='[data-feed-sort]'?this.grids:[];},addEventListener(type,handler){listeners.push(handler);},removeEventListener(type,handler){listeners.splice(listeners.indexOf(handler),1);}};
}
function mount(responses,{guest=true}={}){
  clearFeedShelves();
  const calls=[],picked=[],synced=[],observed=[],ready=[],target=host();
  const api=url=>{calls.push(url);const params=new URLSearchParams(url.split('?')[1]);return Promise.resolve({works:responses[params.get('sort')==='likes'?'featured':params.get('category')]||[]});};
  const panel=mountFeedShelves(target,{api,guest,userId:guest?null:'viewer-a',esc:String,workTile:(work,options)=>`<article data-work="${work.id}" data-options='${JSON.stringify(options)}'></article>`,workHero:work=>`<article data-hero="${work.id}"></article>`,syncSocial:work=>synced.push(work.id),onCategory:id=>picked.push(id),onReady:value=>ready.push(value),impressions:(grid,options)=>{const observer={grid,options,disposed:false,dispose(){this.disposed=true;}};observed.push(observer);return observer;}});
  return {panel,target,calls,picked,synced,observed,ready};
}
const base={q:'',category:'all',sort:'recommended',following:'0',type:'works'};

test('shelves are the Feed front page only: any category, search, order, following or 看全部 hides them',()=>{
  assert.equal(isShelfView(base),true);
  for(const change of [{category:'game'},{q:'rain'},{sort:'newest'},{following:'1'},{type:'cards'},{view:'all'}])assert.equal(isShelfView({...base,...change}),false,JSON.stringify(change));
});

test('本周最受欢迎 turns through the five most liked, then one row per category with 看全部',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',2),website:works('web',8),other:works('fun',8)});
  f.panel.update(base);await settle();
  assert.equal(f.calls.length,3,'Most liked, 网站灵感 and 游戏');assert(f.calls.every(url=>url.startsWith('/api/public/discover?')),'Guests read the public endpoint');
  assert(f.calls.some(url=>/sort=likes/.test(url)&&/limit=5/.test(url)));
  const html=f.target.innerHTML;
  assert.match(html,/本周最受欢迎/);assert.equal((html.match(/data-hero="hot-/g)||[]).length,5);assert.equal((html.match(/data-hero-dot=/g)||[]).length,5);
  assert.match(html,/class="feed-hero-track" data-feed-sort="likes"/,'Slides are counted under their own ranking');
  assert.match(html,/data-shelf-category="website"/);assert.doesNotMatch(html,/data-shelf-category="game"/,'A category with fewer than three works gets no row');
  assert.doesNotMatch(html,/data-shelf-category="other"/,'趣味互动 has no row');assert(!f.calls.some(url=>/category=other/.test(url)));
  assert.doesNotMatch(html,/feed-shelf-all|全部作品/,'The front page ends with the rows; everything else is under 看全部');assert.match(html,/"feed":true/);assert.deepEqual(f.ready,[true]);
  assert.equal(f.observed.length,0,'Anonymous readers do not submit impressions');
  f.target.listeners[0]({target:{closest:selector=>selector==='[data-shelf-category]'?{dataset:{shelfCategory:'website'}}:null}});
  assert.deepEqual(f.picked,['website']);
  f.panel.dispose();
});

test('a filtered view hides the shelves without another request; signed-in reads sync like state',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',3)},{guest:false});
  f.panel.update(base);await settle();
  assert(f.calls.every(url=>url.startsWith('/api/discover?')));assert.equal(f.synced.length,8);
  const before=f.calls.length;f.panel.update({...base,category:'game'});
  assert.equal(f.target.hidden,true);assert.equal(f.calls.length,before);
  f.panel.dispose();
});

test('too little content renders nothing rather than half-empty shelves',async()=>{
  const f=mount({featured:works('hot',2),game:works('game',1)});
  f.panel.update(base);await settle();
  assert.equal(f.target.innerHTML,'');assert.deepEqual(f.ready,[false],'With nothing to show, the plain grid stays');
  f.panel.dispose();
});

test('shelf impressions use their actual ranking and stop on hide, replacement and disposal',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',3),website:works('web',3)},{guest:false});
  f.panel.update(base);await settle();
  assert.deepEqual(f.observed.map(observer=>observer.options.sort),['likes','recommended','recommended']);
  assert(f.observed.every(observer=>observer.options.userId==='viewer-a'&&observer.options.host===f.target&&!observer.disposed));
  f.panel.update({...base,q:'filtered'});
  assert(f.observed.every(observer=>observer.disposed),'A hidden shelf cannot finish a visibility timer');
  f.panel.update(base);await settle();
  assert.equal(f.observed.filter(observer=>!observer.disposed).length,3,'Cached shelves are observed again');
  f.panel.update(base);await settle();
  assert.equal(f.observed.filter(observer=>!observer.disposed).length,3,'Replacing tiles disposes the previous observers');
  f.panel.dispose();assert(f.observed.every(observer=>observer.disposed));assert.equal(f.target.listeners.length,0);
});

test('本周最受欢迎 needs three works; with fewer it is left out and the rows still show',async()=>{
  const f=mount({featured:works('hot',2),game:works('game',3)});
  f.panel.update(base);await settle();
  assert.doesNotMatch(f.target.innerHTML,/feed-hero/);assert.match(f.target.innerHTML,/data-shelf-category="game"/);
  f.panel.dispose();
});

test('rows follow the Feed tabs: 网站灵感, then 游戏',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',3),website:works('web',3)});
  f.panel.update(base);await settle();
  const html=f.target.innerHTML;
  assert(html.indexOf('data-shelf-category="website"')<html.indexOf('data-shelf-category="game"'));
  f.panel.dispose();
});

// The redesigned front page: the cover fills the banner under a dark veil (no colour taken from the cover),
// the list's name sits on the banner, and each row moves a screenful at a time with two arrows.
test('the banner names itself, tells each slide its place, and every row has arrows beside 看全部',async()=>{
  clearFeedShelves();
  const places=[],target=host(),picked=[];
  const panel=mountFeedShelves(target,{api:url=>{const params=new URLSearchParams(url.split('?')[1]);return Promise.resolve({works:params.get('sort')==='likes'?works('hot',5):works(params.get('category'),8)});},guest:true,userId:null,esc:String,
    workTile:work=>`<article data-work="${work.id}"></article>`,workHero:(work,index)=>{places.push([work.id,index]);return `<article data-hero="${work.id}"></article>`;},syncSocial(){},onCategory:id=>picked.push(id),impressions(){throw new Error('guests are not observed');}});
  panel.update(base);await settle();
  const html=target.innerHTML;
  assert.deepEqual(places,[['hot-0',0],['hot-1',1],['hot-2',2],['hot-3',3],['hot-4',4]]);
  assert.match(html,/<section class="feed-hero" aria-labelledby="feed-hero-title"><div class="feed-hero-frame"><h2 id="feed-hero-title" class="feed-hero-label">本周最受欢迎<\/h2>/);
  assert.equal((html.match(/<h2/g)||[]).length,3,'One heading for the banner and one per row');
  for(const id of ['website','game']){
    const row=html.slice(html.indexOf(`<section class="feed-shelf feed-shelf--${id}"`));
    assert.match(row,new RegExp(`^<section class="feed-shelf feed-shelf--${id}" aria-labelledby="shelf-${id}"><div class="feed-shelf-head"><h2 id="shelf-${id}">[^<]+</h2><div class="feed-shelf-tools"><button type="button" class="feed-shelf-step" data-shelf-step="-1" aria-label="上一组" disabled><svg[^>]*><path d="[^"]+"/></svg></button><button type="button" class="feed-shelf-step" data-shelf-step="1" aria-label="下一组"><svg[^>]*><path d="[^"]+"/></svg></button><button type="button" class="feed-shelf-more" data-shelf-category="${id}"`),id);
  }
  // An arrow moves its own row by one screenful, in its own direction; 看全部 still opens the category.
  const moved=[],row={clientWidth:900,scrollBy:options=>moved.push(options)},shelf={querySelector:selector=>selector==='.feed-shelf-row'?row:null};
  const press=step=>target.listeners[0]({target:{closest:selector=>selector==='[data-shelf-step]'?{dataset:{shelfStep:step},closest:inner=>inner==='.feed-shelf'?shelf:null}:null}});
  press('1');press('-1');
  assert.deepEqual(moved,[{left:900,behavior:'smooth'},{left:-900,behavior:'smooth'}]);assert.deepEqual(picked,[]);
  target.listeners[0]({target:{closest:selector=>selector==='[data-shelf-category]'?{dataset:{shelfCategory:'game'}}:null}});
  assert.deepEqual(picked,['game']);
  panel.dispose();
});

test('the banner shows the cover itself under a dark veil; nothing reads or recolours the picture',async()=>{
  const {readFileSync}=await import('node:fs');
  const read=file=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
  const module=read('feed-shelves.js'),styles=read('surface.css'),site=read('site.js');
  assert.doesNotMatch(module,/getImageData|willReadFrequently|--t[hsl]\b/,'No colour is sampled from a cover any more');
  const block=styles.slice(styles.indexOf('/* Feed front page:'));
  assert.doesNotMatch(block,/mask-image|--t[hsl]\b|hsl\(var\(/,'The cover is not masked into a colour wash');
  assert.match(block,/\.feed-hero-art\{position:absolute;inset:0;display:block\}/,'The cover fills the banner');
  assert.match(block,/\.feed-hero-art::before\{background:linear-gradient\(90deg,#08080a 0%,/,'A near-black veil starts solid at the left edge');
  assert.match(block,/#08080a00 82%\)\}/,'and is gone before the right edge');
  // The veils sit above the picture and the video, and under the words and the small covers.
  assert.match(block,/\.feed-hero-art::before,\.feed-hero-art::after\{content:"";position:absolute;inset:0;z-index:1;pointer-events:none\}/);
  assert.match(block,/\.feed-hero-copy\{position:absolute;z-index:2;/);assert.match(block,/\.feed-hero-thumbs\{position:absolute;z-index:3;/);
  // The first slide is what the page opens on; the rest load when they are needed.
  const hero=site.slice(site.indexOf('function workHero('),site.indexOf('function workImage('));
  assert.match(hero,/function workHero\(work,index=0\)\{/);assert.match(hero,/\$\{index\?'loading="lazy"':'fetchpriority="high"'\}/);
  assert.match(hero,/<div class="feed-hero-foot"><a class="feed-hero-play" href="\$\{esc\(href\)\}">\$\{t\("查看作品"\)\} <span aria-hidden="true">↗<\/span><\/a>\$\{feedStats\(work\)\}<\/div>/);
  // Phones and reduced motion keep working: the line that times a turn is decoration only.
  assert.match(block,/@media\(prefers-reduced-motion:reduce\)\{\.feed-hero-progress\{display:none\}\}/);
  assert.match(block,/@media\(max-width:420px\)\{\.feed-shelves \.feed-grid\.feed-shelf-row\{margin-inline:-16px;padding-inline:16px;scroll-padding-inline:16px\}\}/,'A row never reaches past the page padding on a narrow phone');
  // A cover's edge is drawn over its picture (the picture is positioned, so an outline on the cover would sit under it),
  // faint dark on the light theme and faint light on the dark one, so a white screenshot still has an edge on a white page.
  assert.match(block,/\.feed-shelves\{--hero-ink:#08080a;--cover-edge:#0000001a\}\n:root\[data-theme="dark"\] \.feed-shelves\{--cover-edge:#ffffff1a\}/);
  assert.match(block,/\.feed-shelves \.work-tile \.cover::after\{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px var\(--cover-edge\);pointer-events:none\}/);
  const {t,setLocale}=await import('../public/i18n.js');
  setLocale('en');try{assert.equal(t('上一组'),'Previous');assert.equal(t('下一组'),'Next');}finally{setLocale('zh-CN');}
});
