import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MATRIX,BONE,isLit,toneAt,lumaFromPixels,soften,plate,bake,dissolve,echoField,haloField,accentFromPixels,dust} from '../public/dot-matrix.js';

const count=(pixels,cols,rows)=>{let n=0;for(let i=0;i<cols*rows;i++)if(pixels[i*4+3])n++;return n;};
const flat=(cols,rows,value)=>new Float32Array(cols*rows).fill(value);

test('the dots follow the card\'s rule: the same 4x4 matrix, and near-black gets no dot at all',()=>{
  // The card (lit-city/portrait-face.js) is where the rule comes from; the two must not drift apart.
  const card=readFileSync(new URL('../public/lit-city/portrait-face.js',import.meta.url),'utf8');
  assert.match(card,/const M=\[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5\];/);assert.deepEqual(MATRIX,[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5]);
  assert.match(card,/if\(l<0\.035\)continue;/);assert.match(card,/if\(l>\(M\[\(y&3\)\*4\+\(x&3\)\]\+0\.5\)\/16\)/);
  assert.match(card,/bone:'#ECE9E2'/);assert.deepEqual(BONE,[0xEC,0xE9,0xE2]);
  for(let y=0;y<4;y++)for(let x=0;x<4;x++){
    // The first cell's own edge (1/32) is below the floor, so there the floor is what decides.
    const edge=(MATRIX[y*4+x]+0.5)/16,above=Math.max(edge+0.001,0.036);
    assert.equal(isLit(above,x,y),true);assert.equal(isLit(edge-0.001,x,y),false);assert.equal(isLit(above,x+4,y+8),true,'The matrix repeats every four cells');
  }
  assert.equal(isLit(0.034,0,0),false,'Below the floor even the first cell of the matrix stays dark');assert.equal(isLit(0.036,0,0),true);
});

test('a flat brightness lights that share of the cells, in the matrix\'s order',()=>{
  for(const [value,expected] of [[0,0],[0.02,0],[0.1,2],[0.25,4],[0.5,8],[0.75,12],[1,16]]){
    assert.equal(count(plate(flat(8,8,value),8,8),8,8),expected*4,'brightness '+value);
  }
  const pixels=plate(flat(4,4,1),4,4,{color:[10,20,30],alpha:200});
  assert.deepEqual([...pixels.slice(0,4)],[10,20,30,200]);
  // gain and lift shape the field before the matrix decides; nothing is lit beyond full.
  assert.equal(count(plate(flat(8,8,0.25),8,8,{gain:2}),8,8),32);assert.equal(count(plate(flat(8,8,0.25),8,8,{lift:0.25}),8,8),32);assert.equal(count(plate(flat(8,8,0.9),8,8,{gain:4}),8,8),64);
  // The same buffer can be drawn again: cells that go dark are cleared.
  const out=new Uint8ClampedArray(8*8*4);plate(flat(8,8,1),8,8,{},out);plate(flat(8,8,0),8,8,{},out);assert.equal(count(out,8,8),0);
});

test('a light brightens the cells around it and reaches no further than its radius',()=>{
  const cols=64,rows=32,field=flat(cols,rows,0.08);
  const dark=count(plate(field,cols,rows),cols,rows),withLight=plate(field,cols,rows,{light:{x:20,y:16,radius:10,strength:0.8}});
  assert.ok(count(withLight,cols,rows)>dark);
  const at=(x,y)=>withLight[(y*cols+x)*4+3]>0,plain=plate(field,cols,rows),before=(x,y)=>plain[(y*cols+x)*4+3]>0;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)if(Math.hypot(x+0.5-20,y+0.5-16)>=10)assert.equal(at(x,y),before(x,y),`cell ${x},${y} is outside the light`);
  let near=0;for(let y=14;y<18;y++)for(let x=18;x<22;x++)if(at(x,y))near++;
  assert.ok(near>=9,'Right under the light most cells are lit, where one in sixteen was');
  // A light of no strength, or none, changes nothing.
  assert.deepEqual(plate(field,cols,rows,{light:{x:20,y:16,radius:10,strength:0}}),plain);
});

