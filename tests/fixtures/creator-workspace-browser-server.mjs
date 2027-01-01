// Local acceptance only: production frontend + HTTP router + SQLite; synthetic
// accounts and memory object storage. No Clerk, cloud capture or deployments.
import http from 'node:http';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {buildCapabilities} from '../../lib/funtrack/build-rules.mjs';
import {readAnalytics} from '../../lib/funtrack/analytics-query.mjs';
import {fixture,OWNER,handleAPI,gameResponse,publicCardPageResponse,publicProfileResponse} from '../helpers/router-fixture.mjs';

// Explicitly opt in to a stand-in provider. Even the disabled case carries a
// fake key, to check that the kill switch prevents provider calls.
const mockPortrait=process.env.CARD_PORTRAIT_MOCK_AI==='1',mockReadme=process.env.GITHUB_README_MOCK_AI==='1',portraitCalls=[],readmeCalls=[],describeCalls=[],builds=new Map();
const launch=process.env.GAME_LAUNCH_FIXTURE==='1';
const mockRuntime=process.env.GAME_RUNTIME_MOCK==='1';
const cleanup=[],f=fixture({after:fn=>cleanup.push(fn)},{prepublish:true,bindings:{
  ...(launch?{FUNTRACK_SITE_REACH:'1',FUNTRACK_ADMIN_IDS:OWNER,FUNTRACK_GUEST_PLAY_ENABLED:'1'}:{}),
  ...(mockRuntime?{APP_ORIGIN:'https://site.test',FUNTRACK_GAME_RUNTIME_ENABLED:'1',GAME_CONTENT_DOMAIN:'tryme-content.test',GAME_CONTENT_DOMAIN_APPROVED:'1',GAME_NETWORK_ORIGINS:'{}',FUNTRACK_GAME_RUNTIME:{launch:async()=>{throw Error('TLS runtime playback is outside this local form fixture');}}}:{}),
  OPENAI_API_KEY:'stand-in-portrait-browser-key',FUNTRACK_AI_DISABLED:mockPortrait||mockReadme?'':'all',FUNTRACK_AI_PORTRAIT_DAILY:'20',
  ...(mockReadme?{DEEPSEEK_API_KEY:'stand-in-readme-key',FUNTRACK_AI_ENABLED_PROVIDERS:'deepseek'}:{}),
}});
let portraitFailure=false;
globalThis.fetch=async(input,init={})=>{
  const url=new URL(String(input)),pathname=url.pathname;
  if(mockReadme&&url.hostname==='api.github.com'&&pathname.endsWith('/readme')){
    readmeCalls.push({url:url.href,accept:init.headers?.Accept||init.headers?.accept});
    return new Response('# Star Link\nConnect the stars to discover constellations. Drag between matching stars.');
  }
  if(mockReadme&&url.hostname==='api.deepseek.com'&&pathname.endsWith('/chat/completions')){
    describeCalls.push(JSON.parse(init.body));
    return Response.json({choices:[{message:{content:JSON.stringify({desc:'连接星星，发现属于你的星座。',...(launch?{gameplay:'puzzle'}:{})})},finish_reason:'stop'}]});
  }
  if(!mockPortrait||pathname!=='/v1/images/edits')throw Error('External network is disabled in this fixture');
  const form=init.body;
  portraitCalls.push({pathname,model:form.get('model'),size:form.get('size'),inputType:form.get('image[]')?.type});
  if(portraitFailure)return Response.json({error:{code:'mock_failure'}},{status:502});
  const picture=await readFile(new URL('../../public/opening/img/portrait.jpg',import.meta.url));
  return Response.json({data:[{b64_json:picture.toString('base64')}]});
};
const root=fileURLToPath(new URL('../../public/',import.meta.url));
const port=Number(process.env.CREATOR_WORKSPACE_PORT||4937),base=`http://127.0.0.1:${port}`;
const users={existing:OWNER,empty:'workspace-empty',archived:'workspace-archived'};
const checked=(r,status=200)=>{if(r.status!==status)throw Error(JSON.stringify(r));return r;};
for(const [account,name] of [['existing','小小世界工作室'],['empty','新创作者'],['archived','往日作品集']]){
  checked(await f.api('/api/me/onboarding',{method:'POST',owner:users[account],body:{intent:'create',name}}));
}
const works=[];
for(const [i,name] of ['Orbit · 轨道之间','Prism · 棱镜漫游','Memory Tide · 潮汐记忆'].entries()){
  const bytes=`<!doctype html><html><body><button>${name}</button></body></html>`;
  const form=new FormData();form.set('id',crypto.randomUUID());form.set('source','html');form.set('file',new File([bytes],'game.html',{type:'text/html'}));
  const draft=checked(await f.api('/api/publish-drafts',{method:'POST',body:form}));
  works.push(checked(await f.publish({name,bytes,category:'game',extra:{...(launch?{devices:'both'}:{}),draftId:draft.id,coverChoice:'manual',videoChoice:'skip',cover:new File([await readFile(path.join(root,'examples',['orbit','prism-breaker','memory-tide'][i]+'.png'))],'cover.png',{type:'image/png'})}}),201).work);
}
const card=checked(await f.api('/api/cards',{method:'POST',body:{name:'小小世界工作室',template:'wall',workIds:works.slice(0,2).map(w=>w.id)}}),201).card;
const old=f.seed({owner:users.archived});
checked(await f.api('/api/works/'+old.id+'/archive',{method:'POST',owner:users.archived,body:{action:'archive',expectedRevision:1}}));
// Keep seeded snapshots visible to the acceptance runner for immutability checks.
const writes=[];
const send=(res,body,type='application/json',status=200)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'});res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,base);
  try{
    if(mockPortrait&&url.pathname==='/__portrait-failure'){portraitFailure=url.searchParams.get('on')==='1';return send(res,{portraitFailure});}
    if(url.pathname==='/__workspace'){
      const account=url.searchParams.get('account');
      if(account&&Object.hasOwn(users,account))res.setHeader('Set-Cookie',`workspace-account=${account}; Path=/; SameSite=Lax`);
      return send(res,{readmeCalls,describeCalls,portraitCalls,portraitAttempts:f.database.prepare('SELECT status FROM ft_ai_attempts').all(),works:works.map(w=>w.id),card:card.id,writes,cards:f.database.prepare('SELECT id,snapshot_json FROM ft_cards ORDER BY rowid').all(),versions:f.database.prepare('SELECT * FROM ft_work_versions ORDER BY rowid').all()});
    }
    if(url.pathname==='/api/auth/config')return send(res,{provider:'sites',configured:true});
    const share=/^\/(c|u)\/([\w-]+)$/.exec(url.pathname);
    if(share){
      const render=share[1]==='u'?publicProfileResponse:publicCardPageResponse;
      const response=await render(new Request(url),share[2]);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    if(url.pathname.startsWith('/game/')){
      const id=url.pathname.slice(6),account=/workspace-account=(\w+)/.exec(req.headers.cookie||'')?.[1];
      const {headers}=launch&&account==='guest'?req:f.request(url.pathname+url.search,{owner:users[account]||OWNER});
      const response=await gameResponse(new Request(url,{headers}),id);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/media/')){
      const account=/workspace-account=(\w+)/.exec(req.headers.cookie||'')?.[1]||'existing',owner=users[account]||OWNER;
      if(url.pathname==='/api/analytics')return send(res,await readAnalytics(url,{id:owner},f.db));
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      if(mockReadme&&url.pathname==='/api/builds/capabilities')return send(res,buildCapabilities({configured:true,mode:'cloud',serviceOnline:true}));
      if(mockReadme&&url.pathname==='/api/builds'&&req.method==='POST'){
        const input=JSON.parse(Buffer.concat(chunks)),id=crypto.randomUUID(),commitSha='a'.repeat(40),repository=new URL(input.url).pathname.slice(1),now=new Date().toISOString();
        const build={id,repository,commitSha,url:input.url,status:'ready',artifactBytes:77,metadata:{},createdAt:now,updatedAt:now};builds.set(id,{build,owner});
        f.database.prepare('INSERT INTO ft_build_jobs(id,owner_id,idempotency_key,request_hash,source_url,repository,commit_sha,status,metadata_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,owner,id,'fixture',input.url,repository,commitSha,'ready','{}',now,now);
        f.testBuilds.set(id,{owner,bytes:new TextEncoder().encode('<!doctype html><html><body><button>Star Link</button></body></html>'),provenance:{buildId:id,repository,commitSha}});
        return send(res,{build},'application/json',201);
      }
      if(mockReadme&&url.pathname.startsWith('/api/builds/')){
        const item=builds.get(url.pathname.slice('/api/builds/'.length));
        return item?.owner===owner?send(res,{build:item.build}):send(res,{},'application/json',404);
      }
      const headers=new Headers(req.headers);
      if(!launch||account!=='guest'){
        headers.set('oai-authenticated-user-id',owner);headers.set('oai-authenticated-user-email',owner+'@example.test');headers.set('oai-authenticated-user-full-name',owner);
      }
      if(url.pathname.startsWith('/media/'))url.pathname='/api'+url.pathname;
      const response=await handleAPI(new Request(url,{method:req.method,headers,...!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{}}));
      if(req.method!=='GET')writes.push({path:url.pathname,method:req.method,status:response.status,owner});
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    // Cards saved from the builder are now the 3D city card, whose frame is a directory URL (/lit-city/).
    let pathname=['/','/site'].includes(url.pathname)?'/site.html':url.pathname;if(pathname.endsWith('/'))pathname+='index.html';
    const file=path.resolve(root,'.'+decodeURIComponent(pathname));if(!file.startsWith(root))return send(res,'Not found','text/plain',404);
    const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.webp':'image/webp','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
    send(res,await readFile(file),types[path.extname(file)]||'application/octet-stream');
  }catch(error){send(res,{error:{message:error.message}},'application/json',500);}
});
server.listen(port,'127.0.0.1',()=>console.log(`Workspace fixture: ${base}/site.html#/studio/works`));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>{cleanup.forEach(fn=>fn());process.exit(0);});});
