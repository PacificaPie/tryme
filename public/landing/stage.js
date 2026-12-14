// Same portrait, geometry, lights and nine shop windows as the film. Only
// the camera and the direction of the folding timeline change for the hero.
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
  let progress=0,target=0, yaw=0, pitch=0, aimX=0, aimY=0, orbit=0, drag, selected=1;
  let seen=false, timer, touched=false, fallback=false,cardFace;
  const firstName=say('翻开名片','Flip the card'), secondName=say('回到正面','Show portrait');
  const portrait=loadImage('/opening/img/portrait.jpg').catch(()=>null);
  const images=Promise.all(works.map(async w=>[w.id,await loadImage('/opening/works/'+w.id+'.jpg')]));
  const fonts=Promise.allSettled(['900 30px "Noto Serif SC"','700 48px "Big Shoulders Display"','400 14px "JetBrains Mono"'].map(font=>document.fonts.load(font,LC.backGlyphs()+'0037')));
  const name=w=>say(w.zh,w.en);

  function guide(){
    const text=target?secondName:firstName;
    toggle.querySelector('span').textContent=text;
    toggle.setAttribute('aria-pressed',Boolean(target));
    button.setAttribute('aria-label',target?say('方向键选择作品，回车查看','Arrow keys to select, Enter to preview'):text);
    hint.textContent=target?(fallback?say('点击封面看作品','Choose a cover'):say('拖动旋转 · 点击建筑预览','Drag to rotate · Select a building')):say('看看背面的世界','See what’s inside');
    stage.classList.toggle('lp-open',!!target);
    if(fallback)paintFallback();
  }
  function flip(to){
    clearTimeout(timer);target=to;selected=1;orbit=0;
    if(to&&!motion.matches&&!fallback)onReveal();
    button.style.cursor=to&&!fallback?'grab':'pointer';
    label.hidden=true;guide();wake();
  }
  function schedule(){
    clearTimeout(timer);
    if(visible&&!document.hidden&&!paused&&!seen&&!touched&&!motion.matches&&(world||fallback)){
      timer=setTimeout(()=>{seen=true;flip(1);},3800);
    }
  }
  function engage(){touched=true;clearTimeout(timer);}
  function setLabel(index){
    label.hidden=index<0;
    if(index>=0)label.textContent=name(works[index]);
  }
  function keyboard(event){
    if(!target)return;
    if(event.key==='Escape'){flip(0);return;}
    if(!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp'].includes(event.key))return;
    event.preventDefault();engage();
    selected=(selected+(['ArrowRight','ArrowDown'].includes(event.key)?1:-1)+works.length)%works.length;
    setLabel(selected);
  }
  button.addEventListener('keydown',keyboard,{signal});
  toggle.addEventListener('click',()=>{engage();flip(1-target);},{signal});
  const coords=e=>{
    const r=canvas.getBoundingClientRect();
    return [2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height];
  };
  function hover(e){
    const [x,y]=coords(e);
    aimX=clamp(x,-1,1);aimY=clamp(y,-1,1);
    if(drag){
      const dx=e.clientX-drag.x;
      if(Math.abs(dx)>6)drag.moved=true;
      if(drag.moved&&target){orbit=clamp(drag.orbit-dx/canvas.clientWidth*1.8,-.82,1.03);label.hidden=true;}
    }
    if(!world||fallback)return;
    if(drag?.moved)wake();
    world.move(x,y,e.clientX,e.pointerType);
    if(progress===1&&!drag){
      const i=world.pickWork(x,y);
      setLabel(i);
      if(i>=0)selected=i;
      button.style.cursor=i>=0?'pointer':'grab';
    }
  }
  button.addEventListener('pointermove',hover,{signal});
  button.addEventListener('pointerleave',()=>{
    aimX=aimY=0;world?.leave();label.hidden=true;
  },{signal});
  button.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    engage();drag={x:e.clientX,orbit,moved:false};
    button.setPointerCapture(e.pointerId);
  },{signal});
  button.addEventListener('pointercancel',()=>{drag=null;},{signal});
  button.addEventListener('click',e=>{
    engage();
    const moved=drag?.moved;drag=null;
    if(!target){flip(1);return;}
    if(moved)return;
    if(!e.detail){preview(works[selected]);return;}
    if(world&&!fallback&&progress>.8){
      const [x,y]=coords(e),i=world.pickWork(x,y,e.pointerType==='touch' ? .26 : 0);
      if(i>=0){selected=i;preview(works[i]);}
    }else if(fallback){
      const index=[...flat.children].findIndex(node=>node.contains(document.elementFromPoint(e.clientX,e.clientY)));
      if(index>=0)preview(works[index]);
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
    fallback=true;cancelAnimationFrame(raf);
    stage.classList.remove('lp-ready');
    guide();schedule();
  }
  const visibility=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible)wake();
    schedule();
  });
  visibility.observe(stage);
  function draw(now){
    raf=0;
    if(!visible||document.hidden||paused||!world||signal.aborted||fallback)return;
    if(previous&&progress===target&&now-previous<30&&!motion.matches){wake();return;}
    const dt=previous?Math.min((now-previous)/1000,.075):.016;
    previous=now;clock+=dt;
    const reduce=motion.matches;
    progress=reduce?target:progress+clamp(target-progress,-dt/1.55,dt/1.85);
    const angle=ease(clamp(progress/.47)),city=ease(clamp((progress-.38)/.62));
    const speed=reduce?1:Math.min(1,dt*6);
    yaw+=((reduce?0:aimX*.09)+orbit-yaw)*speed;
    pitch+=((reduce?0:aimY*.08)-pitch)*speed;
    // Opening fold is reversible. At 5.6s all nine buildings are standing.
    const view={theta:-.105-.145*city+yaw,phi:1.21-.56*city+pitch,
      fill:.832+.042*city,cy:.474+.07*city+(reduce?0:.009*Math.sin(clock*1.26))};
    world.frame({tc:10.2-4.6*city,dt,clock:reduce?0:clock,inter:progress===1,demo:Math.PI*(1-angle),still:0,view});
    // During autoplay the world can finish loading while drawing is paused.
    // Keep the portrait visible through the film fade until we have a frame.
    if(!stage.classList.contains('lp-ready'))stage.classList.add('lp-ready');
    if(!reduce||progress!==target)wake();
  }
  function wake(){if(!raf&&world&&!fallback&&!paused&&visible&&!signal.aborted)raf=requestAnimationFrame(draw);}
  function resize(){if(!world||fallback)return;world.resize();wake();}
  const observer=new ResizeObserver(resize);
  motion.addEventListener('change',()=>{schedule();wake();},{signal});
  document.addEventListener('visibilitychange',()=>{previous=0;schedule();wake();},{signal});
  canvas.addEventListener('webglcontextlost',flatMode,{signal});
  guide();label.hidden=true;
  Promise.all([face,images,loadWorld()]).then(([img,entries])=>{
    if(signal.aborted)return;
    LC.WORKIMGS=Object.fromEntries(entries);
    LC.CFG.LIGHT.lamp=1.8;
    LC.CFG.LINE.rim=.9;
    world=LC.createWorld(canvas,true);world.setBack(img,LC.QR);
    world.resize();
    observer.observe(stage);
    wake();schedule();
  }).catch(flatMode);
  return {
    pause(){engage();flip(0);progress=0;previous=0;cancelAnimationFrame(raf);draw(performance.now());paused=true;},
    resume(){paused=false;previous=0;seen=touched=false;wake();schedule();},
    dispose(){cancelAnimationFrame(raf);clearTimeout(timer);visibility.disconnect();observer.disconnect();world?.core.dispose();world=null;}
  };
}
