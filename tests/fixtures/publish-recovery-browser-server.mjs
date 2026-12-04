// Loopback-only fault injection: real router/SQLite, synthetic identity and R2.
// Never uses Clerk, a model, a cloud browser, or production storage.
import http from 'node:http';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {fixture,OWNER,handleAPI} from '../helpers/router-fixture.mjs';
globalThis.FixedLengthStream=class extends TransformStream{constructor(){super();}};
const cleanup=[],f=fixture({after:fn=>cleanup.push(fn)},{prepublish:true,bindings:{FUNTRACK_AI_DISABLED:'all',FUNTRACK_VIDEO_PREVIEW_ENABLED:'0',FUNTRACK_LARGE_UPLOAD_ENABLED:'1'}});
f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'").run();
const multipart=new Map(),metadata=new Map(),originalGet=f.bucket.get.bind(f.bucket);
f.bucket.head=async key=>f.objects.has(key)?{key,size:f.objects.get(key).length,customMetadata:metadata.get(key)||{}}:null;
f.bucket.get=async key=>{const object=await originalGet(key);return object?{...object,body:new Blob([f.objects.get(key)]).stream(),customMetadata:metadata.get(key)||{}}:null;};
f.bucket.createMultipartUpload=async(key,options)=>{const uploadId=randomUUID();multipart.set(uploadId,{key,options,parts:new Map()});return f.bucket.resumeMultipartUpload(key,uploadId);};
f.bucket.resumeMultipartUpload=(key,uploadId)=>({uploadId,
 async uploadPart(number,stream){const upload=multipart.get(uploadId);if(!upload||upload.key!==key)throw Error('NoSuchUpload');const bytes=new Uint8Array(await new Response(stream).arrayBuffer()),etag=createHash('sha256').update(bytes).digest('hex');upload.parts.set(number,{bytes,etag});return {partNumber:number,etag};},
 async complete(parts){const upload=multipart.get(uploadId);if(!upload)throw Error('NoSuchUpload');const bytes=parts.map(p=>{const part=upload.parts.get(p.partNumber);if(part.etag!==p.etag)throw Error('Bad ETag');return part.bytes;});f.objects.set(key,new Uint8Array(await new Blob(bytes).arrayBuffer()));metadata.set(key,upload.options.customMetadata);multipart.delete(uploadId);return f.bucket.head(key);},
 async abort(){if(!multipart.delete(uploadId))throw Error('NoSuchUpload');},
});
await f.api('/api/me/onboarding',{method:'POST',body:{intent:'create',name:'Recovery fixture'}});
const root=path.resolve(fileURLToPath(new URL('../../public/',import.meta.url))),port=Number(process.env.PUBLISH_RECOVERY_PORT||4938),base=`http://127.0.0.1:${port}`;
const faults={},requests=[];
const send=(res,value,status=200,type='application/json')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'});res.end(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value));};
const dropResponse=res=>{res.writeHead(200,{'Content-Type':'application/json','Content-Length':'1024'});res.write('{\"incomplete\":');setTimeout(()=>res.destroy(),30);};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,base);
 try{
  if(url.pathname==='/__recovery'){
   if(req.method==='POST'){const chunks=[];for await(const b of req)chunks.push(b);Object.assign(faults,JSON.parse(Buffer.concat(chunks).toString()));}
   return send(res,{requests,drafts:f.count('ft_publish_drafts'),works:f.count('ft_works'),captures:f.count('ft_publish_captures'),aiCalls:requests.filter(r=>r.path==='/api/ai/cover').length,parts:f.database.prepare('SELECT part_number FROM ft_large_upload_parts ORDER BY part_number').all()});
  }
  if(url.pathname==='/api/auth/config')return send(res,{provider:'sites',configured:true});
  if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/media/')){
   const entry={path:url.pathname,method:req.method};requests.push(entry);
   const draft=url.pathname.startsWith('/api/publish-drafts'),createDraft=draft&&req.method==='POST'&&url.pathname==='/api/publish-drafts';
   if(draft&&faults.auth){entry.status=401;return send(res,{error:{code:'AUTH_REQUIRED',message:'Sign in again'}},401);}
   if(createDraft&&faults.rejectDraftPosts){entry.status=503;return send(res,{error:{code:'TEST_REUPLOAD_BLOCKED',message:'Existing draft must be recovered by GET'}},503);}
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   if(/\/parts\/1$/.test(url.pathname)&&faults.dropPart>0){faults.dropPart--;entry.status='dropped-before-commit';dropResponse(res);return;}
   if(createDraft&&faults.draftDelayMs)await new Promise(resolve=>setTimeout(resolve,faults.draftDelayMs));
   if(req.destroyed&&res.destroyed){entry.status='aborted-before-commit';return;}
   const headers=new Headers(req.headers);headers.set('oai-authenticated-user-id',OWNER);headers.set('oai-authenticated-user-email',OWNER+'@example.test');headers.set('oai-authenticated-user-full-name','Recovery fixture');
   if(url.pathname.startsWith('/media/'))url.pathname='/api'+url.pathname;
   const response=await handleAPI(new Request(url,{method:req.method,headers,...!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{}}));entry.status=response.status;
   if(createDraft&&faults.dropDraftResponse){faults.dropDraftResponse=false;entry.responseLost=true;dropResponse(res);return;}
   if(url.pathname==='/api/works'&&req.method==='POST'&&faults.dropPublishResponse){faults.dropPublishResponse=false;entry.responseLost=true;dropResponse(res);return;}
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  let pathname=['/','/site'].includes(url.pathname)?'/site.html':url.pathname;if(pathname.endsWith('/'))pathname+='index.html';
  const assets=(req.headers.cookie||'').includes('recovery-legacy=1')&&process.env.LEGACY_PUBLIC_DIR?path.resolve(process.env.LEGACY_PUBLIC_DIR):root;
  const file=path.resolve(assets,'.'+decodeURIComponent(pathname));if(!file.startsWith(assets+path.sep))return send(res,'Not found',404,'text/plain');
  const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml'};
  send(res,await readFile(file),200,types[path.extname(file)]||'application/octet-stream');
 }catch(error){if(!res.destroyed)send(res,{error:{code:'FIXTURE_ERROR',message:error.message}},500);}
});
server.listen(port,'127.0.0.1',()=>console.log('Recovery fixture: '+base));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>{cleanup.forEach(fn=>fn());process.exit(0);});});
