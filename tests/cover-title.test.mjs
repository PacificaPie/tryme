import test from 'node:test';
import assert from 'node:assert/strict';
import {TITLE_LAYOUT,fitTitle,composeCover} from '../public/cover-title.js';

// Every character is one em wide: easy to reason about, and as wide as CJK really is.
const m=(text,size)=>[...text].length*size;

test('a short name keeps the largest size on one line',()=>{
  assert.deepEqual(fitTitle('星空连线',m),{size:88,lines:['星空连线']});
});

test('a longer name shrinks before it wraps',()=>{
  // 15·88 = 1320 is too wide; 15·72 = 1080 fits in 1136.
  assert.deepEqual(fitTitle('一二三四五六七八九十一二三四五',m),{size:72,lines:['一二三四五六七八九十一二三四五']});
});

test('a name too long at 56 wraps into two lines and ends with an ellipsis',()=>{
  const name='星'.repeat(60),{size,lines}=fitTitle(name,m);
  assert.equal(size,56);assert.equal(lines.length,2);
  for(const line of lines)assert(m(line,size)<=TITLE_LAYOUT.maxWidth,line);
  assert(lines[1].endsWith('…'));assert(!lines[0].endsWith('…'));
  assert.deepEqual(lines,['星'.repeat(20),'星'.repeat(19)+'…'],'As much of the name as fits: 20 a line at 56');
});

test('an English title breaks at spaces',()=>{
  const name='The Very Long Adventure Of The Little Star Who Wanted To Connect Every Constellation';
  const {size,lines}=fitTitle(name,m),words=new Set(name.split(' '));
  assert.equal(size,56);assert.equal(lines.length,2);
  for(const line of lines){assert.equal(line,line.trim());assert(m(line,size)<=TITLE_LAYOUT.maxWidth,line);for(const word of line.replace(/…$/,'').split(' '))assert(words.has(word),'No word is split: '+word);}
  assert(lines[1].endsWith('…'));
});

test('a name that fits in two lines gets no ellipsis',()=>{
  const {lines}=fitTitle('星'.repeat(30),m);assert.deepEqual(lines,['星'.repeat(20),'星'.repeat(10)]);
});

test('an empty name draws no title',()=>{
  assert.deepEqual(fitTitle('  ',m).lines,[]);
});

test('composeCover draws the background, the shade and the lines',async()=>{
  const calls=[],gradient={stops:[],addColorStop(at,color){this.stops.push([at,color]);}};
  const ctx={font:'',fillStyle:'',textBaseline:'',
    measureText:text=>({width:m(text,Number(/(\d+)px/.exec(ctx.font)[1]))}),
    drawImage:(...args)=>calls.push(['drawImage',args.length]),
    createLinearGradient:(...args)=>{calls.push(['gradient',...args]);return gradient;},
    fillRect:(...args)=>calls.push(['fillRect',ctx.fillStyle===gradient,...args]),
    fillText:(text,x,y)=>calls.push(['fillText',text,x,y,ctx.font,ctx.fillStyle])};
  let size=null;
  const canvas={getContext:()=>ctx,toBlob:(done,type,quality)=>done(new Blob(['jpeg'],{type}))};
  const decoded={width:1600,height:900,close(){decoded.closed=true;}};
  const fitted=[];
  const file=await composeCover(new Blob(['bg'],{type:'image/png'}),'星'.repeat(30),{decode:async()=>decoded,createCanvas:(w,h)=>{size=[w,h];return canvas;},fit:async file=>{fitted.push(file);return file;}});
  assert.deepEqual(size,[1280,800]);
  assert.equal(calls.filter(call=>call[0]==='drawImage').length,1);
  const shade=calls.filter(call=>call[0]==='fillRect');assert.equal(shade.length,1);assert.equal(shade[0][1],true,'The shade is the gradient');
  assert.deepEqual(calls.find(call=>call[0]==='gradient').slice(1),[0,800*0.55,0,800]);
  assert.deepEqual(gradient.stops,[[0,'rgba(0,0,0,0)'],[1,'rgba(0,0,0,0.55)']]);
  const text=calls.filter(call=>call[0]==='fillText');
  assert.deepEqual(text.map(call=>call[1]),['星'.repeat(20),'星'.repeat(10)]);
  for(const call of text){assert.equal(call[2],72);assert.match(call[4],/^700 56px /);assert.equal(call[5],'#fff');}
  assert.equal(text.at(-1)[3],800-64,'The last line sits on the bottom margin');
  assert(Math.abs(text[0][3]-(800-64-56*1.18))<0.001,'Lines are 1.18 apart');
  assert.equal(decoded.closed,true);
  assert.equal(fitted.length,1);assert.equal(file.name,'ai-cover.jpg');assert.equal(file.type,'image/jpeg');
});

test('composeCover crops the background to fill 16:10 without stretching',async()=>{
  let drawn=null;
  const ctx={font:'',measureText:()=>({width:10}),drawImage:(...args)=>{drawn=args;},createLinearGradient:()=>({addColorStop(){}}),fillRect(){},fillText(){}};
  const canvas={getContext:()=>ctx,toBlob:(done,type)=>done(new Blob(['x'],{type}))};
  await composeCover(new Blob(['bg']),'',{decode:async()=>({width:1600,height:900}),createCanvas:()=>canvas});
  // 1600×900 is wider than 16:10: keep the full height, take the middle 1440 of the width.
  assert.deepEqual(drawn.slice(1),[80,0,1440,900,0,0,1280,800]);
});
