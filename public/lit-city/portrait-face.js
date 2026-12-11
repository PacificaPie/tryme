// The portrait face of the default card: ink ground, bone dither, one vermilion
// sun. The layout and the dither are the opening film's card
// (opening/card/back.js). Here the content is a real creator, so every line is
// fitted to its box instead of being assumed to fit.
import qrcode from '../vendor/qrcode-generator.mjs';

export const FACE=Object.freeze({bone:'#ECE9E2',ink:'#0E0F12',red:'#E23A2E'});
const {bone:BONE,ink:INK,red:RED}=FACE;
// No web font is loaded by a card document; these are what each system already has.
const SERIF='"Noto Serif SC","Songti SC","STSong","Source Han Serif SC","SimSun",serif';
const MONO='"JetBrains Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace';
const DISP='"Big Shoulders Display","DIN Condensed","Arial Narrow","Roboto Condensed",Impact,sans-serif';
// The film's 4x4 ordered-dither matrix.
const M=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];

// One entry per character as a person sees it: a flag, a skin-toned or joined emoji and an accented letter stay whole.
const segmenter=typeof Intl!=='undefined'&&typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
const glyphs=value=>segmenter?Array.from(segmenter.segment(String(value??'')),part=>part.segment):Array.from(String(value??''));
function rnd(seed){let s=(seed>>>0)||1;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
// Writes one tracked line and returns its width; x null only measures.
function spaced(g,text,x,y,track){const list=glyphs(text);let w=0;for(const ch of list){if(x!=null)g.fillText(ch,x+w,y);w+=g.measureText(ch).width+track;}return list.length?w-track:0;}
function clip(g,text,width,track){
  if(spaced(g,text,null,0,track)<=width)return String(text);
  const list=glyphs(text);while(list.length>1&&spaced(g,list.join('')+'…',null,0,track)>width)list.pop();
  return list.join('').trimEnd()+'…';
}
// The largest size from max down to min at which the line fits; at min it is cut with an ellipsis.
function fit(g,text,width,max,min,font,trackAt){
  for(let size=max;size>min;size-=2){g.font=font(size);if(spaced(g,text,null,0,trackAt(size))<=width)return {size,text:String(text),track:trackAt(size)};}
  g.font=font(min);return {size:min,text:clip(g,text,width,trackAt(min)),track:trackAt(min)};
}
// At most maxLines lines; when text is left over, the last line ends with an ellipsis.
function wrap(g,text,width,maxLines,track){
  const lines=[];let line='';
  for(const ch of glyphs(String(text??'').replace(/\s*\n\s*/g,'\n').trim())){
    if(ch!=='\n'&&(!line||spaced(g,line+ch,null,0,track)<=width)){line+=ch;continue;}
    if(lines.length===maxLines-1)return [...lines,clip(g,line.trimEnd()+'…',width,track)];
    // A word written in letters moves to the next line whole; Chinese breaks anywhere.
    const space=/[A-Za-z0-9]/.test(ch)&&/[A-Za-z0-9]$/.test(line)?line.lastIndexOf(' '):-1,carry=space>0?line.slice(space+1):'';
    lines.push((space>0?line.slice(0,space):line).trimEnd());line=ch==='\n'?carry:carry+ch;
  }
  if(line)lines.push(line.trimEnd());
  return lines;
}

// 12,408 stays readable; beyond that the number is shortened so three of them still fit a row.
export function formatCount(value,english=false){
  const n=Number.isFinite(Number(value))&&Number(value)>0?Math.floor(Number(value)):0;
  const short=(amount,unit)=>{const tenths=Math.floor(amount*10)/10;return (tenths>=100||Number.isInteger(tenths)?String(Math.floor(tenths)):tenths.toFixed(1))+unit;};
  if(n<100000)return n.toLocaleString('en-US');
  if(english)return n<1e6?short(n/1e3,'K'):n<1e9?short(n/1e6,'M'):short(n/1e9,'B');
  return n<1e8?short(n/1e4,'万'):short(n/1e8,'亿');
}

// From the cleaned card author (lit-city/data.js) to exactly what is printed.
export function faceProfile(author={},english=false){
  const serial=Number.isInteger(author.serial)&&author.serial>0?String(author.serial).padStart(4,'0'):'';
  const stats=author.stats&&typeof author.stats==='object'?[
    // How many works, how many people have looked at them, how many times one was opened to be played.
    [formatCount(author.stats.works,english),english?'WORKS':'件作品'],
    [formatCount(author.stats.viewers,english),english?'VIEWERS':'人看过'],
    [formatCount(author.stats.plays,english),english?'PLAYS':'次试玩'],
  ]:[];
  return {
    name:String(author.name||'').trim()||(english?'Creator':'创作者'),
    latin:String(author.latin||'').trim().toUpperCase(),
    meta:[serial&&'N°'+serial,String(author.since||'')].filter(Boolean),
    role:String(author.headline||'').trim(),quote:String(author.signature||'').trim(),bio:String(author.bio||'').trim(),
    stats,title:'CREATOR CARD',scan:english?'SCAN FOR WORKS':'扫码看作品',
  };
}

// {n, rows:['0101…']} for an address, the shape the film's card already draws.
export function qrRows(text){
  if(typeof text!=='string'||!text)return null;
  const qr=qrcode(0,'M'),original=qrcode.stringToBytes;
  try{qrcode.stringToBytes=value=>[...new TextEncoder().encode(value)];qr.addData(text,'Byte');qr.make();}
  catch{return null;}
  finally{qrcode.stringToBytes=original;}
  const n=qr.getModuleCount();
  return {n,rows:Array.from({length:n},(_,y)=>Array.from({length:n},(_,x)=>qr.isDark(y,x)?'1':'0').join(''))};
}

// A creator without any picture still gets a dotted figure: the first character of the name.
export function initialPortrait(name,create=()=>document.createElement('canvas')){
  const canvas=create(),size=512;canvas.width=canvas.height=size;
  const g=canvas.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,size,size);
  g.fillStyle='#a2a2a2';g.textAlign='center';g.textBaseline='middle';g.font='900 340px '+SERIF;
  g.fillText(glyphs(String(name||'').trim())[0]||'·',size/2,size/2+18);
  return canvas;
}

