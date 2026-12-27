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
function mount(responses,{guest=true,dotMatrix}={}){
  clearFeedShelves();
  const calls=[],picked=[],synced=[],observed=[],ready=[],target=host();
  const api=url=>{calls.push(url);const params=new URLSearchParams(url.split('?')[1]);return Promise.resolve({works:responses[params.get('sort')==='likes'?'featured':params.get('category')]||[]});};
  const panel=mountFeedShelves(target,{api,guest,userId:guest?null:'viewer-a',esc:String,workTile:(work,options)=>`<article data-work="${work.id}" data-options='${JSON.stringify(options)}'></article>`,workHero:work=>`<article data-hero="${work.id}"></article>`,syncSocial:work=>synced.push(work.id),onCategory:id=>picked.push(id),onReady:value=>ready.push(value),impressions:(grid,options)=>{const observer={grid,options,disposed:false,dispose(){this.disposed=true;}};observed.push(observer);return observer;},...(dotMatrix?{dotMatrix}:{})});
  return {panel,target,calls,picked,synced,observed,ready};
}
const base={q:'',category:'all',sort:'recommended',following:'0',type:'works'};

function delayedShelves(t){
  clearFeedShelves();
  const target=host(),calls=[],states=[];
  const panel=mountFeedShelves(target,{guest:true,userId:null,esc:String,workTile:work=>`<article data-work="${work.id}"></article>`,workHero:work=>`<article data-hero="${work.id}"></article>`,syncSocial(){},onCategory(){},onReady:(ready,state)=>states.push({ready,...state}),dotMatrix:()=>()=>{},
    api:(url,{signal})=>new Promise((resolve,reject)=>{calls.push({url,signal,resolve:works=>resolve({works}),reject});signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')));})});
  t.after(()=>panel.dispose());panel.update(base);return {panel,target,calls,states};
}

test('a ready banner is usable while a slow row waits, and a failed row does not remove it',async t=>{
  const f=delayedShelves(t);
  assert.deepEqual(f.states.at(-1),{ready:false,pending:true});
  f.calls[0].resolve(works('hot',5));await settle();
  assert.deepEqual(f.states.at(-1),{ready:true,pending:true});assert.match(f.target.innerHTML,/data-hero="hot-0"/);assert.match(f.target.innerHTML,/feed-shelf-placeholder/);
  f.calls[1].resolve(works('game',3));f.calls[2].reject(new Error('Offline'));await settle();
  assert.deepEqual(f.states.at(-1),{ready:true,pending:false});assert.match(f.target.innerHTML,/data-hero="hot-0"/);assert.match(f.target.innerHTML,/data-work="game-0"/);assert.doesNotMatch(f.target.innerHTML,/feed-shelf-placeholder/);
});

test('retry retains completed sections, aborts the old reads, and ignores a late response',async t=>{
  const f=delayedShelves(t);
  f.calls[0].resolve(works('hot',5));await settle();
  f.target.listeners[0]({target:{closest:selector=>selector==='[data-shelves-retry]'?{}:null}});
  assert(f.calls[1].signal.aborted);assert.equal(f.calls.length,6);assert.match(f.target.innerHTML,/data-hero="hot-0"/);
  f.calls[1].resolve(works('obsolete',5));await settle();assert.doesNotMatch(f.target.innerHTML,/obsolete/);
  f.calls[3].resolve(works('hot',5));f.calls[4].resolve(works('game',3));f.calls[5].resolve(works('web',3));await settle();
  assert.deepEqual(f.states.at(-1),{ready:true,pending:false});
});

test('a stalled shelf reaches a deadline and navigation cancels it without a late render',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=delayedShelves(t);t.mock.timers.tick(15000);await settle();
  assert(f.calls.every(call=>call.signal.aborted));assert.deepEqual(f.states.at(-1),{ready:false,pending:false});
  f.panel.update(base);const state=f.target.innerHTML;f.panel.update({...base,category:'game'});const count=f.states.length;
  f.calls.slice(3).forEach(call=>call.resolve(works('obsolete',5)));await settle();
  assert(f.calls.slice(3).every(call=>call.signal.aborted));assert.equal(f.states.length,count);assert.equal(f.target.innerHTML,state);
});

test('shelves are the Feed front page only: any category, search, order, following or 看全部 hides them',()=>{
  assert.equal(isShelfView(base),true);
  for(const change of [{category:'game'},{q:'rain'},{sort:'newest'},{following:'1'},{type:'cards'},{view:'all'}])assert.equal(isShelfView({...base,...change}),false,JSON.stringify(change));
});

test('本周精选 turns through the five most liked, then one row per category with 看全部',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',2),website:works('web',8),other:works('fun',8)});
  f.panel.update(base);await settle();
  assert.equal(f.calls.length,3,'Most liked, 游戏 and 网站灵感');assert(f.calls.every(url=>url.startsWith('/api/public/discover?')),'Guests read the public endpoint');
  assert(f.calls.some(url=>/sort=likes/.test(url)&&/limit=5/.test(url)));
  const html=f.target.innerHTML;
  assert.match(html,/本周精选/);assert.equal((html.match(/data-hero="hot-/g)||[]).length,5);assert.equal((html.match(/data-hero-dot=/g)||[]).length,5);
  assert.match(html,/class="feed-hero-track" data-feed-sort="likes"/,'Slides are counted under their own ranking');
  assert.match(html,/data-shelf-category="website"/);assert.doesNotMatch(html,/data-shelf-category="game"/,'A category with fewer than three works gets no row');
  assert.doesNotMatch(html,/data-shelf-category="other"/,'趣味互动 has no row');assert(!f.calls.some(url=>/category=other/.test(url)));
  assert.doesNotMatch(html,/feed-shelf-all|全部作品/,'The front page ends with the rows; everything else is under 看全部');assert.match(html,/"feed":true/);assert.deepEqual(f.ready,[false,true]);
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
  assert.equal(f.target.innerHTML,'');assert.deepEqual(f.ready,[false,false],'With nothing to show, the plain grid stays');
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

test('本周精选 needs three works; with fewer it is left out and the rows still show',async()=>{
  const f=mount({featured:works('hot',2),game:works('game',3)});
  f.panel.update(base);await settle();
  assert.doesNotMatch(f.target.innerHTML,/feed-hero/);assert.match(f.target.innerHTML,/data-shelf-category="game"/);
  f.panel.dispose();
});

test('rows follow the Feed tabs: 游戏, then 网站灵感',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',3),website:works('web',3)});
  f.panel.update(base);await settle();
  const html=f.target.innerHTML;
  assert(html.indexOf('data-shelf-category="game"')<html.indexOf('data-shelf-category="website"'));
  f.panel.dispose();
});

// The redesigned front page: the list's name sits on the banner, and each row moves a screenful at a time with
// two arrows. The cover stands whole at the banner's right under a dark veil. The card's dot matrix is drawn by
// feed-dots.js (tests/feed-dots.test.mjs): the banner's ground from here, the rest by the page (discovery.js).
test('the banner names itself, tells each slide its place, and a row\'s title (with ↗) opens 看全部 beside two arrows',async()=>{
  clearFeedShelves();
  const places=[],target=host(),picked=[];
  const panel=mountFeedShelves(target,{api:url=>{const params=new URLSearchParams(url.split('?')[1]);return Promise.resolve({works:params.get('sort')==='likes'?works('hot',5):works(params.get('category'),8)});},guest:true,userId:null,esc:String,
    workTile:work=>`<article data-work="${work.id}"></article>`,workHero:(work,index)=>{places.push([work.id,index]);return `<article data-hero="${work.id}"></article>`;},syncSocial(){},onCategory:id=>picked.push(id),impressions(){throw new Error('guests are not observed');}});
  panel.update(base);await settle();
  const html=target.innerHTML;
  assert.deepEqual(places,[['hot-0',0],['hot-1',1],['hot-2',2],['hot-3',3],['hot-4',4]]);
  assert.match(html,/<section class="feed-hero" aria-labelledby="feed-hero-title"><div class="feed-hero-frame"><h2 id="feed-hero-title" class="feed-hero-label"><span>本周精选<\/span><\/h2>/);
  assert.equal((html.match(/<h2/g)||[]).length,3,'One heading for the banner and one per row');
  for(const id of ['game','website']){
    const row=html.slice(html.indexOf(`<section class="feed-shelf feed-shelf--${id}"`));
    const action=id==='game'?'查看全部游戏':'查看全部网站';
    const hint=`<span class="feed-shelf-hint" aria-hidden="true">${action}</span>`;
    assert.match(row,new RegExp(`^<section class="feed-shelf feed-shelf--${id}" aria-labelledby="shelf-${id}"><div class="feed-shelf-head"><h2><button type="button" class="feed-shelf-title" data-shelf-category="${id}" aria-label="${action}"><span id="shelf-${id}">[^<]+</span><svg[^>]*><path d="[^"]+"/></svg>${hint}</button></h2><div class="feed-shelf-tools"><button type="button" class="feed-shelf-step" data-shelf-step="-1" aria-label="上一组" disabled><svg[^>]*><path d="[^"]+"/></svg></button><button type="button" class="feed-shelf-step" data-shelf-step="1" aria-label="下一组"><svg[^>]*><path d="[^"]+"/></svg></button></div></div><div class="feed-grid feed-shelf-row is-start"`),id);
  }
  // An arrow moves its own row by a little less than a screenful (the faded edges stay in view), in its own
  // direction; the title still opens the category.
  const moved=[],row={clientWidth:900,scrollBy:options=>moved.push(options)},shelf={querySelector:selector=>selector==='.feed-shelf-row'?row:null};
  const press=step=>target.listeners[0]({target:{closest:selector=>selector==='[data-shelf-step]'?{dataset:{shelfStep:step},closest:inner=>inner==='.feed-shelf'?shelf:null}:null}});
  press('1');press('-1');
  assert.deepEqual(moved,[{left:708,behavior:'smooth'},{left:-708,behavior:'smooth'}]);assert.deepEqual(picked,[]);
  target.listeners[0]({target:{closest:selector=>selector==='[data-shelf-category]'?{dataset:{shelfCategory:'game'}}:null}});
  assert.deepEqual(picked,['game']);
  panel.dispose();
});

test('the banner shows the cover whole at its right, under a dark veil that carries the words',async()=>{
  const {readFileSync}=await import('node:fs');
  const read=file=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
  const module=read('feed-shelves.js'),styles=read('surface.css'),site=read('work-tiles.js');
  assert.doesNotMatch(module,/getImageData|willReadFrequently|--t[hsl]\b/,'The shelves read no picture themselves; what does is feed-dots.js');
  const block=styles.slice(styles.indexOf('/* Feed front page:'));
  assert.doesNotMatch(block,/--t[hsl]\b|hsl\(var\(/,'The banner is not washed in a colour taken from the cover');
  assert.match(block,/\.feed-hero-art\{position:absolute;inset:0;display:block\}/);
  // Whole: as tall as the banner and as wide as its own shape makes it. It used to fill the banner and lose its top and bottom.
  assert.match(block,/\.feed-hero-cover,\.feed-hero-video\{position:absolute;top:0;right:0;height:100%;width:auto;max-width:100%;object-fit:contain\}/);
  const hero=site.slice(site.indexOf('function workHero('),site.indexOf('return {workTile,workHero,workHref}'));
  assert.match(hero,/<img class="feed-hero-cover" src="\$\{esc\(src\)\}" alt="" \$\{index\?'loading="lazy"':'fetchpriority="high"'\}>/,'The first slide is what the page opens on; the rest load when they are needed');
  assert.match(hero,/function workHero\(work,index=0\)\{/);
  assert.match(hero,/<div class="feed-hero-foot"><a class="feed-hero-play" href="\$\{esc\(href\)\}">\$\{t\(playWording\(work\.category\)\.start\)\} <span aria-hidden="true">→<\/span><\/a>\$\{feedStats\(work\)\}<\/div>/);
  assert.match(block,/\.feed-hero-art::before\{background:linear-gradient\(90deg,#08080ad9 0%,/,'A near-black veil under the words');
  assert.match(block,/#08080a00 54%\)\}/,'gone before the middle of the banner, so the picture keeps its colours');
  // The veils sit above the picture, the video and the dots, and under the words and the small covers.
  assert.match(block,/\.feed-hero-art::before,\.feed-hero-art::after\{content:"";position:absolute;inset:0;z-index:1;pointer-events:none\}/);
  assert.match(block,/\.feed-hero-copy\{position:absolute;z-index:2;/);assert.match(block,/\.feed-hero-thumbs\{position:absolute;z-index:3;/);
  assert.match(block,/\.feed-hero-play\{--press:#ffffff40;[^}]*border-radius:10px;background:#f2f0ea;color:#121211;[^}]*box-shadow:4px 4px 0 0 var\(--press\);/,'A light key on a flat, unblurred shadow');
  assert.match(block,/\.feed-hero-play:hover\{text-decoration:none;transform:translate\(2px,2px\);box-shadow:2px 2px 0 0 var\(--press\)\}/,'It sinks into its shadow under the pointer');
  assert.match(block,/\.feed-hero-play:active\{transform:translate\(4px,4px\);box-shadow:0 0 0 0 var\(--press\)\}/);
  // On a phone the banner stands upright and the picture fills it; the dots are for wide screens.
  const phone=block.slice(block.indexOf('@media(max-width:720px){\n  .feed-hero{margin:0 0 36px}'));
  assert.match(phone,/^[^]*?\.feed-hero-cover,\.feed-hero-video\{left:0;width:100%;object-fit:cover\}\n  \.feed-hero-curtain,\.feed-hero-ground\{display:none\}/);
  // Reduced motion keeps working: the line that times a turn is decoration only.
  assert.match(block,/@media\(prefers-reduced-motion:reduce\)\{\.feed-hero-progress\{display:none\}\}/);
  assert.match(block,/@media\(max-width:420px\)\{\.feed-shelves \.feed-grid\.feed-shelf-row\{margin-inline:-16px;padding-inline:16px;scroll-padding-inline:16px\}\}/,'A row never reaches past the page padding on a narrow phone');
  // One appearance, dark: a cover's edge is a faint light line drawn over its picture (the picture is positioned, so an
  // outline on the cover would sit under it).
  assert.match(block,/\.feed-dots\{position:relative;isolation:isolate;[^}]*--hero-ink:#08080a;--cover-edge:#ffffff1a\}/);
  // The dark appearance is the one written out; the white one (kept for comparison, not in use) only overrides it,
  // and only where the page is not dark.
  const white=block.slice(block.indexOf('/* The white page:'));
  assert.ok(white.length>200&&!block.slice(0,block.indexOf('/* The white page:')).includes('data-theme'));
  for(const line of white.split('\n').filter(line=>/^\s*[:.@]/.test(line)&&!/^\s*@media/.test(line)))assert.match(line,/^\s*:root:not\(\[data-theme="dark"\]\) /,line.slice(0,80));
  assert.match(white,/:root:not\(\[data-theme="dark"\]\) \.feed-dots\{--dot:14 15 18;--dot-sense:-1;--light-level:\.42;--glow:\.3;--cover-edge:#0000001a\}/);
  assert.match(white,/@media\(min-width:721px\)\{\n  :root:not\(\[data-theme="dark"\]\) \.feed-dots\{--dot-ground:236 233 226;--hero-ink:#ece9e2\}\n  :root:not\(\[data-theme="dark"\]\) \.feed-hero-slide\{color:#0e0f12\}/,'On a phone the banner stays the dark upright one');
  assert.match(white,/\.feed-hero-play\{background:#0e0f12;color:#ece9e2;--press:#0e0f1247\}/);
  assert.match(block,/\.feed-shelves \.work-tile \.cover::after\{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px var\(--cover-edge\);pointer-events:none\}/);
  const {t,setLocale}=await import('../public/i18n.js');
  setLocale('en');try{assert.equal(t('上一组'),'Previous');assert.equal(t('下一组'),'Next');}finally{setLocale('zh-CN');}
});

test('a work lights up in its own colour: a ring and a halo, no fixed accent, and room for both in a row that scrolls',async()=>{
  const {readFileSync}=await import('node:fs');
  const read=file=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
  const styles=read('surface.css'),site=read('work-tiles.js'),dots=read('feed-dots.js');
  const block=styles.slice(styles.indexOf('/* Feed front page:'));
  // The ring takes --light, which feed-dots.js sets from the work's own cover; until then, and for a grey cover, it is bone.
  assert.match(block,/\.feed-dots \.feed-grid \.work-tile:hover \.cover,\.feed-dots \.feed-grid \.work-tile:focus-within \.cover\{transform:none;outline-color:#0000;box-shadow:0 0 0 1\.5px rgb\(var\(--light,var\(--dot\)\)\),0 0 30px -6px rgb\(var\(--light,var\(--dot\)\) \/ var\(--glow\)\)\}/);
  assert.match(dots,/tile\.style\.setProperty\('--light',color\.join\(' '\)\)/);assert.match(dots,/accentFromPixels\(data,\{lightness:tint\.level\}\)\)\|\|tint\.dot/);
  const hover=block.slice(block.indexOf('/* With the pointer (or the keyboard) on a work'),block.indexOf('@media(max-width:1000px){',block.indexOf('/* With the pointer (or the keyboard) on a work')));
  assert.doesNotMatch(hover,/#[0-9a-f]{6}\b(?<!#000000)/i,'No colour is fixed for the ring or the halo');
  assert.match(hover,/\.work-halo\{position:absolute;z-index:0;opacity:0;transition:opacity \.3s ease,transform \.4s var\(--glide\)\}/);
  assert.match(hover,/\.feed-dots \.work-tile:hover \.work-halo,\.feed-dots \.work-tile:focus-within \.work-halo\{opacity:1\}/);
  // The halo is placed against its own work's holder (nothing else on the page positions that holder), and the
  // link and the halo rise together. The holder itself stays put: behind 看全部 it carries a work's arrival animation.
  assert.match(hover,/\.feed-dots \.work-tile-media\{position:relative;isolation:isolate\}/);
  assert.match(hover,/\.feed-dots \.work-tile:hover \.work-entry,\.feed-dots \.work-tile:focus-within \.work-entry,\.feed-dots \.work-tile:hover \.work-halo,\.feed-dots \.work-tile:focus-within \.work-halo\{transform:translateY\(-4px\)\}/);
  assert.doesNotMatch(hover,/\.work-tile-media\{[^}]*transform/);
  // A row that scrolls would clip the halo, so it is given room for it: at the sides exactly the gap between two
  // works (the halo's reach), so the next work stays out of sight until the row is moved.
  const reach=Number(dots.match(/const REACH=(\d+);/)[1])*Number(dots.match(/export const CELL=(\d+);/)[1]);
  assert.equal(reach,24);
  assert.match(block,/\.feed-grid\.feed-shelf-row\{[^}]*gap:24px;/);
  assert.match(block,/\.feed-shelves \.feed-grid\.feed-shelf-row\{padding:30px 24px 32px;margin:-30px -24px -32px;scroll-padding-inline:24px\}/);
  assert.match(block,/\.feed-shelf-head\{position:relative;z-index:1;[^}]*margin-bottom:26px\}/,'The heading and its buttons stay above that room, and clear of a lit halo');
  // What the button on a cover says depends on what the work is.
  assert.match(site,/\$\{playIcon\(\)\}\$\{t\(work\.category==='website'\?"浏览网站":work\.category==='game'\?"试玩":"开始体验"\)\}/);
  const {t,setLocale}=await import('../public/i18n.js');await import('../public/site.messages.js');
  setLocale('en');try{assert.equal(t('浏览网站'),'Browse site');assert.equal(t('开始体验'),'Start');}finally{setLocale('zh-CN');}
});

test('the banner\'s dots are laid on once the page is in place, taken off before it is replaced, and never in its way',async()=>{
  const log=[];let laid=0;
  const dotMatrix=target=>{const id=++laid;log.push('on '+id+(target.innerHTML.includes('class="feed-hero"')?' with the banner in place':''));return ()=>log.push('off '+id);};
  const f=mount({featured:works('hot',5),game:works('game',3),website:works('web',3)},{dotMatrix});
  f.panel.update(base);await settle();
  assert.deepEqual(log,['on 1 with the banner in place']);assert.deepEqual(f.ready,[false,true]);
  assert.doesNotMatch(f.target.innerHTML,/feed-city/,'The city belongs to the page, not to the front page\'s rows');
  f.panel.update({...base,category:'game'});
  assert.deepEqual(log,['on 1 with the banner in place','off 1'],'A hidden front page keeps no listeners');
  f.panel.update(base);await settle();
  assert.deepEqual(log.slice(2),['on 2 with the banner in place'],'Shown again from what was already read');
  f.panel.dispose();assert.deepEqual(log.slice(3),['off 2']);
  // With nothing to show there is nothing to decorate.
  const empty=mount({featured:works('hot',2),game:works('game',1)},{dotMatrix:()=>{throw new Error('not called');}});
  empty.panel.update(base);await settle();assert.equal(empty.target.innerHTML,'');assert.deepEqual(empty.ready,[false,false]);empty.panel.dispose();
  // If it cannot be drawn, the page is the same page without it: the rows are in place and the plain grid is put away.
  const broken=mount({featured:works('hot',5),website:works('web',3)},{dotMatrix:()=>{throw new Error('no canvas');}});
  assert.doesNotThrow(()=>broken.panel.update(base));await settle();
  assert.match(broken.target.innerHTML,/data-shelf-category="website"/);assert.deepEqual(broken.ready,[false,true]);
  assert.doesNotThrow(()=>{broken.panel.update(base);broken.panel.dispose();},'Not on a second showing from the cache either');
  // By default it is feed-dots.js, which does nothing where there is no document (as here).
  const plain=mount({featured:works('hot',5),website:works('web',3)});
  plain.panel.update(base);await settle();assert.deepEqual(plain.ready,[false,true]);plain.panel.dispose();
});

test('game shelf navigation follows the final work, shares the title action and supports website rows',async()=>{
  const {setLocale}=await import('../public/i18n.js');
  try{
    for(const [locale,count,action] of [['zh-CN',8,'查看全部游戏'],['en',3,'See all games']]){
      setLocale(locale);
      const f=mount({game:works('game',count),website:works('web',4)});
      f.panel.update(base);await settle();
      const [games,sites]=f.target.innerHTML.split('<section class="feed-shelf feed-shelf--website"');
      assert.match(sites,/feed-shelf-hint/);
      assert.equal(sites.split('data-shelf-category="website"').length,3);
      assert(sites.split('</article>').at(-1).includes(locale==='en'?'See all websites':'查看全部网站'));
      assert(games.includes('--game-count:'+count+'"'));
      assert(games.includes('class="feed-shelf-hint" aria-hidden="true">'+action+'</span>'));
      assert.equal((games.match(/<article /g)||[]).length,count);
      const tail=games.split('</article>').at(-1);
      assert.match(tail,/^<div class="feed-shelf-more" role="listitem"><button type="button"/);
      assert.match(tail,/<span class="feed-more-stack" aria-hidden="true">\s*<svg /);
      assert(tail.includes('<span class="tile-title">'+action+'</span><span class="feed-more-arrow" aria-hidden="true">→</span>'));
      assert.doesNotMatch(tail,/data-work-id|work-tile|<img/);
      const entries=[...games.matchAll(/<button [^>]*data-shelf-category="([^"]+)" aria-label="([^"]+)"/g)];
      assert.equal(entries.length,2);
      for(const [,shelfCategory,text] of entries){
        assert.equal(text,action);
        f.target.listeners[0]({target:{closest:s=>s==='[data-shelf-category]'?{dataset:{shelfCategory}}:null}});
      }
      assert.deepEqual(f.picked,['game','game']);
      f.panel.dispose();
    }
  }finally{setLocale('zh-CN');}
});
