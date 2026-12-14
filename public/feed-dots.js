// The dot matrix on the Feed. Every page of it (the front page and the pages behind 看全部) has dust behind it,
// a halo that a work lights up with, and a city at its foot; the front page's banner has a ground of dots as
// well. dot-matrix.js decides which cells are lit; this file reads the pictures, sizes the canvases and follows
// the pointer. Each canvas holds one pixel per cell and is shown at CELL px a cell.
import {BONE,lumaFromPixels,plate,bake,dissolve,echoField,haloField,accentFromPixels,dust} from './dot-matrix.js';

export const CELL=4;
const REACH=6;                        // how far a work's halo reaches, in cells: the gap between two works
const CITY={src:'/assets/home/city-luma.png',cols:640,rows:88,sky:16};   // sky: the rows above every roof, which hold only stars
const wide=()=>globalThis.matchMedia?.('(min-width:721px)').matches!==false;
const still=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;

// What the dots are made of is the style sheet's to say (on .feed-dots), once for each appearance: on the dark
// page bone dots on ink, lit where a picture is light; on the white page ink dots on paper, inked where a picture
// is dark. `level` is how light a work's own colour is drawn so that it shows on that ground.
function palette(element){
  const css=element?globalThis.getComputedStyle?.(element):null,value=name=>String(css?.getPropertyValue?.(name)||'').trim();
  const triple=(name,fallback)=>{const parts=value(name).split(/[\s,]+/).map(Number);return parts.length===3&&parts.every(Number.isFinite)?parts:fallback;};
  const number=(name,fallback)=>{const parsed=parseFloat(value(name));return Number.isFinite(parsed)?parsed:fallback;};
  return {dot:triple('--dot',BONE),ground:triple('--dot-ground',[8,8,10]),shadows:number('--dot-sense',1)<0,level:number('--light-level',0.66)};
}

function sheet(cols,rows,name){
  const canvas=document.createElement('canvas');canvas.width=cols;canvas.height=rows;
  if(name){canvas.className=name;canvas.setAttribute('aria-hidden','true');canvas.style.width=cols*CELL+'px';canvas.style.height=rows*CELL+'px';}
  return canvas;
}
function resize(canvas,cols,rows){canvas.width=cols;canvas.height=rows;canvas.style.width=cols*CELL+'px';canvas.style.height=rows*CELL+'px';}
const put=(canvas,data,cols,rows)=>canvas.getContext('2d').putImageData(new ImageData(data,cols,rows),0,0);
const loaded=image=>Boolean(image&&image.complete&&image.naturalWidth>0);
// A picture squeezed whole into cols x rows of RGBA. null when it is not there yet or may not be read (a picture
// from another origin).
function pixels(image,cols,rows){
  if(!(image.naturalWidth||image.width)||!(image.naturalHeight||image.height))return null;
  try{
    const g=sheet(cols,rows).getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';
    g.drawImage(image,0,0,cols,rows);
    return g.getImageData(0,0,cols,rows).data;
  }catch{return null;}
}