// One cell per dot: the picture is reduced to the grid, local contrast is raised so
// eyes and glasses survive, and the matrix decides which cells are lit. Near-black
// is background and gets no dot at all.
function dither(g,img,px0,py0,PS,s,gap,create){
  if(!img)return;
  const n=Math.floor(PS/s),t=create();t.width=t.height=n;
  const tg=t.getContext('2d'),iw=img.naturalWidth||img.videoWidth||img.width,ih=img.naturalHeight||img.videoHeight||img.height;
  if(!iw||!ih)return;
  const side=Math.min(iw,ih),sx=(iw-side)/2,sy=(ih-side)/2;
  tg.fillStyle='#000';tg.fillRect(0,0,n,n);tg.imageSmoothingQuality='high';
  tg.drawImage(img,sx+side*0.045,sy+side*0.050,side*0.905,side*0.905,0,0,n,n);
  const d=tg.getImageData(0,0,n,n).data,Lm=new Float32Array(n*n),Bl=new Float32Array(n*n);
  for(let j=0;j<n*n;j++)Lm[j]=(0.299*d[j*4]+0.587*d[j*4+1]+0.114*d[j*4+2])/255*(d[j*4+3]/255);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){let a=0,c=0;for(let q=-2;q<=2;q++)for(let b=-2;b<=2;b++){const xx=x+b,yy=y+q;if(xx>=0&&yy>=0&&xx<n&&yy<n){a+=Lm[yy*n+xx];c++;}}Bl[y*n+x]=a/c;}
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const j=y*n+x;let l=Lm[j];
    if(l<0.035)continue;
    l=l+0.85*(l-Bl[j]);
    l=Math.pow(Math.min(1,Math.max(0,(l-0.03)/0.90)),1.15)*1.03;
    if(l>(M[(y&3)*4+(x&3)]+0.5)/16)g.fillRect(px0+x*s,py0+y*s,s-gap,s-gap);
  }
}
// Bone ground, ink modules: any scanner reads it. (xr, yb) is its bottom-right corner.
function code(g,qr,xr,yb,size){
  if(!qr?.n)return 0;
  const N=qr.n+4,cell=Math.max(2,Math.floor(size/N)),qs=N*cell,qx=xr-qs,qy=yb-qs;
  g.globalAlpha=1;g.fillStyle=BONE;g.fillRect(qx,qy,qs,qs);g.fillStyle=INK;
  for(let y=0;y<qr.n;y++)for(let x=0;x<qr.n;x++)if(qr.rows[y].charAt(x)==='1')g.fillRect(qx+(x+2)*cell,qy+(y+2)*cell,cell,cell);
  g.fillStyle=BONE;return qs;
}

