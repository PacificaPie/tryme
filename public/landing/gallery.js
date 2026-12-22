// Keep the native snap rail in charge of scrolling, focus and hit testing.
// Only the artwork inside each button moves through the perspective.
export function mountGallery(root,{signal,motion}){
  const rail=root.querySelector('.lp-rail');
  const prev=root.querySelector('[data-prev]'),next=root.querySelector('[data-next]');
  let cards;
  const thumb=root.querySelector('.lp-track i');
  let frame,spacing,start,width,max;
  function position(){
    frame=0;
    if(!width)return;
    const x=Math.min(max,Math.max(0,rail.scrollLeft));
    prev.disabled=x<2;
    next.disabled=x>=max-2;
    thumb.style.transform='translateX('+(100*x/width)+'%)';
    for(const [index,card] of cards.entries()){
      const offset=(start+spacing*index-x-width/2)/spacing;
      const depth=motion.matches?0:Math.max(-1.3,Math.min(1.3,offset));
      card.style.setProperty('--turn',(-depth*12).toFixed(2)+'deg');
      card.style.setProperty('--scale',(1-.055*Math.abs(depth)).toFixed(3));
    }
  }
  function measure(){
    cards=[...rail.children];
    rail.hidden=!cards.length;
    width=rail.clientWidth;
    const scrollable=rail.scrollWidth>width;
    prev.parentElement.hidden=thumb.parentElement.hidden=!scrollable;
    if(!width)return;
    spacing=cards.length>1?cards[1].offsetLeft-cards[0].offsetLeft:cards[0].offsetWidth;
    start=cards[0].offsetLeft+cards[0].offsetWidth/2;
    max=Math.max(0,rail.scrollWidth-width);
    thumb.style.width=(100*width/(max+width))+'%';
    refresh();
  }
  function refresh(){if(!frame&&width&&spacing)frame=requestAnimationFrame(position);}
  function move(direction){
    rail.scrollBy({left:direction*spacing,behavior:motion.matches?'instant':'smooth'});
  }
  next.addEventListener('click',()=>move(1),{signal});
  prev.addEventListener('click',()=>move(-1),{signal});
  rail.addEventListener('scroll',refresh,{passive:true,signal});
  motion.addEventListener('change',refresh,{signal});
  const resize=new ResizeObserver(measure);
  resize.observe(rail);
  measure();
  signal.addEventListener('abort',()=>{resize.disconnect();cancelAnimationFrame(frame);},{once:true});
  return measure;
}

// Zoom from the clicked cover, keeping the image fixed to the dialog's top
// edge. A building picked in the 3D scene uses the standard dialog reveal.
export function revealFromCover(dialog,cover){
  const from=cover.getBoundingClientRect(),to=dialog.querySelector('img').getBoundingClientRect();
  if(!from.width||!to.width)return;
  const x=from.left+from.width/2-to.left-to.width/2;
  dialog.animate([
    {transform:'translate('+x+'px,'+(from.top-to.top)+'px) scale('+from.width/to.width+')',opacity:.25},
    {transform:'none',opacity:1}
  ],{duration:460,easing:'cubic-bezier(.2,.78,.2,1)'});
}
