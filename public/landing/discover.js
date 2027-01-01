import {landingPicks} from './selection.js';
import {reviewedText} from '../work-localization.js';

export function galleryFeatures(works) {
  const listed = new Map((Array.isArray(works) ? works : []).map(work => [work?.id,work]));
  return landingPicks.flatMap(([slot,id,zh,en])=>{
    const work=listed.get(id);
    const cover='/api/public/works/'+id+'/cover';
    // Never expose a stale work or use an arbitrary URL from its metadata.
    if(work?.category!=='game' || work.name!==zh || work.coverUrl!==cover || typeof work.desc!=='string')return [];
    return [{slot,id,zh,en,cover,note:work.desc,author:typeof work.authorName==='string'?work.authorName:''}];
  });
}

// Only enable a card after its public cover decodes. A withdrawn work or a
// failed request must never turn into an unrelated sample from the film.
export function mountDiscover(rail,{signal,title,register,measure,english}){
  const slots=new Map([...rail.children].map(node=>[node.dataset.gallerySlot,node]));
  let nearCard;
  const nearGallery=new IntersectionObserver(async entries=>{
    if(!entries.some(e=>e.isIntersecting)||signal.aborted)return;
    nearGallery.disconnect();
    let picks=[];
    try{
      const response=await fetch('/api/public/discover?shelf=landing',{credentials:'omit',signal});
      if(response.ok)picks=galleryFeatures((await response.json()).works);
    }catch{ /* Search and the link to the full feed remain available. */ }
    if(signal.aborted)return;
    const targets=new Map(picks.map(work=>[slots.get(work.slot),work]));
    for(const node of slots.values())if(!targets.has(node))node.remove();
    rail.removeAttribute('aria-busy');
    measure();
    if(!picks.length)return;
    nearCard=new IntersectionObserver(entries=>{
      for(const {isIntersecting,target} of entries){
        if(!isIntersecting)continue;
        nearCard.unobserve(target);
        const work=targets.get(target);
        const cover=new Image();
        cover.alt='';cover.fetchPriority='low';cover.src=work.cover;
        const summary=english?reviewedText('desc',work.note).catch(()=>null):null;
        Promise.all([cover.decode(),summary]).then(([,translation])=>{
          if(signal.aborted||!target.isConnected)return;
          register({...work,summary:translation||work.note});
          target.querySelector('.lp-frame').append(cover);
          target.querySelector('.lp-caption span').textContent=title(work);
          target.dataset.work=work.id;
          target.disabled=false;
        }).catch(()=>{
          if(signal.aborted)return;
          target.remove();
          measure();
        });
      }
    },{root:rail,rootMargin:'0px 75%'});
    for(const node of targets.keys())if(node)nearCard.observe(node);
  },{rootMargin:'700px 0px'});
  nearGallery.observe(rail);
  signal.addEventListener('abort',()=>{nearGallery.disconnect();nearCard?.disconnect();},{once:true});
}
