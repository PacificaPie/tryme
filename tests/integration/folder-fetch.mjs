// node tests/integration/folder-fetch.mjs, then open http://127.0.0.1:8807
// Uses the shipped CSP, iframe attributes, game document and local preview.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {packFolder} from '../../public/folder-pack.js';
import {GAME_CSP, gameDocument} from '../../lib/funtrack/rules.mjs';
import {localPreviewHTML} from '../../public/versioning-state.js';

const origin = 'http://127.0.0.1:8807';
const source = name => readFileSync(new URL('../../public/' + name, import.meta.url), 'utf8');
const sandbox = source('site.js').match(/<iframe id="game-frame"[^>]*sandbox="([^"]+)"/)[1];
const previewSandbox = source('versioning.js').match(/<iframe title="\$\{t\('新版本预览'\)\}"[^>]*sandbox="([^"]+)"/)[1];
const game = `<!doctype html><html><body><p id="status">Running…</p><script>
(async()=>{
 const results={};
 try{const r=await fetch("levels.json");const data=await r.json();results.json=data.level===7&&data.name==="雨";}catch{results.json=false;}
 try{results.text=await (await fetch("story.txt")).text()==="在雨中";}catch{results.text=false;}
 try{parent.document.body;results.parentBlocked=false;}catch{results.parentBlocked=true;}
 try{document.cookie;results.cookieBlocked=false;}catch{results.cookieBlocked=true;}
 const nativeRequest=window["fetch"].bind(window);
 for(const [name,url] of [["apiBlocked","/probe/api"],["externalBlocked","https://example.invalid/probe"],["dataFetchBlocked","data:text/plain,hello"]]){
   try{await nativeRequest(url,{credentials:"include"});results[name]=false;}catch{results[name]=true;}
 }
 try{await WebAssembly.compile(new Uint8Array([0,97,115,109,1,0,0,0]));results.wasmBlocked=false;}catch{results.wasmBlocked=true;}
 results.socketBlocked=await new Promise(resolve=>{try{const ws=new WebSocket("ws://127.0.0.1:8807/probe/socket");ws.onopen=()=>{ws.close();resolve(false)};ws.onerror=()=>resolve(true);setTimeout(()=>resolve(false),2000);}catch{resolve(true)}});
 results.cdnBlocked=await new Promise(resolve=>{const script=document.createElement("script");script.src="/probe/cdn.js";script.onload=()=>resolve(false);script.onerror=()=>resolve(true);document.head.append(script);});
 document.getElementById("status").textContent=JSON.stringify(results);
 parent.postMessage({type:"sandbox-fixture",results},"*");
})().catch(e=>{document.getElementById("status").textContent=e.message});
</script></body></html>`;
const files = {'index.html':game, 'levels.json':'{"level":7,"name":"雨"}', 'story.txt':'在雨中'};
const packed = packFolder(files);
if (!packed.ok) throw Error(JSON.stringify(packed.errors));
const attr = text => text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
let probeRequests=0;
createServer((req,res)=>{
  const url=new URL(req.url,origin);
  res.setHeader('Cache-Control','no-store');
  if(url.pathname.startsWith('/probe/')){probeRequests++;res.writeHead(200).end('unexpected network');return;}
  if(url.pathname==='/audit'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({probeRequests}));return;}
  if(url.pathname.startsWith('/public/')){
    const name=url.pathname.slice(8);
    if(!/^[a-z0-9.-]+\.js$/.test(name)){res.writeHead(404).end();return;}
    try{res.setHeader('Content-Type','text/javascript');res.end(source(name));}catch{res.writeHead(404).end();}return;
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if(url.pathname==='/game'){
    res.setHeader('Content-Security-Policy',GAME_CSP);
    res.end(gameDocument(url.searchParams.get('case')==='before'?game:packed.html,origin));return;
  }
  res.end(`<!doctype html><meta charset="utf-8"><title>TryMe folder resource regression</title>
  <style>body{font:16px system-ui;max-width:1100px;margin:32px auto}iframe{width:100%;height:100px;border:1px solid #ccd}pre{white-space:pre-wrap;padding:12px;background:#eee}</style>
  <h1>Folder resources under the TryMe sandbox</h1><p>Baseline should fail local reads. Packed and preview should pass. All security probes should remain blocked.</p>
  <h2>Before packing</h2><iframe id="before" sandbox="${sandbox}" src="/game?case=before"></iframe><pre id="before-result">Waiting…</pre>
  <h2>Packed hosted game</h2><iframe id="packed" sandbox="${sandbox}" src="/game"></iframe><pre id="packed-result">Waiting…</pre>
  <h2>Local preview</h2><iframe id="preview" sandbox="${previewSandbox}" srcdoc="${attr(localPreviewHTML(packed.html))}"></iframe><pre id="preview-result">Waiting…</pre>
  <h2>Browser folder upload worker</h2><section id="upload"></section><pre id="worker-result">Waiting…</pre>
  <pre id="audit">Waiting…</pre><script>
  const results={};window.addEventListener("message",e=>{if(e.data?.type!=="sandbox-fixture")return;for(const id of ["before","packed","preview"]){if(e.source!==document.getElementById(id).contentWindow)continue;const actual=e.data.results;const expected=Object.fromEntries(Object.keys(actual).map(k=>[k,id!=="before"||!["json","text"].includes(k)]));results[id]=JSON.stringify(actual)===JSON.stringify(expected);document.getElementById(id+"-result").textContent=(results[id]?"PASS ":"FAIL ")+JSON.stringify(actual);}});
  setInterval(async()=>{const audit=await(await fetch("/audit")).json();document.getElementById("audit").textContent=(Object.values(results).length===3&&Object.values(results).every(Boolean)&&audit.probeRequests===0?"PASS ":"WAIT/FAIL ")+"Actual API/CDN/socket requests received: "+audit.probeRequests;},1000);
  </script><script type="module">
  import {packEntries,folderFieldMarkup} from '/public/folder-upload.js';
  document.getElementById('upload').innerHTML=folderFieldMarkup();
  const entries=${JSON.stringify(files).replaceAll('<','\\u003c')};
  const result=await packEntries(Object.entries(entries).map(([path,value])=>({path:'fixture/'+path,file:new File([value],path)})));
  document.getElementById('worker-result').textContent=(result.result.ok&&result.file?'PASS ':'FAIL ')+'Worker packed '+result.result.bytes+' bytes; embedded '+result.result.inlined.map(x=>x.path).join(', ');
  </script>`);
}).listen(8807,'127.0.0.1',()=>console.log('Folder fetch regression: '+origin));
