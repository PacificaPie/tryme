// Loopback-only fixture: real API router + SQLite migrations; synthetic auth,
// in-memory R2, no external providers, real accounts or cloud writes.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fixture,OWNER,OTHER,REVIEWER,handleAPI,html} from '../helpers/router-fixture.mjs';

export async function startOperationsPreview(port=8907){
  const cleanup=[],f=fixture({after:fn=>cleanup.push(fn)},{bindings:{FUNTRACK_ADMIN_IDS:REVIEWER}});
  // First-party sample covers and synthetic counts make rank changes visible in local reviews.
  const games=JSON.parse(await readFile(new URL('../../public/examples/catalog.json',import.meta.url),'utf8'));
  const sites=['sakura','neon','giza','citadel','slipway','witch','redhood','magma','sandstorm'];
  const titles=['樱 · 盆景','霓虹广场','吉萨自驾','法老王城','九号船台','枯朽古树','森林漫游','熔火之峰','微光计时器 25'];
  const like=f.database.prepare('INSERT INTO ft_work_likes(work_id,actor_id,created_at) VALUES(?,?,?)');
  const view=f.database.prepare("INSERT INTO ft_events(id,client_event_id,actor_id,work_id,version_id,event_type,received_at) VALUES(?,?,?,?,?,'work_view',?)");
  for(let i=0;i<26;i++){
    const category=['game','website','other'][i%3],n=Math.floor(i/3);
    const {name,cover,desc}=category==='game'?games[n]:category==='website'?
      {name:titles[n],cover:'/opening/works/'+sites[n]+'.jpg',desc:'探索互动网站的场景设计。'}:
      {name:'互动实验 '+(n+1),cover:'/opening/works/'+sites[(n+3)%sites.length]+'.jpg',desc:'试试这些不同的互动方式。'};
    const bytes=await readFile(new URL('../../public'+cover,import.meta.url));
    const extra={desc,cover:new File([bytes],cover.split('/').pop(),{type:cover.endsWith('.png')?'image/png':'image/jpeg'})};
    const w=(await f.publish({name,bytes:html('fixture-'+i),extra,category,owner:i%2?OTHER:OWNER})).work;
    const at=new Date().toISOString();
    for(let j=0;j<(i*13)%27;j++)like.run(w.id,'fan-'+j,at);
    for(let j=0;j<(i*47)%131;j++)view.run(crypto.randomUUID(),crypto.randomUUID(),'viewer-'+j,w.id,w.versionId,at);
    if(i===4)await f.api('/api/works/'+w.id+'/archive',{method:'POST',owner:OWNER,body:{action:'archive',expectedRevision:1}});
    if(i===3)await f.api('/api/works/'+w.id+'/discovery',{method:'PATCH',owner:OTHER,body:{action:'hide',expectedRevision:1}});
  }
  f.database.prepare('INSERT INTO ft_profiles(id,name,avatar_url) VALUES(?,?,?),(?,?,?)')
    .run(OWNER,'林一 / Lin Yi','/avatars/sun.svg',OTHER,'陈星 · Chen Xing','');
  const root=fileURLToPath(new URL('../../public/',import.meta.url)),origin='http://127.0.0.1:'+port;
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,origin);res.setHeader('Cache-Control','no-store');
      if((url.pathname.startsWith('/api/')||url.pathname.startsWith('/media/'))){
        const ref=new URL(req.headers.referer||origin),actor=ref.searchParams.get('actor')==='author'?OTHER:ref.searchParams.get('actor')==='guest'?null:REVIEWER;
        const headers=new Headers(req.headers);for(const key of [...headers.keys()])if(key.startsWith('oai-authenticated-'))headers.delete(key);
        if(actor){headers.set('oai-authenticated-user-id',actor);headers.set('oai-authenticated-user-email',actor+'@example.test');headers.set('oai-authenticated-user-full-name',actor);}
        if(headers.get('origin')===origin)headers.set('origin','https://site.test');
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        const request=new Request('https://site.test'+url.pathname+url.search,{method:req.method,headers,...chunks.length?{body:Buffer.concat(chunks)}:{}});
        const response=await handleAPI(request);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
      }
      const file=resolve(root,'.'+decodeURIComponent(url.pathname));if(!file.startsWith(root))throw Error('Not found');
      let bytes=await readFile(file);
      if(url.pathname==='/operations.html')bytes=Buffer.from(bytes.toString().replace('>运营后台</span>','>运营后台 · 本地演示</span>').replace('</body>','<p style="margin:0;padding:12px 24px;background:#303c23;color:white;font:12px system-ui">LOCAL FIXTURE · 合成身份 + 实际 API / SQLite · 非生产</p></body>'));
      res.writeHead(200,{'Content-Type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[extname(file)]||'application/octet-stream')+'; charset=utf-8'});res.end(bytes);
    }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:error.message}}));}
  });
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  return {origin,f,close:async()=>{await new Promise(resolve=>server.close(resolve));cleanup.forEach(fn=>fn());}};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const preview=await startOperationsPreview(Number(process.argv[2]||8907));console.log(preview.origin+'/operations.html — LOCAL FIXTURE ONLY');}