test('cells that are hidden stay empty, whatever the brightness or the light',()=>{
  const cols=16,rows=8,hidden=new Uint8Array(cols*rows);for(let y=0;y<rows;y++)for(let x=8;x<cols;x++)hidden[y*cols+x]=1;
  const pixels=plate(flat(cols,rows,1),cols,rows,{hidden,light:{x:12,y:4,radius:8,strength:1}});
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)assert.equal(pixels[(y*cols+x)*4+3]>0,x<8);
});

test('a picture\'s edge dissolves into cells: nothing before it starts, everything after its width, more and more between',()=>{
  const cols=60,rows=16,shown=dissolve(cols,rows,{from:10,width:32});
  const column=x=>{let n=0;for(let y=0;y<rows;y++)n+=shown[y*cols+x];return n;};
  for(let x=0;x<10;x++)assert.equal(column(x),0);for(let x=42;x<cols;x++)assert.equal(column(x),rows);
  // The matrix repeats every four columns, so it is four columns at a time that fill up.
  const block=k=>column(10+4*k)+column(11+4*k)+column(12+4*k)+column(13+4*k),blocks=[0,1,2,3,4,5,6,7].map(block);
  for(let k=1;k<8;k++)assert.ok(blocks[k]>=blocks[k-1],blocks.join(' '));
  assert.ok(blocks[0]>0&&blocks[0]<blocks[2]&&blocks[2]<blocks[5]&&blocks[5]<4*rows,blocks.join(' '));
  // The picture comes back quickly and then thins the dots out slowly: by the middle of the edge most of it is
  // there, and what is still missing on its own side is a scatter of single cells.
  assert.ok(blocks[0]+blocks[1]<=2*4*rows*0.45,'Mostly dots where the edge begins: '+blocks.join(' '));
  assert.ok(blocks[3]>=4*rows*0.7&&blocks[4]>=4*rows*0.8&&blocks[5]>=4*rows*0.85,'Mostly picture from the middle on: '+blocks.join(' '));
  // A width of nothing is a clean edge; a start before the grid still works.
  assert.deepEqual([...dissolve(4,1,{from:2,width:0})],[0,0,1,1]);assert.equal(dissolve(4,4,{from:-8,width:4}).every(Boolean),true);
});

test('where the picture gives way it turns into its own dots: the first cells to go are the first a dot lights',()=>{
  // A flat mid-grey picture, halfway along its edge: every cell is either still picture or already a dot. None is a hole.
  const cols=8,rows=8,from=-16,width=32,shown=dissolve(cols,rows,{from,width});
  const picture=new Float32Array(cols*rows).fill(0.6),dots=plate(picture,cols,rows,{hidden:shown});
  let pictureCells=0,dotCells=0,holes=0;
  for(let j=0;j<cols*rows;j++){if(shown[j])pictureCells++;else if(dots[j*4+3])dotCells++;else holes++;}
  assert.ok(pictureCells>0&&dotCells>0,`${pictureCells} picture, ${dotCells} dots`);assert.equal(holes,0,'A cell the picture has left is lit by the same matrix that took it');
  // The buffer handed in is the one filled, so a banner can redraw every frame without making a new one.
  const again=new Uint8Array(cols*rows);assert.equal(dissolve(cols,rows,{from,width},again),again);assert.deepEqual([...again],[...shown]);
});

test('a light on the edge pulls the dots further into the picture around it, and nowhere else',()=>{
  const cols=80,rows=40,edge={from:10,width:20},plain=dissolve(cols,rows,edge);
  const lit=dissolve(cols,rows,{...edge,light:{x:50,y:20,radius:12,strength:2.4}});
  let fewer=0;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const j=y*cols+x,near=Math.hypot(x+0.5-50,y+0.5-20)<12;
    if(!near)assert.equal(lit[j],plain[j],`cell ${x},${y} is outside the light`);
    else{assert.ok(lit[j]<=plain[j],'A light never brings the picture back');if(lit[j]<plain[j])fewer++;}
  }
  assert.ok(fewer>100,'Around the pointer most of the picture has turned to dots: '+fewer);
  assert.equal(lit[20*cols+50],0,'Right under it none of the picture is left');
  assert.deepEqual([...dissolve(cols,rows,{...edge,light:{x:50,y:20,radius:12,strength:0}})],[...plain]);
});

