/* Adapted from the user-supplied 灯城名片 scene. Data, lifecycle and UI are owned by TryMe. */
import {attachCityGestures} from './gestures.js';
import {createCardBack} from './back.js';
import {portraitLight, REST_LIGHT} from './portrait-light.js';

// Cancel the orbit camera's elevation so the printed face is square to the viewer.
export function portraitPose(elevation){
  return {yaw:Math.PI,pitch:elevation-Math.PI/2};
}

export function createCityPlayer(canvas,onSelect,onHover,options={}) {
var SP=window.SP;
var U=SP.u,C=SP.CFG,TM=C.T,END=TM.end,T=THREE;
var core=SP.createCore(canvas),scene=SP.createScene(core),cam=SP.createCam(core),heroes=scene.heroes,N=heroes.length;
var reduce=matchMedia('(prefers-reduced-motion: reduce)'),saved=options.state;
var tt=saved?saved.time:options.autoplay&&!reduce.matches&&options.face!=='back'?0:END,playing=saved?saved.playing:tt<END,last=0,clock=0,raf=0,disposed=false,paused=false,until=0;
var rotation={yaw:saved?.rotation?.yaw??(options.face==='back'?Math.PI:0),pitch:saved?.rotation?.pitch||0},touchIdx=saved?.touchIndex??-1;
var facing=options.face||'front',frontAmount=1,flip=saved?.flip?structuredClone(saved.flip):null;
var portraitFirst=options.portraitFirst!==false;
var pose=portraitFirst&&options.face==='back'?(saved?.face==='back'?saved.pose:'display'):'free';
var light=REST_LIGHT,targetLight=REST_LIGHT;
function targetPose(){
  const s=core.size(),compact=s.w<600||s.w/s.h<.9;
  return portraitPose(U.track(compact?C.CAM.phiP:C.CAM.phi,END));
}
function aimAt(e){
  if(pose!=='display'||reduce.matches)return;
  targetLight=portraitLight(canvas,e);
  wake();
}
/* 作品那一面的入场（楼一栋栋升起来）留到第一次翻过去的时候放 */
var introPending=portraitFirst&&!saved&&!!options.autoplay&&options.face==='back';
/* 第一次看作品：人像那面先暗下去，入场再从头亮起来。两头的机位差得远，硬转会跳一下，所以不转 */
var dip=null;
function arr(v){return Array(N).fill(v);}function approach(a,b,step){return a<b?Math.min(b,a+step):Math.max(b,a-step);}
var st={rise:arr(0),hinge:arr(1),on:arr(0),glow:arr(0),lampOn:arr(0),fill:0,fillDown:0,city:0,winOn:0,load:0,attached:true,nameA:0,floorA:1,traceA:.4,padA:.4,tram:{x:0,k:0,light:1}};
var addedIndex=-1,addedAt=0,accent=0,releasing=false;
var exposure=null,caption=null;
// The automatic cue borrows the normal hover label until the first interaction.
function clearCaption(){
  if(!caption)return;
  clearTimeout(caption.timer);
  caption.node.textContent='';
  caption.node.style.removeProperty('opacity');
  caption=null;
}
// Use the cover's own material. Leave its neighbours and the stage lighting alone.
function updateExposure(){
  if(!exposure)return;
  const {uniforms,gamma,gain}=exposure;
  const now=performance.now();
  if(exposure.start===null&&!reduce.matches){
    // The first texture can still be the placeholder while the cover downloads.
    if(!(uniforms.tMap.value.image instanceof HTMLImageElement)&&now<exposure.deadline)return;
    exposure.start=now;
  }
  const elapsed=now-exposure.start;
  const light=reduce.matches?0:U.eio(U.seg(elapsed,0,270))*(1-U.eio(U.seg(elapsed,900,2950)));
  if(caption)caption.node.style.opacity=reduce.matches?'1':String(Math.min(1,light*1.6));
  uniforms.uGamma.value=gamma*(1-.54*light);
  uniforms.uGain.value=gain*(1+.32*light);
  if(reduce.matches||elapsed>=2950){
    exposure=null;
    if(!reduce.matches)clearCaption();
  }
}
var pop=arr(0),hov=arr(0),pinned=arr(false),city=false,cityAt=0,cityOffAt=-99,cityK=0,popMax=0,hoverIdx=saved?.hoverIndex??-1;
function isCard(){return tt>=TM.home;}
  function compute(dt){
    var i,h,g0,f0,q,card=isCard();
    st.load=U.seg(tt,TM.load[0],TM.load[1])+0.45*U.seg(tt,TM.load[1],TM.load[1]+0.6);
    st.attached=tt<TM.walk[1];
    cityK=approach(cityK,city&&card?1:0,dt/(city?1.3:0.7));popMax=0;
    for(i=0;i<N;i++){
      h=heroes[i];g0=TM.growStart+TM.growAt[h.rank];f0=TM.foldStart+h.rank*TM.foldGap;
      hov[i]=approach(hov[i],i===hoverIdx?1:0,dt/0.2);
      /* 整座城：进城时九栋按次序起，收回时倒着一栋栋收 */
      var want=card&&(i===hoverIdx||pinned[i]||(city?(reduce.matches||clock-cityAt>h.rank*0.08):(!reduce.matches&&clock-cityOffAt<(N-1-h.rank)*0.07)));
      pop[i]=approach(pop[i],want?1:0,dt/(want?0.85:0.8));popMax=Math.max(popMax,pop[i]);
      if(st.attached){st.rise[i]=U.back(U.seg(tt,g0,g0+TM.growDur),1.25);st.hinge[i]=1;}
      else{
        /* 收拢：q 是这栋楼收到哪了（匀速）。沉、落、躺三步各自缓起缓停：
           前 56% 楼带着窗沉下去，窗落到名片上立住；后 50% 窗往后一躺，成为名片上的一块小图 */
        q=U.seg(tt,f0,f0+TM.foldDur);
        /* 悬停那一路反过来：窗先立起来（0–0.3），楼再从它身后顶上来（0.3–1）；起和落用同一条对称的缓动 */
        st.rise[i]=Math.max(1-U.eio(U.seg(q,0,0.56)),U.eio(U.seg(pop[i],0.3,1)));
        st.hinge[i]=Math.max(1-U.eio(U.seg(q,0.50,1)),U.eio(U.seg(pop[i],0,0.3)));
      }
      /* 楼顶到位的那一刻（回弹曲线走到 45% 时）窗开始亮 */
      st.on[i]=U.eo(U.seg(tt,g0+TM.growDur*0.45,g0+TM.growDur*0.45+TM.lightDur));
      st.glow[i]=hov[i];
      if(i===addedIndex){
        var progress=reduce.matches?1:U.eio(U.seg(clock-addedAt,0,.56));
        accent=releasing?(reduce.matches?0:approach(accent,0,dt/.24)):.38+.62*progress;
        st.hinge[i]=Math.max(st.hinge[i],.22*accent);
        st.glow[i]=Math.max(st.glow[i],accent);
      }
    }
    st.fill=U.eio(U.seg(tt,TM.fill[0],TM.fill[1]));st.fillDown=U.seg(tt,TM.fillDown[0],TM.fillDown[1]);st.city=U.c01(cityK*1.3-0.3);   /* 进城时配楼比主楼晚 0.3 秒起 */
    st.winOn=Math.max(U.seg(tt,2.6,4.6)*(1-U.seg(tt,TM.winOff[0],TM.winOff[1])),cityK);
    for(i=0;i<7;i++){var t0=U.lerp(TM.lamps[0],TM.lamps[1],i/6);st.lampOn[i]=Math.max(U.eio(U.seg(tt,t0,t0+0.35))*(1-U.seg(tt,TM.lampsOff[0],TM.lampsOff[1])),U.seg(cityK,0.6,1));}
    if(cityK>0.01){var x=((clock*0.9)%10.6)-5.3;st.tram.x=x;st.tram.k=U.seg(cityK,0.7,1)*U.seg(5.3-Math.abs(x),0,0.6);}
    else{var TR=C.TRAM;st.tram.x=TR.x0+TR.v*(tt-TR.t0);st.tram.k=U.eio(U.seg(tt,TR.show[0],TR.show[1]))*(1-U.eio(U.seg(tt,TR.hide[0],TR.hide[1])));}
    st.traceA=U.lerp(U.lerp(0.44,C.LINE.trace,U.seg(tt,1.6,3.2)),C.LINE.traceCard,U.seg(tt,9.4,10.8));
    /* 九块地基在长楼之前一起亮一下：先交代“这里要长东西了” */
    st.padA=U.lerp(U.lerp(0.44,C.LINE.pad,U.seg(tt,1.6,3.2)),C.LINE.padCard,U.seg(tt,9.4,10.8))+0.4*Math.sin(Math.PI*U.seg(tt,1.5,1.75));
    st.nameA=Math.max(C.LINE.nameDim,U.eio(U.seg(tt,TM.name[0],TM.name[1]))*0.92);
    st.floorA=1-U.eio(U.seg(tt,TM.lift[0],TM.lift[0]+1.3));
  }


function draw(dt){
  updateExposure();
  core.shared.uTime.value=clock;compute(dt);
  var s=core.size(),cs=cam.at(tt,s.w/s.h,{x:0,y:0},{city:U.eio(cityK),hov:U.eio(popMax),rotation:rotation,height:Math.max(0,...heroes.map((h,i)=>h.H*st.rise[i]))});
  scene.setPortrait(s.w<600);scene.update(st);
  if(addedIndex>=0){
    const cover=scene.screens[addedIndex].mesh;
    cover.scale.setScalar(1+.12*accent);
    cover.position.y+=.30*accent;
    if(releasing&&!accent)addedIndex=-1;
  }
  back.resize();back.update(rotation.yaw,light);core.render({tilt:0,focus:cs.focus});
  frontAmount=cs.front;var next=frontAmount<-.02?'back':frontAmount>.02?'front':facing;
  canvas.dataset.playback=playing?'intro':'settled';canvas.dataset.face=next;canvas.dataset.turning=String(!!flip||!!dip);
  canvas.classList.toggle('portrait-rest',pose==='display'&&!flip&&!dip&&next==='back');
  /* 作品那面已经被看到了（拖过去的也算），入场就不再补放 */
  if(next!==facing){facing=next;if(next==='front')introPending=false;options.onFace?.(next);}
}
function request(){if(!disposed&&!paused&&!document.hidden&&!raf)raf=requestAnimationFrame(frame);}
function wake(){until=performance.now()+1800;request();}
function frame(now){
  raf=0;if(disposed||paused||document.hidden)return;
  var dt=last?Math.min(.05,(now-last)/1000):1/60;last=now;clock+=dt;
  if(playing){tt=Math.min(END,tt+dt);playing=tt<END;}
  // The simulation caps dt on slow frames. Keep the turn on real time.
  if(flip){
    var k=reduce.matches?1:U.eio(Math.min(1,Math.max(0,(now-flip.startedAt)/500)));rotation.yaw=U.lerp(flip.from.yaw,flip.to.yaw,k);rotation.pitch=U.lerp(flip.from.pitch,flip.to.pitch,k);
    if(k>=1)flip=null;}
  if(dip){
    dip.k=Math.min(1,dip.k+dt/(dip.out?.24:.36));canvas.style.opacity=String(dip.out?1-dip.k:dip.k);
    if(dip.k>=1){
      if(dip.out){rotation.yaw=Math.round(rotation.yaw/(2*Math.PI))*2*Math.PI;rotation.pitch=0;tt=0;playing=true;dip={out:false,k:0};}
      else{dip=null;canvas.style.opacity='';}
    }
  }
  if(reduce.matches){dt=2;tt=END;playing=false;}
  if(pose!=='free'&&!flip&&!dip)Object.assign(rotation,targetPose());
  light=U.lerp(light,targetLight,1-Math.exp(-dt*10));
  draw(dt);if(playing||flip||dip||(!reduce.matches&&(city||exposure||now<until)))request();else last=0;
}
function rayAt(e){var r=canvas.getBoundingClientRect(),ray=new T.Raycaster();core.camera.updateMatrixWorld(true);ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),core.camera);return ray.ray;}
function canSelect(){return frontAmount>.15&&!flip;}
function hit(e){
  if(!canSelect())return -1;
  const ray=rayAt(e);
  if(addedIndex>=0&&new T.Raycaster(ray.origin,ray.direction).intersectObject(scene.screens[addedIndex].mesh,false).length)return addedIndex;
  return scene.pick(ray,st.rise,e.pointerType==='mouse'?0:.2);
}
function websiteHit(e){return frontAmount<-.15&&!flip&&back.websiteHit(rayAt(e));}
function hover(i){
  if(addedIndex>=0){releasing=true;clearCaption();}
  hoverIdx=i;canvas.style.cursor=i>=0?'pointer':'grab';onHover(i);wake();}
