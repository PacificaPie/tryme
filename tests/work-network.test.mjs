import test from 'node:test';
import assert from 'node:assert/strict';
import {LIBRARY_HOSTS,FONT_HOSTS,ASSET_HOSTS,OPEN_KINDS,openHosts,isOpenAddress,assetKind,WORK_FETCH_POLICY} from '../public/work-network.js';
import {LOCAL_PREVIEW_CSP,localPreviewHTML} from '../public/versioning-state.js';
import {packFolder} from '../public/folder-pack.js';
import {describeIssue} from '../public/folder-pack.messages.js';
import {GAME_CSP,htmlSource} from '../lib/funtrack/rules.mjs';
import {captureDocument} from '../lib/funtrack/auto-cover-capture.mjs';

const text=value=>new TextEncoder().encode(value);
const page=(body,head='')=>`<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<title>作品</title>\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>`;
const pack=files=>packFolder(Object.fromEntries(Object.entries(files).map(([path,value])=>[path,typeof value==='string'?text(value):value])));
const codes=list=>list.map(item=>item.code);
const directives=policy=>Object.fromEntries(policy.split(';').map(part=>part.trim().split(/\s+/)).map(([name,...values])=>[name,values]));
const hosts=values=>values.filter(value=>!/^(?:'[a-z-]+'|data:|blob:)$/.test(value));

test('the open hosts are a short fixed list of named https hosts',()=>{
  const all=[...LIBRARY_HOSTS,FONT_HOSTS.style,FONT_HOSTS.files,...ASSET_HOSTS];
  assert.equal(new Set(all).size,all.length);assert(all.length<=16,'keep the list short enough to read');
  for(const host of all)assert.match(host,/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/,host);
  for(const list of [LIBRARY_HOSTS,ASSET_HOSTS,FONT_HOSTS])assert(Object.isFrozen(list));
  assert.deepEqual([...OPEN_KINDS].sort(),['connect','font','image','media','script','style']);
  // Scripts come from library hosts only; the font stylesheet host is not a script host, and so on.
  assert.deepEqual(openHosts('script'),LIBRARY_HOSTS);
  assert.deepEqual(openHosts('style'),[...LIBRARY_HOSTS,FONT_HOSTS.style]);assert.deepEqual(openHosts('font'),[...LIBRARY_HOSTS,FONT_HOSTS.files]);
  for(const kind of ['image','media','connect'])assert.deepEqual(openHosts(kind),[...LIBRARY_HOSTS,...ASSET_HOSTS],kind);
  assert.deepEqual(openHosts('frame'),[]);
});

test('an address is open only as https, on the default port, on exactly a listed host, for that kind',()=>{
  for(const [value,kind] of [['https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js','script'],['//unpkg.com/react@18/umd/react.production.min.js','script'],['  https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js ','script'],
    ['https://fonts.googleapis.com/css2?family=Inter&display=swap','style'],['https://fonts.gstatic.com/s/inter/v13/a.woff2','font'],['https://images.unsplash.com/photo-1?w=800','image'],
    ['https://raw.githubusercontent.com/me/assets/main/level.json','connect'],['https://cdn.jsdelivr.net/gh/me/assets@1/theme.mp3','media'],['HTTPS://ESM.SH/react@18','script']])assert.equal(isOpenAddress(value,kind),true,value);
  for(const [value,kind] of [['http://cdn.jsdelivr.net/npm/three','script'],['https://cdn.jsdelivr.net:8443/npm/three','script'],['https://user:pw@cdn.jsdelivr.net/npm/three','script'],
    ['https://evil.cdn.jsdelivr.net/x.js','script'],['https://cdn.jsdelivr.net.evil.test/x.js','script'],['https://evil.test/cdn.jsdelivr.net/x.js','script'],['https://evil.test/?u=https://unpkg.com/x.js','script'],
    ['https://fonts.googleapis.com/x.js','script'],['https://images.unsplash.com/x.js','script'],['https://fonts.gstatic.com/a.woff2','image'],['https://fonts.googleapis.com/css2','font'],
    ['wss://unpkg.com/socket','connect'],['https://api.example.test/scores','connect'],['data:text/javascript,1','script'],['blob:https://unpkg.com/1','script'],['js/app.js','script'],['',' script'],[null,'script'],['https://unpkg.com/x.js','frame']])assert.equal(isOpenAddress(value,kind),false,String(value));
  assert.equal(assetKind('https://fonts.gstatic.com/s/a.WOFF2?v=1'),'font');assert.equal(assetKind('https://cdn.jsdelivr.net/gh/me/a@1/theme.mp3#t=1'),'media');assert.equal(assetKind('https://picsum.photos/seed/a/800/600'),'image');
});

