// Curated public works occupy specific gallery slots. The film, the interactive
// city and other installations keep their nine original, bundled examples.
const features = [
  ['slipway','670d7657-72f4-47f4-816b-32e09f821234','末班检票','Last Train Check','Check travel documents and spot impostors before the last train leaves.'],
  ['magma','a4bd23ac-e1af-4d73-aff9-1bfcb1e9fa99','掼蛋·好友茶局','Guandan Tea Room','Invite friends to a four-player game of Guandan. Bots can fill the empty seats.'],
  ['citadel','da435fb0-3853-47a8-8447-76c04309c9f1','01 胶卷网站灵感-5 观片器','Film Gallery 05 · Slide Viewer','Slide through a class photo exhibition on a vintage film viewer.'],
  ['giza','cc58a367-7181-4c22-8e15-9091e4094072','咕噜洞洞','Snack Sinkhole','Drag a tiny hole around the table to gobble up desserts and outgrow your rivals.'],
  ['redhood','4150428c-ea6d-4e5b-b1de-39134b278611','塘里有货-捞鱼小游戏','Pond Haul','Drain a pond and search the mud with your bare hands. What will you catch?'],
  ['sandstorm','b9ea7882-0aaf-4e86-8044-6a00ac5d38ca','隔窗有雨','Rain at the Window','What if?'],
];

export function galleryFeatures(works) {
  const listed = new Map((Array.isArray(works) ? works : []).map(work => [work?.id,work]));
  return features.flatMap(([slot,id,zh,en,summary])=>{
    const work=listed.get(id);
    const cover='/api/public/works/'+id+'/cover';
    // Never expose a stale work or use an arbitrary URL from its metadata.
    if(work?.name!==zh || work.coverUrl!==cover || typeof work.desc!=='string')return [];
    return [{slot,id,zh,en,summary,cover,note:work.desc,author:typeof work.authorName==='string'?work.authorName:''}];
  });
}

// Keep each local cover, title and preview together until the replacement is
// public and its image decodes. Load only near Discover, then near the rail's
// visible cards. A bad cover or a slow connection never blocks the rest.
export function mountDiscover(rail,{signal,title,register}){
  const slots=new Map([...rail.children].map(node=>[node.dataset.work,node]));
  let nearCard;
  const nearGallery=new IntersectionObserver(async entries=>{
    if(!entries.some(e=>e.isIntersecting)||signal.aborted)return;
    nearGallery.disconnect();
    let picks;
    try{
      const response=await fetch('/api/public/discover?sort=newest&limit=48',{credentials:'omit',signal});
      if(!response.ok)return;
      picks=galleryFeatures((await response.json()).works);
    }catch{return;}
    if(signal.aborted||!picks.length)return;
    const targets=new Map(picks.map(work=>[slots.get(work.slot),work]));
    nearCard=new IntersectionObserver(entries=>{
      for(const {isIntersecting,target} of entries){
        if(!isIntersecting)continue;
        nearCard.unobserve(target);
        const work=targets.get(target);
        const cover=new Image();
        cover.alt='';cover.fetchPriority='low';cover.src=work.cover;
        cover.decode().then(()=>{
          if(signal.aborted||!target.isConnected||target.matches(':focus,:active'))return;
          register(work);
          target.querySelector('img').replaceWith(cover);
          target.querySelector('.lp-caption span').textContent=title(work);
          target.dataset.work=work.id;
        }).catch(()=>{});
      }
    },{root:rail,rootMargin:'0px 75%'});
    for(const node of targets.keys())if(node)nearCard.observe(node);
  },{rootMargin:'700px 0px'});
  nearGallery.observe(rail);
  signal.addEventListener('abort',()=>{nearGallery.disconnect();nearCard?.disconnect();},{once:true});
}
