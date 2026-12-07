import {ApiError,fail,requiredText} from './rules.mjs';
import {publicationArtifact} from './publication-artifact.mjs';
import {NAME_MAX,DESC_MAX} from './limits.mjs';
import {AGENT_HANDOFF,AGENT_CODE_PATTERN} from '../../public/agent-handoff-rules.js';
import {isPickableCategory} from '../../public/work-categories.js';

const privateJSON=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
// The same 200-character cap as a large upload's name, keeping the .html or .htm ending the name was checked for.
const shortName=name=>{if(name.length<=200)return name;const ending=/\.html?$/i.exec(name)?.[0]||'';return name.slice(0,200-ending.length)+ending;};
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');

// English for the Agent that reads the upload's response, keyed by error code. Every code upload() can reach
// is here; an unknown one gets GENERIC. `message` stays the Chinese line the creator may see.
export const GENERIC_ENGLISH='The upload was refused. Check the form fields and file, then try again.';
export const UPLOAD_ENGLISH=Object.freeze({
 OK:'Uploaded. Tell the creator to return to the TryMe publish page, check the work, and click the confirm-and-publish button themselves.',
 CODE_INVALID:'This code is not valid. Ask the creator to copy a fresh prompt from the TryMe publish page.',
 CODE_EXPIRED:'This code has expired or been replaced by a new one. Ask the creator to click the renew-code button on the publish page and give you the new code.',
 CODE_USED:'This code was already used and the work is already uploaded. Do not upload again; send the creator to confirmUrl.',
 TOO_MANY_ATTEMPTS:'This code failed too many times and is void. Ask the creator to get a new code on the publish page.',
 AGENT_PUBLISH_DISABLED:'Publishing through an Agent is not available right now. Ask the creator to upload the work themselves.',
 METHOD_NOT_ALLOWED:'Use POST with a multipart form to upload the work.',
 FORM_REQUIRED:'Send the upload as a multipart/form-data form (curl -F), not JSON or a raw body.',
 INVALID_FORM:'The multipart form could not be read. Rebuild the curl command and send it again.',
 BODY_TOO_LARGE:'The request is too large. Keep the whole upload within the size limit, or shrink the HTML and the cover.',
 INVALID_FIELD:'A text field is missing, not text, or the wrong length. Send name and desc as non-empty text within their length limits.',
 INVALID_CATEGORY:'category must be exactly game or website.',
 FILE_REQUIRED:'No HTML file was attached. Send it as a form file field named file.',
 HTML_TOO_LARGE:'The HTML file is empty or larger than 16 MiB. Pack it into one smaller self-contained file.',
 INVALID_HTML:'The file must be one complete, self-contained HTML document in UTF-8, named *.html and sent with type text/html.',
 COVER_TOO_LARGE:'The cover image is larger than 4 MiB. Send a smaller PNG, JPEG or WebP, or leave the cover out.',
 INVALID_COVER:'The cover must be a real PNG, JPEG or WebP file sent as a form file field named cover, with a matching ;type=. Fix it or leave the cover out.',
 UPLOAD_PART_SIZE:'The file is too large for this upload. Pack it into a smaller single HTML file.',
 UPLOAD_PAUSED:'Uploads are paused right now. Try again later.',
 UPLOAD_CONFIG_INVALID:'Uploads are unavailable right now. Try again later.',
 UPLOAD_SIZE_LIMIT:'The file is over the upload size limit. Pack it into a smaller HTML file.',
 UPLOAD_BUDGET_LIMIT:'The upload quota is used up. Try again later, or ask the creator to free up space.',
 UPLOAD_INVENTORY_UNVERIFIED:'Upload storage is being checked. Try again in a minute.',
 UPLOAD_RETRY_EXHAUSTED:'Too many upload attempts. Wait a while, then try again.',
 UPLOAD_STATE_CONFLICT:'Another upload is in progress. Wait a moment, then try again.',
 INTERNAL_ERROR:'The service is unavailable. Wait a moment and send the same upload again.'
});
const englishFor=code=>UPLOAD_ENGLISH[code]||GENERIC_ENGLISH;

