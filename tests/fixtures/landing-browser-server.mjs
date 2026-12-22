// Loopback-only preview with an in-memory database. The sign-in button
// switches to a sample account, never to a third-party login page.
import http from 'node:http';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {landingPicks} from '../../public/landing/selection.js';
import {fixture,handleAPI,publicCardPageResponse,OWNER} from '../helpers/router-fixture.mjs';
const root=fileURLToPath(new URL(process.env.LANDING_BUILT==='1'?'../../dist-standalone/client/':'../../public/',import.meta.url));
const clean=[],workIds=[],db=fixture({after:f=>clean.push(f)});
for(const [name,id] of [['霓虹广场','neon'],['九号船台','slipway'],['樱·盆景','sakura']]){
  const result=await db.publish({name,bytes:'<!doctype html><html lang="zh"><body>'+name+'</body></html>',
    extra:{cover:new File([await readFile(path.join(root,'opening/works/'+id+'.jpg'))],'cover.jpg',{type:'image/jpeg'})}});
  if(result.status!==201)throw Error(JSON.stringify(result));
  workIds.push(result.work.id);
}
const sample=await db.api('/api/cards',{method:'POST',body:{name:'Sample Creator',template:'city',workIds}});
if(sample.status!==201)throw Error(JSON.stringify(sample));
// Stand-ins in the in-memory database exercise the real public selection
// and cover routes without contacting production or storing creator files.
for(const [slot,id,name] of landingPicks){
  const {versionId}=db.seed({id});
  db.database.prepare('UPDATE ft_works SET name=? WHERE id=?').run(name,id);
  const key='sample/'+slot+'.jpg';
  db.database.prepare('UPDATE ft_work_versions SET cover_key=?,cover_mime=? WHERE id=?').run(key,'image/jpeg',versionId);
  db.objects.set(key,await readFile(path.join(root,'opening/works/'+slot+'.jpg')));
}
const port=Number(process.env.PORT||4947),origin='http://127.0.0.1:'+port;
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,origin);
  try{
    if(req.headers.host!==new URL(origin).host){res.writeHead(403);res.end();return;}
    if(['/signin-with-chatgpt','/signout-with-chatgpt'].includes(url.pathname)){
      const signin=url.pathname==='/signin-with-chatgpt';
      const target=new URL(url.searchParams.get('return_to')||'/site.html#/feed',origin);
      res.writeHead(302,{'Set-Cookie':'tryme_landing_example='+(signin?'1':'0')+'; Path=/; HttpOnly; SameSite=Strict',
        Location:target.origin===origin?target.href:origin});res.end();return;
    }
    if(url.pathname==='/__sample'){
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({card:sample.card.id,work:workIds[0]}));return;
    }
    if(url.pathname.startsWith('/c/')){
      const cardPage=await publicCardPageResponse(new Request(url),url.pathname.slice(3));
      res.writeHead(cardPage.status,Object.fromEntries(cardPage.headers));res.end(await cardPage.text());return;
    }
    if(url.pathname==='/api/auth/config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({provider:'sites',configured:true}));return;}
    if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/media/')){
      const headers=new Headers();
      if(req.headers.cookie?.includes('tryme_landing_example=1')){
        headers.set('oai-authenticated-user-id',OWNER);
        headers.set('oai-authenticated-user-email',OWNER+'@example.test');
        headers.set('oai-authenticated-user-full-name','Sample Creator');
      }
      if(url.pathname.startsWith('/media/'))url.pathname='/api'+url.pathname;
      if(req.method!=='GET'){res.writeHead(405);res.end();return;}
      const response=await handleAPI(new Request(url,{headers}));
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    const file=path.resolve(root,'.'+(url.pathname==='/'?'/site.html':decodeURIComponent(url.pathname)));
    if(!file.startsWith(root))throw Error();
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':(types[path.extname(file)]||'application/octet-stream'),'Cache-Control':'no-store'});res.end(body);
  }catch{res.writeHead(404);res.end();}
});
server.listen(port,'127.0.0.1',()=>console.log('TryMe preview '+origin));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>{clean.forEach(fn=>fn());process.exit(0);});});
