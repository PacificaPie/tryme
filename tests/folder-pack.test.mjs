import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {packFolder,tokenizeHTML,findEntry,isIgnoredPath,normalizeFolderPath,splitFolderRoot,ASSET_TYPES} from '../public/folder-pack.js';
import {FOLDER_ISSUES,describeIssue} from '../public/folder-pack.messages.js';
import {HTML_MAX_BYTES} from '../public/import-status.js';
import {setLocale} from '../public/i18n.js';
import {validateSelfContainedHTML} from '../scripts/build-toolkit/self-contained.mjs';
import {htmlSource,GAME_CSP} from '../lib/funtrack/rules.mjs';

const text=value=>new TextEncoder().encode(value),bytes=(...values)=>Uint8Array.from(values);
const png=bytes(137,80,78,71,13,10,26,10,0,0,0,1),woff2=bytes(119,79,70,50,0,1),mp3=bytes(73,68,51,4,0),ogg=bytes(79,103,103,83,0);
const svg=text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
const data=(type,value)=>'data:'+type+';base64,'+Buffer.from(value).toString('base64');
const codes=list=>list.map(item=>item.code);
const page=(body,head='')=>`<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>作品</title>\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>`;
const pack=(files,options)=>packFolder(Object.fromEntries(Object.entries(files).map(([path,value])=>[path,typeof value==='string'?text(value):value])),options);
// What the platform itself requires: its repository checker for self-contained
// HTML, and the upload API's validation of an HTML document.
function accepted(result){
  assert.equal(result.ok,true,JSON.stringify(result.errors));
  validateSelfContainedHTML(result.html);
  assert.equal(htmlSource(text(result.html),'text/html','packed.html'),result.html);
  return result.html;
}
const classic=()=>({
  'index.html':page(`<img src="img/hero.png" alt="hero">
<audio controls src="./audio/theme.ogg"></audio>
<div class="tile" style="background-image:url(&quot;img/tile.png&quot;)"></div>
<script>var inline='kept';</script>
<script src="js/vendor.js"></script>
<script src="js/app.js"></script>`,`<link rel="icon" href="img/icon.png">
<link rel="stylesheet" href="css/main.css">`),
  'css/main.css':`@charset "utf-8";
@import "base.css";
@import url(print.css) print;
/* url(img/ghost.png) stays a comment */
@font-face{font-family:Game;src:url(../fonts/game.woff2) format("woff2")}
body{background:url( '../img/bg.png' ) no-repeat;font-family:Game,"PingFang SC"}`,
  'css/base.css':'.dot{background:url(../img/dot.svg)}',
  'css/print.css':'p{color:black}',
  'js/vendor.js':'window.Vendor={version:"1.0",add:function(a,b){return a+b}};',
  'js/app.js':`const hero=new Image();hero.src='img/hero.png';
const jump=new Audio("audio/jump.mp3");
document.querySelector('.tile').dataset.total=Vendor.add(1,2);`,
  'img/hero.png':png,'img/bg.png':bytes(...png,2),'img/tile.png':bytes(...png,3),'img/dot.svg':svg,'img/icon.png':bytes(...png,4),
  'fonts/game.woff2':woff2,'audio/jump.mp3':mp3,'audio/theme.ogg':ogg,
});

test('a classic multi-file site becomes one document the platform accepts',()=>{
  const result=pack(classic()),html=accepted(result);
  assert.equal(result.entry,'index.html');assert.deepEqual(result.errors,[]);assert.deepEqual(result.warnings,[]);assert.deepEqual(result.unused,[]);
  // The document keeps its own doctype, charset, viewport and text.
  assert(html.startsWith('<!doctype html>\n<html lang="zh-CN">'));assert(html.includes('<meta charset="utf-8">'));
  assert(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));assert(html.includes('<title>作品</title>'));
  // Stylesheets become <style>, with @import and url() resolved from each stylesheet's own folder.
  assert.doesNotMatch(html,/<link[^>]+stylesheet/);assert.doesNotMatch(html,/@import|@charset/);
  assert(html.includes('<style>\n.dot{background:url('+data('image/svg+xml',svg)+')}\n'));
  assert(html.includes('@media print{p{color:black}}'));
  assert(html.includes('src:url('+data('font/woff2',woff2)+') format("woff2")'));
  assert(html.includes('body{background:url('+data('image/png',bytes(...png,2))+') no-repeat;font-family:Game,"PingFang SC"}'));
  assert(html.includes('/* url(img/ghost.png) stays a comment */'));
  // Elements, attributes and literal paths in scripts carry data: URLs.
  assert(html.includes('<link rel="icon" href="'+data('image/png',bytes(...png,4))+'">'));
  assert(html.includes('<img src="'+data('image/png',png)+'" alt="hero">'));
  assert(html.includes('<audio controls src="'+data('audio/ogg',ogg)+'"></audio>'));
  assert(html.includes('style="background-image:url('+data('image/png',bytes(...png,3))+')"'));
  assert(html.includes("hero.src='"+data('image/png',png)+"'"));assert(html.includes('new Audio("'+data('audio/mpeg',mp3)+'")'));
  // Scripts stay classic, inline and in their original order.
  assert(html.includes("<script>var inline='kept';</script>"));
  assert(html.indexOf('window.Vendor=')<html.indexOf('const hero='));assert.doesNotMatch(html,/<script[^>]*\ssrc=/);
  assert.doesNotMatch(html,/(?:src|href)="(?!data:|#)/);
  // Nothing is fetched, so the platform's policy has nothing to block.
  assert(GAME_CSP.includes("img-src data: blob:")&&GAME_CSP.includes("script-src 'unsafe-inline'")&&GAME_CSP.includes("connect-src 'none'"));
});

