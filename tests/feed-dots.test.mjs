import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountFeedDots,mountBannerDots,CELL} from '../public/feed-dots.js';

const read=file=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8');

// feed-dots.js keeps its own failures to itself (the page must not depend on a decoration), so a mistake in it
// would only show as dots that never appear. This stands in for the browser closely enough to run all of it:
// canvases that record what is put on them, pictures that are already loaded, and frames stepped by hand.
function browser(look={}){
  const frames=[],canvases=[],listeners=[],observers=[];
  const listen=owner=>(type,handler,options={})=>listeners.push({owner,type,handler,signal:options.signal,capture:options.capture===true});
  const fire=(owner,type,event={})=>listeners.filter(l=>l.owner===owner&&l.type===type&&!l.signal?.aborted).forEach(l=>l.handler(event));
  const box=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
  function canvas(){
    const c={width:0,height:0,className:'',style:{},attributes:{},painted:[],removed:false,parent:null,
      setAttribute(name,value){this.attributes[name]=value;},remove(){this.removed=true;},toDataURL:()=>'data:image/png;base64,AAAA',
      getBoundingClientRect(){return box(0,1200,this.width*CELL,this.height*CELL);},
      getContext(){return {
        set fillStyle(value){},set globalAlpha(value){},fillRect(){},drawImage(){},
        // Every picture reads as the same thing: light on the left, dark on the right, a warm colour throughout.
        getImageData:(x,y,w,h)=>{const data=new Uint8ClampedArray(w*h*4);for(let j=0;j<w*h;j++){const v=Math.round(250-210*((j%w)/Math.max(1,w-1)));data.set([v,Math.round(v*0.6),Math.round(v*0.3),255],j*4);}return {data};},
        // What was put on it: how many full and dim dots, how many of either in the top sixteen rows, and the first dot's colour.
        putImageData:image=>{let lit=0,dim=0,top=0;for(let j=3;j<image.data.length;j+=4){if(image.data[j]===255)lit++;else if(image.data[j])dim++;if(image.data[j]&&j<image.width*16*4)top++;}c.painted.push({width:image.width,height:image.height,lit,dim,top,first:firstDot(image.data)});},
      };}};
    canvases.push(c);return c;
  }
  const firstDot=data=>{for(let j=0;j<data.length;j+=4)if(data[j+3])return [data[j],data[j+1],data[j+2]];return null;};
  globalThis.document={createElement:tag=>{assert.equal(tag,'canvas');return canvas();},hidden:false,documentElement:{clientWidth:1440}};
  globalThis.ImageData=class{constructor(data,width,height){this.data=data;this.width=width;this.height=height;}};
  globalThis.matchMedia=query=>({matches:query.includes('min-width')});
  globalThis.requestAnimationFrame=callback=>{frames.push(callback);return frames.length;};
  globalThis.cancelAnimationFrame=id=>{if(id>0)frames[id-1]=null;};
  // What the style sheet says the dots are made of (nothing said: bone on ink, as on the dark page).
  globalThis.getComputedStyle=()=>({borderTopLeftRadius:'16px',getPropertyValue:name=>look[name]||''});
  globalThis.ResizeObserver=class{constructor(callback){this.callback=callback;this.watching=[];observers.push(this);}observe(target){this.watching.push(target);}disconnect(){this.watching=[];}};
  globalThis.Image=class{constructor(){this.naturalWidth=640;this.naturalHeight=88;this.complete=false;pictures.push(this);}addEventListener(type,handler){this['on'+type]=handler;}};
  const pictures=[];
  globalThis.addEventListener=listen(globalThis);
  // Runs the frames that are waiting, and the ones they ask for, a sixtieth of a second apart.
  let now=1000;
  const step=(count=1)=>{for(let i=0;i<count;i++){const due=frames.splice(0);now+=16;for(const callback of due)callback?.(now);}};
  return {frames,canvases,listeners,observers,pictures,listen,fire,box,step,clock:()=>now};
}

