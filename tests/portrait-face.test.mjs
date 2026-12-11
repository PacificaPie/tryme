import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import jsQR from 'jsqr';
import {FACE,drawPortraitFace,faceProfile,formatCount,initialPortrait,qrRows} from '../public/lit-city/portrait-face.js';
import {cleanCardFace,cleanCityCard,cityView,portraitFirst} from '../public/lit-city/data.js';
import {BACKGROUND_SIDE_SHARE,portraitCrop,portraitFileError,preparePortraitPixels,portraitTonePixels} from '../public/portrait-prep.js';
import {cardFaceStepMarkup,previewAuthor} from '../public/card-face-step.js';
import {withCardIdentity,cardPreviewFingerprint} from '../public/card-identity.js';

const origin='https://trymecard.test';
// A canvas that only records what is drawn. Every glyph is `size * 0.6` wide, so fitting is exact arithmetic.
function recorder(width=2048,height=1297){
  const drawn={text:[],rects:[],discs:0,images:0};
  const context=()=>({fillStyle:'',globalAlpha:1,font:'',textBaseline:'',textAlign:'',imageSmoothingQuality:'',setTransform(){},beginPath(){},fill(){},save(){},restore(){},translate(){},scale(){},moveTo(){},lineTo(){},arcTo(){},closePath(){},stroke(){},
    arc(){drawn.discs++;},drawImage(){drawn.images++;},
    fillRect(x,y,w,h){drawn.rects.push({x,y,w,h,style:this.fillStyle});},
    fillText(text,x,y){drawn.text.push({text,x,y,font:this.font,size:Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1])});},
    measureText(text){const size=Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1])||10;return {width:Array.from(text).length*size*0.6};},
    // A bright disc on black: the kind of picture a portrait is.
    getImageData(x,y,w,h){const data=new Uint8ClampedArray(w*h*4);for(let row=0;row<h;row++)for(let col=0;col<w;col++){const i=(row*w+col)*4;data[i+3]=255;if(Math.hypot(col-w/2,row-h/2)<w/3)data.fill(200,i,i+3);}return {data};}});
  const make=(w=0,h=0)=>{const c=context();return {width:w,height:h,getContext:()=>c};};
  return {canvas:make(width,height),createCanvas:()=>make(),drawn,line:y=>drawn.text.filter(item=>Math.abs(item.y-y)<0.5).map(item=>item.text).join(''),all:()=>drawn.text.map(item=>item.text).join('')};
}
const author=(extra={})=>({name:'林间',headline:'设计师 · 网页游戏',bio:'把日常的小小灵感，做成可以亲手探索的世界。',signature:'作品比简历诚实。',...cleanCardFace({latin:'lin jian',serial:37,since:'2026.11',stats:{works:56,viewers:386,plays:12408},portraitUrl:'/api/public/avatars/0b0c3a0e-6f0b-4d6e-9d0e-0e5b0a8c7d11',profileUrl:'/u/7f3a09c2be'},origin),...extra});
const paint=(data,{compact=false,english=false,portrait={naturalWidth:800,naturalHeight:800},qr=true}={})=>{const r=recorder();drawPortraitFace(r.canvas,faceProfile(data,english),{portrait,qr:qr?qrRows(data.profileUrl):null,compact,createCanvas:r.createCanvas});return r;};
const right=(item,track=0)=>item.x+item.size*0.6+track;