test('a published work, its preview and nothing else share one fetch policy with no way to a server',()=>{
  const game=directives(GAME_CSP),fetching=directives(WORK_FETCH_POLICY);
  assert.equal(GAME_CSP,'sandbox allow-scripts allow-pointer-lock; '+WORK_FETCH_POLICY+"; frame-ancestors 'self'");assert.equal(LOCAL_PREVIEW_CSP,WORK_FETCH_POLICY);
  assert(localPreviewHTML('<p>x</p>').startsWith('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+WORK_FETCH_POLICY+'">'));
  assert.deepEqual(game.sandbox,['allow-scripts','allow-pointer-lock']);
  for(const name of ['default-src','child-src','form-action','base-uri'])assert.deepEqual(fetching[name],["'none'"],name);
  for(const name of ['worker-src','frame-src','object-src','manifest-src'])assert(!(name in fetching),name);
  // Every outside source is one named https host from the lists: no scheme-wide source, wildcard, 'self' or socket.
  for(const [name,kind] of [['script-src','script'],['style-src','style'],['img-src','image'],['font-src','font'],['media-src','media'],['connect-src','connect']]){
    assert.deepEqual(hosts(fetching[name]),openHosts(kind).map(host=>'https://'+host),name);
    for(const value of fetching[name])assert.doesNotMatch(value,/\*|^'self'$|^wss?:|^https?:$/,name+' '+value);
  }
  assert.deepEqual(fetching['connect-src'],openHosts('connect').map(host=>'https://'+host));
  assert.deepEqual(fetching['script-src'].filter(value=>value.startsWith("'")),["'unsafe-inline'","'unsafe-eval'","'wasm-unsafe-eval'"]);
  for(const name of ['img-src','font-src','media-src'])assert.deepEqual(fetching[name].slice(0,2),['data:','blob:'],name);
  // The cloud browser that takes cover screenshots is not part of this change: it stays offline.
  const capture=captureDocument('<p>x</p>');assert.match(capture,/connect-src 'none'/);assert.match(capture,/script-src 'unsafe-inline';/);assert.doesNotMatch(capture,/https:\/\//);
});

test('a folder that takes its libraries, fonts and pictures from open hosts packs as written',()=>{
  const files={
    'index.html':page(`<div id="root" class="p-4"></div><img src="https://images.unsplash.com/photo-1?w=800" alt=""><img src="img/local.png" alt="">
<script src="https://cdn.tailwindcss.com"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js" integrity="sha512-x" crossorigin="anonymous"></script>
<script src="//unpkg.com/@babel/standalone/babel.min.js"></script>
<script type="text/babel">const App=()=><p>hi</p>;</script>
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script>
<script type="module">import * as THREE from "three";import {OrbitControls} from "three/addons/controls/OrbitControls.js";import confetti from "https://esm.sh/canvas-confetti@1.9.3";const more=()=>import("https://esm.sh/lodash-es@4.17.21");fetch("https://cdn.jsdelivr.net/gh/me/assets@1/level.json");new Function("return 1")();WebAssembly.instantiate(new Uint8Array());</script>
<script src="js/app.js"></script>`,`<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css">
<link rel="stylesheet" href="css/main.css">`),
    'css/main.css':'@import "reset.css";@import "type.css";body{background:url(https://picsum.photos/seed/a/800/600)}',
    'css/reset.css':'*{margin:0}','css/type.css':'@import url("https://fonts.googleapis.com/css2?family=Lora");h1{font-family:Lora}',
    'js/app.js':'eval("1");fetch("https://raw.githubusercontent.com/me/assets/main/words.json");','img/local.png':Uint8Array.from([137,80,78,71,13,10,26,10]),
  };
  const result=pack(files),html=result.html;
  assert.deepEqual(result.errors,[]);assert.deepEqual(result.warnings,[]);assert.equal(result.ok,true);
  assert.equal(htmlSource(text(html),'text/html','packed.html'),html);
  // Open addresses stay exactly as written, with their attributes.
  for(const kept of ['<img src="https://images.unsplash.com/photo-1?w=800" alt="">','<script src="https://cdn.tailwindcss.com"></script>','<script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js" integrity="sha512-x" crossorigin="anonymous"></script>',
    '<script src="//unpkg.com/@babel/standalone/babel.min.js"></script>','<script type="text/babel">const App=()=><p>hi</p>;</script>','"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"',
    'import * as THREE from "three";','import confetti from "https://esm.sh/canvas-confetti@1.9.3";','<link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet">',
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css">','background:url(https://picsum.photos/seed/a/800/600)'])assert(html.includes(kept),kept);
  // The folder's own files are still written into the document, and hints are still dropped.
  assert(html.includes('<img src="data:image/png;base64,'));assert(html.includes('<script>eval("1");fetch("https://raw.githubusercontent.com/me/assets/main/words.json");</script>'));assert.doesNotMatch(html,/preconnect|css\/main\.css|js\/app\.js/);
  // An @import of an open address found inside an imported sheet is lifted ahead of every rule, where it still works.
  assert(html.includes('<style>@import url("https://fonts.googleapis.com/css2?family=Lora");\n*{margin:0}\nh1{font-family:Lora}\nbody{'),html.slice(html.indexOf('<style>'),html.indexOf('<style>')+200));
});

test('anything else from outside is still reported, and so is an import the page cannot resolve',()=>{
  const body=(markup,extra={})=>({'index.html':page(markup),...extra});
  const cases=[
    ['a script on another host',body('<script src="https://cdn.example.test/three.min.js"></script>'),'errors','EXTERNAL_SCRIPT',/站内只能从公共库地址加载脚本/],
    ['a listed host over http',body('<script src="http://cdn.jsdelivr.net/npm/three"></script>'),'errors','EXTERNAL_SCRIPT',/http:\/\/cdn\.jsdelivr\.net\/npm\/three/],
    ['a script from the font host',body('<script src="https://fonts.googleapis.com/x.js"></script>'),'errors','EXTERNAL_SCRIPT',/fonts\.googleapis\.com\/x\.js/],
    ['a stylesheet on another host',{'index.html':page('<p>x</p>','<link rel="stylesheet" href="https://cdn.example.test/a.css">')},'errors','EXTERNAL_STYLE',/站内只能从公共库地址和 Google Fonts 加载样式/],
    ['a picture on another host',body('<img src="https://images.example.test/hero.jpg">'),'warnings','EXTERNAL_ASSET',/站内加载不了这个地址/],
    ['a font file from a picture host',{'index.html':page('<p>x</p>','<style>@font-face{font-family:A;src:url(https://raw.githubusercontent.com/me/a/main/a.woff2)}</style>')},'warnings','EXTERNAL_ASSET',/a\.woff2/],
    ['an import map with a local address',body('<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.160.0/build/three.module.js","game":"./game.js"}}</script>',{'game.js':'x'}),'errors','IMPORT_MAP',/importmap 只能指向公共库地址/],
    ['an import map on another host',body('<script type="importmap">{"imports":{"three":"https://cdn.example.test/three.js"}}</script>'),'errors','IMPORT_MAP',/里面有站内加载不了的地址/],
    ['an import map with a scope on another host',body('<script type="importmap">{"imports":{"three":"https://unpkg.com/three"},"scopes":{"/":{"x":"https://cdn.example.test/x.js"}}}</script>'),'errors','IMPORT_MAP',/importmap/],
    ['an import map that is not JSON',body('<script type="importmap">{imports}</script>'),'errors','IMPORT_MAP',/importmap/],
    ['an import map loaded from a file',body('<script type="importmap" src="map.json"></script>',{'map.json':'{}'}),'errors','IMPORT_MAP',/importmap/],
    ['a bare import with no import map',body('<script type="module">import * as THREE from "three";</script>'),'errors','MODULE_IMPORT',/用 import 加载了 three。站内只能加载公共库地址上的模块/],
    ['a bare import the import map does not name',body('<script type="importmap">{"imports":{"three":"https://unpkg.com/three"}}</script><script type="module">import "three";import "lodash";</script>'),'errors','MODULE_IMPORT',/加载了 lodash/],
    ['a module on another host',body('<script type="module">import "https://cdn.example.test/a.js";</script>'),'errors','MODULE_IMPORT',/cdn\.example\.test\/a\.js/],
    ['a request to a server',{'index.html':page('<script src="app.js"></script>'),'app.js':'fetch("https://api.example.test/v1/scores");new WebSocket("wss://unpkg.com/room");'},'warnings','NETWORK_URL',/作品在站内连不了这个地址/],
    ['a text/babel script with no Babel on the page',body('<script type="text/babel">const App=()=><div/>;</script>'),'errors','SCRIPT_TRANSPILE',/text\/babel/],
    ['a text/babel script with Babel from another host',body('<script src="https://cdn.example.test/babel.min.js"></script><script type="text/babel">const App=()=><div/>;</script>'),'errors','SCRIPT_TRANSPILE',/text\/babel/],
    ['a text/babel file, which Babel would have to fetch',body('<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script><script type="text/babel" src="app.jsx"></script>',{'app.jsx':'x'}),'errors','SCRIPT_TRANSPILE',/text\/babel/],
  ];
  for(const [name,files,level,code,message] of cases){
    const result=pack(files),found=result[level].find(item=>item.code===code);
    assert(found,name+': expected '+code+' in '+JSON.stringify({errors:result.errors,warnings:result.warnings}));
    assert.equal(result.ok,level!=='errors',name);assert.match(describeIssue(found),message,name);
  }
  // Both requests in the server case are reported: the socket is on a listed host and still cannot connect.
  assert.deepEqual(codes(pack(cases.find(item=>item[0]==='a request to a server')[1]).warnings),['NETWORK_URL','NETWORK_URL']);
});