function page(b){
  // A banner 1180 x 500 with two slides; a landscape image followed by a square image.
  const frame={addEventListener:b.listen('frame')},track={scrollLeft:0,clientWidth:1180,addEventListener:b.listen('track')};
  const slides=[0,1].map(index=>{
    const kids=[],art={kids,querySelector:selector=>kids.find(kid=>'.'+kid.className===selector)||null,append(...added){kids.push(...added);}};
    const cover={complete:true,naturalWidth:index?1000:1600,naturalHeight:1000,getBoundingClientRect:()=>b.box(index?1860:380,100,index?500:800,500),addEventListener(){}};
    const slide={index,art,video:false,getBoundingClientRect:()=>b.box(index*1180,100,1180,500),
      querySelector:selector=>selector==='.feed-hero-art'?art:selector==='.feed-hero-cover'?cover:selector==='.feed-hero-video.is-playing'?(slide.video?{}:null):null};
    return slide;
  });
  const hero={addEventListener:b.listen('hero'),querySelector:selector=>selector==='.feed-hero-frame'?frame:selector==='.feed-hero-track'?track:null,querySelectorAll:selector=>selector==='.feed-hero-slide'?slides:[]};
  const shelves={querySelector:selector=>selector==='.feed-hero'?hero:null};
  // Two works: one with a picture, one without.
  const tile=(withPicture)=>{
    const media={kids:[],prepend(child){this.kids.unshift(child);}},image=withPicture?{complete:true,naturalWidth:800,naturalHeight:500}:null;
    const cover={getBoundingClientRect:()=>b.box(100,700,400,250),querySelector:selector=>selector==='img'?image:null};
    const t={media,vars:{},style:{setProperty(name,value){t.vars[name]=value;}},contains:other=>other===t||other?.tile===t,
      querySelector:selector=>selector==='.work-tile-media'?media:selector==='.cover'?cover:null};
    return t;
  };
  const tiles=[tile(true),tile(false)];
  const cityCanvas=globalThis.document.createElement('canvas'),band={classes:[],classList:{add:name=>band.classes.push(name)},querySelector:selector=>selector==='canvas'?cityCanvas:null};
  const host={vars:{},style:{setProperty(name,value){host.vars[name]=value;}},addEventListener:b.listen('host'),column:[130,1180],getBoundingClientRect:()=>b.box(host.column[0],100,host.column[1],1600),
    querySelector:selector=>selector==='.feed-city'?band:null,
    querySelectorAll:selector=>selector==='.work-halo'?tiles.flatMap(t=>t.media.kids):[]};
  const over=t=>({pointerType:'mouse',target:{tile:t,closest:selector=>selector==='.work-tile'?t:null},relatedTarget:null});
  return {host,shelves,hero,frame,track,slides,tiles,band,cityCanvas,over};
}

test('nothing is drawn where there is no document, and what either mount returns can always be called',()=>{
  for(const mount of [mountFeedDots,mountBannerDots]){
    const undo=mount({querySelector(){throw new Error('The page is not touched without a document');}});
    assert.equal(typeof undo,'function');assert.doesNotThrow(undo);
    assert.doesNotThrow(()=>mount(null)());
  }
});

