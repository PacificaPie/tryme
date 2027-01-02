import {phoneViewport} from './phone-viewport.js';
import {attributionOf} from './reach-contract.js';

// The only identifiers transmitted are random per-document visit keys. Matching a tile to
// a rendered detail and an active iframe stays in this tab, including the work and session IDs.
export function visitFunnel(initial,send,landingId){
  const seen=new Map(), state={...initial,stage:0,direct:0,second:0,surface:'none'};
  let detail,playing,firstPlayed;
  if(landingId)state.landing=0;
  function observeAudience(member){
    if(typeof member==='boolean')state.audience??=member?'member':'guest';
  }
  const advance=(stage,surface,direct=0,second=0,landing=0)=>{
    if(stage<=state.stage&&direct<=state.direct&&second<=state.second&&landing<=(state.landing||0))return;
    if(landing)state.landing=Math.max(landing,state.landing||0);
    state.second=Math.max(state.second,second);
    if(stage>state.stage){state.stage=stage;state.surface=surface;}
    state.direct=Math.max(state.direct,direct);
    send({...state});
  };
  send({...state});
  return {
    see(id,surface,member){
      observeAudience(member);
      seen.set(id,surface);
      if(seen.size>300)seen.delete(seen.keys().next().value);
      advance(1,surface);
    },
    detail(id){
      detail={id,surface:seen.get(id)};
      advance(detail.surface?2:0,detail.surface,0,0,landingId&&id===landingId?1:0);
    },
    ready(session){
      const surface=detail?.id===session.work.id?detail.surface:null;
      observeAudience(typeof session.queue?.guest==='boolean'?!session.queue.guest:undefined);
      const ms=performance.now()-session.queue?.startedAt;
      if(!state.direct&&Number.isFinite(ms)&&ms>=0)state.latency=ms<2000?'fast':ms<5000?'medium':'slow';
      playing={session,surface,started:false,landing:landingId&&session.work.id===landingId&&detail?.id===landingId};
      advance(surface?3:0,surface,1,0,playing.landing?2:0);
    },
    input(session){
      if(playing?.session!==session)return;
      playing.started=true;
      firstPlayed??=session.work.id;
      advance(playing.surface?4:0,playing.surface,2,Number(firstPlayed!==session.work.id),playing.landing?3:0);
    },
    engage(session){
      if(playing?.session===session&&playing.started)advance(playing.surface?5:0,playing.surface,3,0,playing.landing?4:0);
    }
  };
}

let visit=null,initialized=false;
const listeners=new Set();
export function onReachEnabled(listener){
  if(visit)listener();
  else listeners.add(listener);
  return ()=>listeners.delete(listener);
}
export function reachEnabled(){return !!visit;}
export function reach(action,value){
  try{
    if(!visit||document.visibilityState!=='visible')return;
    if(action==='see'){
      const [path,query]=location.hash.slice(1).split('?');
      if(path!=='/feed'&&path!=='/'&&path!=='')return;
      const params=new URLSearchParams(query);
      visit.see(value.id,params.get('q')?'search':value.featured?'featured':value.recommend?'recommend':params.has('category')||params.get('view')==='all'?'library':'grid',value.member);
    }else if(action==='detail'){
      if(value.category==='game'&&value.source==='html')visit.detail(value.id);
    }else if(value.work?.category==='game')visit[action](value);
  }catch{ /* telemetry never affects navigation or play */ }
}

export async function startReach(guide=false){
  try{
    if(initialized||navigator.doNotTrack==='1'||navigator.globalPrivacyControl||window!==window.top)return;
    initialized=true;
    const route=location.hash.split('?')[0],entry=guide?'guide':route==='#/feed'?'feed':
      route.startsWith('#/work/')?'work':route.startsWith('#/publish')?'publish':
      ['','#/','#/intro'].includes(route)?'home':'other';
    const attribution=attributionOf(new URL(location.href),document.referrer);
    const site=location.hostname==='trymecard.cn'?'cn':location.hostname==='trymecard.com'?'com':'other';
    const landingId=route.match(/^#\/work\/([a-zA-Z0-9_-]{8,128})$/)?.[1];
    const nav=performance.getEntriesByType?.('navigation')?.[0];
    const ttfb=nav?.responseStart>0?(nav.responseStart<800?'fast':nav.responseStart<1800?'medium':'slow'):undefined;
    const path='/api/public/reach',options={credentials:'omit',referrerPolicy:'no-referrer',mode:'same-origin',redirect:'error'};
    const response=await fetch(path,{...options,signal:AbortSignal.timeout(3500)});
    if(!response.ok||(await response.json()).enabled!==true)return;
    if(document.hidden)await new Promise(resolve=>{
      const show=()=>{if(!document.hidden){document.removeEventListener('visibilitychange',show);resolve();}};
      document.addEventListener('visibilitychange',show);
    });
    const start=Date.now(),day=new Date(start).toISOString().slice(0,10);
    let timer,pending,until=0;
    function flush(){
      clearTimeout(timer);
      const data=pending;pending=null;
      if(!data||Date.now()<until||Date.now()-start>=1800000||new Date().toISOString().slice(0,10)!==day)return;
      void fetch(path,{...options,method:'POST',headers:{'Content-Type':'application/json','X-Funtrack-CSRF':'1'},
        body:JSON.stringify(data),keepalive:true,signal:AbortSignal.timeout(4500)}).then(response=>{
        if(response.status===429||response.status===503)until=Date.now()+60000;
      }).catch(()=>{});
    }
    visit=visitFunnel({visit:crypto.randomUUID(),entry,site,ttfb,...attribution,device:phoneViewport().matches?'mobile':'desktop'},data=>{
      // Let a fast feed impression replace the initial page write, and inputs replace readiness.
      // The most advanced state always contains the earlier steps. No retry or heartbeat.
      const delay=data.direct>=2?450:data.stage===1?650:1500;
      pending=data;clearTimeout(timer);timer=setTimeout(flush,delay);
    },landingId);
    window.addEventListener('pagehide',flush);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
    for(const notify of listeners)notify();
    listeners.clear();
  }catch{ /* disabled, blocked or unavailable */ }
}