// The banner. The cover stands whole at the right and keeps its colours. At its left edge it turns, cell by cell,
// into its own dots; left of that the same picture goes on mirrored, out of focus and fainter, still as dots.
// Around the pointer the dots gather and the picture gives way to them a little further.
function banner(section,tint){
  const frame=section?.querySelector('.feed-hero-frame'),track=section?.querySelector('.feed-hero-track'),slides=[...(section?.querySelectorAll('.feed-hero-slide')||[])];
  if(!frame||!track||!slides.length)return ()=>{};
  const plates=new Map(),stop=new AbortController(),{signal}=stop;
  let lamp={x:0,y:0},glow=0,aim=0,raf=0,again=0,carrier=null;   // carrier: the slide the light is drawn on
  const showing=()=>slides[Math.min(slides.length-1,Math.max(0,Math.round(track.scrollLeft/Math.max(1,track.clientWidth))))];
  // A preview video that has started stands where the cover was; the dots made from the cover no longer match it.
  const filmed=slide=>Boolean(slide.querySelector('.feed-hero-video.is-playing'));
  function draw(slide,power=glow){
    const p=plates.get(slide);if(!p)return;
    const film=filmed(slide),on=power>0.01;
    // Which cells still show the picture: all but its left edge, where it turns into dots. With the pointer near
    // that edge the dots reach a little further in around it; further into the picture nothing is touched.
    const pull=on&&!film?2.4*power*Math.min(1,Math.max(0,1-(lamp.x-p.from-p.width*0.5)/(p.width*0.5+40))):0;
    const shown=pull>0.02?dissolve(p.cols,p.rows,{from:p.from,width:p.width,light:{x:lamp.x,y:lamp.y,radius:34,strength:pull}},p.live):p.shown;
    const {cols,rows,ink}=p,ground=tint.ground;
    for(let y=0;y<rows;y++)for(let x=p.first;x<cols;x++){const j=y*cols+x,a=j*4;if(shown[j])ink[a+3]=0;else{ink[a]=ground[0];ink[a+1]=ground[1];ink[a+2]=ground[2];ink[a+3]=255;}}
    put(p.curtain,ink,cols,rows);
    const light=on?{x:lamp.x,y:lamp.y,radius:46,strength:0.5*power,gain:2*power}:null;
    put(p.ground,plate(film?p.echo:p.field,cols,rows,{color:tint.dot,hidden:shown,light,tones:2},p.out),cols,rows);
  }
  function build(slide){
    const art=slide.querySelector('.feed-hero-art'),cover=slide.querySelector('.feed-hero-cover');if(!art)return;
    let curtain=art.querySelector('.feed-hero-curtain'),ground=art.querySelector('.feed-hero-ground');
    if(!wide()){curtain?.remove();ground?.remove();plates.delete(slide);return;}
    const box=slide.getBoundingClientRect(),cols=Math.ceil(box.width/CELL),rows=Math.ceil(box.height/CELL);if(!cols||!rows)return;
    if(!curtain){curtain=sheet(cols,rows,'feed-hero-curtain');ground=sheet(cols,rows,'feed-hero-ground');art.append(curtain,ground);}
    resize(curtain,cols,rows);resize(ground,cols,rows);
    // Where the picture stands inside the banner (the element is as tall as the banner; a very wide picture is
    // fitted inside it), and how much of its left edge turns into dots.
    let from=cols,width=0,field=new Float32Array(cols*rows),echo=field;
    if(loaded(cover)){
      const rect=cover.getBoundingClientRect(),ratio=cover.naturalWidth/cover.naturalHeight,w=Math.min(rect.width,rect.height*ratio),h=Math.min(rect.height,rect.width/ratio);
      const top=(rect.top-box.top+(rect.height-h)/2)/CELL,pw=Math.max(1,Math.round(w/CELL)),ph=Math.max(1,Math.round(h/CELL));
      from=(rect.left-box.left+(rect.width-w)/2)/CELL;width=Math.min(60,w/CELL*0.26);
      const data=pixels(cover,pw,ph);
      if(data){
        // On ink it is the picture's lights that become dots; on paper, its shadows. A little more contrast than
        // the picture has, either way.
        const picture=lumaFromPixels(data,pw,ph);
        for(let j=0;j<picture.length;j++){const tone=tint.shadows?1-picture[j]:picture[j];picture[j]=Math.min(1,Math.pow(tone,1.1)*1.1);}
        // On paper the mirror is kept lighter than on ink: a sheet with less on it reads better under ink words.
        field=echoField(picture,pw,ph,cols,rows,{at:from,top,near:tint.shadows?0.78:0.9,far:tint.shadows?0.1:0.2});
        echo=field.slice();const first=Math.max(0,Math.round(from));for(let y=0;y<rows;y++)echo.fill(0,y*cols+Math.min(cols,first),(y+1)*cols);
      }
    }
    const shown=dissolve(cols,rows,{from,width});
    plates.set(slide,{cols,rows,from,width,first:Math.max(0,Math.floor(from)-1),field,echo,shown,live:new Uint8Array(cols*rows),curtain,ground,ink:new Uint8ClampedArray(cols*rows*4),out:new Uint8ClampedArray(cols*rows*4)});
    draw(slide,slide===carrier?glow:0);
  }
  const rebuild=()=>{for(const slide of slides)build(slide);};
  // Only the slide that is showing carries the light; one the banner has turned away from is drawn plain again.
  const tick=()=>{
    raf=0;glow+=(aim-glow)*0.2;if(Math.abs(aim-glow)<0.01)glow=aim;
    const now=showing();if(carrier&&carrier!==now)draw(carrier,0);
    draw(now);carrier=glow>0?now:null;
    if(glow!==aim)raf=requestAnimationFrame(tick);
  };
  const wake=()=>{if(!raf)raf=requestAnimationFrame(tick);};
  frame.addEventListener('pointermove',event=>{
    if(event.pointerType==='touch')return;
    // Not while the pointer is on something to press: the light is for the picture.
    const busy=Boolean(event.target?.closest?.('.feed-hero-thumbs,.feed-hero-copy a,button'));
    if(!busy){const box=showing().getBoundingClientRect();lamp={x:(event.clientX-box.left)/CELL,y:(event.clientY-box.top)/CELL};}
    aim=busy?0:1;wake();
  },{passive:true,signal});
  frame.addEventListener('pointerleave',()=>{aim=0;wake();},{passive:true,signal});
  // While the banner turns with the pointer on it, the light moves to the slide that comes in.
  track.addEventListener('scroll',()=>{if(carrier&&carrier!==showing())wake();},{passive:true,signal});
  // 'playing' does not bubble; it is heard on the way down.
  section.addEventListener('playing',event=>{const slide=event.target?.closest?.('.feed-hero-slide');if(slide)requestAnimationFrame(()=>draw(slide,slide===carrier?glow:0));},{capture:true,signal});
  for(const slide of slides){const cover=slide.querySelector('.feed-hero-cover');if(cover&&!loaded(cover))cover.addEventListener('load',()=>build(slide),{once:true,signal});}
  // The banner changes size with the window; the grid is laid out again a moment after it settles.
  const watch=globalThis.ResizeObserver?new ResizeObserver(()=>{clearTimeout(again);again=setTimeout(rebuild,120);}):null;
  watch?.observe(frame);
  rebuild();
  return ()=>{stop.abort();watch?.disconnect();clearTimeout(again);cancelAnimationFrame(raf);};
}