test('on the page: the banner gets its curtain and its ground, a work its halo and colour, the city its dots',async()=>{
  const b=browser(),p=page(b);
  try{
    // The page lays the dust, lights works up and draws the city; the front page's shelves add the banner.
    const undoPage=mountFeedDots(p.host),undoBanner=mountBannerDots(p.shelves),undo=()=>{undoBanner();undoPage();};
    // The dust: one tile of specks, handed to the style sheet.
    assert.match(p.host.vars['--dust'],/^url\(data:image\/png;base64,/);
    // The dust and the city reach across the window: the style sheet is told how far the column is from each edge,
    // and told again when the window changes.
    assert.deepEqual([p.host.vars['--bleed-left'],p.host.vars['--bleed-right']],['130px','130px']);
    globalThis.document.documentElement.clientWidth=1920;p.host.column=[370,1180];b.fire(globalThis,'resize');
    assert.deepEqual([p.host.vars['--bleed-left'],p.host.vars['--bleed-right']],['370px','370px']);

    // The banner. Each slide has two canvases over its picture, one pixel per cell.
    const cols=Math.ceil(1180/CELL),rows=Math.ceil(500/CELL);
    for(const slide of p.slides){
      const [curtain,ground]=slide.art.kids;
      assert.equal(curtain.className,'feed-hero-curtain');assert.equal(ground.className,'feed-hero-ground');
      for(const sheet of [curtain,ground]){assert.equal(sheet.width,cols);assert.equal(sheet.height,rows);assert.equal(sheet.style.width,cols*CELL+'px');assert.equal(sheet.attributes['aria-hidden'],'true');assert.equal(sheet.painted.length,1);}
      // The curtain is ink over the picture's left edge; the ground is bone dots, some of them the half tone.
      assert.deepEqual(curtain.painted[0].first,[8,8,10]);assert.ok(curtain.painted[0].lit>500&&curtain.painted[0].lit<rows*60,'Only the edge is covered: '+curtain.painted[0].lit);
      assert.deepEqual(ground.painted[0].first,[0xEC,0xE9,0xE2]);assert.ok(ground.painted[0].lit>100&&ground.painted[0].dim>100,JSON.stringify(ground.painted[0]));
    }
    assert.deepEqual(p.slides[0].art.kids[0].painted,p.slides[1].art.kids[0].painted,'Same dissolve on square and landscape covers');
    // The pointer on the banner's left: the slide that is showing is drawn again, frame by frame, until the light settles.
    const [curtain,ground]=p.slides[0].art.kids,rest=ground.painted[0];
    b.fire('frame','pointermove',{pointerType:'mouse',clientX:300,clientY:300,target:{closest:()=>null}});
    b.step(40);
    const lit=ground.painted.at(-1);
    assert.ok(ground.painted.length>5,'Eased over several frames');assert.equal(b.frames.length,0,'and then it stops asking for frames');
    assert.ok(lit.lit+lit.dim>rest.lit+rest.dim+300,'More dots around the pointer: '+JSON.stringify([rest,lit]));
    assert.equal(p.slides[1].art.kids[1].painted.length,1,'The slide that is not showing is left alone');
    // The banner turns while the pointer is on it: the light goes with the slide that comes in, and comes back with it.
    const other=p.slides[1].art.kids[1],dots=sheet=>sheet.painted.at(-1).lit+sheet.painted.at(-1).dim;
    p.track.scrollLeft=1180;b.fire('track','scroll');b.step(3);
    assert.deepEqual(ground.painted.at(-1),rest,'The slide that left is plain again');assert.ok(dots(other)>other.painted[0].lit+other.painted[0].dim+300);
    p.track.scrollLeft=0;b.fire('track','scroll');b.step(3);
    assert.deepEqual(other.painted.at(-1),other.painted[0]);assert.deepEqual(ground.painted.at(-1),lit);assert.equal(b.frames.length,0);
    // Near the picture's edge the dots reach further into it: more of the curtain is drawn.
    const before=curtain.painted.at(-1).lit;
    b.fire('frame','pointermove',{pointerType:'mouse',clientX:400,clientY:300,target:{closest:()=>null}});b.step(40);
    assert.ok(curtain.painted.at(-1).lit>before+200,`${curtain.painted.at(-1).lit} > ${before}`);
    // Well inside the picture nothing is taken from it.
    b.fire('frame','pointermove',{pointerType:'mouse',clientX:1000,clientY:300,target:{closest:()=>null}});b.step(40);
    assert.equal(curtain.painted.at(-1).lit,curtain.painted[0].lit);
    // On something to press, and off the banner, the light goes out.
    b.fire('frame','pointermove',{pointerType:'mouse',clientX:300,clientY:300,target:{closest:selector=>selector.includes('button')?{}:null}});b.step(60);
    assert.deepEqual(ground.painted.at(-1),rest);
    b.fire('frame','pointermove',{pointerType:'mouse',clientX:300,clientY:300,target:{closest:()=>null}});b.step(40);
    b.fire('frame','pointerleave');b.step(60);assert.deepEqual(ground.painted.at(-1),rest);
    // A finger does not carry a light.
    const count=ground.painted.length;b.fire('frame','pointermove',{pointerType:'touch',clientX:300,clientY:300,target:{closest:()=>null}});b.step(5);assert.equal(ground.painted.length,count);
    // Once a slide's preview video is playing, the dots made from the cover no longer stand in for the picture.
    p.slides[0].video=true;b.fire('hero','playing',{target:{closest:selector=>selector==='.feed-hero-slide'?p.slides[0]:null}});b.step(2);
    assert.ok(ground.painted.at(-1).lit+ground.painted.at(-1).dim<rest.lit+rest.dim,'Only the mirror at the left is still dots');
    assert.ok(b.listeners.find(l=>l.owner==='hero'&&l.type==='playing').capture,'"playing" does not bubble; it is heard on the way down');
    // The window changes size: the grid is laid out again.
    assert.equal(b.observers.length,1);assert.deepEqual(b.observers[0].watching,[p.frame]);

    // A work. The first time the pointer reaches it, it gets a colour from its cover and a halo that spreads.
    const [first,second]=p.tiles;
    b.fire('host','pointerover',p.over(first));
    assert.match(first.vars['--light'],/^\d+ \d+ \d+$/);
    const [r,g,blue]=first.vars['--light'].split(' ').map(Number);assert.ok(r>g&&g>blue,'A warm cover gives a warm light: '+first.vars['--light']);
    const halo=first.media.kids[0];assert.equal(halo.className,'work-halo');assert.equal(first.media.kids.length,1);
    assert.equal(halo.width,400/CELL+12);assert.equal(halo.height,Math.ceil(250/CELL)+12);assert.equal(halo.style.left,'-24px');assert.equal(halo.style.top,'-24px');
    const start=halo.painted[0];b.step(40);const full=halo.painted.at(-1);
    assert.ok(halo.painted.length>5&&full.lit+full.dim>start.lit+start.dim,'It spreads outward from the ring: '+JSON.stringify([halo.painted.length,start,full]));
    assert.equal(b.frames.length,0,'and stops when it is there');
    assert.deepEqual(full.first,[r,g,blue],'in the same colour as the ring');
    // Moving about inside the same work does not start it again; coming back to it does.
    const painted=halo.painted.length;b.fire('host','pointerover',p.over(first));b.step(3);assert.equal(halo.painted.length,painted);
    b.fire('host','pointerout',{relatedTarget:null});b.fire('host','pointerover',p.over(first));b.step(40);
    assert.ok(halo.painted.length>painted);assert.equal(first.media.kids.length,1,'The same halo is drawn again, not another one made');
    // A work with no picture lights up in bone; the keyboard lights a work too, without the spreading.
    b.fire('host','focusin',p.over(second));
    assert.equal(second.vars['--light'],'236 233 226');assert.equal(second.media.kids[0].painted.length,1);

    // The city: nothing until its picture has loaded, then one strip of 640 x 88 cells.
    assert.equal(b.pictures.length,1);assert.equal(b.pictures[0].src,'/assets/home/city-luma.png');
    assert.deepEqual(p.band.classes,[]);assert.equal(p.cityCanvas.painted.length,0);
    b.pictures[0].complete=true;b.pictures[0].onload();
    assert.deepEqual(p.band.classes,['is-ready']);assert.deepEqual([p.cityCanvas.width,p.cityCanvas.height,p.cityCanvas.painted.length],[640,88,1]);
    const dark=p.cityCanvas.painted[0];
    b.fire(globalThis,'pointermove',{pointerType:'mouse',clientX:1200,clientY:1300});b.step(40);
    const bright=p.cityCanvas.painted.at(-1);assert.ok(bright.lit>dark.lit,'Brighter around the pointer');
    b.fire(globalThis,'pointermove',{pointerType:'mouse',clientX:1200,clientY:200});b.step(60);
    assert.deepEqual(p.cityCanvas.painted.at(-1),dark,'and as it was once the pointer is far above it');
    // A click on the city leaves that part lit after the pointer has gone; a click on a link or outside it does nothing.
    const plain={pointerType:'mouse',button:0,clientX:1200,clientY:1300,target:{closest:()=>null}};
    b.fire(globalThis,'pointerdown',{...plain,target:{closest:selector=>selector.includes('button')?{}:null}});
    b.fire(globalThis,'pointerdown',{...plain,clientY:900});b.fire(globalThis,'pointerdown',{...plain,button:2});
    assert.deepEqual(p.cityCanvas.painted.at(-1),dark);
    b.fire(globalThis,'pointerdown',plain);
    const kept=p.cityCanvas.painted.at(-1);assert.ok(kept.lit>dark.lit,JSON.stringify([dark,kept]));
    b.fire(globalThis,'pointermove',{pointerType:'mouse',clientX:1200,clientY:1300});b.step(40);
    b.fire(globalThis,'pointermove',{pointerType:'mouse',clientX:1200,clientY:200});b.step(60);
    assert.deepEqual(p.cityCanvas.painted.at(-1),kept,'Still lit');

    // Undone: no listener is left, the halos are gone, nothing more is drawn.
    undo();
    assert.ok(b.listeners.every(listener=>listener.signal?.aborted),'Every listener was tied to something that has been aborted');
    assert.deepEqual(b.observers[0].watching,[]);assert.ok(p.tiles.every(t=>t.media.kids.every(kid=>kid.removed)));
    const total=b.canvases.reduce((sum,sheet)=>sum+sheet.painted.length,0);
    b.fire('frame','pointermove',{pointerType:'mouse',clientX:300,clientY:300,target:{closest:()=>null}});b.fire('host','pointerover',p.over(first));b.step(10);
    assert.equal(b.canvases.reduce((sum,sheet)=>sum+sheet.painted.length,0),total);
  }finally{
    for(const name of ['document','ImageData','matchMedia','requestAnimationFrame','cancelAnimationFrame','getComputedStyle','ResizeObserver','Image','addEventListener'])delete globalThis[name];
  }
});

test('on the white page the same dots are ink on paper: inked where a picture is dark, darker colours, no stars',()=>{
  const paint=look=>{
    const b=browser(look),p=page(b);
    const undoPage=mountFeedDots(p.host),undoBanner=mountBannerDots(p.shelves);
    const [curtain,ground]=p.slides[0].art.kids;
    b.fire('host','pointerover',p.over(p.tiles[0]));b.step(40);
    b.fire('host','focusin',p.over(p.tiles[1]));
    b.pictures[0].complete=true;b.pictures[0].onload();
    const result={curtain:curtain.painted[0],ground:ground.painted[0],light:p.tiles[0].vars['--light'].split(' ').map(Number),plain:p.tiles[1].vars['--light'],halo:p.tiles[0].media.kids[0].painted.at(-1).first,city:p.cityCanvas.painted[0]};
    undoBanner();undoPage();return result;
  };
  try{
    const dark=paint({}),white=paint({'--dot':'14 15 18','--dot-ground':'236 233 226','--dot-sense':'-1','--light-level':'.42'});
    // The picture gives way to paper, and what takes its place is ink.
    assert.deepEqual(white.curtain.first,[236,233,226]);assert.deepEqual(white.ground.first,[14,15,18]);
    assert.equal(white.curtain.lit,dark.curtain.lit,'The same cells give way; only what they are made of differs');
    // The stand-in picture is light at its left edge: on ink that is where the dots are thickest, on paper thinnest.
    assert.ok(white.ground.lit+white.ground.dim<(dark.ground.lit+dark.ground.dim)*0.8&&white.ground.lit<dark.ground.lit,JSON.stringify([dark.ground,white.ground]));
    // A work's own colour keeps its hue and is drawn darker, so it shows on white; a work with no picture lights up in ink.
    const lightness=([r,g,b])=>(Math.max(r,g,b)+Math.min(r,g,b))/510;
    assert.ok(lightness(dark.light)>0.6&&lightness(white.light)<0.48,JSON.stringify([dark.light,white.light]));
    assert.ok(white.light[0]>white.light[1]&&white.light[1]>white.light[2],'Still the warm colour of the cover');
    assert.deepEqual(white.halo,white.light);assert.equal(white.plain,'14 15 18');assert.equal(dark.plain,'236 233 226');
    // The city: the same strip in ink, without the rows of sky that hold only stars.
    assert.deepEqual(white.city.first,[14,15,18]);assert.ok(dark.city.top>1000,'The stand-in strip has dots in its sky');assert.equal(white.city.top,0);
    assert.equal(dark.city.lit+dark.city.dim-(white.city.lit+white.city.dim),dark.city.top,'What is missing is exactly the sky; the roofs and everything under them are the same dots');
    // A value the style sheet garbles falls back to the dark page's rather than to nothing.
    const odd=paint({'--dot':'red','--dot-ground':'','--dot-sense':'up','--light-level':'bright'});
    assert.deepEqual(odd.ground,dark.ground);assert.deepEqual(odd.light,dark.light);
  }finally{
    for(const name of ['document','ImageData','matchMedia','requestAnimationFrame','cancelAnimationFrame','getComputedStyle','ResizeObserver','Image','addEventListener'])delete globalThis[name];
  }
});

test('on a phone, and where the canvas cannot be had, the page is simply the page',()=>{
  const b=browser(),p=page(b);
  try{
    globalThis.matchMedia=()=>({matches:false});
    const undoPage=mountFeedDots(p.host),undoBanner=mountBannerDots(p.shelves);
    assert.ok(p.slides.every(slide=>slide.art.kids.length===0),'No dots on the upright banner');
    b.fire('host','pointerover',p.over(p.tiles[0]));assert.equal(p.tiles[0].media.kids.length,0);
    undoBanner();undoPage();
    // A browser that will not hand out a canvas: nothing is thrown at the page.
    globalThis.matchMedia=query=>({matches:query.includes('min-width')});
    globalThis.document.createElement=()=>{throw new Error('no canvas');};
    assert.doesNotThrow(()=>mountFeedDots(p.host)());assert.doesNotThrow(()=>mountBannerDots(p.shelves)());
    // Shelves with no banner (too few works for one) have nothing to draw on.
    assert.doesNotThrow(()=>mountBannerDots({querySelector:()=>null})());
  }finally{
    for(const name of ['document','ImageData','matchMedia','requestAnimationFrame','cancelAnimationFrame','getComputedStyle','ResizeObserver','Image','addEventListener'])delete globalThis[name];
  }
});

test('the style sheet and the script agree on names and sizes, and the city\'s picture is the size the script expects',()=>{
  const script=read('feed-dots.js'),styles=read('surface.css'),shelves=read('feed-shelves.js'),discovery=read('discovery.js');
  const block=styles.slice(styles.indexOf('/* Feed front page:'));
  assert.equal(CELL,4);assert.match(block,/\.feed-dots\{[^}]*--cell:4px;/);
  // What the dots are made of: the style sheet says it in four values, for each appearance, and the script reads those four.
  assert.match(block,/\.feed-dots\{position:relative;isolation:isolate;--cell:4px;--glide:[^;]+;--dot:236 233 226;--dot-ground:8 8 10;--dot-sense:1;--light-level:\.66;--glow:\.55;/);
  for(const name of ['--dot','--dot-ground','--dot-sense','--light-level'])assert.match(script,new RegExp(`'${name}'`),name);
  // The page that wears them is the Feed's, marked by discovery.js, which also puts the city's strip at its foot.
  assert.match(discovery,/root\.classList\?\.toggle\('feed-dots',shelves\);/);
  assert.match(discovery,/if\(shelves\)root\.insertAdjacentHTML\('beforeend','<div class="feed-city" aria-hidden="true"><canvas><\/canvas><\/div>'\);/);
  assert.doesNotMatch(shelves,/feed-city/);
  // Every dotted canvas is cut into dots by the same mask; the curtain is not (it has to cover the picture fully).
  assert.match(block,/\.feed-hero-ground,\.work-halo,\.feed-city canvas\{max-width:none;image-rendering:pixelated;pointer-events:none;-webkit-mask-image:linear-gradient\(90deg,#000 calc\(var\(--cell\) - 1px\),#0000 0\),linear-gradient\(#000 calc\(var\(--cell\) - 1px\),#0000 0\);/);
  assert.match(block,/\.feed-hero-curtain\{position:absolute;left:0;top:0;max-width:none;image-rendering:pixelated;pointer-events:none\}/);
  for(const name of ['feed-hero-curtain','feed-hero-ground','work-halo'])assert.match(script,new RegExp(`'${name}'`),name);
  // .feed-hero-dots is the phone's pager (feed-shelves.js); a canvas of that name would be hidden with it on wide screens.
  assert.doesNotMatch(script,/feed-hero-dots/);assert.match(shelves,/class="feed-hero-dots" role="group"/);assert.match(block,/\n\.feed-hero-dots\{display:none\}/);
  // The city: the strip is as tall as its rows, the canvas is centred on it, and the picture has one pixel per cell.
  const [,src,cols,rows,sky]=script.match(/const CITY=\{src:'([^']+)',cols:(\d+),rows:(\d+),sky:(\d+)\};/);
  // The rows of sky the white page leaves empty are the rows the scene keeps for stars alone.
  const scene=readFileSync(new URL('../scripts/home-city/build_city.py',import.meta.url),'utf8');
  assert.equal(Number(scene.match(/^TOP_LIMIT = (\d+)/m)[1]),Number(sky));assert.match(scene,new RegExp(`^W, H = ${cols}, ${rows}\\b`,'m'));
  assert.match(block,new RegExp(`\\.feed-city\\{position:relative;height:${rows*CELL}px;margin:-36px calc\\(-1\\*var\\(--bleed-right,28px\\)\\) -44px calc\\(-1\\*var\\(--bleed-left,28px\\)\\);`));
  assert.match(block,/\.feed-dots::before\{content:"";position:absolute;z-index:-1;inset:-30px calc\(-1\*var\(--bleed-right,28px\)\) 0 calc\(-1\*var\(--bleed-left,28px\)\);background-image:var\(--dust,none\);/);
  assert.match(script,/document\.documentElement\.clientWidth/,'Measured without the scroll bar, which 100vw would count in');
  assert.match(block,new RegExp(`\\.feed-city canvas\\{position:absolute;left:50%;top:0;margin-left:-${cols*CELL/2}px\\}`));
  assert.match(block,/@media\(max-width:720px\)\{\.feed-city,\.feed-dots::before\{display:none\}\}/,'No city and no dust on a phone');
  const png=readFileSync(new URL('../public'+src,import.meta.url));
  assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10],'A PNG');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[Number(cols),Number(rows)]);
  assert.ok(png.length<60*1024,'A strip of brightness, not a photograph: '+png.length+' bytes');
});