test('size accounting lists every inlined file once, with its uses, and matches the encoded result',()=>{
  const result=pack(classic()),byPath=Object.fromEntries(result.inlined.map(item=>[item.path,item]));
  assert.equal(result.bytes,text(result.html).length);
  assert.deepEqual(Object.keys(byPath).sort(),['audio/jump.mp3','audio/theme.ogg','css/base.css','css/main.css','css/print.css','fonts/game.woff2','img/bg.png','img/dot.svg','img/hero.png','img/icon.png','img/tile.png','js/app.js','js/vendor.js']);
  assert.deepEqual(byPath['img/hero.png'],{path:'img/hero.png',bytes:png.length,as:'data',count:2});
  assert.deepEqual(byPath['css/main.css'],{path:'css/main.css',bytes:text(classic()['css/main.css']).length,as:'style',count:1});
  assert.equal(byPath['js/app.js'].as,'script');assert.equal(byPath['img/bg.png'].count,1);
  // Largest share of the packed file first (base64 adds a third), so an oversize report can name what to shrink.
  const share=item=>(item.as==='data'?Math.ceil(item.bytes/3)*4:item.bytes)*item.count;
  assert.deepEqual(result.inlined.map(share),result.inlined.map(share).sort((a,b)=>b-a));
  const ranked=pack({'index.html':page('<img src="a.png"><script src="b.js"></script>'),'a.png':new Uint8Array(900),'b.js':'/*'+'x'.repeat(1000)+'*/'});
  assert.deepEqual(ranked.inlined.map(item=>item.path),['a.png','b.js']);
  // The existing 16 MiB limit is inclusive; base64 makes a 3 MiB image about 4 MiB.
  const big=new Uint8Array(3*1024*1024).fill(7),site={'index.html':page('<img src="big.png"><img src="big.png">'),'big.png':big};
  const whole=pack(site);assert.equal(whole.ok,true);assert(whole.bytes>8*1024*1024&&whole.bytes<8.1*1024*1024);
  assert.equal(pack(site,{maxBytes:whole.bytes}).ok,true);
  const over=pack(site,{maxBytes:whole.bytes-1});
  assert.equal(over.ok,false);assert.equal(over.html,'');assert.deepEqual(codes(over.errors),['TOO_LARGE']);
  assert.deepEqual({size:over.errors[0].size,limit:over.errors[0].limit,detail:over.errors[0].detail},{size:whole.bytes,limit:whole.bytes-1,detail:'big.png ×2'});
  assert.match(describeIssue({...over.errors[0],limit:HTML_MAX_BYTES}),/打包后有 8\.01 MiB，超过了 16 MiB 的上限.*big\.png ×2/);
  // A file the caller did not read because it alone exceeds the limit.
  const skipped=pack({'index.html':page('<video src="film.mp4"></video>'),'film.mp4':{tooLarge:true,size:20*1024*1024}});
  assert.deepEqual(skipped.errors,[{code:'FILE_TOO_LARGE',file:'film.mp4',size:20*1024*1024}]);
  assert.match(describeIssue(skipped.errors[0]),/film\.mp4 有 20 MiB，超过了 16 MiB/);
});

test('paths resolve against the file that refers to them, from nested folders and with a site root',()=>{
  const files={
    'play/index.html':page(`<img src="../shared/logo.png"><img src="/sprites/a.png"><img src="./sprites/../sprites/b.png">
<script src="/js/deep/run.js"></script>`,'<link rel="stylesheet" href="css/skins/dark/theme.css">'),
    'play/css/skins/dark/theme.css':'@import "../../base.css";.a{background:url(../../../sprites/a.png)}.b{background:url(/sprites/b.png)}.c{background:url(../../../../shared/logo.png)}',
    'play/css/base.css':'.d{background:url(../sprites/b.png)}',
    'play/js/deep/run.js':'const fromDocument="sprites/a.png",absolute="/sprites/b.png",dotted="./sprites/a.png",notFromScript="../../sprites/a.png";',
    'play/sprites/a.png':bytes(...png,1),'play/sprites/b.png':bytes(...png,2),'shared/logo.png':bytes(...png,3),
  };
  const result=pack(files,{entry:'play/index.html'}),html=accepted(result),a=data('image/png',bytes(...png,1)),b=data('image/png',bytes(...png,2)),logo=data('image/png',bytes(...png,3));
  assert.equal(result.entry,'play/index.html');
  assert(html.includes(`<img src="${logo}"><img src="${a}"><img src="${b}">`));
  assert(html.includes(`<style>.d{background:url(${b})}\n.a{background:url(${a})}.b{background:url(${b})}.c{background:url(${logo})}</style>`));
  // In a script a literal path is relative to the page, as it is when the script runs.
  assert(html.includes(`const fromDocument="${a}",absolute="${b}",dotted="${a}",notFromScript="../../sprites/a.png";`));
  // Paths are reported from the site root; a file beside it keeps its folder path.
  assert.deepEqual(result.inlined.map(item=>item.path).sort(),['css/base.css','css/skins/dark/theme.css','js/deep/run.js','shared/logo.png','sprites/a.png','sprites/b.png']);
  const outside=pack({...files,'play/index.html':page('<img src="../../elsewhere.png"><script src="../../lib.js"></script>')},{entry:'play/index.html'});
  assert.deepEqual(codes(outside.errors),['OUTSIDE_FOLDER','OUTSIDE_FOLDER']);assert.match(describeIssue(outside.errors[0]),/index\.html 引用了所选文件夹之外的 \.\.\/\.\.\/elsewhere\.png/);
});

test('query strings, fragments, encodings, letter case and attribute spellings still find the file',()=>{
  const files={
    'index.html':page(`<img src="img/a.png?v=3"><img src='img/a.png#frag'><img src=img/a.png><img SRC="IMG/A.PNG"><img src="img/my%20photo.png"><img src="img/a.png?x=1&amp;y=2">
<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><img src=""><a href="#top">top</a><a href="mailto:me@example.test">mail</a>
<video poster="img/a.png?poster" src="clip.mp4"></video><input type="image" src="img/a.png"><input type="text" src="img/a.png">
<svg><image href="img/a.png"/><image xlink:href="img/a.png"/></svg>
<script src="js/app.js?build=7#x"></script>`,'<link rel="stylesheet" href="./style.css?v=2">'),
    'style.css':'.a{background:url("img/a.png?css#x")}.b{background:url(#gradient)}.c{background:url()}.d{background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)}',
    'js/app.js':'const one="img/a.png?v=9",two="img/a.png#x";',
    'img/a.png':png,'img/my photo.png':bytes(...png,9),'clip.mp4':bytes(0,0,0,24,102,116,121,112),
  };
  const html=accepted(pack(files)),a=data('image/png',png);
  // Five <img> spellings and both <input> elements carry the same picture.
  assert.equal(html.split(`src="${a}"`).length-1,7);assert(html.includes(`<img src="${data('image/png',bytes(...png,9))}">`));
  assert(html.includes(`<video poster="${a}" src="${data('video/mp4',files['clip.mp4'])}">`));
  // src on any element is a file to embed, as the platform's own checker reads it.
  assert(html.includes(`<input type="image" src="${a}"><input type="text" src="${a}">`));
  assert(html.includes(`<image href="${a}"/><image xlink:href="${a}"/>`));
  assert(html.includes(`.a{background:url(${a})}.b{background:url(#gradient)}.c{background:url()}.d{background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)}`));
  assert(html.includes(`const one="${a}",two="${a}";`));
  assert(html.includes('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><img src=""><a href="#top">top</a><a href="mailto:me@example.test">mail</a>'));
});

