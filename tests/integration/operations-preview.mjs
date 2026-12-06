// Loopback-only fixture: real API router + SQLite migrations; synthetic auth,
// in-memory R2, no external providers, real accounts or cloud writes.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fixture,OWNER,OTHER,REVIEWER,handleAPI,html} from '../helpers/router-fixture.mjs';

export async function startOperationsPreview(port=8907){
  const cleanup=[],f=fixture({after:fn=>cleanup.push(fn)},{bindings:{FUNTRACK_ADMIN_IDS:REVIEWER}});
  const names=['像素森林 · Pixel Forest','微光计时器','银河漫游','一座可以弹奏的城市','灵感花园','纸上迷宫'];
  for(let i=0;i<26;i++){
    const w=(await f.publish({name:names[i%names.length]+(i>=6?' '+i:''),bytes:html('fixture-'+i),category:['game','website','other'][i%3],owner:i%2?OTHER:OWNER})).work;
    if(i===4)await f.api('/api/works/'+w.id+'/archive',{method:'POST',owner:OWNER,body:{action:'archive',expectedRevision:1}});
    if(i===3)await f.api('/api/works/'+w.id+'/discovery',{method:'PATCH',owner:OTHER,body:{action:'hide',expectedRevision:1}});
  }
  f.database.prepare('INSERT INTO ft_profiles(id,name) VALUES(?,?),(?,?)').run(OWNER,'林一 / Lin Yi',OTHER,'陈星 · Chen Xing');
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
      if(url.pathname==='/operations.html')bytes=Buffer.from(bytes.toString().replace('</body>','<p style="margin:0;padding:12px 24px;background:#303c23;color:white;font:12px system-ui">LOCAL FIXTURE · 合成身份 + 实际 API / SQLite · 非生产</p></body>'));
      res.writeHead(200,{'Content-Type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[extname(file)]||'application/octet-stream')+'; charset=utf-8'});res.end(bytes);
    }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:error.message}}));}
  });
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  return {origin,f,close:async()=>{await new Promise(resolve=>server.close(resolve));cleanup.forEach(fn=>fn());}};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const preview=await startOperationsPreview(Number(process.argv[2]||8907));console.log(preview.origin+'/operations.html — LOCAL FIXTURE ONLY');}