test('the half tone keeps a picture\'s greys: dim dots fill in up to half brightness, full dots from there',()=>{
  const share=(value,tones)=>{const out=[0,0,0];for(let y=0;y<4;y++)for(let x=0;x<4;x++)out[toneAt(value,x,y,tones)]++;return out;};
  // One tone is the card's rule: full or nothing.
  for(let y=0;y<4;y++)for(let x=0;x<4;x++)for(const value of [0,0.02,0.2,0.5,0.8,1])assert.equal(toneAt(value,x,y),isLit(value,x,y)?2:0);
  assert.deepEqual(share(0.02,2),[16,0,0],'Near-black is still ground');
  assert.deepEqual(share(0.25,2),[8,8,0],'A quarter: every other cell dim');
  assert.deepEqual(share(0.5,2),[0,16,0],'Half: an even field of dim dots');
  assert.deepEqual(share(0.75,2),[0,8,8],'Three quarters: half of them full');
  assert.deepEqual(share(1,2),[0,0,16]);assert.deepEqual(share(7,2),[0,0,16],'Never past full');
  // plate draws the dim ones at a share of the full dot's alpha.
  const pixels=plate(new Float32Array(16).fill(0.75),4,4,{tones:2,dim:0.5,alpha:200,color:[1,2,3]});
  const alphas=[...pixels].filter((value,index)=>index%4===3).sort((a,b)=>a-b);
  assert.deepEqual(alphas,[...Array(8).fill(100),...Array(8).fill(200)]);assert.deepEqual([...pixels.slice(0,3)],[1,2,3]);
});

test('a light can multiply what is there, so a picture shows up under it instead of a flat disc',()=>{
  const cols=40,rows=20,field=new Float32Array(cols*rows);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)field[y*cols+x]=x<20?0.05:0.3;
  const count=(pixels,x0,x1)=>{let n=0;for(let y=0;y<rows;y++)for(let x=x0;x<x1;x++)if(pixels[(y*cols+x)*4+3])n++;return n;};
  const plain=plate(field,cols,rows),lit=plate(field,cols,rows,{light:{x:20,y:10,radius:14,gain:2}});
  assert.ok(count(lit,20,40)>count(plain,20,40)+20,'The brighter half gains many dots');
  assert.ok(count(lit,20,40)-count(plain,20,40)>3*(count(lit,0,20)-count(plain,0,20)),'and far more than the dark half: the picture\'s shape survives');
  // Nothing at all where there was nothing: gain alone cannot light empty ground.
  const empty=plate(new Float32Array(cols*rows),cols,rows,{light:{x:20,y:10,radius:14,gain:5}});assert.equal(count(empty,0,cols),0);
});

test('a light left on is the pointer\'s light written into the field: the same dots, and they stay',()=>{
  const cols=48,rows=24,field=new Float32Array(cols*rows);for(let j=0;j<field.length;j++)field[j]=0.1+0.3*((j%cols)/cols);
  const light={x:20,y:12,radius:9,strength:0.05,gain:1.7},kept=bake(field,cols,rows,light);
  assert.notEqual(kept,field,'The field handed in is left as it was');assert.ok(Math.abs(field[12*cols+20]-(0.1+0.3*20/48))<1e-6);
  assert.deepEqual([...plate(kept,cols,rows,{tones:2})],[...plate(field,cols,rows,{tones:2,light})],'Exactly what the pointer showed there');
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)if(Math.hypot(x+0.5-20,y+0.5-12)>=9)assert.equal(kept[y*cols+x],field[y*cols+x]);
  // Clicked again and again it only gets as bright as full; at the edge of the grid it simply stops.
  let again=kept;for(let i=0;i<20;i++)again=bake(again,cols,rows,light);
  assert.ok(again.every(value=>value<=1));assert.ok(Math.abs(again[12*cols+20]-1)<1e-6);
  assert.doesNotThrow(()=>bake(field,cols,rows,{x:-3,y:30,radius:9,gain:2}));assert.deepEqual([...bake(field,cols,rows,{x:20,y:12,radius:0,gain:2})],[...field]);
});