test('the face prints the creator: dotted portrait, name, role, line, three numbers, introduction and the account code',()=>{
  for(const compact of [false,true]){
    const face=paint(author(),{compact}),bare=paint(author(),{compact,portrait:null,qr:false}),text=face.all();
    for(const words of ['CREATOR CARD','N°0037','2026.11','林间','LIN JIAN','设计师 · 网页游戏','“作品比简历诚实。”','扫码看作品','件作品','人看过','次试玩'])assert(text.includes(words),words+' '+compact);
    assert(!text.includes('人收藏'),'The card no longer prints how many people bookmarked');
    // Works, then people who have looked at them, then times one was opened to play: each number over its own words.
    const numbers=face.drawn.text.filter(item=>/Big Shoulders/.test(item.font)),place=compact?(a,b)=>a.y-b.y:(a,b)=>a.x-b.x;
    assert.deepEqual(numbers.map(item=>item.text),['56','386','12,408'],'Drawn in the card\u2019s order');
    assert.deepEqual([...numbers].sort(place).map(item=>item.text),['56','386','12,408'],compact?'and read down the narrow card in that order':'and read across the card in that order');
    assert(text.indexOf('件作品')<text.indexOf('人看过')&&text.indexOf('人看过')<text.indexOf('次试玩'));
    // The two lines of introduction only fit the wide layout; the phone layout leaves them out by design.
    assert.equal(text.includes('把日常的小小灵感'),!compact);
    assert.equal(face.drawn.discs,1,'One vermilion sun');
    assert(face.drawn.rects.length-bare.drawn.rects.length>900,'The portrait is drawn as dots, and the code as modules');
    const modules=face.drawn.rects.filter(rect=>rect.style===FACE.ink&&rect.w<1000).length;
    assert.equal(modules,qrRows(origin+'/u/7f3a09c2be').rows.join('').split('1').length-1,'One square per dark module');
    assert(!bare.all().includes('扫码看作品'),'No caption without a code');
    assert.equal(face.drawn.rects[0].style,FACE.ink);assert.deepEqual([face.drawn.rects[0].w,face.drawn.rects[0].h],[2048,1297]);
  }
});

test('long names, roles and lines shrink, then end with an ellipsis; nothing is written past the right margin',()=>{
  const long={name:'Bartholomew Montgomery-Fitzgerald the Third',headline:'独立游戏开发者 · 交互设计师 · 声音艺术家 · 策展人 · 以及很多很多其他的身份和头衔',signature:'一句非常非常非常非常非常非常非常非常非常非常非常非常长的话，长到一行绝对放不下',bio:'第一行\n第二行\n第三行不会出现'};
  for(const compact of [false,true]){
    const face=paint(author(long),{compact}),limit=compact?2048-52*1.6:2048-88;
    for(const item of face.drawn.text)assert(right(item)<=limit+14,`${item.text} at ${Math.round(right(item))} > ${Math.round(limit)} (${compact})`);
    const text=face.all();assert(text.includes('…'));assert(!text.includes('第三行不会出现'));
    assert(text.includes('Bartholomew'),'The name is shrunk before it is cut');
    // The latin name has no room beside a name this long: it moves into the line above.
    const latin=face.drawn.text.filter(item=>item.text==='L'),nameY=compact?318*1.6:430;
    assert(latin.length>0&&latin.every(item=>item.y<nameY-50),'Latin name joins the small line above');
  }
  // The introduction wraps Chinese anywhere and keeps a word written in letters whole.
  const words=paint(author({bio:'I make small browser toys at night. Most of them are about weather and trains.'}));
  const first=words.line(996),second=words.line(1048);assert(first.length>10&&second.length>10);assert.match(first,/[a-z.]$/);assert(('I make small browser toys at night. Most of them are about weather and trains.').startsWith(first+' '+second.replace(/…$/,'').split(' ')[0]),first+' | '+second);
  const chinese=paint(author({bio:'把日常的小小灵感做成可以亲手探索的世界再把它们一个一个放到网上给大家玩'}));assert(chinese.line(996).length>=14&&chinese.line(1048).length>0);
  const short=paint(author({name:'阿成',latin:'A CHENG'}));
  const name=short.drawn.text.find(item=>item.text==='阿'),latin=short.drawn.text.find(item=>item.text==='A'&&item.y===name.y);
  assert(latin&&latin.x>name.x,'A short name keeps the latin name beside it');assert.equal(name.size,196);
  // Three large numbers still share one row.
  const big=paint(author({stats:{works:98765,viewers:12345678,plays:99999999}}));
  const numbers=big.drawn.text.filter(item=>/Big Shoulders/.test(item.font));assert.equal(numbers.length,3);
  assert(numbers.every(item=>item.size<122&&item.size>=64));assert(numbers.at(-1).x+numbers.at(-1).text.length*numbers.at(-1).size*0.6<=2048-88);
});

test('a flag, a joined or skin-toned emoji and an accented letter are each drawn whole',()=>{
  const face=paint(author({name:'小林🇨🇳',signature:'写代码👩‍💻也画画👍🏽',headline:'Cafe\u0301 owner'}));
  const pieces=face.drawn.text.map(item=>item.text);
  for(const whole of ['🇨🇳','👩‍💻','👍🏽','e\u0301'])assert(pieces.includes(whole),whole);
  for(const broken of ['🇨','👩','💻','👍','\u200d','\u0301'])assert(!pieces.includes(broken),'split: '+JSON.stringify(broken));
});

