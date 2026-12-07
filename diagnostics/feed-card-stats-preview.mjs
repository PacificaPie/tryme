// Loopback-only UI acceptance: real application/router/SQLite and in-memory R2.
// Identities and publication data are synthetic; no Clerk, cloud or deployment.
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fixture,OWNER,handleAPI,gameResponse} from '../tests/helpers/router-fixture.mjs';
import {createPublicSharingService} from '../lib/funtrack/public-sharing.mjs';
const f=fixture({after(){}}),root=path.resolve(process.env.FEED_CARD_STATIC_ROOT||'public');let origin;
const works=[];
await f.api('/api/me/profile',{method:'POST',body:{name:'统计验证作者',latinName:'STATS CHECK',bio:'本地合成数据 · 验证试玩与收藏同步',headline:'Local fixture',avatarPreset:'sun'}});
for(let i=0;i<2;i++){
  const {work}=await f.publish({name:['像素果园','Orbit Playground'][i],bytes:'<!doctype html><button>Fixture '+i+'</button>'});works.push(work);
}
const {card}=await f.api('/api/cards',{method:'POST',body:{name:'统计验证作者',template:'city',workIds:works.map(w=>w.id)}});
// Persist a pre-pause selection to verify that disabling discovery preserves it.
f.database.prepare('INSERT INTO ft_card_feed_selections(author_id,card_id,created_at) VALUES (?,?,?)').run(OWNER,card.id,new Date().toISOString());
const sharing=createPublicSharingService({db:()=>f.db,bucket:()=>f.bucket,origin:()=>origin});
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{
  try{
    if(req.headers.host!==new URL(origin).host){res.writeHead(403);return res.end();}
    const url=new URL(req.url,origin);
    if(url.pathname==='/__qa/state'){
      res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({cardId:card.id,works:works.map(w=>({id:w.id,versionId:w.versionId})),stats:(await f.api('/api/cards/'+card.id)).card.stats,user:(await f.api('/api/me')).user}));
    }
    if(url.pathname==='/__qa/other'){
      res.writeHead(302,{'Set-Cookie':'qa-owner=2; Path=/; SameSite=Strict',Location:'/site.html#/feed'});return res.end();
    }
    if(url.pathname==='/__qa/owner'||url.pathname==='/__qa/guest'){
      res.writeHead(302,{'Set-Cookie':'qa-owner='+(url.pathname.endsWith('owner')?'1':'0')+'; Path=/; SameSite=Strict',Location:url.pathname.endsWith('owner')?'/site.html#/cards':'/site.html#/feed'});return res.end();
    }
    if(url.pathname==='/__qa'){
      res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(`<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;background:#e8ecef}iframe{border:1px solid #aaa;border-radius:8px;background:#fff}</style><p>LOCAL FIXTURE · real UI/router, synthetic users and data · <a href="/__qa/guest">Guest Feed</a> · <a href="/__qa/owner">Owner card controls</a></p><iframe title="390 pixel mobile viewport (browser simulation)" width="390" height="844" src="/site.html#/feed"></iframe>`);
    }
    let response;const signedIn=headers=>{if(/qa-owner=[12]/.test(req.headers.cookie||'')){headers.set('oai-authenticated-user-id',(req.headers.cookie||'').includes('qa-owner=2')?'publication-other':OWNER);headers.set('oai-authenticated-user-email','fixture@example.test');}return headers;};
    if(url.pathname.startsWith('/u/'))response=await sharing.profile(new Request(url,{method:req.method}),url.pathname.split('/')[2]);
    else if(url.pathname.startsWith('/c/'))response=await sharing.page(new Request(url,{method:req.method}),url.pathname.split('/')[2]);
    // Hosted works and covers, so a work can actually be opened here. The framed document reports back to the
    // origin it was served from, so the game request keeps the real loopback URL.
    else if(url.pathname.startsWith('/game/'))response=await gameResponse(new Request(url,{headers:signedIn(new Headers())}),url.pathname.split('/')[2]);
    else if(url.pathname.startsWith('/media/'))response=await handleAPI(new Request('https://site.test/api/media/'+url.pathname.split('/')[2],{headers:signedIn(new Headers({Origin:'https://site.test'}))}));
    else if(url.pathname.startsWith('/api/')){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);const headers=new Headers(req.headers);headers.set('Origin','https://site.test');
      if(!url.pathname.startsWith('/api/public/')&&/qa-owner=[12]/.test(req.headers.cookie||'')){headers.set('oai-authenticated-user-id',(req.headers.cookie||'').includes('qa-owner=2')?'publication-other':OWNER);headers.set('oai-authenticated-user-full-name','Local fixture');headers.set('oai-authenticated-user-email','fixture@example.test');}
      response=await handleAPI(new Request('https://site.test'+url.pathname+url.search,{method:req.method,headers,...['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)}}));
    }else{
      let file=path.resolve(root,'.'+(url.pathname==='/'?'/site.html':url.pathname));if(!file.startsWith(root+'/'))throw Error('Invalid path');if((await stat(file)).isDirectory())file=path.join(file,'index.html');
      let data=await readFile(file);if(file.endsWith('/site.html'))data=Buffer.from(data.toString().replace('<script src="/opening-init.js"></script>','<script>localStorage.setItem("tryme.opening.seen.v1","1")</script><script src="/opening-init.js"></script>'));
      response=new Response(data,{headers:{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'}});
    }
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){res.writeHead(404);res.end('Fixture resource unavailable');console.error(error.message);}
});
server.listen(Number(process.env.FEED_CARD_PREVIEW_PORT)||0,'127.0.0.1',()=>{origin='http://127.0.0.1:'+server.address().port;console.log(`Guest: ${origin}/__qa/guest\nOwner: ${origin}/__qa/owner\nMobile: ${origin}/__qa`);});