// A work lights up in its own colour: a ring, and around it a halo of dots that spreads out from the ring. Both
// are made the first time the pointer (or the keyboard) reaches the work, wherever on the Feed it is shown (a
// row on the front page, or the grid behind 看全部); the style sheet shows them while it stays there.
function works(host,tint){
  const made=new WeakMap(),stop=new AbortController(),{signal}=stop;
  let on=null,raf=0;
  function prepare(tile){
    const media=tile.querySelector('.work-tile-media'),cover=tile.querySelector('.cover'),image=cover?.querySelector('img');
    if(!media||!cover||(image&&!loaded(image)))return null;
    const rect=cover.getBoundingClientRect(),w=rect.width/CELL,h=rect.height/CELL,before=made.get(tile);
    if(before&&Math.abs(before.w-w)<0.5&&Math.abs(before.h-h)<0.5)return before;
    const data=image?pixels(image,16,10):null,color=(data&&accentFromPixels(data,{lightness:tint.level}))||tint.dot;
    tile.style.setProperty('--light',color.join(' '));
    const radius=parseFloat(getComputedStyle(cover).borderTopLeftRadius)||16,cols=Math.ceil(w)+2*REACH,rows=Math.ceil(h)+2*REACH;
    before?.halo.remove();
    const halo=sheet(cols,rows,'work-halo');halo.style.left=halo.style.top=-REACH*CELL+'px';media.prepend(halo);
    // The dots begin one cell out from the ring, so the ring stays a clean line.
    const now={halo,cols,rows,color,w,h,box:{x:REACH-1,y:REACH-1,w:w+2,h:h+2,r:radius/CELL+1},out:new Uint8ClampedArray(cols*rows*4)};
    made.set(tile,now);return now;
  }
  const paint=(m,reach)=>put(m.halo,plate(haloField(m.cols,m.rows,{box:m.box,reach,strength:0.7,power:1.2}),m.cols,m.rows,{color:m.color,tones:2,dim:0.46},m.out),m.cols,m.rows);
  function light(tile,spread){
    const m=prepare(tile);if(!m)return;
    cancelAnimationFrame(raf);
    if(!spread||still()){paint(m,REACH-1);return;}
    // Timed by the frames themselves: it starts on the first one, whenever that comes.
    let start=0;paint(m,1);
    const step=time=>{start||=time;const t=Math.min(1,(time-start)/340),ease=1-Math.pow(1-t,3);paint(m,1+(REACH-2)*ease);if(t<1)raf=requestAnimationFrame(step);};
    raf=requestAnimationFrame(step);
  }
  host.addEventListener('pointerover',event=>{
    if(event.pointerType==='touch'||!wide())return;
    const tile=event.target?.closest?.('.work-tile');
    if(tile&&tile!==on){on=tile;light(tile,true);}
  },{passive:true,signal});
  host.addEventListener('pointerout',event=>{if(on&&!on.contains(event.relatedTarget))on=null;},{passive:true,signal});
  host.addEventListener('focusin',event=>{const tile=event.target?.closest?.('.work-tile');if(tile&&tile!==on&&wide())light(tile,false);},{signal});
  return ()=>{stop.abort();cancelAnimationFrame(raf);host.querySelectorAll?.('.work-halo').forEach(halo=>halo.remove());};
}

// The page's rows stand in a column; the dust and the city reach across the whole window. This tells the style
// sheet how far the column is from either edge of it (without the scroll bar, which 100vw would count in).
function bleed(host){
  const stop=new AbortController();
  const measure=()=>{
    const box=host.getBoundingClientRect(),width=document.documentElement.clientWidth;
    host.style.setProperty('--bleed-left',Math.max(0,Math.round(box.left))+'px');host.style.setProperty('--bleed-right',Math.max(0,Math.round(width-box.right))+'px');
  };
  measure();globalThis.addEventListener?.('resize',measure,{passive:true,signal:stop.signal});
  return ()=>stop.abort();
}