test('an empty profile still makes a whole card: no stray quote marks, bars, numbers or caption',()=>{
  const empty=paint({name:'',headline:'',bio:'',signature:'',...cleanCardFace({},origin)},{portrait:null,qr:false}),text=empty.all();
  assert(text.includes('创作者'));assert(text.includes('CREATOR'));
  for(const absent of ['“','”','N°','件作品','扫码看作品','undefined','null'])assert(!text.includes(absent),absent);
  const english=paint(author(),{english:true}).all();
  for(const words of ['SCAN FOR WORKS','WORKS','VIEWERS','PLAYS'])assert(english.includes(words),words);
  assert(!english.includes('SAVES'));assert(english.indexOf('VIEWERS')<english.indexOf('PLAYS'),'People who looked, then times played');
  assert(!/[件次人]作品|试玩|看过|收藏|扫码/.test(english));
});

test('numbers stay readable: grouped below a hundred thousand, shortened above',()=>{
  assert.deepEqual([0,7,999,1000,12408,99999].map(n=>formatCount(n)),['0','7','999','1,000','12,408','99,999']);
  assert.deepEqual([100000,123456,1000000,12345678,100000000,1234567890].map(n=>formatCount(n)),['10万','12.3万','100万','1234万','1亿','12.3亿']);
  assert.deepEqual([100000,123456,1500000,2500000000].map(n=>formatCount(n,true)),['100K','123K','1.5M','2.5B']);
  for(const bad of [-5,NaN,undefined,null,'x',Infinity])assert.equal(formatCount(bad),'0');
  assert.equal(formatCount(12.9),'12');
});

test('the account code is a real QR of the address and a missing address draws none',()=>{
  const address=origin+'/u/7f3a09c2be',qr=qrRows(address);assert.equal(qr.n,qr.rows.length);assert(qr.rows.every(row=>row.length===qr.n&&/^[01]+$/.test(row)));
  const cell=8,quiet=4,size=(qr.n+quiet*2)*cell,data=new Uint8ClampedArray(size*size*4).fill(255);
  qr.rows.forEach((row,y)=>[...row].forEach((on,x)=>{if(on!=='1')return;for(let dy=0;dy<cell;dy++)for(let dx=0;dx<cell;dx++){const i=(((y+quiet)*cell+dy)*size+(x+quiet)*cell+dx)*4;data[i]=data[i+1]=data[i+2]=14;}}));
  assert.equal(jsQR(data,size,size)?.data,address);
  assert.equal(qrRows(''),null);assert.equal(qrRows(undefined),null);
  assert.equal(qrRows('http://localhost:18831/u/0123456789').n,29,'A site address plus code fits the size the layout was drawn for');
});

test('a creator with no picture gets the first character of the name as the figure',()=>{
  const drawn=[],canvas=()=>({width:0,height:0,getContext:()=>({fillStyle:'',font:'',textAlign:'',textBaseline:'',fillRect(){},fillText:text=>drawn.push(text)})});
  assert.equal(initialPortrait('林间',canvas).width,512);initialPortrait('  Ada ',canvas);initialPortrait('👩‍🚀 crew',canvas);initialPortrait('🇨🇳小林',canvas);initialPortrait('',canvas);
  assert.deepEqual(drawn,['林','A','👩‍🚀','🇨🇳','·'],'A joined emoji or a flag is one character');
});

test('the card document lets the face fields through only as this site’s own values',()=>{
  const clean=cleanCardFace({latin:'  A Cheng  ',serial:37,since:'2026.11',stats:{works:'3',viewers:-2,plays:45.9,favorites:7,secret:1},portraitUrl:'/api/public/avatars/x',profileUrl:'/u/7f3a09c2be'},origin);
  assert.deepEqual(clean,{latin:'A Cheng',serial:37,since:'2026.11',stats:{works:3,viewers:0,plays:45},portraitUrl:origin+'/api/public/avatars/x',profileUrl:origin+'/u/7f3a09c2be'});
  for(const profileUrl of ['https://evil.test/u/7f3a09c2be','//evil.test/u/7f3a09c2be','/u/7F3A09C2BE','/u/short','/c/7f3a09c2be','javascript:alert(1)',null,7])assert.equal(cleanCardFace({profileUrl},origin).profileUrl,'',String(profileUrl));
  for(const portraitUrl of ['https://evil.test/a.png','//evil.test/a.png','data:image/png;base64,AAAA'])assert.equal(cleanCardFace({portraitUrl},origin).portraitUrl,'',portraitUrl);
  assert.deepEqual(cleanCardFace({serial:'37',since:'2026-11',stats:'many'},origin),{latin:'',serial:null,since:'',stats:null,portraitUrl:'',profileUrl:''});
  const card=cleanCityCard({author:{name:'A',latin:'a b',serial:2,profileUrl:'/u/0123456789'},works:[]},origin);
  assert.equal(card.author.profileUrl,origin+'/u/0123456789');assert.equal(card.author.serial,2);assert.equal(card.author.backStyle,'ink');
});

