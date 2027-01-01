import {getLocale, setLocale} from '../i18n.js';
import {createOpening} from '../opening.js';
import {mountCard} from './stage.js';
import {mountGallery,revealFromCover} from './gallery.js';
import {mountDiscover} from './discover.js';
import {landingPicks} from './selection.js';
import {mountField} from './field.js';
import {mountFeedCity} from '../feed-dots.js';
import '../opening/card/config.js';

const shapes = {
  arrow:'M4 12h16m-6-6 6 6-6 6', launch:'M5 19 19 5M6 5h13v13',
  down:'M12 3v17m-6-6 6 6 6-6', close:'M5 5l14 14M19 5 5 19',
  play:'M7 4v16l13-8z', plus:'M12 4v16M4 12h16', minus:'M4 12h16',
  globe:'M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0ZM2 12h20M12 2q9 10 0 20-9-10 0-20',
  sparkle:'M10 2q1 9 9 10-8 1-9 10-1-9-9-10Q9 11 10 2ZM20 2v6m-3-3h6',
  search:'M18 18l4 4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',
};
const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${shapes[key]}"/></svg>`;
const image = id => '/opening/works/'+id+'.jpg';
const works = window.LC.CFG.WORKS;

let styles;
export function loadLandingStyles() {
  return styles??=new Promise((resolve,reject)=>{
    const css=document.createElement('link');
    css.id='intro-css';css.rel='stylesheet';css.href='/landing/style.css';
    css.onload=resolve;css.onerror=()=>{css.remove();styles=null;reject(new Error('Style load failed'));};
    document.head.append(css);
  });
}

