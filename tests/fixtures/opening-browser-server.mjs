// Loopback-only shell/auth fixture; all opening code/assets are the real files.
import http from 'node:http';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
export async function startOpeningFixture({root=path.resolve('public'),transform=(_path,body)=>body,gzip=false}={}){
 const site=await readFile(path.join(root,'site.html'),'utf8');
 const headStyle=site.match(/<style>([\s\S]*?)<\/style>/)[0];
 const guard=site.match(/<div id="opening-guard">[\s\S]*?<\/div>/)?.[0]||'';
 const fixture=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${headStyle}<script src="/opening-init.js"></script><link rel="stylesheet" href="/opening.css"></head><body>${guard}<div id="site-shell"><main id="main" tabindex="-1">Fixture feed<button id="feed-action">Feed action</button></main></div><script type="module">import{createOpening}from '/opening.js';const opening=window.testOpening=createOpening();const params=new URLSearchParams(location.search);setTimeout(()=>opening.resolve({path:location.hash.startsWith('#/work/')?'/work/test':'/feed',authenticated:params.has('signedin'),checked:!params.has('unchecked')}),Number(params.get('authDelay'))||0);addEventListener('hashchange',()=>opening.cancel());</script></body></html>`;
 const server=http.createServer(async(req,res)=>{try{
  const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
  if(url.pathname==='/'){res.setHeader('content-type','text/html;charset=utf-8');res.end(fixture);return;}
  if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
  if(!file.startsWith(root+path.sep))throw Error('Outside fixture root');
  let body=transform(url.pathname,await readFile(file));const ext=path.extname(file);
  res.setHeader('content-type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.jpg':'image/jpeg','.woff2':'font/woff2'})[ext]||'application/octet-stream');
  if(gzip&&['.js','.css','.html'].includes(ext)&&req.headers['accept-encoding']?.includes('gzip')){body=gzipSync(body);res.setHeader('content-encoding','gzip');res.setHeader('vary','accept-encoding');}
  res.setHeader('cache-control','public,max-age=3600');res.end(body);
 }catch(e){res.writeHead(404);res.end(String(e));}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {origin:`http://127.0.0.1:${server.address().port}`,close:()=>new Promise(resolve=>server.close(resolve))};
}
