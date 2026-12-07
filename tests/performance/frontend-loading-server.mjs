import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
const root=process.argv[2],port=Number(process.argv[3]);
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const works=Array.from({length:12},(_,i)=>({id:'fixture-work-'+i,name:['星轨花园','像素果园','记忆潮汐','城市散步'][i%4],desc:'一件可以打开体验的小作品。',source:'html',category:i%2?'website':'game',authorId:'creator-1',authorName:'Fixture Creator',coverUrl:'/examples/'+['mini-sudoku.png','pixel-orchard.png','memory-tide.png','tiles.png'][i%4],versionId:'version-'+i,version:1,likesCount:12,viewsCount:40,commentsCount:0,likedByMe:false}));
const card={id,authorId:'creator-1',name:'Fixture Creator',bio:'浏览器加载验收夹具',template:'city',backStyle:'ink',works:works.slice(0,4),stats:{works:4,plays:12,views:40,likes:12}};
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'),p=url.pathname,member=req.headers['x-fixture-user']==='member',slow=req.headers['x-fixture-slow']==='1';
 const send=(data,status=200)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
 if(p.startsWith('/api/')){
  await new Promise(r=>setTimeout(r,slow&&url.searchParams.get('category')==='website'?2500:120));
  if(p==='/api/auth/config')return send({provider:'sites',configured:true,environment:'test'});
  if(p==='/api/me')return member?send({user:{id:'viewer-1',name:'Fixture Viewer'},onboarding:{required:false,creatorReady:true}}):send({error:{code:'AUTH_REQUIRED'}},401);
  if(p.startsWith('/api/notifications'))return send({recipientId:'viewer-1',hasUnread:false,snapshot:1,unread:{comment:false,like:false,follow:false},items:[],nextCursor:null});
  if(p.endsWith('/discover')){let list=url.searchParams.has('category')&&url.searchParams.get('category')!=='all'?works.filter(w=>w.category===url.searchParams.get('category')):works;return send({works:list.slice(0,Number(url.searchParams.get('limit')||12)),total:list.length,nextCursor:null});}
  if(p.includes('/cards/'))return send({card});
  if(p.endsWith('/comments'))return send({comments:[],nextCursor:null,total:0});
  if(p.includes('/works/')&&!p.endsWith('/save'))return send({work:works[0]});
  if(p==='/api/sessions')return send({id:'fixture-session',token:'fixture-token',gameUrl:'/fixture-game.html'});
  if(p.endsWith('/save'))return send({save:null});
  if(p==='/api/works')return send({works,total:12,nextCursor:null});
  return send({items:[],notifications:[],unread:0,unreadCount:0,events:[],accepted:[]});
 }
 if(p==='/fixture-game.html'){res.writeHead(200,{'content-type':'text/html'});return res.end(`<body style="background:#121921;color:#eee;font:24px system-ui;padding:40px">Fixture game ready<script>parent.postMessage({channel:'funtrack-game',version:1,bridge:new URLSearchParams(location.hash.slice(1)).get('bridge'),type:'ready'},'*')</script>`);}
 let filename=p==='/'?'/site.html':p;
 if(filename.endsWith('/'))filename+='index.html';
 try{
  let data;
  if(p.startsWith('/c/'))data=Buffer.from(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${['site','surface','cards-flow','experience','theme','public-card'].map(n=>`<link rel="stylesheet" href="/${n}.css">`).join('')}<body class="public-card-page"><header class="public-card-toolbar">TryMe<button id="public-card-locale">EN</button></header><main id="public-card-root"></main><script src="/gallery/config.js"></script><script type="module" src="/public-card.js"></script>`);
  else data=await readFile(path.join(root,filename));
  const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'}[path.extname(filename)]||'text/html';
  const body=gzipSync(data);res.writeHead(200,{'content-type':type,'content-encoding':'gzip','cache-control':p.startsWith('/c/')||p.endsWith('.html')?'no-cache':'public,max-age=3600'});res.end(body);
 }catch{res.writeHead(404);res.end('missing');}
}).listen(port,'127.0.0.1',()=>console.log(`Fixture http://127.0.0.1:${port} ${root}`));
