import {runtimeConfig,approveRuntime,runtimeManifest,workOrigin,runtimeCSP} from './game-runtime-policy.mjs';
import {runtimePath} from '../../public/runtime-package.js';
import {gameScript} from './rules.mjs';

const literal=value=>JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const un64=text=>Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const encoder=new TextEncoder();
// frame.name survives same-origin page/hash navigation; it contains only the
// bridge nonce already visible to this work, never an account credential.
const bridgeExpression="(new URLSearchParams(location.hash.slice(1)).get('bridge')||(window.name.startsWith('tryme-game-')?window.name.slice(11):''))";
const keyAllowed=key=>typeof key==='string'&&/^(?:games|publish-drafts|uploads)\/[a-zA-Z0-9/_-]+\.html$/.test(key)&&!key.includes('..');
const secureHeaders={
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Origin-Agent-Cluster':'?1','Permissions-Policy':'document-domain=(), camera=(), microphone=(), geolocation=()',
};
// A new runtime-only signing key. It is never the Clerk, provider, build, or
// session-event key. The main app uses an internal RPC binding, not this key.
async function signingKey(env){
  if(typeof env.GAME_TICKET_SECRET!=='string'||env.GAME_TICKET_SECRET.length<32)throw Error('Runtime signing key unavailable');
  return crypto.subtle.importKey('raw',encoder.encode(env.GAME_TICKET_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
function shellDocument(c,claim,ticket,origin){
  const child=origin+'/p/'+ticket+'/'+claim.entry.split('/').map(encodeURIComponent).join('/');
  // Only this trusted shell sits directly inside the platform. Its frame-src
  // prevents untrusted code from navigating its own frame to the platform.
  return `<!doctype html><meta charset="utf-8"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;overflow:hidden}</style><p id="status">正在打开作品…</p><script>
  const app=${literal(c.parent)},childOrigin=${literal(origin)},params=new URLSearchParams(location.hash.slice(1)),bridge=params.get('bridge'),measure=params.get('reach')==='1';let frame;
  addEventListener('message',e=>{
    const m=e.data;if(!m||m.channel!=='funtrack-game'||m.version!==1||m.bridge!==bridge)return;
    if(e.source===parent&&e.origin===app&&m.type==='runtime-init-data'){
      if(frame){frame.contentWindow.postMessage(m,childOrigin);return;}frame=document.createElement('iframe');frame.sandbox='allow-scripts allow-same-origin allow-pointer-lock';frame.referrerPolicy='no-referrer';frame.title='作品';frame.name='tryme-game-'+bridge;frame.src=${literal(child)}+'#bridge='+encodeURIComponent(bridge)+(measure?'&reach=1':'');document.body.replaceChildren(frame);return;
    }
    if(!frame||e.source!==frame.contentWindow||e.origin!==childOrigin)return;
    if(m.type==='runtime-init'){parent.postMessage(m,app);return;}
    if(['ready','input','complete','save'].includes(m.type)||(measure&&m.type==='engaged'))parent.postMessage(m,app);
  });
  if(bridge&&bridge.length<=160&&parent!==window)parent.postMessage({channel:'funtrack-game',version:1,bridge,type:'runtime-init'},app);
  setTimeout(()=>{if(!frame)document.getElementById('status').textContent='未能初始化作品，请返回作品页重试。';},15000);
  </script>`;
}
function bootstrapDocument(c){
  const sdk=gameScript(c.shell,'window.__trymeInitialSave',bridgeExpression);
  return `<!doctype html><meta charset="utf-8"><p>正在读取作品…</p><script>
  (function(){const origin=${literal(c.shell)},bridge=${bridgeExpression};let started=false;
  addEventListener('message',async e=>{const m=e.data;if(started||e.source!==parent||e.origin!==origin||m?.channel!=='funtrack-game'||m.version!==1||m.bridge!==bridge||m.type!=='runtime-init-data')return;started=true;
    try{const url=new URL(location.href);url.hash='';url.searchParams.set('__tryme_raw','1');const r=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('HTTP '+r.status);const html=await r.text();
    window.__trymeInitialSave=m.save||null;document.open();document.write('<!doctype html><meta charset="utf-8"><script>'+${literal(sdk)}+'<'+ '/script>\\n'+html);document.close();delete window.__trymeInitialSave;
    }catch(e){document.body.textContent='作品加载失败，请返回重试。';}
  });parent.postMessage({channel:'funtrack-game',version:1,bridge,type:'runtime-init'},origin);})();
  </script>`;
}
function decodeBase64Stream(body,expected){
  let rest='',size=0;
  return body.pipeThrough(new TransformStream({
    transform(chunk,controller){const text=rest+new TextDecoder().decode(chunk),end=text.length-text.length%4;rest=text.slice(end);if(end){const bytes=Uint8Array.from(atob(text.slice(0,end)),c=>c.charCodeAt(0));size+=bytes.length;if(size>expected)throw Error('Corrupt asset');controller.enqueue(bytes);}},
    flush(){if(rest||size!==expected)throw Error('Corrupt asset');}
  }));
}
export function createGameRuntime({env,bucket,now=()=>Date.now()}){
  const config=()=>runtimeConfig(env());
  async function launch({key,workId,versionId,parentOrigin,actorId}){
    const c=config();if(!c||parentOrigin!==c.parent||!keyAllowed(key)||typeof actorId!=='string'||!actorId||actorId.length>200)throw Error('Invalid runtime launch');
    // Account changes also change the browser origin, including IndexedDB and
    // host-only cookies. Domain cookies are not used for platform identity. The raw account id and platform session token never leave RPC.
    const signedScope=new Uint8Array(await crypto.subtle.sign('HMAC',await signingKey(env()),encoder.encode(JSON.stringify(['scope',workId,actorId]))));
    const scope=Array.from(signedScope.subarray(0,10),n=>n.toString(16).padStart(2,'0')).join('');
    const origin=workOrigin(workId,scope,c),manifest=approveRuntime(await runtimeManifest(bucket(),key),c);
    const claim={v:1,key,workId,scope,versionId,entry:manifest.entry,exp:Math.floor(now()/1000)+3600};
    const payload=b64(encoder.encode(JSON.stringify(claim))),signature=b64(new Uint8Array(await crypto.subtle.sign('HMAC',await signingKey(env()),encoder.encode(payload))));
    return {mode:'isolated',origin:c.shell,gameUrl:c.shell+'/launch/'+payload+'.'+signature,expiresAt:new Date(claim.exp*1000).toISOString(),network:manifest.network};
  }
  async function verify(ticket){
    if(typeof ticket!=='string'||ticket.length>2048||!/^[\w-]+\.[\w-]+$/.test(ticket))throw Error('Invalid ticket');
    const [payload,signature]=ticket.split('.');
    if(!await crypto.subtle.verify('HMAC',await signingKey(env()),un64(signature),encoder.encode(payload)))throw Error('Invalid ticket');
    const claim=JSON.parse(new TextDecoder().decode(un64(payload)));
    if(claim.v!==1||!Number.isSafeInteger(claim.exp)||claim.exp<=Math.floor(now()/1000)||claim.exp>Math.floor(now()/1000)+3600||!keyAllowed(claim.key))throw Error('Expired ticket');
    runtimePath(claim.entry);return claim;
  }
  async function fetch(request){
    const denied=()=>new Response('作品地址已失效，请从 TryMe 重新打开。',{status:404,headers:{...secureHeaders,'Content-Security-Policy':"default-src 'none'; sandbox"}});
    try{
      const c=config(),url=new URL(request.url);if(!c||!['GET','HEAD'].includes(request.method)||url.protocol!=='https:')return denied();
      const limiter=env().GAME_ASSET_RATE_LIMIT,ip=request.headers.get('cf-connecting-ip');
      if(!ip||typeof limiter?.limit!=='function')return denied();
      if(!(await limiter.limit({key:ip})).success)return new Response('Too many asset requests',{status:429,headers:{...secureHeaders,'Retry-After':'60','Content-Security-Policy':"default-src 'none'; sandbox"}});
      const match=/^\/(launch|p)\/([\w.-]+)(?:\/(.*))?$/.exec(url.pathname);if(!match)return denied();
      const [,route,ticket,path]=match,claim=await verify(ticket),origin=workOrigin(claim.workId,claim.scope,c);
      if(route==='launch'?(url.origin!==c.shell||path!==undefined):url.origin!==origin)return denied();
      // Recheck policy on every request: removing a destination or disabling the
      // runtime stops old tickets too. No unsigned policy is trusted from HTML.
      const manifest=approveRuntime(await runtimeManifest(bucket(),claim.key),c);
      if(manifest.entry!==claim.entry)return denied();
      if(route==='launch'){
        const html=shellDocument(c,claim,ticket,origin),policy=`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src ${origin}; frame-ancestors ${c.parent}; base-uri 'none'; form-action 'none'`;
        return new Response(request.method==='HEAD'?null:html,{headers:{...secureHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':policy}});
      }
      const name=runtimePath(decodeURIComponent(path||'')),file=manifest.files.find(f=>f.path===name);if(!file)return denied();
      const headers={...secureHeaders,'Content-Type':file.type,'Content-Security-Policy':runtimeCSP(manifest,c)};
      if(file.type==='text/html'&&['document','iframe'].includes(request.headers.get('sec-fetch-dest'))&&!url.searchParams.has('__tryme_raw'))return new Response(request.method==='HEAD'?null:bootstrapDocument(c),{headers});
      if(request.method==='HEAD')return new Response(null,{headers:{...headers,'Content-Length':String(file.bytes)}});
      if(!file.bytes)return new Response('',{headers});
      const object=await bucket().get(claim.key,{range:{offset:manifest.dataStart+file.offset,length:file.length}});if(!object)return denied();
      let body=decodeBase64Stream(object.body,file.bytes);
      // workerd ignores a manually set Content-Length for an arbitrary stream.
      // Its fixed-length stream both enforces the index and preserves the length.
      if(typeof FixedLengthStream==='function')body=body.pipeThrough(new FixedLengthStream(file.bytes));
      return new Response(body,{headers:{...headers,'Content-Length':String(file.bytes)}});
    }catch{return denied();}
  }
  return {launch,fetch};
}