export function createAgentHandoffService({db,bucket,putObject,readForm,hash,enabled,origin,now=()=>new Date(),randomBytes=n=>crypto.getRandomValues(new Uint8Array(n))}) {
 const sql=(query,...values)=>db().prepare(query).bind(...values), first=(query,...values)=>sql(query,...values).first(), stamp=()=>now().toISOString();
 function status(row){
  const at=stamp();
  if(row.status==='waiting'&&row.code_expires_at<=at)return 'expired';
  if(row.status==='uploaded'&&row.keep_until<=at)return 'expired';
  return row.status;
 }
 const confirmUrl=(row,request)=>origin(request)+'/site.html#/publish?agent='+row.id;
 const dto=(row,request)=>({id:row.id,status:status(row),codeExpiresAt:row.code_expires_at,keepUntil:row.keep_until,name:row.name,desc:row.description,category:row.category,filename:row.filename,hasCover:Boolean(row.cover_key),coverMime:row.cover_mime,confirmUrl:confirmUrl(row,request)});
 async function create(request,user){
  const id=crypto.randomUUID(),code='tma_'+base64url(randomBytes(32)),moment=now(),at=moment.toISOString(),expires=new Date(moment.getTime()+AGENT_HANDOFF.codeHours*3600000).toISOString(),day=at.slice(0,10);
  const [inserted]=await db().batch([
   sql(`INSERT INTO ft_agent_handoffs(id,owner_id,code_hash,created_at,code_expires_at) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM ft_agent_handoffs WHERE owner_id=? AND created_at>=?)<?`,id,user.id,await hash(code),at,expires,user.id,day,AGENT_HANDOFF.dailyCodes),
   sql("UPDATE ft_agent_handoffs SET status='replaced' WHERE owner_id=? AND status='waiting' AND id<>? AND EXISTS(SELECT 1 FROM ft_agent_handoffs WHERE id=?)",user.id,id,id)
  ]);
  if(!inserted.meta?.changes)fail(429,'AGENT_CODE_LIMIT','今天生成的码太多了，明天再试，或者自己上传。');
  return privateJSON({handoff:dto(await first('SELECT * FROM ft_agent_handoffs WHERE id=?',id),request),code},201);
 }
 // The newest upload still to be loaded, and the newest code still waiting for one. A page that did not make
 // that code picks it up instead of replacing a code the Agent may hold; the code itself was never stored.
 async function pending(request,user){
  const at=stamp();
  const row=await first("SELECT * FROM ft_agent_handoffs WHERE owner_id=? AND status='uploaded' AND keep_until>? ORDER BY uploaded_at DESC,rowid DESC LIMIT 1",user.id,at);
  const open=await first("SELECT * FROM ft_agent_handoffs WHERE owner_id=? AND status='waiting' AND code_expires_at>? ORDER BY created_at DESC,rowid DESC LIMIT 1",user.id,at);
  return privateJSON({pending:row?dto(row,request):null,waiting:open?dto(open,request):null});
 }
 async function read(request,user,id){
  const row=await first('SELECT * FROM ft_agent_handoffs WHERE id=? AND owner_id=?',id,user.id);
  if(!row)fail(404,'HANDOFF_NOT_FOUND','找不到这次交接，请用生成码的账号登录。');
  return privateJSON({handoff:dto(row,request)});
 }
 async function handle(request,user){
  const match=/^\/api\/agent\/(capabilities|handoffs(?:\/([\w-]+)(?:\/(file|cover|claim))?)?)$/.exec(new URL(request.url).pathname);if(!match)return null;
  const get=request.method==='GET',post=request.method==='POST',route=match[1],id=match[2],part=match[3];
  if(route==='capabilities')return get?privateJSON({enabled:enabled()}):null;
  const known=!id?get||post:part==='claim'?post:get;if(!known)return null;
  if(!enabled())fail(503,'AGENT_PUBLISH_DISABLED','交给 Agent 暂未开放，请自己上传。');
  if(!id)return get?pending(request,user):create(request,user);
  if(part==='claim')return claim(request,user,id);
  if(part)return download(user,id,part);
  return read(request,user,id);
 }
 const missing=()=>fail(404,'HANDOFF_NOT_FOUND','找不到这次交接，请用生成码的账号登录。');
 const gone=()=>fail(410,'HANDOFF_EXPIRED','Agent 传来的作品已经过期了，请重新生成码。');
 async function download(user,id,part){
  const row=await first('SELECT * FROM ft_agent_handoffs WHERE id=? AND owner_id=?',id,user.id);
  if(!row)missing();
  if(status(row)!=='uploaded')gone();
  const key=part==='file'?row.game_key:row.cover_key;
  if(!key)(part==='cover'&&row.game_key?missing:gone)();
  const object=await bucket().get(key);
  if(!object)gone();
  return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${part==='file'?'work.html':'cover'}"`,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
 }
 // Deletes a row's objects, then forgets their keys. A failed delete keeps the keys so cleanup retries.
 async function release(row){
  const keys=[row.game_key,row.cover_key].filter(Boolean);
  try{
   if(keys.length)await bucket().delete(keys);
   await sql('UPDATE ft_agent_handoffs SET game_key=NULL,cover_key=NULL WHERE id=? AND game_key IS ? AND cover_key IS ?',row.id,row.game_key,row.cover_key).run();
  }catch{console.warn('Agent handoff objects were not released; cleanup will retry.');}
 }
 async function claim(request,user,id){
  const at=stamp();
  const changes=(await sql("UPDATE ft_agent_handoffs SET status='claimed',claimed_at=? WHERE id=? AND owner_id=? AND status='uploaded' AND keep_until>?",at,id,user.id,at).run()).meta?.changes;
  const row=await first('SELECT * FROM ft_agent_handoffs WHERE id=? AND owner_id=?',id,user.id);
  if(!row)missing();
  if(!changes){
   if(row.status==='claimed')fail(409,'HANDOFF_CLAIMED','已经在另一个页面载入了。');
   gone();
  }
  await release(row);
  return privateJSON({handoff:dto(await first('SELECT * FROM ft_agent_handoffs WHERE id=?',id),request)});
 }
 // Removes objects nobody can fetch any more (expired, claimed, replaced, locked), then rows past the record period.
 async function cleanup(){
  const at=stamp(),old=new Date(now().getTime()-AGENT_HANDOFF.recordDays*86400000).toISOString();
  const {results}=await sql("SELECT * FROM ft_agent_handoffs WHERE (game_key IS NOT NULL OR cover_key IS NOT NULL) AND (status<>'uploaded' OR keep_until<=?) ORDER BY created_at LIMIT 50",at).all();
  for(const row of results||[])await release(row);
  await sql('DELETE FROM ft_agent_handoffs WHERE id IN (SELECT id FROM ft_agent_handoffs WHERE created_at<? AND game_key IS NULL AND cover_key IS NULL ORDER BY created_at LIMIT 50)',old).run();
 }
 // Refuses a code unless its row is waiting and unexpired at `at`.
 function refuse(row,request,at){
  if(!row)fail(401,'CODE_INVALID','这个码不对。请回到 TryMe 发布页复制新的提示词。');
  if(row.status==='locked')fail(429,'TOO_MANY_ATTEMPTS','这个码失败次数太多，已经作废。请让我在发布页换一个码。');
  if(row.status==='uploaded'||row.status==='claimed')throw Object.assign(new ApiError(409,'CODE_USED','这个码已经用过了，作品已经传上去。'),{confirmUrl:confirmUrl(row,request)});
  if(row.status!=='waiting'||row.code_expires_at<=at)fail(410,'CODE_EXPIRED','这个码已经过期或换成了新码。请让我在发布页点「换一个码」，再把新码告诉你。');
 }
 // The Agent's form, checked as publication checks it. Only file and cover reach publicationArtifact, so
 // uploadId and buildId fields can never pull in another upload or build.
 async function readWork(request,owner){
  const form=await readForm(request);
  const name=requiredText(form.get('name'),'作品名',NAME_MAX),description=requiredText(form.get('desc'),'作品简介',DESC_MAX),category=form.get('category');
  if(!isPickableCategory(category))fail(422,'INVALID_CATEGORY','分类只能是 game 或 website。');
  const files=new FormData();for(const key of ['file','cover'])if(form.has(key))files.set(key,form.get(key));
  const {gameBytes,coverBytes,coverMime}=await publicationArtifact(files,'html',owner,null,null);
  return {name,description,category,filename:shortName(form.get('file').name),gameBytes,coverBytes,coverMime};
 }
 // The only route without a login: the one-time code is the credential. The code itself is never logged,
 // echoed or stored; only its hash is looked up.
 async function accept(request){
  if(!enabled())fail(503,'AGENT_PUBLISH_DISABLED','交给 Agent 暂未开放，请自己上传。');
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请用 POST 上传作品。');
  const code=/^Bearer +(.*)$/i.exec(request.headers.get('authorization')||'')?.[1];
  if(!code||!AGENT_CODE_PATTERN.test(code))refuse(null);
  const row=await first('SELECT * FROM ft_agent_handoffs WHERE code_hash=?',await hash(code));
  refuse(row,request,stamp());
  let work;
  try{work=await readWork(request,row.owner_id);}
  catch(error){
   // A 4xx after the code was accepted is the Agent's mistake and counts; the tenth locks the code.
   // Losing the count must not turn the Agent's 4xx into a 500, so a failed update is dropped.
   if(error instanceof ApiError&&error.status>=400&&error.status<500)try{await sql("UPDATE ft_agent_handoffs SET failed_attempts=failed_attempts+1,status=CASE WHEN failed_attempts+1>=? THEN 'locked' ELSE status END WHERE id=? AND status='waiting'",AGENT_HANDOFF.maxFailures,row.id).run();}catch{}
   throw error;
  }
  const gameKey=`agent-handoffs/${row.id}/${crypto.randomUUID()}.html`,coverKey=work.coverBytes?`agent-handoffs/${row.id}/${crypto.randomUUID()}.cover`:null;
  const contentHash=await hash(work.gameBytes),moment=now(),at=moment.toISOString(),keep=new Date(moment.getTime()+AGENT_HANDOFF.keepHours*3600000).toISOString(),written=[];
  let changes;
  try{
   await putObject(row.owner_id,gameKey,work.gameBytes,{httpMetadata:{contentType:'text/html'}});written.push(gameKey);
   if(coverKey){await putObject(row.owner_id,coverKey,work.coverBytes,{httpMetadata:{contentType:work.coverMime}});written.push(coverKey);}
   changes=(await sql("UPDATE ft_agent_handoffs SET status='uploaded',uploaded_at=?,keep_until=?,name=?,description=?,category=?,filename=?,game_key=?,game_bytes=?,content_hash=?,cover_key=?,cover_mime=? WHERE id=? AND status='waiting' AND code_expires_at>?",
    at,keep,work.name,work.description,work.category,work.filename,gameKey,work.gameBytes.length,contentHash,coverKey,work.coverMime,row.id,at).run()).meta?.changes;
  }catch(error){
   // A commit can succeed even if its response is lost: keep the objects if the row points at them. A failed
   // read leaves harmless orphans rather than risking the stored work.
   if(!written.length)throw error;
   const current=await first('SELECT game_key FROM ft_agent_handoffs WHERE id=?',row.id).catch(()=>undefined);
   if(current?.game_key===gameKey)return row;
   if(current!==undefined)await bucket().delete(written).catch(()=>{});
   throw error;
  }
  if(!changes){
   // Another upload won, or the code was replaced, expired or locked meanwhile. The row never returns to
   // waiting, so the re-read row is refused for the same moment.
   await bucket().delete(written).catch(()=>{});
   refuse(await first('SELECT * FROM ft_agent_handoffs WHERE id=?',row.id),request,at);
  }
  return row;
 }
 async function upload(request){
  if(new URL(request.url).pathname!=='/api/agent/upload')return null;
  try{
   const row=await accept(request);
   return privateJSON({ok:true,confirmUrl:confirmUrl(row,request),message:'已上传。请回到 TryMe 发布页检查，然后点「确认并发布」。',messageEn:englishFor('OK')},201);
  }catch(error){
   if(!(error instanceof ApiError))return privateJSON({error:{code:'INTERNAL_ERROR',message:'服务暂不可用，请保留内容后重试',messageEn:englishFor('INTERNAL_ERROR')}},500);
   return privateJSON({error:{code:error.code,message:error.message,messageEn:englishFor(error.code),...error.confirmUrl?{confirmUrl:error.confirmUrl}:{}}},error.status);
  }
 }
 return {handle,upload,cleanup};
}