test('srcset keeps one candidate so the result stays a single data: URL',()=>{
  const files={
    'index.html':page(`<img id="density" src="s.png" srcset="s.png 1x, m.png 2x, l.png 3x" sizes="100vw" alt="">
<img id="width" srcset="s.png 480w, m.png 1280w, l.png 2560w" alt="">
<img id="single" src="s.png" srcset="m.png">
<picture><source media="(min-width:800px)" srcset="m.png 800w, l.png 1600w" sizes="50vw"><source srcset="s.png"><img id="fallback" src="s.png"></picture>
<video><source src="clip.webm" type="video/webm"></video>`),
    's.png':bytes(...png,1),'m.png':bytes(...png,2),'l.png':bytes(...png,3),'clip.webm':bytes(26,69,223,163),
  };
  const result=pack(files),html=accepted(result),s=data('image/png',bytes(...png,1)),m=data('image/png',bytes(...png,2)),l=data('image/png',bytes(...png,3));
  assert(html.includes(`<img id="density" src="${m}"`));assert(html.includes(`<img id="width" src="${m}" alt="">`));assert(html.includes(`<img id="single" src="${m}" >`));
  assert(html.includes(`<source media="(min-width:800px)" srcset="${l}" ><source srcset="${s}"><img id="fallback" src="${s}">`));
  assert(html.includes(`<source src="${data('video/webm',files['clip.webm'])}" type="video/webm">`));
  assert.doesNotMatch(html,/sizes=/);assert.deepEqual(codes(result.warnings),['SRCSET_REDUCED']);
  assert.match(describeIssue(result.warnings[0]),/index\.html.*srcset.*只保留了一张/);
  // A missing candidate falls back to src instead of leaving a broken srcset.
  const missing=pack({'index.html':page('<img src="s.png" srcset="gone.png 2x">'),'s.png':bytes(...png,1)});
  assert(missing.html.includes(`<img src="${s}" >`));assert.deepEqual(codes(missing.warnings),['ASSET_MISSING']);
});

test('inlined scripts and styles cannot close their element, and inline scripts keep their text',()=>{
  const b=String.fromCharCode(92);
  const files={
    'index.html':page(`<script>document.title="</scr"+"ipt>";</script>
<script src="lib.js"></script>
<p id="after">after</p>`,'<link rel="stylesheet" href="style.css">'),
    'lib.js':`window.lib={close:"</script>",open:"<script>",comment:"<!-- note -->",pattern:/<${b}/script>/,html:${'`'}<!--x--><script></SCRIPT>${'`'}};\n// </script> in a comment`,
    'style.css':'.x::after{content:"</style><b>"}.y{color:red}',
  };
  const result=pack(files),html=result.html;
  assert.equal(result.ok,true);assert(html.includes('<script>document.title="</scr"+"ipt>";</script>'));
  assert(html.includes(`<style>.x::after{content:"<${b}/style><b>"}.y{color:red}</style>`));
  const tokens=tokenizeHTML(html),scripts=tokens.filter(token=>token.name==='script'&&token.type==='start'),inlined=html.slice(scripts[1].rawStart,scripts[1].rawEnd);
  assert.equal(scripts.length,2);assert(tokens.some(token=>token.type==='start'&&token.name==='p'));
  assert.doesNotMatch(inlined,/<\/script/i);assert.doesNotMatch(inlined,/<!--/);
  assert.equal(inlined,`window.lib={close:"${b}x3C/script>",open:"<script>",comment:"${b}x3C!-- note -->",pattern:/<${b}/script>/,html:${'`'}${b}x3C!--x--><script>${b}x3C/SCRIPT>${'`'}};\n// ${b}x3C/script> in a comment`);
  // The escaped text is the same program: evaluating it yields the original strings.
  const lib=new Function('window',inlined+'\nreturn window.lib;')({});
  assert.deepEqual([lib.close,lib.open,lib.comment,lib.html],['</script>','<script>','<!-- note -->','<!--x--><script></SCRIPT>']);
  validateSelfContainedHTML(html);
});

test('literal asset paths in scripts become data: URLs; computed or unknown ones are left alone',()=>{
  const files={
    'index.html':page(`<script>
const map={single:'img/a.png',double:"./img/a.png",absolute:"/img/a.png",template:${'`'}img/a.png${'`'}};
box.innerHTML='<img src="img/a.png"><div style="background:url(img/a.png)"></div>';
box.insertAdjacentHTML('beforeend',${'`'}<audio src='sound/hit.wav' data-level="${'${level}'}"></audio>${'`'});
const computed="img/"+name+".png",prefix="img/a",other="img/unknown.png",folder="img/",spaced=" img/a.png ";
</script>`),
    'img/a.png':png,'sound/hit.wav':bytes(82,73,70,70),'img/b.png':bytes(...png,5),
  };
  const result=pack(files),html=accepted(result),a=data('image/png',png);
  assert(html.includes(`const map={single:'${a}',double:"${a}",absolute:"${a}",template:${'`'}${a}${'`'}};`));
  assert(html.includes(`box.innerHTML='<img src="${a}"><div style="background:url(${a})"></div>';`));
  assert(html.includes(`<audio src='${data('audio/wav',files['sound/hit.wav'])}' data-level="${'${level}'}"></audio>`));
  assert(html.includes('const computed="img/"+name+".png",prefix="img/a",other="img/unknown.png",folder="img/",spaced=" img/a.png ";'));
  assert.equal(result.inlined.find(item=>item.path==='img/a.png').count,6);
  // A file only reachable through a computed path is named, never silently dropped.
  assert.deepEqual(result.warnings,[{code:'UNUSED_FILES',detail:'img/b.png',count:1}]);assert.deepEqual(result.unused,['img/b.png']);
  assert.match(describeIssue(result.warnings[0]),/有 1 个文件没有被页面直接引用，没有打包进去：img\/b\.png/);
  // url(...) is CSS only inside text. The same characters in code are a function
  // call with a property access, and rewriting them would break the script.
  const code='const icon={png:1},url=value=>value;window.out=[url(icon.png),"url(icon.png)",`x:url(icon.png)`,/url(icon.png)/.source.length];// url(icon.png)';
  const call=pack({'index.html':page('<script src="a.js"></script>'),'a.js':code,'icon.png':png}),icon=data('image/png',png);
  assert(call.html.includes('window.out=[url(icon.png),"url('+icon+')",`x:url('+icon+')`,/url(icon.png)/.source.length];// url(icon.png)'));
  assert.deepEqual(new Function('window',call.html.match(/<script>([\s\S]*?)<\/script>/)[1]+'\nreturn window.out;')({}),[1,'url('+icon+')','x:url('+icon+')',13]);
});

