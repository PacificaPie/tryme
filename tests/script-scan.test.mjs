import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tokenizer} from 'acorn';
import {scanScript,escapeInlineScript} from '../public/script-scan.js';
import {tokenizeHTML} from '../public/folder-pack.js';

// Acorn is the tokenizer behind the platform's own import checker. The browser
// scanner has to agree with it on what is text and what is code.
function reference(code,module){
  const strings=[],regex=[];let previous=[];
  const tokens=tokenizer(code,{ecmaVersion:'latest',sourceType:module?'module':'script',allowHashBang:true});
  for(let token=tokens.getToken();token.type.label!=='eof';token=tokens.getToken()){
    const label=token.type.label;
    if(label==='string')strings.push([token.start,token.end,token.value]);
    else if(label==='regexp')regex.push([token.start,token.end]);
    // A template without substitutions is one literal, as a string is.
    if(label==='`'&&previous.length===2&&previous[0].type.label==='`'&&previous[1].type.label==='template')strings.push([previous[0].start,token.end,previous[1].value]);
    previous=[...previous.slice(-1),token];
  }
  return {strings:strings.sort((a,b)=>a[0]-b[0]),regex};
}
function scanned(code,module){
  const regex=[],result=scanScript(code,{module,wantString:()=>true,onToken:(type,start,end)=>{if(type==='regex')regex.push([start,end]);}});
  return {ok:result.ok,strings:result.strings.map(item=>[item.start,item.end,item.value]),regex};
}
const uses=(code,options)=>scanScript(code,options).uses.map(({kind,api,literal})=>[kind,api,literal]);

test('strings and regular expressions match Acorn on real minified and hand-written bundles',()=>{
  const files=[['../public/gallery/vendor/three.min.js',false],['../public/vendor/qrcode-generator.mjs',true],['../node_modules/acorn/dist/acorn.js',false],['../public/site.js',true],['../public/analytics.js',true],['../public/card-templates.js',true]];
  let strings=0,regex=0,bytes=0;
  for(const [file,module] of files){
    const code=readFileSync(new URL(file,import.meta.url),'utf8'),expected=reference(code,module),actual=scanned(code,module);
    assert.equal(actual.ok,true,file);assert.deepEqual(actual.regex,expected.regex,file);assert.deepEqual(actual.strings,expected.strings,file);
    strings+=expected.strings.length;regex+=expected.regex.length;bytes+=code.length;
  }
  // Guards the comparison itself: these files hold thousands of literals.
  assert(strings>4000&&regex>50&&bytes>900000,JSON.stringify({strings,regex,bytes}));
});

test('division, regular expressions and templates are told apart where the previous token decides',()=>{
  for(const [code,module=false] of [
    ['a=b/2/c;x="a.png"'],['if(a)/"/.test(b);x="a.png"'],['x=a++/2;y="/";z="a.png"'],['x=(a)/2;y=/[/"]/.test(s);z="a.png"'],
    ['function f(){}\n/"/.test(s);x="a.png"'],['x={a:1}/2;y="a.png"'],['x=`a${/"/.test(b)?`n${"q"}`:"m"}z`;y="a.png"'],
    ['x=a?/"/:b;y="a.png"'],['const {a}=b;label:{/"/.test(a)}x="a.png"'],['x=y=>{return/"/}\nz="a.png"'],
    ['a<!--b\nx="a.png"'],['x=1\n--> trailing\ny="a.png"'],['a<!--b;x="a.png"',true],['#!/usr/bin/env node\nx="a.png"'],
    ['x=typeof/"/;y=a.typeof/2;z="a.png"'],['x=0x1f/2;y=1e3/2;z=.5/2;w="a.png"'],['class A{static #p=/"/;m(){return this.#p/2}}x="a.png"'],
  ]){
    const expected=reference(code,module),actual=scanned(code,module);
    assert.equal(actual.ok,true,code);assert.deepEqual(actual.regex,expected.regex,code);assert.deepEqual(actual.strings,expected.strings,code);
    assert.equal(actual.strings.at(-1)[2],'a.png',code);
  }
});

test('escapes that can spell a path or URL are decoded',()=>{
  const backslash=String.fromCharCode(92),code=['"'+backslash+'x2e/level.json"','"'+backslash+'u0068ttps://example.invalid/x"','"a'+backslash+'/b.png"','"a'+backslash+'\nb"','"'+backslash+'u{1F600}"'].join(';');
  assert.deepEqual(scanned(code,false).strings.map(item=>item[2]),reference(code,false).strings.map(item=>item[2]));
  assert.equal(scanned(code,false).strings[0][2],'./level.json');
});