// The paths of /assets/tryme-logo.svg, drawn in the card's bone ink. Keeping the
// mark vector-based makes the preview, WebGL texture and exported PNG identical,
// without an image request that could finish after the card has been exported.
function brandMark(g,right,top,size){
  g.save();g.translate(right-size,top);g.scale(size/64,size/64);
  g.fillStyle=BONE;g.strokeStyle=BONE;g.lineWidth=4.5;g.lineCap='round';
  g.beginPath();g.moveTo(7,40);g.lineTo(7,15);g.arcTo(7,10,12,10,5);g.lineTo(47,10);g.stroke();
  g.beginPath();g.moveTo(18,20);g.lineTo(52,20);g.arcTo(58,20,58,26,6);
  g.lineTo(58,48);g.arcTo(58,54,52,54,6);g.lineTo(18,54);g.arcTo(12,54,12,48,6);
  g.lineTo(12,26);g.arcTo(12,20,18,20,6);g.closePath();
  g.moveTo(18,28);g.arcTo(17,28,17,29,1);g.lineTo(17,48);g.arcTo(17,49,18,49,1);
  g.lineTo(52,49);g.arcTo(53,49,53,48,1);g.lineTo(53,29);g.arcTo(53,28,52,28,1);g.closePath();
  g.fill('evenodd');g.fillRect(31,26,8,18);g.restore();
}