test('the banner\'s ground: the picture where it stands, and to its left its mirror, softer and fainter with distance',()=>{
  // A picture 12 cells wide: dark, with one bright column two cells in from its left edge.
  const pw=12,ph=8,picture=new Float32Array(pw*ph);for(let y=0;y<ph;y++)picture[y*pw+2]=1;
  const cols=50,rows=8,at=30,field=echoField(picture,pw,ph,cols,rows,{at,near:0.9,far:0.2});
  const row=3,value=x=>field[row*cols+x];
  // Where the picture stands, it is the picture itself.
  for(let x=at;x<at+pw;x++)assert.equal(value(x),x===at+2?1:0);assert.equal(value(at+pw),0,'Nothing right of the picture');
  // Its mirror: the bright column comes back the same distance to the left of the edge, dimmer and spread out.
  const mirror=at-1-2;assert.ok(value(mirror)>0.05&&value(mirror)<0.9,String(value(mirror)));
  assert.ok(value(mirror)>value(mirror-1)&&value(mirror)>value(mirror+1),'It is still where the mirror puts it');
  assert.ok(value(mirror-1)>0&&value(mirror+1)>0,'Out of focus: its neighbours carry some of it');
  // A flat picture shows the fade alone: bright by the edge, fainter at the far left, never brighter than the picture.
  const flat=echoField(new Float32Array(pw*ph).fill(0.5),pw,ph,cols,rows,{at,near:0.9,far:0.2});
  assert.ok(flat[row*cols+at-1]>flat[row*cols+at-6]&&flat[row*cols+at-6]>flat[row*cols+at-11],'Fainter with distance');
  assert.ok(flat[row*cols+at-1]<=0.5*0.9+1e-6);
  // Past the mirror's own width (and the little its softening spills) there is no picture left to show.
  assert.ok(flat[row*cols+at-pw]>0);assert.equal(flat[row*cols+3],0);assert.equal(flat[row*cols],0);
  // A picture that starts at the banner's own edge has no room for a mirror; one set lower leaves the rows above it empty.
  assert.deepEqual([...echoField(picture,pw,ph,pw,ph,{at:0})],[...picture]);
  const lower=echoField(new Float32Array(pw*4).fill(1),pw,4,pw,8,{at:0,top:2});assert.equal(lower[0],0);assert.equal(lower[2*pw],1);assert.equal(lower[6*pw],0);
});

test('the light around a card: none on the card, strongest at its edge, gone at its reach, rounded at the corners',()=>{
  const cols=40,rows=30,box={x:10,y:8,w:20,h:14,r:4},field=haloField(cols,rows,{box,reach:7,strength:0.7});
  const at=(x,y)=>field[y*cols+x];
  assert.equal(at(20,15),0,'Nothing under the card itself');assert.equal(at(11,9),0);
  assert.ok(at(20,7)>0.5&&at(20,7)<=0.7,'Just outside the top edge it is near full strength');
  assert.ok(at(20,7)>at(20,5)&&at(20,5)>at(20,3),'It thins out with distance');assert.equal(at(20,0),0,'Past the reach there is nothing');
  assert.ok(Math.abs(at(20,7)-at(20,22))<1e-6&&Math.abs(at(9,15)-at(30,15))<1e-6,'The same on every side');
  // A cell diagonal to a corner is further from the rounded corner than the same cell would be from a square one.
  const square=haloField(cols,rows,{box:{...box,r:0},reach:7,strength:0.7});
  assert.ok(at(9,7)<square[7*cols+9]);
});