test('the entry page is found by convention, or offered as a choice',()=>{
  const html=page('<p>x</p>');
  assert.deepEqual(findEntry(['index.html','dist/index.html','about.html']),{entry:'index.html',fallbacks:['dist/index.html']});
  assert.deepEqual(findEntry(['src/main.js','build/index.html','README.md']),{entry:'build/index.html',fallbacks:[]});
  assert.deepEqual(findEntry(['dist/index.html','public/index.html']),{choices:['dist/index.html','public/index.html']});
  assert.deepEqual(findEntry(['game/play.html','game/play.js']),{entry:'game/play.html',fallbacks:[]});
  assert.deepEqual(findEntry(['b.html','a.htm','c.js']),{choices:['a.htm','b.html']});
  assert.deepEqual(findEntry(['Index.HTML']),{entry:'Index.HTML',fallbacks:[]});assert.deepEqual(findEntry(['a.js']),{});
  assert.equal(pack({'index.html':html,'dist/index.html':page('<p>built</p>')}).entry,'index.html');
  assert.equal(pack({'out/index.htm':html,'notes.txt':'x'}).entry,'out/index.htm');
  assert.equal(pack({'only/page.html':html}).entry,'only/page.html');
  const choice=pack({'a.html':html,'b.html':html});
  assert.equal(choice.ok,false);assert.deepEqual(codes(choice.errors),['ENTRY_CHOICE']);assert.deepEqual(choice.choices,['a.html','b.html']);
  assert.equal(pack({'a.html':html,'b.html':page('<p>b</p>')},{entry:'b.html'}).entry,'b.html');
  assert.deepEqual(pack({'a.html':html},{entry:'missing.html'}).errors,[{code:'ENTRY_MISSING',file:'missing.html'}]);
  assert.deepEqual(codes(pack({'app.js':'x','style.css':'y'}).errors),['NO_HTML']);
  assert.deepEqual(codes(pack({}).errors),['EMPTY_FOLDER']);
  // Junk, dot-directories and node_modules never take part.
  for(const path of ['.DS_Store','Thumbs.db','desktop.ini','.git/config','.github/workflows/ci.yml','node_modules/x/index.html','a/node_modules/x.js','__MACOSX/._index.html','.env'])assert.equal(isIgnoredPath(path),true,path);
  for(const path of ['index.html','assets/app.js','docs/guide.html'])assert.equal(isIgnoredPath(path),false,path);
  assert.deepEqual(codes(pack({'.git/index.html':html,'node_modules/pkg/index.html':html,'.DS_Store':bytes(0)}).errors),['EMPTY_FOLDER']);
  assert.equal(normalizeFolderPath('.\\site\\css//a.css'),'site/css/a.css');assert.equal(normalizeFolderPath('/a/b'),'a/b');
  assert.deepEqual(splitFolderRoot(['site/index.html','site/css/a.css']),{name:'site',paths:['index.html','css/a.css']});
  assert.deepEqual(splitFolderRoot(['index.html','css/a.css']),{name:'',paths:['index.html','css/a.css']});
  assert.deepEqual(splitFolderRoot(['a/index.html','b/x.css']),{name:'',paths:['a/index.html','b/x.css']});
});

test('unbuilt project source is named as such, and a built page beside it is used instead',()=>{
  const source={'package.json':'{"scripts":{"build":"vite build"}}','index.html':page('<div id="root"></div><script type="module" src="/src/main.tsx"></script>'),'src/main.tsx':'import React from "react";','src/App.tsx':'export default 1'};
  const unbuilt=pack(source);
  assert.equal(unbuilt.ok,false);assert.equal(unbuilt.html,'');assert.deepEqual(codes(unbuilt.errors),['UNBUILT_SOURCE','SOURCE_FILE']);
  assert.match(describeIssue(unbuilt.errors[0]),/还没构建的项目源码（有 package\.json，但 index\.html 不能直接运行）.*npm run build.*dist 文件夹.*GitHub 项目/);
  assert.match(describeIssue(unbuilt.errors[1]),/index\.html 引用了源码文件 \/src\/main\.tsx/);
  const built=pack({...source,'dist/index.html':page('<div id="root"></div><script type="module" crossorigin src="/assets/index-a1.js"></script>','<link rel="stylesheet" crossorigin href="/assets/index-b2.css">'),'dist/assets/index-a1.js':'document.getElementById("root").textContent="built";','dist/assets/index-b2.css':'#root{color:red}'});
  assert.equal(built.entry,'dist/index.html');assert.deepEqual(built.warnings[0],{code:'ENTRY_FALLBACK',file:'dist/index.html',detail:'index.html'});
  assert.match(describeIssue(built.warnings[0]),/根目录的 index\.html 是没构建的源码，已改用构建好的 dist\/index\.html/);accepted(built);
  // Plain JavaScript modules without a build are the same situation.
  const modules=pack({'package.json':'{}','index.html':page('<script type="module" src="main.js"></script>'),'main.js':'import {start} from "./game.js";start();','game.js':'export const start=()=>{};'});
  assert.deepEqual(codes(modules.errors),['UNBUILT_SOURCE','MODULE_IMPORT']);
  const noPage=pack({'package.json':'{}','src/index.js':'x'});
  assert.deepEqual(noPage.errors,[{code:'UNBUILT_SOURCE'}]);assert.match(describeIssue(noPage.errors[0]),/有 package\.json，没有 index\.html/);
  // Without a package.json the same findings stand on their own.
  assert.deepEqual(codes(pack({'index.html':page('<script type="module" src="main.js"></script>'),'main.js':'import "./game.js";','game.js':'x'}).errors),['MODULE_IMPORT']);
  // A broken build output is not hidden behind the source verdict.
  assert.deepEqual(codes(pack({'package.json':'{}','index.html':page('<script src="app.js"></script>'),'app.js':'new Worker("w.js")','w.js':'x'}).errors),['WORKER_FILE']);
});

