// Same portrait, geometry, lights and nine shop windows as the film. Only
// the camera and the direction of the folding timeline change for the hero.
import {dragTravel,settleFace,toTravel,foldEnd} from './turn.js';
import '../opening/card/config.js';
import '../opening/card/qr.js';
import '../opening/card/back.js';

const clamp=(x,min=0,max=1)=>Math.min(max,Math.max(min,x));
const ease=x=>x*x*(3-2*x);
const loadImage=async src=>{
  const img=new Image();img.src=src;
  await img.decode();return img;
};
async function loadWorld(){
  await import('../gallery/vendor/three.min.js');
  await Promise.all(['shaders','core','kit','plan','scene','world'].map(name=>import('../opening/card/'+name+'.js')));
}

export function mountCard(el,{say,preview,motion,signal,onReveal}){
  const stage=el.querySelector('.lp-stage'), canvas=stage.querySelector('canvas.lp-world');
  const button=stage.querySelector('.lp-object'), label=stage.querySelector('.lp-label');
  const toggle=el.querySelector('[data-flip]'), hint=el.querySelector('.lp-guide');
  const flat=stage.querySelector('.lp-flat'), LC=window.LC, works=LC.CFG.WORKS;
  let world, visible=false, paused=false, raf, previous=0, clock=0;
  let progress=0,target=0, yaw=0, pitch=0, aimX=0, aimY=0, drag, selected=1;
  let timer, fallback=false,cardFace;
  const firstName=say('翻开名片','Flip the card'), secondName=say('回到正面','Show portrait');
  const portrait=loadImage('/opening/img/portrait.jpg').catch(()=>null);
  const images=Promise.all(works.map(async w=>[w.id,await loadImage('/opening/works/'+w.id+'.jpg')]));
  const fonts=Promise.allSettled(['900 30px "Noto Serif SC"','700 48px "Big Shoulders Display"','400 14px "JetBrains Mono"'].map(font=>document.fonts.load(font,LC.backGlyphs()+'0037')));
  const name=w=>say(w.zh,w.en);

  const auto=el.querySelector('[data-auto]');
  let cycling=true,hovering=false,ignoreClick=false,settling=false,direction=1;
  function guide(){
    const text=target?secondName:firstName;
    toggle.setAttribute('aria-label',text);toggle.title=text;
    toggle.setAttribute('aria-pressed',Boolean(target));
    button.setAttribute('aria-label',target?say('方向键选择作品，回车查看，Esc 翻回正面','Arrows to select, Enter to preview, Esc to flip back'):text);
    hint.textContent=target?(fallback?say('点封面看作品','Select a cover'):say('点建筑看作品','Select a building')):say('左右拖动翻面','Drag to flip');
    stage.classList.toggle('lp-open',!!target);
    if(fallback)paintFallback();
  }
  function schedule(){
    clearTimeout(timer);
    auto.hidden=motion.matches;
    auto.setAttribute('aria-label',cycling?say('暂停自动翻面','Pause automatic flipping'):say('继续自动翻面','Resume automatic flipping'));
    auto.dataset.auto=cycling?'on':'off';
    if(!cycling||paused||!visible||document.hidden||motion.matches||signal.aborted||drag||
      (!world&&!fallback)||(hovering&&target))return;
    timer=setTimeout(()=>{
      if(el.querySelector('dialog[open]')){schedule();return;}
      flip(1-target);
    },target?9000:4200);
  }
  function flip(to,quick=false){
    const changed=target!==to;
    target=to;settling=quick;selected=1;
    if(changed&&to&&!motion.matches&&!fallback)onReveal();
    if(motion.matches||fallback)progress=target;
    button.style.cursor='grab';
    label.hidden=true;guide();schedule();wake();
  }
  function engage(){
    cycling=false;schedule();
  }
  function setLabel(index){
    label.hidden=index<0;
    if(index>=0)label.textContent=name(works[index]);
  }
  function keyboard(event){
    if(!target)return;
    if(event.key==='Escape'){engage();flip(0);return;}
    if(!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp'].includes(event.key))return;
    event.preventDefault();engage();
    selected=(selected+(['ArrowRight','ArrowDown'].includes(event.key)?1:-1)+works.length)%works.length;
    setLabel(selected);
  }
  button.addEventListener('keydown',keyboard,{signal});
  toggle.addEventListener('click',()=>{engage();flip(1-target);},{signal});
  auto.addEventListener('click',()=>{cycling=!cycling;hovering=false;schedule();},{signal});
  const coords=e=>{
    const r=canvas.getBoundingClientRect();
    return [2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height];
  };
  function move(e){
    if(drag){
      if(e.pointerId!==drag.id)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!drag.moved){
        if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;
        // Let the browser keep vertical scrolling. Never reinterpret a scroll as a tap.
        if(Math.abs(dx)<=Math.abs(dy)){end(e,true);return;}
        drag.moved=true;engage();button.style.cursor='grabbing';
        label.hidden=true;world?.leave();aimX=aimY=0;
      }
      const turn=dragTravel(drag.start,direction,dx,button.clientWidth);
      drag.travel=turn.travel;
      const dt=e.timeStamp-drag.time;
      if(dt>0){
        drag.speed=(e.clientX-drag.lastX)/dt;
        drag.lastX=e.clientX;drag.time=e.timeStamp;
      }
      direction=turn.direction;
      if(world&&!fallback&&!motion.matches){
        progress=turn.phase;wake();
      }
      return;
    }
    if(!world||fallback)return;
    const [x,y]=coords(e);
    aimX=clamp(x,-1,1);aimY=clamp(y,-1,1);
    world.move(x,y,e.clientX,e.pointerType);
    if(progress===1&&target){
      const i=world.pickWork(x,y);
      setLabel(i);
      if(i>=0)selected=i;
      button.style.cursor=i>=0?'pointer':'grab';
    }
  }
  function end(e,cancelled=false){
    if(!drag||e.pointerId!==drag.id)return;
    const d=drag;drag=null;
    ignoreClick=d.moved||cancelled;
    if(!d.moved){schedule();wake();return;}
    // Only count release velocity in the direction of the pull.
    const speed=e.timeStamp-d.time>90?0:d.speed*direction*Math.sign(d.start-d.travel);
    flip(cancelled?target:settleFace({...d,speed},target),true);
  }
  button.addEventListener('pointermove',move,{signal});
  button.addEventListener('pointerenter',e=>{
    if(e.pointerType==='mouse'){hovering=true;schedule();}
  },{signal});
  button.addEventListener('pointerleave',()=>{
    hovering=false;aimX=aimY=0;world?.leave();label.hidden=true;schedule();
  },{signal});
  button.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||drag)return;
    ignoreClick=false;clearTimeout(timer);
    const start=toTravel(progress);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,time:e.timeStamp,
      moved:false,speed:0,start,travel:start};
    button.setPointerCapture(e.pointerId);
  },{signal});
  button.addEventListener('pointerup',e=>end(e),{signal});
  for(const event of ['pointercancel','lostpointercapture'])button.addEventListener(event,e=>end(e,true),{signal});
  button.addEventListener('click',e=>{
    if(ignoreClick&&e.detail){ignoreClick=false;return;}
    engage();
    if(!target){flip(1);return;}
    if(!e.detail){preview(works[selected]);return;}
    if(world&&!fallback&&progress>.8){
      const [x,y]=coords(e),i=world.pickWork(x,y,e.pointerType==='touch' ? .26 : 0);
      if(i>=0){selected=i;preview(works[i]);}
      else flip(0);
    }else if(fallback){
      const index=[...flat.children].findIndex(node=>node.contains(document.elementFromPoint(e.clientX,e.clientY)));
      if(index>=0)preview(works[index]);
      else flip(0);
    }
  },{signal});
  const face=Promise.all([portrait,fonts]).then(([img])=>{
    if(signal.aborted)return;
    const cv=LC.cardBack(1280,810,img,LC.QR,true);
    cardFace=cv;
    if(!fallback||!target)flat.replaceChildren(cv);
    return img;
  });
  function paintFallback(){
    if(target)flat.innerHTML=works.map(w=>`<img src="/opening/works/${w.id}.jpg" alt="${name(w)}">`).join('');
    else if(cardFace)flat.replaceChildren(cardFace);
  }
  function flatMode(){
    if(signal.aborted)return;
    fallback=true;progress=target;cancelAnimationFrame(raf);
    stage.classList.remove('lp-ready');
    guide();schedule();
  }
  const visibility=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting&&entry.intersectionRatio>=.25;
    if(visible)wake();
    schedule();
  },{threshold:[0,.25]});
  visibility.observe(stage);
  function draw(now){
    raf=0;
    if(!visible||document.hidden||!world||signal.aborted||fallback)return;
    if(!paused&&previous&&progress===target&&now-previous<30&&!motion.matches){wake();return;}
    const dt=previous?Math.min((now-previous)/1000,.075):.016;
    previous=now;clock+=dt;
    const reduce=motion.matches;
    if(reduce)progress=target;
    else if(!drag){
      const seconds=settling ? .77 : target ? 1.85 : 1.55;
      progress+=clamp(target-progress,-dt/seconds,dt/seconds);
    }
    const angle=ease(clamp(progress/foldEnd)),city=ease(clamp((progress-.43)/.57));
    const speed=reduce?1:Math.min(1,dt*6);
    yaw+=((reduce?0:aimX*(.09+.22*city))-yaw)*speed;
    pitch+=((reduce?0:aimY*.08)-pitch)*speed;
    // Pull back with the near edge so neither corner clips the canvas when
    // the visitor holds the card halfway through a turn.
    const edge=Math.sin(Math.PI*angle);
    const view={theta:-.105-.145*city+yaw,phi:1.21-.56*city+pitch,
      fill:.832+.042*city-.15*edge,cy:.474+.07*city+.025*edge+(reduce?0:.009*Math.sin(clock*1.26))};
    world.frame({tc:10.2-4.6*city,dt,clock:reduce?0:clock,inter:progress===1&&!drag,demo:direction*Math.PI*(1-angle),still:0,view});
    // Paint a still portrait behind the film on load or resize. Only resume
    // animation and the timed flip once the visitor can see the card.
    if(!paused&&(!reduce||progress!==target))wake();
  }
  function wake(){if(!raf&&world&&!fallback&&visible&&!signal.aborted)raf=requestAnimationFrame(draw);}
  function resize(){if(!world||fallback)return;world.resize();wake();}
  const observer=new ResizeObserver(resize);
  motion.addEventListener('change',()=>{schedule();wake();},{signal});
  document.addEventListener('visibilitychange',()=>{previous=0;schedule();wake();},{signal});
  canvas.addEventListener('webglcontextlost',flatMode,{signal});
  guide();schedule();label.hidden=true;
  Promise.all([face,images,loadWorld()]).then(([img,entries])=>{
    if(signal.aborted)return;
    LC.WORKIMGS=Object.fromEntries(entries);
    LC.CFG.LIGHT.lamp=1.8;
    LC.CFG.LINE.rim=.9;
    world=LC.createWorld(canvas,true);world.setBack(img,LC.QR);
    world.resize();
    observer.observe(stage);
    stage.classList.add('lp-ready');wake();schedule();
  }).catch(flatMode);
  return {
    pause(){paused=true;drag=null;progress=0;previous=0;flip(0);},
    resume(){paused=false;previous=0;wake();schedule();},
    dispose(){cancelAnimationFrame(raf);clearTimeout(timer);visibility.disconnect();observer.disconnect();world?.core.dispose();world=null;}
  };
}