test('a card opens on its portrait side until the viewer turns it over',()=>{
  const works=[{id:'one'}];
  assert.equal(cityView({},works).face,'back');assert.equal(cityView({face:'back'},works).face,'back');assert.equal(cityView({face:'front'},works).face,'front');assert.equal(cityView({face:'sideways'},works).face,'back');
  // Cards saved with ivory or cobalt paper have no portrait face: they open on their works, as they always did.
  for(const backStyle of ['ivory','cobalt']){const old={backStyle};assert.equal(portraitFirst(old),false);assert.equal(cityView({},works,old).face,'front');assert.equal(cityView({face:'back'},works,old).face,'back');assert.equal(cityView({face:'sideways'},works,old).face,'front');}
  assert.equal(portraitFirst({backStyle:'ink'}),true);assert.equal(portraitFirst(undefined),true);assert.equal(cityView({},works,{backStyle:'ink'}).face,'back');
  const controller=readFileSync(new URL('../public/lit-city/controller.js',import.meta.url),'utf8'),player=readFileSync(new URL('../public/lit-city/player.js',import.meta.url),'utf8'),back=readFileSync(new URL('../public/lit-city/back.js',import.meta.url),'utf8');
  // What a person reads: the portrait side is the front, the works side is where the button goes.
  assert.match(controller,/view\.face==='back'\?say\('看作品 ↻','View works ↻'\):say\('回到正面 ↻','Back to the front ↻'\)/);
  assert.match(readFileSync(new URL('../public/lit-city/index.html',import.meta.url),'utf8'),/<button disabled id="flip" type="button">看作品 ↻<\/button>/);
  assert.match(controller,/:\(view\.face==='back'\?say\('回到作品 ↻','View works ↻'\):say\('翻到背面 ↻','About the creator ↻'\)\)/,'Earlier cards keep their earlier words');
  assert.match(controller,/portraitFirst:portraitFirst\(data\.author\)/);assert.match(controller,/view=cityView\(payload,data\.works,data\.author\)/);
  // Without a 3D card there is no portrait side to look at: the fallback shows the works and their list.
  assert.match(controller,/function fallback\(\)\{failed=true;view\.face='front';/);
  // The works-side entrance waits for the first look, and the portrait side is presented square on.
  assert.match(player,/var introPending=portraitFirst&&!saved&&!!options\.autoplay&&options\.face==='back';/);
  // The two camera positions are far apart, so the entrance is reached through a soft cut, never a turn or a jump.
  assert.match(player,/if\(intro\)\{flip=null;dip=\{out:true,k:0\};wake\(\);return;\}/);assert.match(player,/if\(dip\.out\)\{rotation\.yaw=[^;]+;rotation\.pitch=0;tt=0;playing=true;dip=\{out:false,k:0\};\}/);
  assert.doesNotMatch(player,/flip\.intro/);assert.match(player,/function settle\(\)\{if\(dip\)\{dip=null;canvas\.style\.opacity='';\}/,'Touching the card ends the cut at once');
  // Works already seen by dragging the card over are not introduced again later.
  assert.match(player,/if\(next!==facing\)\{facing=next;if\(next==='front'\)introPending=false;/);
  assert.match(player,/var straight=portraitFirst&&\(saved\?saved\.straight===true:options\.face==='back'\);/);
  assert.match(player,/function straightPitch\(\)\{[^}]*U\.track\(P\?C\.CAM\.phiP:C\.CAM\.phi,END\)-Math\.PI\/2;\}/);
  // Cards saved with ivory or cobalt paper keep the text back they were made with.
  assert.match(back,/const portraitFace=!\['ivory','cobalt'\]\.includes\(author\.backStyle\)/);
  assert.match(back,/const sources=\[author\.portraitUrl,author\.avatarUrl\]\.filter\(Boolean\)/);
  // A card whose creator has no code of their own yet still carries a scannable one, to the site.
  assert.match(back,/qrRows\(author\.profileUrl\)/);
});

test('a photo becomes a grey figure on pure black, and a busy picture keeps all of itself',()=>{
  const size=64,paintPixels=fn=>{const data=new Uint8ClampedArray(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const [r,g,b]=fn(x,y),i=(y*size+x)*4;data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=255;}return data;};
  const at=(data,x,y)=>data[(y*size+x)*4],inside=(x,y)=>Math.hypot(x-32,y-34)<20;
  // A mid-tone figure with a little shading, on a plain light wall.
  const wall=paintPixels((x,y)=>inside(x,y)?[120+x,90+x,70+x]:[228,226,222]),result=preparePortraitPixels(wall,size);
  assert(result.background>0.5&&result.background<0.8);
  assert.equal(at(wall,1,1),0);assert.equal(at(wall,62,62),0);assert.equal(at(wall,32,1),0);
  assert(at(wall,20,34)>10&&at(wall,44,34)>at(wall,20,34)+60,'The figure keeps its shading, spread wider');
  for(let i=0;i<wall.length;i+=4){assert.equal(wall[i],wall[i+1]);assert.equal(wall[i],wall[i+2]);assert.equal(wall[i+3],255);}
  // The same figure on black, as a redrawn cartoon arrives.
  const cartoon=paintPixels((x,y)=>inside(x,y)?[60+x*2,60+x*2,60+x*2]:[0,0,0]);assert(preparePortraitPixels(cartoon,size).background>0.5);assert.equal(at(cartoon,2,2),0);assert(at(cartoon,44,34)>150);
  // Head and shoulders: the plain shirt reaches the bottom edge and both lower corners. It is the person, not background.
  const shoulders=(x,y)=>y>44&&Math.abs(x-32)<(y-40)*2.2,bust=paintPixels((x,y)=>inside(x,y)?[150,120,100]:shoulders(x,y)?[40,70,150]:[230,230,228]);
  assert(preparePortraitPixels(bust,size).background>0.2);
  for(const [x,y] of [[32,63],[10,63],[54,63],[32,56],[2,63],[61,63]])assert(at(bust,x,y)>0,`shirt kept at ${x},${y}`);
  assert.equal(at(bust,2,2),0);assert.equal(at(bust,61,10),0);assert(BACKGROUND_SIDE_SHARE>0.5&&BACKGROUND_SIDE_SHARE<0.75);
  // Texture all the way to the edges: there is no plain background to take away.
  const busy=paintPixels((x,y)=>{const v=(x*37+y*91)%256;return [v,(v*3)%256,(v*7)%256];});assert.equal(preparePortraitPixels(busy,size).background,0);
  assert(new Set(Array.from({length:size},(_,x)=>at(busy,x,0))).size>8,'The border keeps its detail');
  // One flat colour everywhere would erase the picture, so nothing is cut.
  const flat=paintPixels(()=>[140,140,140]);assert.equal(preparePortraitPixels(flat,size).background,0);
  assert.deepEqual(portraitCrop(800,600),{x:100,y:0,side:600});assert.deepEqual(portraitCrop(600,1000),{x:0,y:72,side:600},'A tall photo is cut from its upper part, where the head is');
  assert.equal(portraitFileError({type:'image/gif',size:10}),'请上传 PNG、JPG 或 WebP 图片。');assert.equal(portraitFileError({type:'image/png',size:13*1024*1024}),'图片不能超过 12 MiB。');assert.equal(portraitFileError({type:'image/webp',size:1000}),'');
});

test('the maker previews this account’s own face, and a preview keeps up with a changed picture or latin name',()=>{
  const user={id:'me',name:'林间',headline:'设计师',bio:'简介',avatarUrl:'/avatars/sun.svg',latinName:'lin jian',portraitUrl:'/api/public/avatars/p',profileUrl:'/u/7f3a09c2be',serial:3,since:'2026.12',stats:{works:1,viewers:3,plays:2}};
  assert.deepEqual(previewAuthor(user,'一句话',origin),{name:'林间',headline:'设计师',bio:'简介',signature:'一句话',avatarUrl:'/avatars/sun.svg',latin:'lin jian',serial:3,since:'2026.12',stats:{works:1,viewers:3,plays:2},portraitUrl:origin+'/api/public/avatars/p',profileUrl:origin+'/u/7f3a09c2be'});
  const card=withCardIdentity({id:'preview',authorId:'me',template:'city',works:[]},user);
  assert.deepEqual([card.latin,card.portraitUrl,card.profileUrl,card.serial,card.since,card.stats],['lin jian','/api/public/avatars/p','/u/7f3a09c2be',3,'2026.12',user.stats]);
  assert.notEqual(cardPreviewFingerprint(card),cardPreviewFingerprint(withCardIdentity(card,{...user,portraitUrl:''})));
  assert.notEqual(cardPreviewFingerprint(card),cardPreviewFingerprint(withCardIdentity(card,{...user,latinName:'L J'})));
  assert.equal(cardPreviewFingerprint(card),cardPreviewFingerprint(withCardIdentity(card,{...user,stats:{works:9,viewers:9,plays:9}})),'Live numbers never make a preview stale');
  assert.equal(withCardIdentity({id:'x',authorId:'someone-else',latin:'THEIRS'},user).latin,'THEIRS','Never projected onto another person’s card');
});

test('an uploaded photo is shown on the card first and saved only when accepted',()=>{
  const step=readFileSync(new URL('../public/card-face-step.js',import.meta.url),'utf8');
  // A save that finishes after the step was left still reaches the page, and the preview waits for a save in flight.
  assert.match(step,/if\(!alive\(\)\)\{onUser\(result\.user\);return;\}/);assert.match(step,/if\(submit\)submit\.disabled=busy;/);
  // The maker keeps every printed field of the account current, so a second card in one visit previews its number too.
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/me=\{\.\.\.me,latinName:face\.latin\|\|'',portraitUrl:face\.portraitUrl\|\|'',profileUrl:face\.profileUrl\|\|'',serial:face\.serial\?\?null,since:face\.since\|\|'',stats:face\.stats\|\|null\}/);
  assert.match(site,/const portraitFirst=card\.template==='city'&&!\['ivory','cobalt'\]\.includes\(card\.backStyle\);/);
});

test('the portrait form names both choices honestly and provides labelled tone controls',()=>{
  const markup=cardFaceStepMarkup();
  assert.match(markup,/data-portrait-ai disabled/);
  assert.match(markup,/AI 卡通暂不可用|正在检查 AI 可用状态/);
  assert.match(markup,/data-portrait-ai disabled>AI 卡通/);
  assert.match(markup,/data-portrait-local disabled>黑白照片/);
  for(const id of ['portrait-brightness','portrait-contrast']){
    assert(markup.includes('for="'+id+'"'));
    assert(markup.includes('id="'+id+'"'));
  }
});

test('tone adjustment preserves black, changes shading monotonically, and neutral settings round-trip',()=>{
  const original=Uint8ClampedArray.from([0,0,0,255,40,40,40,255,128,128,128,255,220,220,220,255]);
  assert.deepEqual(portraitTonePixels(original.slice()),original);
  const bright=portraitTonePixels(original.slice(),{brightness:20}),dark=portraitTonePixels(original.slice(),{brightness:-20});
  assert.equal(bright[0],0);assert.equal(dark[0],0);
  for(const at of [4,8,12]){assert(bright[at]>original[at]);assert(dark[at]<original[at]);}
  const contrast=portraitTonePixels(original.slice(),{contrast:150});
  assert(contrast[4]<original[4]);assert.equal(contrast[8],original[8]);assert(contrast[12]>original[12]);
  assert.deepEqual(portraitTonePixels(original.slice(),{brightness:NaN,contrast:Infinity}),original);
  assert.deepEqual(portraitTonePixels(original.slice(),{brightness:500,contrast:500}),portraitTonePixels(original.slice(),{brightness:50,contrast:180}));
  for(let i=0;i<bright.length;i+=4){assert.equal(bright[i],bright[i+1]);assert.equal(bright[i],bright[i+2]);assert.equal(bright[i+3],255);}
});

test('background removal can be turned off when edge-connected colours belong to the subject',()=>{
  const size=32,pixels=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const at=(y*size+x)*4,v=x>8&&x<24&&y>8&&y<24?80+x:220;
    pixels.set([v,v,v,255],at);
  }
  const cut=pixels.slice(),kept=pixels.slice();
  assert(preparePortraitPixels(cut,size).background>0);
  assert.equal(preparePortraitPixels(kept,size,{removeBackground:false}).background,0);
  assert.equal(cut[0],0);assert(kept[0]>0);
});