test('a picture is reduced to brightness per cell, and softened without leaking past the grid',()=>{
  const data=new Uint8ClampedArray([255,255,255,255, 0,0,0,255, 255,0,0,255, 255,255,255,0]);
  const luma=lumaFromPixels(data,2,2);
  assert.ok(Math.abs(luma[0]-1)<1e-6);assert.equal(luma[1],0);assert.ok(Math.abs(luma[2]-0.299)<1e-3);assert.equal(luma[3],0,'A transparent pixel is dark');
  const spike=new Float32Array(25);spike[12]=1;const soft=soften(spike,5,5,1);
  assert.ok(soft[12]<1&&soft[12]>0&&soft[11]>0&&soft[7]>0&&soft[0]===0);
  assert.ok(Math.abs(soft.reduce((sum,value)=>sum+value,0)-1)<1e-5,'Softening moves brightness around; in the middle of the grid it neither adds nor loses any');
  assert.deepEqual(soften(spike,5,5,0),spike);
});

test('a picture\'s colour: its strongest hue, bright enough to show on ink; a grey picture has none',()=>{
  const fill=(pixels)=>{const data=new Uint8ClampedArray(pixels.length*4);pixels.forEach(([r,g,b,a=255],i)=>data.set([r,g,b,a],i*4));return data;};
  const hueOf=([r,g,b])=>{const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;if(!d)return -1;const h=max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4;return (h*60+360)%360;};
  const lightness=([r,g,b])=>(Math.max(r,g,b)+Math.min(r,g,b))/510;
  // Mostly a muted blue with a few loud orange pixels: the blue is the picture's colour, not the loudest pixel.
  const blue=accentFromPixels(fill([...Array(90).fill([150,180,215]),...Array(6).fill([240,120,20])]));
  assert.ok(hueOf(blue)>195&&hueOf(blue)<230,'hue '+hueOf(blue));assert.ok(lightness(blue)>=0.6&&lightness(blue)<=0.78);
  // A dark green scene still gives a green that shows on a dark page.
  const green=accentFromPixels(fill(Array(64).fill([20,60,30])));assert.ok(hueOf(green)>110&&hueOf(green)<150);assert.ok(lightness(green)>=0.6);
  // Black, white and greys carry no hue; neither does a transparent picture.
  assert.equal(accentFromPixels(fill([...Array(40).fill([250,250,250]),...Array(40).fill([20,20,20]),...Array(20).fill([128,128,128])])),null);
  assert.equal(accentFromPixels(fill(Array(16).fill([200,30,30,0]))),null);assert.equal(accentFromPixels(new Uint8ClampedArray(0)),null);
  // Reds on both sides of the hue circle are one red.
  const red=accentFromPixels(fill([...Array(30).fill([220,40,60]),...Array(30).fill([220,60,40])]));assert.ok(hueOf(red)>345||hueOf(red)<15,'hue '+hueOf(red));
  // The same hue can be asked for darker, to show on paper instead of ink; a grey picture still has none.
  const pixels=fill([...Array(90).fill([150,180,215]),...Array(6).fill([240,120,20])]),onPaper=accentFromPixels(pixels,{lightness:0.42});
  assert.ok(Math.abs(hueOf(onPaper)-hueOf(blue))<2,`${hueOf(onPaper)} and ${hueOf(blue)}`);assert.ok(Math.abs(lightness(onPaper)-0.42)<0.02&&lightness(blue)>0.6);
  assert.deepEqual(accentFromPixels(pixels,{}),blue);assert.equal(accentFromPixels(fill(Array(16).fill([128,128,128])),{lightness:0.42}),null);
});

test('the dust is the card\'s: seeded, sparse, small squares of varying faintness',()=>{
  const first=dust(512,512,{count:140,seed:11}),again=dust(512,512,{count:140,seed:11}),other=dust(512,512,{count:140,seed:12});
  assert.deepEqual(first,again,'The same seed gives the same specks, so the page does not shimmer between visits');assert.notDeepEqual(first,other);
  assert.equal(first.length,140);
  for(const speck of first){assert.ok(speck.x>=0&&speck.x<512&&speck.y>=0&&speck.y<512);assert.ok([2,3,4].includes(speck.size));assert.ok(speck.alpha>=0.14&&speck.alpha<=0.76);}
  assert.ok(first.filter(speck=>speck.size===2).length>first.filter(speck=>speck.size===4).length,'Most are the smallest');
});