export function mountLanding(root,{render,link,signedIn,autoPlay=false,search}){
  const en=getLocale()==='en', say=(zh,english)=>en?english:zh;
  const title=w=>en?w.en:w.zh;
  const gallery=new Map();
  const feed=say('发现游戏','Explore games'), publish=say('发布游戏','Publish a game');
  const calls=`<div class="lp-actions"><a class="lp-primary feed-hero-play" href="#/feed">${feed}${icon('arrow')}</a><a href="${link('/publish?category=game')}">${publish}${icon('launch')}</a></div>`;
  const searchLabel=say('搜索作品或创作者','Search works or creators');
  const idLink=signedIn?'#/feed':link('/feed');
  const summaries=['A mech duel in a rain-soaked shipyard.','Take a walk through a city that never sleeps.','Circle the summit of a volcano.','Enter the ancient gates after dark.','Drive a jeep around the pyramids.','Follow a forest path to Grandma’s house.','Find a route through a dust storm.','Watch fireflies around an old tree.','Grow a cherry tree and watch its petals fall.'];
  const steps=[
    [say('Agent / 手动上传','Agent or manual upload'),say('把提示词发给编程助手，或在发布页自己上传。','Send the prompt to your coding agent or upload the project yourself.')],
    [say('AI 写介绍','AI description'),say('AI 读完作品，用一句话介绍它。','AI reads your project and writes a one-line description.')],
    [say('AI 画封面','AI cover'),say('用一张截图或一句描述生成封面。','Turn a screenshot or a short description into cover art.')],
  ];
  const metrics=[
    [say('访问人数','Visitors'),[34,51,43,86,59,88,107]],
    [say('试玩人数','Players'),[23,15,31,54,41,60,72]],
    [say('评论','Comments'),[3,6,3,12,5,9,6]]
  ];
  const nav=[['studio',say('上传作品','Upload')],['share',say('创作卡片','Creator card')],['insights',say('作品数据','Insights')],['gallery',say('发现作品','Discover')]];
  const gallerySlot=([slot],i)=>`<button class="lp-work" type="button" data-gallery-slot="${slot}" disabled style="--delay:${Math.min(i,3)*80}ms">
    <span class="lp-frame"></span>
    <span class="lp-caption"><span></span>${icon('launch')}</span>
  </button>`;
  render(`<div class="lp" lang="${en?'en':'zh-CN'}">
    <header class="lp-bar"><div class="lp-width">
      <a class="lp-logo brand lp-phone-home" href="#/feed" aria-label="${say('返回推荐','Back to recommendations')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg><img class="tryme-brand-mark" width="29" height="29" src="/assets/tryme-logo.svg" alt="">TryMe</a>
      <button class="lp-logo brand" data-jump="card" aria-label="TryMe"><img class="tryme-brand-mark" width="29" height="29" src="/assets/tryme-logo.svg" alt="">TryMe</button>
      <nav aria-label="${say('产品介绍','Product tour')}">${nav.map(([key,label])=>`<button data-jump="${key}">${label}</button>`).join('')}</nav>
      <div class="lp-account"><button data-language>${icon('globe')}${say('EN','中文')}</button><a class="button quiet" href="${idLink}">${signedIn?feed+icon('arrow'):say('登录','Log in')}</a></div>
    </div></header>
    <section class="lp-hero" data-part="card">
      <canvas class="lp-field" aria-hidden="true"></canvas>
      <div class="lp-width lp-layout">
        <div class="lp-copy">
          <button class="lp-film" data-film>${icon('play')}${say('观看开场','Watch intro')}<small>00:24</small></button>
          <h1>${say('作品就是<br>你的名片','Your work.<br>Your card')}<i></i></h1>
          <p>${say('用一张创作卡片，分享你的游戏。','Share your games on one creator card.')}</p>
          ${calls}
        </div>
        <div class="lp-demo">
          <div class="lp-stage">
            <button class="lp-object" aria-label="${say('翻开创作者名片','Flip creator card')}">
              <div class="lp-flat" aria-hidden="true"></div>
              <canvas class="lp-world"></canvas>
            </button>
            <span class="lp-label"></span>
          </div>
        </div>
      </div>
      <button class="lp-scroll" data-jump="studio">${icon('down')}<span>${say('下滑探索','Scroll to explore')}</span></button>
      <span class="lp-status" role="status"></span>
    </section>
    <section class="lp-chapter lp-width lp-studio" data-part="studio">
      <div class="lp-text"><div class="lp-kicker">01 / PUBLISH</div>
        <h2>${say('支持多种上传方式，<br>还可以一键帮你<br>写介绍、做封面。','Upload your way.<br>Get an intro and cover in one click.')}</h2>
        <p>${say('上传 HTML 或文件夹，从 GitHub 导入项目，或粘贴网址。','Upload HTML or a folder, import from GitHub, or paste a live URL.')}</p>
        <div class="lp-steps">${steps.map(([name,desc],i)=>`<button data-step="${i}" aria-expanded="false">${name}<i>${icon('plus')}</i><span>${desc}</span></button>`).join('')}</div>
        <a class="lp-more" href="${link('/publish')}">${publish}${icon('launch')}</a>
      </div>
      <div class="lp-assist">
        <div class="lp-window">
          <div class="lp-window-top"><span>${icon('sparkle')} ${say('AI 发布助手','AI publishing assistant')}</span><small>${say('示例','DEMO')}</small></div>
          <div class="lp-cover"><img alt="" src="${image('neon')}" loading="lazy"><div class="lp-poster" aria-hidden="true">NEON<br><em>PLAZA</em></div><div class="lp-agent"><b>neon-plaza</b><span>index.html</span><span>assets/</span><span>README.md</span></div></div>
          <div class="lp-draft"><b>${say('霓虹广场','Neon Plaza')}</b><div class="lp-typed"></div><div class="lp-progress"></div></div>
        </div>
      </div>
    </section>
    <section class="lp-chapter lp-width lp-share" data-part="share">
      <div class="lp-text"><div class="lp-kicker">02 / CREATOR CARD</div><h2>${say('发布作品后，<br>定制你的创作卡片。','Once you publish,<br>make your creator card.')}</h2>
      <p>${say('正面是你，背面是作品。','You on the front. Your work on the back.')}</p>
      <a class="lp-more" href="${link('/cards/me')}">${say('制作我的创作卡片','Make my card')}${icon('launch')}</a></div>
      <div class="lp-picker"><div class="lp-sample"><small>TRYME &nbsp; / &nbsp; CREATOR CARD</small><div></div><strong>阿成 <small>A CHENG</small></strong><span aria-live="polite"></span></div>
        <p>${say('点封面，换作品','Choose covers for the sample card')}</p>
        <div class="lp-shelf">${works.map((w,i)=>`<button data-slot="${w.id}" data-pick="${w.id}" aria-label="${title(w)}" aria-pressed="${i<3}"><img alt="" loading="lazy" src="${image(w.id)}"></button>`).join('')}</div>
      </div>
    </section>
    <section class="lp-chapter lp-width lp-insights" data-part="insights">
      <div class="lp-text"><div class="lp-kicker">03 / INSIGHTS</div><h2>${say('分析你的作品数据，<br>了解玩家的喜好。','See what your players enjoy.')}</h2>
      <p>${say('看看有多少人来访、试玩了多久，再读读他们的留言。','Track visits and playtime, then read what players have to say.')}</p>
      <a class="lp-more" href="${link('/studio/data')}">${say('查看我的数据','View my analytics')}${icon('launch')}</a></div>
      <div class="lp-chart"><div class="lp-window-top"><b>${say('霓虹广场','Neon Plaza')}</b><small>${say('7 天 · 示例数据','7 DAYS · SAMPLE DATA')}</small></div>
      <div class="lp-metrics">${metrics.map(([name,values],i)=>`<button data-metric="${i}">${name}<strong>${values.reduce((a,b)=>a+b)}</strong></button>`).join('')}</div>
      <div class="lp-plot"></div></div>
    </section>
    <section class="lp-chapter lp-gallery" data-part="gallery">
      <div class="lp-width"><div><div class="lp-kicker">04 / DISCOVER</div><h2>${say('发现新游戏，<span>挑一款试玩。</span>','Discover games. <span>Pick one to play.</span>')}</h2>
      <p>${say('试玩自己的作品，也看看其他创作者的新点子。','Try your own projects and explore what other creators have built.')}</p>
      <form class="lp-search" role="search" aria-label="${searchLabel}">${icon('search')}<input type="search" name="q" maxlength="100" placeholder="${searchLabel}" aria-label="${searchLabel}" enterkeyhint="search"><button aria-label="${say('搜索','Search')}">${icon('arrow')}</button></form></div>
      <div class="lp-paging"><button disabled data-prev aria-label="${say('上一件','Previous')}">${icon('left')}</button><button disabled data-next aria-label="${say('下一件','Next')}">${icon('right')}</button></div></div>
      <div class="lp-rail" aria-busy="true">${landingPicks.map(gallerySlot).join('')}</div>
      <div class="lp-width"><a class="lp-more" href="#/feed?category=game&amp;view=all">${say('浏览全部游戏','Explore all games')}${icon('arrow')}</a><div class="lp-track" aria-hidden="true"><i></i></div></div>
    </section>
    <section class="lp-end"><h2>${say('把你的作品分享出去。','Share what you built.')}</h2>${calls}
      <div class="feed-city" aria-hidden="true"><canvas></canvas></div>
    </section>
    <dialog class="lp-preview" aria-labelledby="lp-name"><button data-close aria-label="${say('关闭','Close')}">${icon('close')}</button><img alt=""><div><small>${say('名片作品预览','CARD PREVIEW')}</small><h3 id="lp-name"></h3><p></p><a class="lp-use" data-open-work hidden>${say('查看作品','View work')}${icon('launch')}</a><button class="lp-use" data-use>${say('放进示例名片','See on sample card')}${icon('down')}</button></div></dialog>
  </div>`);
  const el=root.querySelector('.lp'), find=s=>el.querySelector(s), all=s=>[...el.querySelectorAll(s)];
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const controller=new AbortController(), {signal}=controller;
  const dialog=find('dialog'), assistant=find('.lp-assist');
  let previewWork, manualStep=false,stepTimer;
  function preview(w,cover) {
    previewWork=w;
    const openWork=find('[data-open-work]');
    openWork.hidden=!w.cover;
    if(w.cover)openWork.href=link('/work/'+w.id+'?from=%2Fintro');
    else openWork.removeAttribute('href');
    find('dialog small').textContent=w.cover
      ?[say('精选作品','FEATURED WORK'),w.author].filter(Boolean).join(' · ')
      :say('名片作品预览','CARD PREVIEW');
    find('dialog img').src=w.cover||image(w.id);
    find('dialog h3').textContent=title(w);
    find('dialog p').textContent=en?(w.cover?w.summary:summaries[works.indexOf(w)]):w.note;
    dialog.classList.toggle('lp-from-cover',!!cover);
    dialog.showModal();
    if(cover&&!motion.matches)revealFromCover(dialog,cover);
  }
  find('.lp-search').addEventListener('submit',event=>{
    event.preventDefault();
    search(event.currentTarget.elements.q.value);
  },{signal});
  const measure=mountGallery(el,{signal,motion});
  mountDiscover(find('.lp-rail'),{signal,title,register:w=>gallery.set(w.id,w),measure,english:en});
  const field=mountField(find('.lp-field'),motion,signal);
  const stage=mountCard(el,{say,preview,motion,signal,onReveal:field.pulse});
  function filmVisibility(){find('[data-film]').hidden=motion.matches;}
  motion.addEventListener('change',filmVisibility,{signal});filmVisibility();
  const film=createOpening({english:en,onReturn:reason=>{
    stage.resume();field.refresh();
    if(['failed','timeout'].includes(reason))find('.lp-status').textContent=say('开场加载失败，可以直接翻开名片。','Film unavailable. You can still flip the card.');
  }});
  function playFilm(automatic){
    find('.lp-status').textContent='';
    if(film.play({automatic}))stage.pause();
  }
  if(autoPlay)playFilm(true);
  function step(i){
    all('[data-step]').forEach((b,n)=>{
      b.setAttribute('aria-expanded',n===i);
      b.querySelector('i').innerHTML=icon(i===n?'minus':'plus');
    });
    assistant.dataset.show=i;
    const line=find('.lp-typed');
    line.textContent=i===0?say('项目已上传，预览作品。','Project uploaded. Preview your work.'):say('在霓虹闪烁的街道上，探索一座不眠的城市。','Explore a city that never sleeps, one neon-lit street at a time.');
    find('.lp-agent').setAttribute('aria-hidden',i!==0);
    if(!motion.matches&&i!==2)line.animate([{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0)'}],{duration:850,easing:'steps(26)'});
  }
  function pick(){
    const slots=all('[data-pick][aria-pressed=true]');
    const tray=find('.lp-sample div');
    const old=new Map([...tray.children].map(img=>[img.dataset.id,{x:img.offsetLeft,y:img.offsetTop,width:img.offsetWidth}]));
    tray.replaceChildren(...slots.map(button=>{
      const img=new Image();
      img.alt='';img.dataset.id=button.dataset.pick;img.src=button.querySelector('img').src;
      return img;
    }));
    find('.lp-sample span').textContent=slots.length+say(' 件作品',slots.length===1?' WORK':' WORKS');
    // Offsets are in the tilted card's own coordinate space.
    if(old.size&&!motion.matches)for(const img of tray.children){
      const from=old.get(img.dataset.id);
      const start=from?{transform:`translate(${from.x-img.offsetLeft}px,${from.y-img.offsetTop}px) scale(${from.width/img.offsetWidth})`}
        :{transform:'translateY(32px) scale(.68)',opacity:0};
      img.animate([start,{transform:'none',opacity:1}],{duration:420,easing:'cubic-bezier(.17,.79,.22,1)'});
    }
    for(const button of all('[data-pick]'))button.disabled=slots.length===1&&button===slots[0];
  }
  function chart(i){
    all('[data-metric]').forEach((b,n)=>b.setAttribute('aria-pressed',n===i));
    const values=metrics[i][1],max=Math.max(...values);
    find('.lp-plot').innerHTML=values.map((v,n)=>`<div style="--bar:${v/max*82}%;--delay:${n*36}ms"><span>${v}</span><i></i><small>12/${n+1}</small></div>`).join('');
  }
  step(motion.matches?1:0);pick();chart(0);
  // Wait for the preview itself on small screens. Scrolling past the
  // heading should not finish the demo before it comes into view.
  let inView=false;
  function stopDemo(){
    clearTimeout(stepTimer);
    assistant.removeAttribute('data-playing');
  }
  function syncDemo(){
    stopDemo();
    const current=Number(assistant.dataset.show);
    if(manualStep||motion.matches||signal.aborted||!inView||document.hidden||current===2)return;
    assistant.setAttribute('data-playing','');
    stepTimer=setTimeout(()=>{
      step(current+1);
      syncDemo();
    },3200);
  }
  const demoObserver=new IntersectionObserver(([entry])=>{
    inView=entry.intersectionRatio>=.35;
    syncDemo();
  },{threshold:.35});
  demoObserver.observe(assistant);
  motion.addEventListener('change',syncDemo,{signal});
  document.addEventListener('visibilitychange',syncDemo,{signal});

  el.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(event.target===dialog||b?.hasAttribute('data-close'))dialog.close();
    if(!b)return;
    const d=b.dataset;
    if(d.jump)find('[data-part="'+d.jump+'"]').scrollIntoView({behavior:motion.matches?'instant':'smooth'});
    if('language' in d)setLocale(en?'zh-CN':'en');
    if('film' in d)playFilm(false);
    if(d.step){manualStep=true;stopDemo();step(+d.step);}
    if('use' in d){
      dialog.close();
      // A real work only replaces its demo slot when explicitly picked. The
      // original city window can put its own artwork back in the same slot.
      const choice=find('[data-slot="'+(previewWork.slot||previewWork.id)+'"]');
      choice.dataset.pick=previewWork.id;
      choice.setAttribute('aria-label',title(previewWork));
      choice.querySelector('img').src=previewWork.cover||image(previewWork.id);
      choice.setAttribute('aria-pressed','true');pick();
      choice.focus({preventScroll:true});
      find('.lp-picker').scrollIntoView({block:'center',behavior:motion.matches?'instant':'smooth'});
    }
    if(d.metric)chart(+d.metric);
    if(gallery.has(d.work))preview(gallery.get(d.work),b.querySelector('img'));
    if(d.pick){b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');pick();}
  },{signal});
  const chapters=all('.lp-chapter');
  const links=all('.lp-bar nav button');
  let active,navFrame;
  function currentChapter(){
    navFrame=0;
    const section=chapters.find(node=>{
      const rect=node.getBoundingClientRect();
      return rect.top<=innerHeight*.42&&rect.bottom>innerHeight*.42;
    });
    const next=section?.dataset.part;
    if(active===next)return;
    active=next;
    for(const link of links){
      if(link.dataset.jump===active)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    }
  }
  function requestChapter(){if(!navFrame)navFrame=requestAnimationFrame(currentChapter);}
  window.addEventListener('scroll',requestChapter,{passive:true,signal});
  window.addEventListener('resize',requestChapter,{signal});
  requestChapter();
  let stopCity;
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting){
      target.classList.add('lp-arrived');observer.unobserve(target);
      if(target.classList.contains('lp-end'))stopCity=mountFeedCity(target);
    }
  },{threshold:.08});
  all('.lp-chapter,.lp-end,.lp-rail').forEach(node=>observer.observe(node));
  return {dispose(){
    controller.abort();stopCity?.();film.cancel();stopDemo();demoObserver.disconnect();
    observer.disconnect();cancelAnimationFrame(navFrame);field.dispose();stage.dispose();
    if(dialog.open)dialog.close();
  }};
}