function settle(){if(dip){dip=null;canvas.style.opacity='';}var wasPlaying=playing;tt=END;playing=false;if(wasPlaying)draw(reduce.matches?2:0);wake();return wasPlaying;}
function rotate(yaw,pitch){settle();flip=null;pose='free';touchIdx=-1;hover(-1);rotation.yaw=(rotation.yaw+yaw)%(Math.PI*2);rotation.pitch=(rotation.pitch+pitch)%(Math.PI*2);draw(reduce.matches?2:0);wake();}
function showFace(face,animate=true,level=false){
  settle();touchIdx=-1;hover(-1);light=targetLight=REST_LIGHT;
  pose=portraitFirst&&face==='back'?(level?'level':'display'):'free';
  var intro=face==='front'&&introPending&&animate&&!reduce.matches;if(face==='front')introPending=false;
  if(intro){flip=null;dip={out:true,k:0};wake();return;}
  const {yaw,pitch}=pose==='free'?{yaw:face==='back'?Math.PI:0,pitch:0}:targetPose();
  // Take the shortest turn, then settle on the canonical angle even after a full drag.
  rotation.yaw-=Math.round((rotation.yaw-yaw)/(2*Math.PI))*2*Math.PI;
  rotation.pitch-=Math.round((rotation.pitch-pitch)/(2*Math.PI))*2*Math.PI;
  const to={yaw,pitch};
  if(animate&&!reduce.matches)flip={from:{...rotation},to,startedAt:performance.now(),face};
  else{flip=null;Object.assign(rotation,to);}
  draw(reduce.matches?2:0);wake();
}
const back=createCardBack(core,scene.group,options.author||{},wake);
const gestures=attachCityGestures(canvas,{
  onStart:e=>{if(e.pointerType==='mouse')canvas.focus({preventScroll:true});return settle()||!!flip;},
  onHover:e=>{if(playing||flip)return;aimAt(e);if(!e){if(touchIdx<0)hover(-1);return;}touchIdx=-1;var i=hit(e);if(i!==hoverIdx||addedIndex>=0&&i>=0)hover(i);if(i<0)canvas.style.cursor=websiteHit(e)?'pointer':'grab';},
  onTap:e=>{if(websiteHit(e)){options.onWebsite?.();return;}var i=hit(e);if(e.pointerType!=='mouse'){if(i<0){touchIdx=-1;hover(-1);}else if(touchIdx===i)onSelect(i);else{touchIdx=i;hover(i);}}else if(i>=0)onSelect(i);},
  onDrag:(dx,dy)=>rotate(-dx*.009,dy*.009),
});
function motionChange(){light=targetLight=REST_LIGHT;if(reduce.matches)settle();wake();}
reduce.addEventListener('change',motionChange);
core.onMedia=wake;core.resize();if(pose!=='free'&&!flip)Object.assign(rotation,targetPose());draw(2);if(hoverIdx>=0)onHover(hoverIdx);wake();
return {
  setWork:scene.setWork,resize:function(){core.resize();targetLight=REST_LIGHT;wake();},
  snapshot:()=>({time:tt,playing,face:facing,pose,rotation:{...rotation},touchIndex:touchIdx,hoverIndex:hoverIdx,flip:flip?structuredClone(flip):null}),
  canSelect,rotate,showFace,flip:function(){showFace((flip?.face||facing)==='back'?'front':'back');},/* Esc：结束入场、把当前这一面摆正，不替人翻面 */
  resetView:function(){showFace(facing==='back'?'back':'front',false,true);},
  pause:function(value){paused=value;if(value){gestures.cancel();cancelAnimationFrame(raf);raf=0;last=0;}else wake();},
  spotlight:function(i,waitForCover,node){
    if(!scene.screens[i])return;
    settle();
    // Start with the cover already legible. Keep the lift below the normal hover height.
    addedIndex=i;addedAt=clock;releasing=false;
    const uniforms=scene.screens[i].mat.uniforms;
    exposure={uniforms,gamma:uniforms.uGamma.value,gain:uniforms.uGain.value,
      start:waitForCover?null:performance.now(),deadline:performance.now()+1000};
    node.style.opacity='0';
    onHover(i);
    caption={node,timer:setTimeout(clearCaption,reduce.matches?2950:4100)};
    draw(0);
  },
  focus:function(i){if(facing==='back'||flip)showFace('front',false);settle();touchIdx=-1;hover(i);},
  dispose:function(){clearCaption();disposed=true;cancelAnimationFrame(raf);gestures.dispose();reduce.removeEventListener('change',motionChange);back.dispose();scene.dispose();core.dispose();}
};
}
