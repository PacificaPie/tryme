// LOCAL LAB ONLY. Never imported by the app or deployed. All .test hosts use loopback.
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WebSocketServer} from 'ws';
import {GAME_CSP,gameDocument} from '../../../lib/funtrack/rules.mjs';
import {runFixture} from './fixture.mjs';

export const resolverRules='MAP *.tryme.test 127.0.0.1, MAP *.tryme-games.test 127.0.0.1, MAP *.example.test 127.0.0.1';
export async function startLab({live=false,port=0}={}) {
  const temp=await mkdtemp(join(tmpdir(),'tryme-network-lab-'));
  // Self-signed certificate is scoped to a fresh browser context, never installed in the OS.
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key.pem'),'-out',join(temp,'cert.pem'),'-days','1','-subj','/CN=tryme-network-lab'],{stdio:'ignore'});
  const audit=[],peers=new Set();let origins;
  const server=createServer({key:await readFile(join(temp,'key.pem')),cert:await readFile(join(temp,'cert.pem'))},(req,res)=>{
    const url=new URL(req.url,'https://'+req.headers.host),host=url.hostname;
    audit.push({host,path:url.pathname,method:req.method,origin:req.headers.origin||null,cookie:req.headers.cookie||null,authorization:req.headers.authorization||null});
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    const reply=(body,type='text/plain',status=200)=>{res.writeHead(status,{'Content-Type':type});res.end(body);};
    const {app,api,cdn,a,b}=origins;
    if(host==='api.example.test'){
      // This API is deliberately permissive to expose CSP/CORS limits; it is not a proxy.
      if(url.pathname!=='/allowed/no-cors')res.setHeader('Access-Control-Allow-Origin',url.pathname==='/allowed/exact-origin'?a:'*');
      if(url.pathname==='/allowed/credentials'){
        res.setHeader('Access-Control-Allow-Origin',req.headers.origin||'null');res.setHeader('Access-Control-Allow-Credentials','true');
      }
      if(url.pathname==='/allowed/redirect-outside'||url.pathname==='/allowed/redirect-platform'){
        res.writeHead(302,{Location:url.pathname.endsWith('platform')?app+'/probe/redirect':api+'/outside-path'});res.end();return;
      }
      reply(JSON.stringify({level:7,method:req.method,origin:req.headers.origin||null,cookie:req.headers.cookie||null}),'application/json');return;
    }
    if(host==='cdn.example.test'){
      if(url.pathname==='/asset.svg'){reply('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><rect width="60" height="30" fill="green"/></svg>','image/svg+xml');return;}
      if(url.pathname==='/library.js'){reply('window.cdnFixture="loaded over HTTPS";','text/javascript');return;}
      if(url.pathname==='/style.css'){reply('body{--network-css:loaded-over-https}','text/css');return;}
    }
    if(host==='app.tryme.test'&&url.pathname==='/'){
      const mode=['baseline','direct','isolated'].includes(url.searchParams.get('mode'))?url.searchParams.get('mode'):'baseline';
      const isolated=mode==='isolated',frameOrigin=isolated?a:app,flags='allow-scripts allow-pointer-lock'+(isolated?' allow-same-origin':'');
      res.setHeader('Set-Cookie','__Host-tryme_session=synthetic-platform-session; Path=/; Secure; HttpOnly; SameSite=None');
      res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src ${frameOrigin} ${b}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
      reply(`<!doctype html><meta charset="utf-8"><title>TryMe network lab: ${mode}</title><style>body{font:15px system-ui;margin:32px;max-width:1100px}iframe{width:100%;height:400px;border:1px solid #aaa}pre{white-space:pre-wrap}a{margin-right:20px}</style><h1>TryMe network lab — ${mode}</h1><p>Local synthetic fixture. Production policy unchanged. Requests use real HTTPS / WSS.</p><nav><a href="/?mode=baseline">Current sandbox</a><a href="/?mode=direct">Limited opaque origin</a><a href="/?mode=isolated">Separate work origin</a></nav><script>window.__trymeToken='synthetic-platform-token';localStorage.setItem('platform-token',window.__trymeToken);window.labResults=null;addEventListener('message',e=>{if(e.source!==document.getElementById('work').contentWindow||e.origin!==${JSON.stringify(isolated?a:'null')}||e.data?.channel!=='network-lab')return;window.labResults=e.data;document.getElementById('summary').textContent=JSON.stringify(e.data,null,2);});</script><iframe id="work" sandbox="${flags}" referrerpolicy="no-referrer" src="${frameOrigin}/game?mode=${mode}"></iframe><iframe id="other" title="Other work" hidden sandbox="allow-scripts allow-same-origin" src="${b}/other"></iframe><pre id="summary">Running…</pre>`,'text/html');return;
    }
    if((host==='app.tryme.test'||host==='a.tryme-games.test')&&url.pathname==='/game'){
      const mode=url.searchParams.get('mode'),isolated=mode==='isolated';
      // Never attach same-origin permissions to a document on the platform host.
      if(!['baseline','direct','isolated'].includes(mode)||(isolated?host!=='a.tryme-games.test':host!=='app.tryme.test')){reply('Wrong work origin','text/plain',400);return;}
      const internet=live?' https://jsonplaceholder.typicode.com https://cdn.jsdelivr.net':'';
      const policy=mode==='baseline'?GAME_CSP:[
        `sandbox allow-scripts allow-pointer-lock${isolated?' allow-same-origin':''}`,
        "default-src 'none'",`script-src 'unsafe-inline' ${cdn}${live?' https://cdn.jsdelivr.net':''}`,
        `style-src 'unsafe-inline' ${cdn}`,`img-src data: blob: ${cdn}`,"font-src data: blob:","media-src data: blob:",
        // The path is intentionally included so the test can demonstrate redirect semantics.
        `connect-src ${api}/allowed/ ${api.replace('https:','wss:')}/allowed/ ${isolated?a:''}${internet}`,
        "child-src 'none'","worker-src 'none'","form-action 'none'","base-uri 'none'",`frame-ancestors ${app}`
      ].join('; ');
      res.setHeader('Content-Security-Policy',policy);
      res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
      const config={app,api,cdn,other:b,mode,live};
      reply(gameDocument(`<!doctype html><meta charset="utf-8"><body><h2>${mode}</h2><pre>Running…</pre><script>(${runFixture.toString()})(${JSON.stringify(config)}).catch(e=>{document.querySelector('pre').textContent=e.stack;});</script></body>`,app,{level:'work-save-only'}),'text/html');return;
    }
    if(host==='b.tryme-games.test'&&url.pathname==='/other'){
      res.setHeader('Content-Security-Policy',`sandbox allow-scripts allow-same-origin; default-src 'none'; frame-ancestors ${app}`);
      reply('<!doctype html><p>Other work secret: synthetic-work-b</p>','text/html');return;
    }
    if(['app.tryme.test','a.tryme-games.test','b.tryme-games.test'].includes(host)&&url.pathname==='/data/level-7.json'){
      reply(JSON.stringify({level:7,source:'real local asset HTTP response'}),'application/json');return;
    }
    // Deliberately readable to credentialed CORS if reached: proves CSP prevents the request itself.
    if(host==='app.tryme.test'&&url.pathname.startsWith('/probe/')){
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin||'null');res.setHeader('Access-Control-Allow-Credentials','true');
      reply(JSON.stringify({secret:'synthetic-platform-private-data'}),'application/json');return;
    }
    reply('Not found','text/plain',404);
  });
  const sockets=new WebSocketServer({noServer:true});
  server.on('upgrade',(req,socket,head)=>{
    const host=new URL('https://'+req.headers.host).hostname;
    audit.push({host,path:req.url,method:'WS',origin:req.headers.origin||null,cookie:req.headers.cookie||null});
    if(host!=='api.example.test'||req.url!=='/allowed/room'){socket.destroy();return;}
    sockets.handleUpgrade(req,socket,head,ws=>{
      peers.add(ws);ws.on('message',message=>{for(const peer of peers)if(peer.readyState===1)peer.send(String(message));});ws.on('close',()=>peers.delete(ws));
    });
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  const number=server.address().port,origin=host=>'https://'+host+':'+number;
  origins={app:origin('app.tryme.test'),api:origin('api.example.test'),cdn:origin('cdn.example.test'),a:origin('a.tryme-games.test'),b:origin('b.tryme-games.test')};
  return {origins,audit,async close(){for(const ws of peers)ws.terminate();sockets.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true});}};
}