// The card's dust, as a tile the style sheet lays behind the page.
function specks(host,tint){
  // Large enough that the same specks do not come round twice across a screen.
  const size=1024,canvas=sheet(size,size),g=canvas.getContext('2d');
  g.fillStyle=`rgb(${tint.dot.join(',')})`;
  for(const speck of dust(size,size,{count:330,seed:11})){g.globalAlpha=speck.alpha;g.fillRect(speck.x,speck.y,speck.size,speck.size);}
  host.style.setProperty('--dust',`url(${canvas.toDataURL('image/png')})`);
}

// The city at the foot of the page: a strip of brightness (rendered once, kept as a small picture) that is turned
// into dots here. The dots gather around the pointer, and where the city is clicked they stay.
export function mountFeedCity(host,tint=palette(host)){
  const band=host.querySelector('.feed-city'),canvas=band?.querySelector('canvas');if(!band||!canvas)return ()=>{};
  const {cols,rows}=CITY,stop=new AbortController(),{signal}=stop,out=new Uint8ClampedArray(cols*rows*4);
  let field=null,lamp={x:0,y:0},glow=0,aim=0,raf=0;
  resize(canvas,cols,rows);
  const draw=()=>{if(field)put(canvas,plate(field,cols,rows,{color:tint.dot,tones:2,light:glow>0.01?{x:lamp.x,y:lamp.y,radius:58,strength:0.1*glow,gain:1.5*glow}:null},out),cols,rows);};
  const tick=()=>{raf=0;glow+=(aim-glow)*0.2;if(Math.abs(aim-glow)<0.01)glow=aim;draw();if(glow!==aim)raf=requestAnimationFrame(tick);};
  const wake=()=>{if(!raf)raf=requestAnimationFrame(tick);};
  const image=new Image();image.decoding='async';
  image.addEventListener('load',()=>{
    const data=pixels(image,cols,rows);if(!data||signal.aborted)return;
    field=lumaFromPixels(data,cols,rows);
    // By day there are no stars: on paper the sky above the roofs is left empty.
    if(tint.shadows)field.fill(0,0,CITY.sky*cols);
    band.classList.add('is-ready');draw();
  },{once:true});
  image.src=CITY.src;
  // The landing page fits the same skyline to a smaller phone viewport.
  const point=(event,box)=>({
    x:(event.clientX-box.left)*cols/(box.width||cols*CELL),
    y:(event.clientY-box.top)*rows/(box.height||rows*CELL)
  });
  // The light follows the pointer while it is over the strip, and for a little way above it.
  globalThis.addEventListener?.('pointermove',event=>{
    if(!field||event.pointerType==='touch')return;
    const box=canvas.getBoundingClientRect(),near=event.clientY>box.top-160&&event.clientY<box.bottom+40;
    if(near)lamp=point(event,box);
    const next=near?1:0;if(next!==aim||near){aim=next;wake();}
  },{passive:true,signal});
  // A click on the city itself (the strip lets clicks through, so this is the page under it, never a link or a
  // button) leaves that part lit until the page is drawn again.
  globalThis.addEventListener?.('pointerdown',event=>{
    if(!field||event.button>0||event.target?.closest?.('a,button,input,textarea,select,label,[role="button"]'))return;
    const {x,y}=point(event,canvas.getBoundingClientRect());
    if(x<0||y<0||x>=cols||y>=rows)return;
    field=bake(field,cols,rows,{x,y,radius:30,strength:0.05,gain:1.7});draw();
  },{passive:true,signal});
  return ()=>{stop.abort();cancelAnimationFrame(raf);};
}

const here=()=>typeof document!=='undefined'&&typeof document.createElement==='function';

// root: a page of the Feed (.feed-dots), with the city's strip already in it. Lays the dust, tells the style sheet
// how far the dust and the city may reach, and lights a work up wherever on the page it is. Returns what undoes it.
export function mountFeedDots(root){
  if(!here()||typeof root?.querySelector!=='function')return ()=>{};
  let undo=[];
  try{const tint=palette(root);specks(root,tint);undo=[bleed(root),works(root,tint),mountFeedCity(root,tint)];}
  catch{/* Decoration only: a browser without canvas keeps the plain page. */}
  return ()=>{for(const stop of undo)stop();};
}

// host: the front page's shelves, after their markup is in place. The banner's ground of dots.
export function mountBannerDots(host){
  if(!here()||typeof host?.querySelector!=='function')return ()=>{};
  let undo=()=>{};
  try{const section=host.querySelector('.feed-hero');undo=banner(section,palette(section||host));}
  catch{/* Decoration only. */}
  return ()=>undo();
}