// Draws the face onto `canvas` at its own size (card proportion 12 : 7.6).
// portrait: any drawable, ideally a greyscale figure on black. qr: qrRows() or null.
// compact: the layout for a card shown small (a phone held upright): larger type,
// the numbers stacked, the two lines of introduction left out.
export function drawPortraitFace(canvas,profile,{portrait=null,qr=null,compact=false,createCanvas=()=>document.createElement('canvas')}={}){
  const W=canvas.width,H=canvas.height,g=canvas.getContext('2d'),P=profile,r=rnd(11);
  g.setTransform?.(1,0,0,1,0,0);g.globalAlpha=1;g.fillStyle=INK;g.fillRect(0,0,W,H);
  g.textBaseline='alphabetic';g.textAlign='left';
  const serif=(weight,size)=>weight+' '+size+'px '+SERIF,mono=size=>'500 '+size+'px '+MONO,disp=size=>'900 '+size+'px '+DISP;
  if(compact){
    const c=W/1280,cm=52*c,cs=5*c;
    g.fillStyle=BONE;
    for(let i=0;i<900;i++){const cz=(r()<0.10?4:r()<0.42?3:2)*c;g.globalAlpha=0.14+0.62*r()*r();g.fillRect(Math.round(r()*W),Math.round(r()*H),cz,cz);}
    g.globalAlpha=1;
    g.font=mono(26*c);spaced(g,P.title,cm,80*c,3*c);
    brandMark(g,W-cm,30*c,64*c);
    g.fillRect(cm,100*c,W-2*cm,2*c);
    const CPS=560*c,cx0=cm-12*c,cy0=138*c;
    dither(g,portrait,cx0,cy0,CPS,cs,1*c,createCanvas);
    g.fillStyle=RED;g.beginPath();g.arc(cx0+CPS*0.115,cy0+CPS*0.085,10*c,0,Math.PI*2);g.fill();
    const X0=cx0+CPS+28*c,XR=W-cm,wide=XR-X0;
    g.fillStyle=BONE;
    // The name takes the size that fits; the latin name sits beside it when there is room, else in the line above.
    const name=fit(g,P.name,wide+6*c,150,64,size=>serif(900,size*c),size=>9*c*size/150);
    g.font=mono(28*c);const latinWidth=P.latin?spaced(g,P.latin,null,0,6*c):0;
    g.font=serif(900,name.size*c);const nameWidth=spaced(g,name.text,null,0,name.track),beside=P.latin&&nameWidth+22*c+latinWidth<=wide;
    const meta=[...P.meta,...(P.latin&&!beside?[P.latin]:[])].join('  /  ');
    if(meta){g.globalAlpha=0.6;const line=fit(g,meta,wide,26,18,size=>mono(size*c),()=>2.4*c);g.font=mono(line.size*c);spaced(g,line.text,X0,168*c,line.track);}
    g.globalAlpha=1;g.font=serif(900,name.size*c);spaced(g,name.text,X0-6*c,318*c,name.track);
    if(beside){g.globalAlpha=0.6;g.font=mono(28*c);spaced(g,P.latin,X0+nameWidth+22*c,318*c,6*c);}
    if(P.role){g.globalAlpha=0.94;const role=fit(g,P.role,wide,38,28,size=>serif(600,size*c),()=>1.2*c);g.font=serif(600,role.size*c);spaced(g,role.text,X0,386*c,role.track);}
    if(P.quote){
      g.globalAlpha=1;g.fillRect(X0,414*c,3*c,60*c);
      const quote=fit(g,'“'+P.quote+'”',wide-20*c,46,30,size=>serif(900,size*c),()=>2.5*c);g.font=serif(900,quote.size*c);spaced(g,quote.text,X0+20*c,462*c,quote.track);
    }
    g.globalAlpha=0.5;for(let x=X0;x<XR;x+=cs)g.fillRect(x,498*c,cs-1*c,cs-1*c);
    const cqs=code(g,qr,XR,724*c,200*c);
    if(cqs){g.globalAlpha=0.86;g.font=serif(600,27*c);const scan=clip(g,P.scan,cqs+60*c,2.5*c),csw=spaced(g,scan,null,0,2.5*c);spaced(g,scan,XR-csw,759*c,2.5*c);}
    const room=wide-(cqs?cqs+18*c:0);
    P.stats.forEach(([number,label],si)=>{
      const by=(572+si*76)*c;
      g.font=serif(600,31*c);const labelWidth=spaced(g,label,null,0,2.5*c);
      const n=fit(g,number,room-labelWidth-14*c,66,40,size=>disp(size*c),()=>0);
      g.globalAlpha=1;g.font=disp(n.size*c);g.fillText(n.text,X0,by);const w=g.measureText(n.text).width;
      g.globalAlpha=0.72;g.font=serif(600,31*c);spaced(g,label,X0+w+14*c,by-2*c,2.5*c);
    });
    g.globalAlpha=1;
    return canvas;
  }
  const k=W/2048,m=88*k;
  g.fillStyle=BONE;
  for(let i=0;i<1700;i++){const sz=(r()<0.10?5:r()<0.42?3:2)*k;g.globalAlpha=0.14+0.62*r()*r();g.fillRect(Math.round(r()*W),Math.round(r()*H),sz,sz);}
  g.globalAlpha=1;
  g.font=mono(26*k);spaced(g,P.title,m,104*k,3.2*k);
  brandMark(g,W-m,42*k,76*k);
  g.fillRect(m,130*k,W-2*m,2*k);

  const s=7*k,PS=1008*k,px0=m-34*k,py0=188*k;
  dither(g,portrait,px0,py0,PS,s,2*k,createCanvas);
  g.fillStyle=RED;g.beginPath();g.arc(px0+PS*0.115,py0+PS*0.085,15*k,0,Math.PI*2);g.fill();

  const x0=px0+PS+30*k,xr=W-m,wide=xr-x0;
  g.fillStyle=BONE;
  const name=fit(g,P.name,wide+8*k,196,84,size=>serif(900,size*k),size=>12*k*size/196);
  g.font=mono(30*k);const latinWidth=P.latin?spaced(g,P.latin,null,0,7*k):0;
  g.font=serif(900,name.size*k);const nameWidth=spaced(g,name.text,null,0,name.track),beside=P.latin&&nameWidth+34*k+latinWidth<=wide;
  const meta=[...P.meta,P.latin&&!beside?P.latin:'CREATOR'].join('  /  ');
  g.globalAlpha=0.6;g.font=mono(24*k);spaced(g,clip(g,meta,wide,2.6*k),x0,222*k,2.6*k);
  g.globalAlpha=1;g.font=serif(900,name.size*k);spaced(g,name.text,x0-8*k,430*k,name.track);
  if(beside){g.globalAlpha=0.6;g.font=mono(30*k);spaced(g,P.latin,x0+nameWidth+34*k,430*k,7*k);}
  if(P.role){g.globalAlpha=0.92;const role=fit(g,P.role,wide,40,28,size=>serif(600,size*k),()=>2*k);g.font=serif(600,role.size*k);spaced(g,role.text,x0,516*k,role.track);}
  if(P.quote){
    g.globalAlpha=1;g.fillRect(x0,566*k,3*k,74*k);
    const quote=fit(g,'“'+P.quote+'”',wide-22*k,54,34,size=>serif(900,size*k),()=>3*k);g.font=serif(900,quote.size*k);spaced(g,quote.text,x0+22*k,624*k,quote.track);
  }
  g.globalAlpha=0.5;for(let x=x0;x<xr;x+=s)g.fillRect(x,706*k,s-2*k,s-2*k);

  // Three numbers on one row: the figures shrink together until the row fits.
  if(P.stats.length){
    g.font=serif(600,27*k);const labels=P.stats.map(([,label])=>spaced(g,label,null,0,2.5*k)+3*k);
    let size=122,widths=[];
    for(;;size-=4){g.font=disp(size*k);widths=P.stats.map(([number],i)=>Math.max(g.measureText(number).width,labels[i]));if(size<=64||widths.reduce((sum,w)=>sum+w,0)+70*k*(P.stats.length-1)<=wide)break;}
    let sx=x0;
    P.stats.forEach(([number,label],si)=>{
      g.globalAlpha=1;g.font=disp(size*k);g.fillText(number,sx,852*k);
      g.globalAlpha=0.66;g.font=serif(600,27*k);spaced(g,label,sx+3*k,902*k,2.5*k);
      sx+=widths[si]+70*k;
      if(si<P.stats.length-1){g.globalAlpha=0.4;for(let y=770*k;y<904*k;y+=s)g.fillRect(sx-36*k,y,s-2*k,s-2*k);}
    });
  }

  const qs=code(g,qr,xr,H-m,272*k),qx=xr-qs;
  // Two lines of introduction under the numbers, left of the code.
  g.fillStyle=BONE;g.globalAlpha=0.78;g.font=serif(600,31*k);
  wrap(g,P.bio,(qs?qx-34*k:xr)-x0,2,2.5*k).forEach((line,bi)=>spaced(g,line,x0,(996+bi*52)*k,2.5*k));
  if(qs){
    g.globalAlpha=0.86;g.font=serif(600,27*k);const scan=clip(g,P.scan,qx-34*k-x0,3*k),sw=spaced(g,scan,null,0,3*k);spaced(g,scan,qx-sw-34*k,H-m-6*k,3*k);
    g.globalAlpha=0.5;for(let x=qx-26*k;x<qx-8*k;x+=s)g.fillRect(x,H-m-17*k,s-2*k,s-2*k);
  }
  g.globalAlpha=1;
  return canvas;
}