test('a single-bundle Vite build packs as an inline module without a false network warning',()=>{
  const files={
    'index.html':`<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <link rel="icon" type="image/svg+xml" href="/vite.svg" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>game</title>\n    <script type="module" crossorigin src="/assets/index-C3k9.js"></script>\n    <link rel="modulepreload" crossorigin href="/assets/vendor-none.js">\n    <link rel="stylesheet" crossorigin href="/assets/index-D4f1.css">\n  </head>\n  <body>\n    <div id="app"></div>\n  </body>\n</html>\n`,
    'assets/index-C3k9.js':'(function(){const t=document.createElement("link").relList;if(t&&t.supports&&t.supports("modulepreload"))return;for(const e of document.querySelectorAll(\'link[rel="modulepreload"]\'))r(e);function n(e){const o={};return e.integrity&&(o.integrity=e.integrity),o}function r(e){if(e.ep)return;e.ep=!0;const o=n(e);fetch(e.href,o)}})();const logo="/assets/logo-Bq2.png";document.querySelector("#app").innerHTML=`<img src="${logo}">`;',
    'assets/index-D4f1.css':'#app{background:url(/assets/logo-Bq2.png)}','assets/logo-Bq2.png':png,'vite.svg':svg,
  };
  const result=pack(files),html=accepted(result);
  assert.deepEqual(result.warnings,[]);assert(html.includes('<script type="module">(function(){'));assert(html.includes('const logo="'+data('image/png',png)+'"'));
  assert(html.includes('<style>#app{background:url('+data('image/png',png)+')}</style>'));assert(html.includes('href="'+data('image/svg+xml',svg)+'"'));
  assert.doesNotMatch(html,/modulepreload" crossorigin href|crossorigin src/);
});

// Each row: what the creator wrote, and the finding it must produce.
const body=(html,extra={})=>({'index.html':page(html),...extra}),script=(code,extra={})=>({'index.html':page('<script src="app.js"></script>'),'app.js':code,...extra});
const unsupported=[
  ['a module that imports another file',{'index.html':page('<script type="module" src="main.js"></script>'),'main.js':'import {a} from "./util.js";a();','util.js':'export const a=()=>{}'},'error','MODULE_IMPORT',/main\.js 用 import 加载了 \.\/util\.js/],
  ['an inline module with a bare import',body('<script type="module">import * as THREE from "three";</script>'),'error','MODULE_IMPORT',/index\.html <script 1> 用 import 加载了 three/],
  ['a literal dynamic import',script('button.onclick=()=>import("./level2.js");',{'level2.js':'x'}),'error','MODULE_IMPORT',/app\.js 用 import 加载了 \.\/level2\.js/],
  ['a computed dynamic import',script('const load=name=>import(name);'),'warning','DYNAMIC_IMPORT',/app\.js 里有动态 import\(\)/],
  ['an import map',body('<script type="importmap">{"imports":{"three":"./three.js"}}</script>',{'three.js':'x'}),'error','IMPORT_MAP',/index\.html 用了 importmap/],
  ['a worker file',script('const w=new Worker("worker.js");',{'worker.js':'postMessage(1)'}),'error','WORKER_FILE',/app\.js 要启动 Web Worker（worker\.js）/],
  ['a worker built at run time',script('const w=new Worker(URL.createObjectURL(blob));'),'warning','WORKER',/app\.js 里有创建 Web Worker 的代码/],
  ['a service worker',script('if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js");',{'sw.js':'self.x=1'}),'warning','SERVICE_WORKER',/app\.js 会注册 Service Worker.*navigator\.serviceWorker 会直接报错/],
  ['fetch with options requires explicit adaptation',script('fetch("data/levels.json",{cache:"no-store"}).then(r=>r.json());',{'data/levels.json':'[]'}),'error','NETWORK_PATH',/静态检查发现 app\.js 请求 data\/levels\.json，未能内嵌/],
  ['fetch of a backend path',script('fetch("/api/score",{method:"POST"});'),'error','NETWORK_PATH',/app\.js 请求 \/api\/score/],
  ['fetch of an external URL',script('fetch("https://api.example.test/v1/scores");'),'warning','NETWORK_URL',/app\.js 中的外部请求 https:\/\/api\.example\.test\/v1\/scores/],
  ['a WebSocket',script('const socket=new WebSocket("wss://play.example.test/room");'),'warning','NETWORK_URL',/app\.js 中的外部请求 wss:\/\/play\.example\.test\/room/],
  ['network code with a computed address',script('function load(url){return fetch(url)}const xhr=new XMLHttpRequest();'),'warning','NETWORK_CODE',/联网或读取文件的代码（fetch, XMLHttpRequest，在 app\.js）/],
  ['a data file possibly read through a library',script('loader.load("models/ship.glb",done);',{'models/ship.glb':bytes(103,108,84,70)}),'warning','RUNTIME_FILE',/app\.js 中的文件路径 models\/ship\.glb，尚未确认是否用于读取/],
  ['a script loaded at run time',script('const s=document.createElement("script");s.src="js/extra.js";document.head.append(s);',{'js/extra.js':'x'}),'error','RUNTIME_SCRIPT',/app\.js 要在运行时加载脚本 js\/extra\.js/],
  ['a stylesheet loaded at run time',script('link.href="themes/dark.css";',{'themes/dark.css':'a{}'}),'warning','RUNTIME_STYLE',/app\.js 要在运行时加载样式 themes\/dark\.css/],
  ['a script from a CDN',body('<script src="https://cdn.example.test/three.min.js"></script>'),'error','EXTERNAL_SCRIPT',/index\.html 从外部网址加载脚本：https:\/\/cdn\.example\.test\/three\.min\.js/],
  ['a protocol-relative script',body('<script src="//cdn.example.test/lib.js"></script>'),'error','EXTERNAL_SCRIPT',/\/\/cdn\.example\.test\/lib\.js/],
  ['a stylesheet from a CDN',{'index.html':page('<p>x</p>','<link rel="stylesheet" href="https://cdn.example.test/bootstrap.min.css">')},'error','EXTERNAL_STYLE',/index\.html 从外部网址加载样式：https:\/\/cdn\.example\.test\/bootstrap\.min\.css/],
  ['an external @import',{'index.html':page('<p>x</p>','<link rel="stylesheet" href="a.css">'),'a.css':'@import url("https://cdn.example.test/reset.css");p{}'},'error','EXTERNAL_STYLE',/a\.css 从外部网址加载样式/],
  ['a web font stylesheet',{'index.html':page('<p>x</p>','<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet">')},'warning','EXTERNAL_FONT',/已去掉外部字体样式 https:\/\/fonts\.googleapis\.com\/css2\?family=Inter&display=swap/],
  ['an external image',body('<img src="https://images.example.test/hero.jpg">'),'warning','EXTERNAL_ASSET',/index\.html 引用了外部网址 https:\/\/images\.example\.test\/hero\.jpg/],
  ['an external image in CSS',{'index.html':page('<p>x</p>','<style>body{background:url(https://images.example.test/bg.jpg)}</style>')},'warning','EXTERNAL_ASSET',/https:\/\/images\.example\.test\/bg\.jpg/],
  ['an embedded local page',body('<iframe src="game.html"></iframe>',{'game.html':page('<p>game</p>')}),'error','FRAME_PAGE',/index\.html 用 iframe、object 或 embed 嵌入了 game\.html/],
  ['an embedded local picture',body('<object data="chart.svg" type="image/svg+xml"></object>',{'chart.svg':svg}),'error','FRAME_PAGE',/嵌入了 chart\.svg。站内不能嵌入其他文件.*图片请改用 <img>/],
  ['an embedded external page',body('<iframe src="https://www.youtube.example/embed/x"></iframe>'),'warning','FRAME_EXTERNAL',/index\.html 里嵌入的 iframe 或插件内容（https:\/\/www\.youtube\.example\/embed\/x）/],
  ['an external base',{'index.html':page('<img src="a.png">','<base href="https://cdn.example.test/app/">')},'error','EXTERNAL_BASE',/index\.html 用 <base> 把所有资源指向了外部网址 https:\/\/cdn\.example\.test\/app\/x/],
  ['a meta refresh',{'index.html':page('<p>x</p>','<meta http-equiv="Refresh" content="0; url=home.html">'),'home.html':page('<p>home</p>')},'error','META_REFRESH',/index\.html 会自动跳转或刷新/],
  ['links to other pages',body('<a href="about.html">about</a><a href="levels/one.html#start">one</a><a href="index.html">home</a>',{'about.html':page('<a href="index.html">back</a>'),'levels/one.html':page('<p>1</p>')}),'error','MULTI_PAGE',/index\.html 链接到了其他页面：about\.html, levels\/one\.html/],
  ['navigation to another page from a script',script('start.onclick=()=>{location.href="play.html"};',{'play.html':page('<p>play</p>')}),'error','MULTI_PAGE',/链接到了其他页面：play\.html/],
  ['a missing script',body('<script src="js/missing.js"></script>'),'error','FILE_MISSING',/index\.html 引用了 js\/missing\.js，但文件夹里没有这个文件/],
  ['a missing stylesheet',{'index.html':page('<p>x</p>','<link rel="stylesheet" href="gone.css">')},'error','FILE_MISSING',/index\.html 引用了 gone\.css/],
  ['a missing @import',{'index.html':page('<p>x</p>','<link rel="stylesheet" href="a.css">'),'a.css':'@import "gone.css";'},'error','FILE_MISSING',/a\.css 引用了 gone\.css/],
  ['a missing image',body('<img src="img/gone.png">'),'warning','ASSET_MISSING',/index\.html 引用了 img\/gone\.png，但文件夹里没有这个文件，它不会显示/],
  ['an asset type that cannot be embedded',body('<img src="scan.tiff">',{'scan.tiff':bytes(73,73,42,0)}),'warning','ASSET_TYPE',/scan\.tiff 不是能内嵌的图片、字体、音频或视频格式/],
  ['a file that is not UTF-8',{'index.html':page('<script src="gbk.js"></script>'),'gbk.js':bytes(0x76,0x61,0x72,0x20,0x61,0x3d,0x22,0xd6,0xd0,0xce,0xc4,0x22)},'error','NOT_UTF8',/gbk\.js 不是 UTF-8 编码/],
  ['a script that must be transpiled in the browser',body('<script type="text/babel">const App=()=><div/>;</script>'),'error','SCRIPT_TRANSPILE',/需要在浏览器里现场转译的脚本（type="text\/babel"）/],
  ['storage that does not exist in the sandbox',script('const db=indexedDB.open("save");document.cookie="best=3";'),'warning','STORAGE',/app\.js 用了 indexedDB, document\.cookie。站内访问它们会直接报错；存档请改用 localStorage/],
  ['eval',script('const f=new Function("return 1");eval("2");'),'warning','EVAL',/app\.js 用了 new Function, eval。站内禁止把字符串当代码执行/],
  ['system dialogs',script('if(confirm("重新开始？"))alert("好");'),'warning','DIALOG',/app\.js 用了 confirm, alert。站内不会弹出这些系统对话框/],
  ['WebAssembly',script('WebAssembly.instantiate(bytes);'),'warning','WASM',/app\.js 用到了 WebAssembly/],
  ['a form',body('<form id="guess"><input name="word"><button>提交</button></form>'),'warning','FORM',/index\.html 里有表单（<form>）。站内提交表单不会有任何反应（不触发 submit 事件）/],
  ['a page-level content security policy',{'index.html':page('<p>x</p>',`<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`)},'warning','META_CSP',/已去掉 index\.html 自带的 Content-Security-Policy/],
  ['a link to a local file',body('<a href="manual.pdf">manual</a>',{'manual.pdf':bytes(37,80,68,70)}),'warning','LOCAL_LINK',/index\.html 链接到了 manual\.pdf/],
  ['external links',body('<a href="https://example.test/a">a</a><a href="//example.test/b" target="_blank">b</a>'),'warning','EXTERNAL_LINK',/index\.html 里有 2 个指向外部网站的链接/],
  ['other pages that are not linked',body('<p>x</p>',{'404.html':page('<p>404</p>'),'old/test.html':page('<p>t</p>')}),'warning','OTHER_PAGES',/文件夹里还有 2 个页面没有打包：404\.html, old\/test\.html/],
  ['the entry page used as an address',script('restart.onclick=()=>{location.href="index.html"};'),'warning','SELF_PAGE',/app\.js 里用到了入口页面的地址 index\.html/],
  ['an icon in another file',body('<svg><use href="icons.svg#play"></use></svg>',{'icons.svg':svg}),'warning','SVG_USE',/index\.html 用 <use> 引用了另一个文件里的图标（icons\.svg#play）/],
  ['a conditional @import',{'index.html':page('<p>x</p>','<link rel="stylesheet" href="a.css">'),'a.css':'@import url(b.css) layer(base) supports(display:grid);','b.css':'p{}'},'warning','CSS_IMPORT_CONDITION',/a\.css 用带条件的 @import 引入了 b\.css/],
  ['a script that is not valid JavaScript',script('const broken="unterminated'),'warning','SCRIPT_UNREAD',/没能完整分析 app\.js/],
];
test('constructs the sandbox cannot run are reported with their file, never packed silently',()=>{
  const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
  for(const [name,files,level,code,message] of unsupported){
    const result=pack(files),list=level==='error'?result.errors:result.warnings,found=list.find(item=>item.code===code);
    assert(found,name+': expected '+level+' '+code+' in '+JSON.stringify({errors:result.errors,warnings:result.warnings}));
    assert.equal(result.ok,level!=='error',name);
    // An error never yields a document; a warning still does.
    if(level==='error')assert.equal(result.html,'',name);else assert(result.html.length>0,name);
    setLocale('zh-CN');assert.match(describeIssue(found),message,name);
    setLocale('en');const english=describeIssue(found);setLocale('zh-CN');
    assert.doesNotMatch(english,chinese,name);assert(english.length>20,name);
  }
});

test('warnings describe what was changed in the packed document',()=>{
  const fonts=pack({'index.html':page('<p>x</p>','<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">\n<link rel="stylesheet" href="a.css">\n<link rel="manifest" href="app.webmanifest"><link rel="canonical" href="https://example.test/">'),'a.css':'@import url(https://fonts.googleapis.com/css?family=Lato);p{font-family:Inter}','app.webmanifest':'{}'});
  assert.deepEqual(codes(fonts.warnings),['EXTERNAL_FONT','EXTERNAL_FONT']);assert.doesNotMatch(fonts.html,/<link|googleapis|gstatic|@import/);accepted(fonts);
  const policy=pack({'index.html':page('<p>x</p>',`<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`)});
  assert.doesNotMatch(policy.html,/Content-Security-Policy/);accepted(policy);
  // Links back to the entry page keep working as in-page links.
  const self=pack({'index.html':page('<a href="index.html">home</a><a href="./index.html#rules">rules</a><a href="/">root</a>')});
  assert(self.html.includes('<a href="#">home</a><a href="#rules">rules</a>'));assert.deepEqual(codes(self.warnings),['LOCAL_LINK']);
  // A same-site <base> is followed and then removed, because the sandbox ignores it.
  const based=pack({'index.html':page('<img src="hero.png"><script src="app.js"></script>','<base href="/static/">'),'static/hero.png':png,'static/app.js':'window.ok=1;'});
  assert.deepEqual(codes(based.warnings),['BASE_REMOVED']);assert.doesNotMatch(based.html,/<base/);assert(based.html.includes('<img src="'+data('image/png',png)+'">'));accepted(based);
  // A deferred classic script runs where the document ends, after the scripts that were already inline there.
  const deferred=pack({'index.html':page('<div id="late"></div><script src="last.js"></script>','<script defer src="first.js"></script><script src="now.js" async></script><script nomodule src="old.js"></script>'),'first.js':'window.order.push("waited");','now.js':'window.order=["head"];','last.js':'window.order.push("body");','old.js':'window.fallback=1;'});
  assert.deepEqual(deferred.warnings,[]);assert.doesNotMatch(deferred.html,/fallback|defer|async|nomodule/);
  assert(deferred.html.indexOf('window.order=["head"]')<deferred.html.indexOf('window.order.push("body")'));
  assert(deferred.html.includes('<script>window.order.push("body");</script>\n<script>window.order.push("waited");</script>\n</body>'));accepted(deferred);
  const mixed=pack({'index.html':page('<p>x</p>','<script type="module" src="m.js"></script><script defer src="d.js"></script>'),'m.js':'window.m=1;','d.js':'window.d=1;'});
  assert.deepEqual(mixed.warnings,[{code:'DEFER_ORDER',file:'d.js'}]);
  // Stylesheets that a page loads late through an onload handler still apply once inline.
  const late=pack({'index.html':page('<p>x</p>','<link rel="preload" href="a.css" as="style" onload="this.onload=null;this.rel=\'stylesheet\'"><noscript><link rel="stylesheet" href="a.css"></noscript>\n<link rel="stylesheet" href="b.css" media="print" onload="this.media=\'all\'">\n<link rel="stylesheet" href="c.css" media="(min-width:600px)">\n<link rel="preload" href="font.woff2" as="font" crossorigin>'),'a.css':'.a{color:red}','b.css':'.b{color:blue}','c.css':'.c{color:green}','font.woff2':woff2});
  assert(late.html.includes('<style>.a{color:red}</style><noscript><link rel="stylesheet" href="a.css"></noscript>\n<style>.b{color:blue}</style>\n<style media="(min-width:600px)">.c{color:green}</style>\n\n</head>'));
  assert.deepEqual(late.warnings,[]);assert.deepEqual(late.inlined.map(item=>item.path).sort(),['a.css','b.css','c.css']);
  // Entities in attribute values are read as a browser reads them, and written back safely.
  const entities=pack({'index.html':page('<div style="background:url(&#39;a.png&#39;);content:&quot;&amp;&quot;" title="x"></div><img src="a.png?x=1&amplitude=2&amp;b=3">'),'a.png':png});
  assert(entities.html.includes('<div style="background:url('+data('image/png',png)+');content:&quot;&amp;&quot;" title="x"></div><img src="'+data('image/png',png)+'">'));
  // Several findings are all listed, so one round of fixes can address them.
  const many=pack({'index.html':page('<script src="https://cdn.example.test/a.js"></script><script src="b.js"></script><iframe src="c.html"></iframe>'),'b.js':'fetch("d.json",{method:"POST"});indexedDB.open("x");','c.html':page('<p>c</p>'),'d.json':'{}'});
  assert.deepEqual(codes(many.errors),['EXTERNAL_SCRIPT','NETWORK_PATH','FRAME_PAGE']);assert.deepEqual(codes(many.warnings),['STORAGE']);
  // localStorage and sessionStorage are provided by the platform, so using them is nothing to warn about.
  const saving=pack({'index.html':page('<script src="b.js"></script>'),'b.js':'const best=localStorage.getItem("best");sessionStorage.tab="1";localStorage.setItem("best","3");'});
  assert.equal(saving.ok,true);assert.deepEqual(codes(saving.warnings),[]);
});

test('reading HTML follows the browser: comments and raw text hold no tags, and odd attributes are read as written',()=>{
  const html=`<!-- <script src="ghost.js"></script> --><!DOCTYPE html><html><head><title>a <img src="t.png"> b</title>
<textarea><link rel="stylesheet" href="t.css"></textarea><noscript><img src="n.png"></noscript><template><img src="in-template.png"></template>
<script>var s='<img src="s.png">';<!-- var a='<script>'; --></script>
<IMG SRC = 'one.png' data-x=1 src="ignored.png" alt = unquoted/>
<a href=two.html>two</a><p title="a > b" class>text</p><br/><!--> <img src="still.png"> <!---> <img src="visible.png">
</head></html>`;
  const tokens=tokenizeHTML(html),starts=tokens.filter(token=>token.type==='start');
  assert.deepEqual(starts.map(token=>token.name),['html','head','title','textarea','noscript','template','img','script','img','a','p','br','img','img']);
  const images=starts.filter(token=>token.name==='img').map(token=>token.attributes.find(attribute=>attribute.name==='src').value);
  assert.deepEqual(images,['in-template.png','one.png','still.png','visible.png']);
  const one=starts.filter(token=>token.name==='img')[1];
  assert.deepEqual(one.attributes.map(({name,value,hasValue})=>[name,value,hasValue]),[['src','one.png',true],['data-x','1',true],['alt','unquoted/',true]]);
  assert.equal(html.slice(one.start,one.end),`<IMG SRC = 'one.png' data-x=1 src="ignored.png" alt = unquoted/>`);
  const scriptToken=starts.find(token=>token.name==='script');
  assert.equal(html.slice(scriptToken.rawStart,scriptToken.rawEnd),`var s='<img src="s.png">';<!-- var a='<script>'; -->`);
  assert.deepEqual(starts.find(token=>token.name==='p').attributes.map(({name,value,hasValue})=>[name,value,hasValue]),[['title','a > b',true],['class','',false]]);
  // Only real elements are packed; text that merely looks like a tag is untouched.
  const result=pack({'index.html':page('<textarea><img src="in-text.png"></textarea><!-- <img src="in-comment.png"> --><img src="real.png">','<title>a <img src="in-title.png"></title>'),'real.png':png});
  assert.deepEqual(result.warnings,[]);assert(result.html.includes('<textarea><img src="in-text.png"></textarea><!-- <img src="in-comment.png"> --><img src="'+data('image/png',png)+'">'));
});

test('a packed document always starts the way the upload API requires',()=>{
  for(const start of ['<!-- saved from a site -->\n<html><body><img src="a.png"></body></html>','<meta charset="utf-8"><canvas id="c"></canvas><script src="a.js"></script>','\n\n<HTML><body>x</body></HTML>']){
    const result=pack({'index.html':start,'a.png':png,'a.js':'window.a=1;'});
    assert.equal(result.ok,true);assert.equal(htmlSource(text(result.html),'text/html','packed.html'),result.html);
    assert.equal(result.html.startsWith('<!doctype html>\n'),!/^\s*<html/i.test(start),start);
    // Nothing else is added: the original text follows the supplied doctype.
    assert(result.html.includes(start.slice(0,22)),start);
  }
  // A byte order mark is not part of the document.
  const marked=packFolder({'index.html':Uint8Array.from([0xef,0xbb,0xbf,...text(page('<p>x</p>'))])});
  assert.equal(marked.html,page('<p>x</p>'));
  const invalid=packFolder({'index.html':Uint8Array.from([0xff,0xfe,0x3c,0x00])});
  assert.deepEqual(invalid.errors,[{code:'NOT_UTF8',file:'index.html',detail:''}]);
});

test('every finding the packer can produce has a Chinese and an English sentence',()=>{
  const source=readFileSync(new URL('../public/folder-pack.js',import.meta.url),'utf8')+readFileSync(new URL('../public/folder-upload.js',import.meta.url),'utf8');
  const produced=new Set([...source.matchAll(/(?:error|warn|failure|failed)\('([A-Z][A-Z_0-9]+)'/g),...source.matchAll(/code: '([A-Z][A-Z_0-9]+)'/g)].map(match=>match[1]));
  assert(produced.size>=45,[...produced].join(','));
  const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
  for(const code of produced){assert(FOLDER_ISSUES[code],'missing sentence for '+code);}
  for(const [code,[zh,en]] of Object.entries(FOLDER_ISSUES)){
    assert.match(zh,chinese,code);assert.doesNotMatch(en,chinese,code);assert(!/TODO|undefined/.test(zh+en),code);
    // Both languages name the same details.
    assert.deepEqual((zh.match(/\{[a-z]+\}/g)||[]).sort(),(en.match(/\{[a-z]+\}/g)||[]).sort(),code);
  }
  assert.equal(describeIssue({code:'NOT_A_CODE'}),'NOT_A_CODE');
  // Asset types mirror the build toolkit's list, so both paths embed the same formats.
  const toolkit=readFileSync(new URL('../scripts/build-toolkit/bundle.mjs',import.meta.url),'utf8').match(/const types=(\{[^}]+\})/)[1];
  for(const [extension,type] of Object.entries(new Function('return '+toolkit)()))assert.equal(ASSET_TYPES[extension.slice(1)],type,extension);
});

test('repeated asset references cannot expand a small folder into unbounded HTML',()=>{
  const result=pack({'index.html':page('<img src="a.png">'.repeat(10000)),'a.png':new Uint8Array(1000000)},{maxBytes:16000000});
  assert.equal(result.ok,false);assert.equal(result.html,'');assert.equal(result.errors[0].code,'TOO_LARGE');
  assert(result.errors[0].size<35000000,'Stop after crossing the bounded expansion budget');
});