test('network, loader and sandbox-denied APIs are found in code with their literal locations',()=>{
  const expected=[
    ['fetch("data/levels.json")',[['network','fetch','data/levels.json']]],
    ['fetch(`https://example.invalid/api`,{})',[['network','fetch','https://example.invalid/api']]],
    ['window.fetch?.("./a.json")',[['network','fetch','./a.json']]],
    ['globalThis.fetch("./a.json")',[['network','fetch','./a.json']]],
    ['fetch(url)',[['network','fetch',null]]],
    ['fetch("a"+b)',[['network','fetch',null]]],
    ['fetch(new Request("./level.json"))',[['network','fetch',null]]],
    ['new XMLHttpRequest',[['network','XMLHttpRequest',null]]],
    ['const x=new XMLHttpRequest();x.open("GET",u)',[['network','XMLHttpRequest',null]]],
    ['new WebSocket("wss://example.invalid/live")',[['network','WebSocket','wss://example.invalid/live']]],
    ['new window.EventSource(u)',[['network','EventSource',null]]],
    ['new Worker("worker.js")',[['worker','Worker','worker.js']]],
    ['new Worker(new URL("./worker.js",import.meta.url))',[['worker','Worker',null]]],
    ['new SharedWorker(u)',[['worker','SharedWorker',null]]],
    ['importScripts("a.js")',[['worker','importScripts',null]]],
    ['if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js")',[['serviceWorker','serviceWorker',null],['serviceWorker','serviceWorker','sw.js']]],
    ['navigator.serviceWorker.ready.then(f)',[['serviceWorker','serviceWorker',null]]],
    ['import "./side.js";',[['import','static','./side.js']]],
    ['import a,{b} from "./util.js";export * from "./more.js";',[['import','static','./util.js'],['import','static','./more.js']]],
    ['import("./lazy.js")',[['import','dynamic','./lazy.js']]],
    ['const load=name=>import(name)',[['import','dynamic',null]]],
    ['const url=import.meta.url',[]],
    ['localStorage.setItem("a",1);window.sessionStorage.clear();self.indexedDB.open("x");document.cookie="a=1"',[['storage','localStorage',null],['storage','sessionStorage',null],['storage','indexedDB',null],['storage','document.cookie',null]]],
    ['eval("1");new Function("return 1")();alert("x");confirm("y");prompt("z")',[['eval','eval',null],['eval','new Function',null],['dialog','alert',null],['dialog','confirm',null],['dialog','prompt',null]]],
    ['WebAssembly.instantiate(bytes)',[['wasm','WebAssembly',null]]],
  ];
  for(const [code,result] of expected)assert.deepEqual(uses(code,{module:true}),result,code);
});

test('text, comments, methods and declarations are not mistaken for an API call',()=>{
  for(const code of [
    'const warning="fetch(" + "url) is unavailable";','const help=`import "./game.js"; fetch("./level.json"); new Worker("w.js")`;',
    '// fetch("https://example.invalid/x")\n/* import "./absent.js"; localStorage.x */','const pattern=/fetch\\("missing.json"\\)|localStorage|eval\\(/;',
    'client.fetch("not-a-resource");this.alert("x");store.localStorage;api.eval("x");ui.prompt("y");','const options={localStorage:1,fetch:2};',
    'function fetch(resource){return resource}','const supported=typeof XMLHttpRequest!=="undefined";','game.cookie="x";obj.serviceWorker',
    // Vite's modulepreload polyfill only fetches tags that a packed page no longer has.
    'function r(e){if(e.ep)return;e.ep=!0;const o=n(e);fetch(e.href,o)}',
  ])assert.deepEqual(uses(code,{module:true}),[],code);
});

test('text that cannot be read to its end as JavaScript is reported, not guessed',()=>{
  for(const code of ['const a="unterminated','const a=`open ${b','/* never closed','const a=\'line\nbreak\''])assert.equal(scanScript(code).ok,false,code);
  assert.equal(scanScript('const a=1;').ok,true);
});

// The tokenizer below is the packer's own model of how a browser reads a
// script element, including the states entered by <!-- and <script.
function scriptBodies(code){
  const html='<!doctype html><html><body><script>'+code+'</script><p id="after">after</p></body></html>';
  const tokens=tokenizeHTML(html),script=tokens.find(token=>token.name==='script');
  return {body:html.slice(script.rawStart,script.rawEnd),after:tokens.some(token=>token.type==='start'&&token.name==='p')};
}
test('inlined scripts cannot end or swallow the document that contains them',()=>{
  const b=String.fromCharCode(92);
  const cases=[
    ['const close="</script>";',false],['const s="<!--";const t="<script>";const u="</script>";',false],
    ['const re=/<!--|<script|<'+b+'/script/;',false],['const html=`<!-- ${a} --><script src="x"></script>`;',false],
    ['// closes </script> here\nrun();',false],['/* <!-- */ const open="<script>"; /* </SCRIPT > */',false],
    ['<!-- legacy opening comment\nrun();\n//-->',false],['if(a<!--b)run();',true],
  ];
  for(const [code,module] of cases){
    const safe=escapeInlineScript(code,scanScript(code,{module}));
    assert.doesNotMatch(safe,/<\/script/i,code);assert.doesNotMatch(safe,/<!--/,code);
    const read=scriptBodies(safe);assert.equal(read.body,safe,code);assert.equal(read.after,true,code);
    // Escaping is invisible to the script: both versions hold the same literals.
    const before=scanScript(code,{module,wantString:()=>true}),after=scanScript(safe,{module,wantString:()=>true});
    assert.equal(after.ok,true,code);assert.deepEqual(after.strings.map(item=>item.value),before.strings.map(item=>item.value),code);
  }
  // Without escaping, the same text breaks the document in the two known ways.
  assert.equal(scriptBodies('const close="</script>";').body,'const close="');
  assert.equal(scriptBodies('const s="<!--";const t="<script>";').after,false);
  // Unreadable text still gets the conservative textual escape.
  const broken='const a="</script><!--';assert.equal(scanScript(broken).ok,false);
  assert.equal(escapeInlineScript(broken,scanScript(broken)),'const a="'+b+'x3C/script>'+b+'x3C!--');
  assert.equal(escapeInlineScript('plain();',scanScript('plain();')),'plain();');
});
