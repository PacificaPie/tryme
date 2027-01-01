import {ApiError,fail,requiredText,coverType} from './rules.mjs';
import {gameDevices} from './discovery-service.mjs';
import {publicationArtifact} from './publication-artifact.mjs';
import {NAME_MAX,DESC_MAX,HTML_MAX_BYTES,COVER_MAX_BYTES,MULTIPART_OVERHEAD_BYTES} from './limits.mjs';
import {readMultipart} from './multipart-stream.mjs';
import {inspectUploadedHTML} from './upload-stream.mjs';
import {AGENT_HANDOFF,AGENT_CODE_PATTERN} from '../../public/agent-handoff-rules.js';
import {isPickableCategory} from '../../public/work-categories.js';

const privateJSON=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
// The same 200-character cap as a large upload's name, keeping the .html or .htm ending the name was checked for.
const shortName=name=>{if(name.length<=200)return name;const ending=/\.html?$/i.exec(name)?.[0]||'';return name.slice(0,200-ending.length)+ending;};
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
// What a streamed upload form is read for: these fields as text (a cover or file sent as text is refused as such), and no more parts than this in all.
const FORM_TEXTS=['name','desc','category','devices','cover','portrait','file'],FORM_PARTS=16;
// An object under this service's prefix that no record points at is deleted once it is this old: no request that stored it can still be running.
// One sweep reads at most SWEEP_KEYS of them.
const ORPHAN_MS=60*60*1000,PREFIX='agent-handoffs/',SWEEP_KEYS=500;
const UNSTATED_ENGLISH='A larger file was not taken because this request did not state its length, so it was read as a small upload. Upload with curl -F exactly as the prompt shows; curl states the length of what it sends.';
const joined=chunks=>{const out=new Uint8Array(chunks.reduce((size,chunk)=>size+chunk.length,0));let at=0;for(const chunk of chunks){out.set(chunk,at);at+=chunk.length;}return out;};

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
 BODY_TOO_LARGE:'The request is too large. Keep the HTML and the cover within their size limits, and upload with curl -F so that the request states its length.',
 INVALID_FIELD:'A text field is missing, not text, or the wrong length. Send name and desc as non-empty text within their length limits.',
 INVALID_CATEGORY:'Only games are accepted. Set category to game.',
 FILE_REQUIRED:'No HTML file was attached. Send it as a form file field named file.',
 HTML_TOO_LARGE:'The HTML file is empty or larger than 16 MiB. Pack it into one smaller self-contained file.',
 INVALID_HTML:'The file must be one complete, self-contained HTML document in UTF-8, named *.html and sent with type text/html.',
 COVER_TOO_LARGE:'The cover image is larger than 4 MiB. Send a smaller PNG, JPEG or WebP, or leave the cover out.',
 INVALID_DEVICES:'Use desktop, mobile or both for a game. Only mobile and both accept a portrait. Omit devices and portrait for websites.',
 INVALID_COVER:'The cover must be a real PNG, JPEG or WebP file sent as a form file field named cover or portrait, with a matching ;type=. Fix it or leave the cover out.',
 UPLOAD_PART_SIZE:'The file is too large for this upload. Pack it into a smaller single HTML file.',
 UPLOAD_PAUSED:'Uploads are paused right now. Try again later.',
 LARGE_UPLOAD_PAUSED:'Uploads of large files are paused right now. Try again later.',
 UPLOAD_BUSY:'Other large uploads are being received right now. Wait a minute, then send the same upload again.',
 LARGE_UPLOAD_DISABLED:'Uploads of large files are unavailable right now. Try again later.',
 UPLOAD_SIZE_INVALID:'The file is over the upload size limit. Pack it into a smaller HTML file.',
 UPLOAD_EXPIRED:'The upload took too long and was dropped. Send the same upload again.',
 UPLOAD_OBJECT_CHANGED:'The file did not arrive whole. Send the same upload again.',
 UPLOAD_CONFIG_INVALID:'Uploads are unavailable right now. Try again later.',
 UPLOAD_SIZE_LIMIT:'The file is over the upload size limit. Pack it into a smaller HTML file.',
 UPLOAD_BUDGET_LIMIT:'The upload quota is used up. Try again later, or ask the creator to free up space.',
 UPLOAD_INVENTORY_UNVERIFIED:'Upload storage is being checked. Try again in a minute.',
 UPLOAD_RETRY_EXHAUSTED:'Too many upload attempts. Wait a while, then try again.',
 UPLOAD_STATE_CONFLICT:'Another upload is in progress. Wait a moment, then try again.',
 INTERNAL_ERROR:'The service is unavailable. Wait a moment and send the same upload again.'
});
const englishFor=code=>UPLOAD_ENGLISH[code]||GENERIC_ENGLISH;

function deviceSelection(category,value,portrait){
 const devices=gameDevices(category,value);
 if(portrait&&devices!=='mobile'&&devices!=='both')fail(422,'INVALID_DEVICES','手机封面仅适用于支持手机的游戏。');
 return devices;
}
function portraitFields(bytes,type){
 if(!bytes?.length)fail(422,'INVALID_COVER','封面须为图片文件');
 return {portraitBytes:bytes,portraitMime:coverType(bytes,type)};
}

// maxHtmlBytes: the largest HTML file the publish page may upload right now. Above the 16 MiB a buffered form
// holds, an upload is read as it arrives and stored through openObject (storage-budget.mjs); without both, 16 MiB stays the limit.
export function createAgentHandoffService({db,bucket,putObject,openObject,readForm,hash,enabled,origin,maxHtmlBytes=async()=>HTML_MAX_BYTES,inspect=inspectUploadedHTML,now=()=>new Date(),randomBytes=n=>crypto.getRandomValues(new Uint8Array(n))}) {
 const sql=(query,...values)=>db().prepare(query).bind(...values), first=(query,...values)=>sql(query,...values).first(), stamp=()=>now().toISOString();
 function status(row){
  const at=stamp();
  if(row.status==='waiting'&&row.code_expires_at<=at)return 'expired';
  if(row.status==='uploaded'&&row.keep_until<=at)return 'expired';
  return row.status;
 }
 const confirmUrl=(row,request)=>origin(request)+'/site.html#/publish?agent='+row.id;
 const dto=(row,request)=>({id:row.id,status:status(row),codeExpiresAt:row.code_expires_at,keepUntil:row.keep_until,name:row.name,desc:row.description,category:row.category,filename:row.filename,hasCover:Boolean(row.cover_key),coverMime:row.cover_mime,devices:row.devices,hasPortrait:Boolean(row.portrait_key),alreadyPublished:Boolean(row.published),portraitMime:row.portrait_mime,confirmUrl:confirmUrl(row,request)});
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
 const publishedVersion=`EXISTS (
      SELECT 1 FROM ft_works w JOIN ft_work_versions v ON v.work_id=w.id
      WHERE w.author_id=h.owner_id AND w.source='html' AND w.archived_at IS NULL
        AND v.content_hash=h.content_hash
    )`;
 async function pending(request,user){
  const at=stamp();
  // Another handoff (or a manual upload) may already have published these bytes.
  // Filter before LIMIT so a different, still outstanding upload remains reachable.
  const row=await first(`SELECT h.* FROM ft_agent_handoffs h
    WHERE h.owner_id=? AND h.status='uploaded' AND h.keep_until>?
    AND NOT ${publishedVersion} ORDER BY h.uploaded_at DESC,h.rowid DESC LIMIT 1`,user.id,at);
  const open=await first("SELECT * FROM ft_agent_handoffs WHERE owner_id=? AND status='waiting' AND code_expires_at>? ORDER BY created_at DESC,rowid DESC LIMIT 1",user.id,at);
  return privateJSON({pending:row?dto(row,request):null,waiting:open?dto(open,request):null});
 }
 async function read(request,user,id){
  const row=await first(`SELECT h.*, CASE WHEN h.status='uploaded' THEN ${publishedVersion} ELSE 0 END AS published
    FROM ft_agent_handoffs h WHERE h.id=? AND h.owner_id=?`,id,user.id);
  if(!row)fail(404,'HANDOFF_NOT_FOUND','找不到这次交接，请用生成码的账号登录。');
  return privateJSON({handoff:dto(row,request)});
 }
 async function handle(request,user){
  const match=/^\/api\/agent\/(capabilities|handoffs(?:\/([\w-]+)(?:\/(file|cover|portrait|claim))?)?)$/.exec(new URL(request.url).pathname);if(!match)return null;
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
  const key=part==='file'?row.game_key:part==='portrait'?row.portrait_key:row.cover_key;
  if(!key)(part!=='file'&&row.game_key?missing:gone)();
  const object=await bucket().get(key);
  if(!object)gone();
  return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${part==='file'?'work.html':part}"`,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
 }
 // Deletes a row's objects, then forgets their keys. A failed delete keeps the keys so cleanup retries.
 async function release(row){
  const keys=[row.game_key,row.cover_key,row.portrait_key].filter(Boolean);
  try{
   if(keys.length)await bucket().delete(keys);
   await sql('UPDATE ft_agent_handoffs SET game_key=NULL,cover_key=NULL,portrait_key=NULL WHERE id=? AND game_key IS ? AND cover_key IS ? AND portrait_key IS ?',row.id,row.game_key,row.cover_key,row.portrait_key).run();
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
 // Objects under the prefix that no record points at: a request stopped after storing and before recording
 // (the Agent's connection closed and the Worker was stopped, or the database failed just then). Nothing
 // reads them and no record would ever delete them. Their storage charge is released by the storage cleanup
 // once they are gone. An object is left alone while it is under an hour old, and while the code it was
 // uploaded with can still succeed: an upload with that code may be under way, its file stored and the
 // rest of its form still arriving.
 // Listed four times an hour rather than every minute. Each sweep begins at a different place under the
 // prefix (the place follows the clock, so nothing is kept between runs) and comes round to the beginning,
 // so a prefix that holds more than one sweep reads is still covered within a day.
 async function sweep(){
  const moment=now();
  if(moment.getUTCMinutes()%15)return;
  const at=moment.toISOString(),before=new Date(moment.getTime()-ORPHAN_MS),start=PREFIX+(Math.floor(moment.getTime()/900000)%256).toString(16).padStart(2,'0');
  // The handoff an object belongs to is in its key, so its record is one lookup by id, made once per handoff.
  const records=new Map();
  const record=async id=>{if(!records.has(id))records.set(id,await first('SELECT status,code_expires_at,game_key,cover_key,portrait_key FROM ft_agent_handoffs WHERE id=?',id));return records.get(id);};
  let read=0;
  // Reads on from `from` (or from the beginning). true: there was more than this sweep reads.
  async function pass(from,until){
   let cursor;
   do{
    const page=await bucket().list({prefix:PREFIX,limit:100,...cursor?{cursor}:from?{startAfter:from}:{}});
    for(const object of page.objects){
     if(until&&object.key>until)return false;
     read++;
     if(!(object.uploaded<=before))continue;
     const row=await record(object.key.slice(PREFIX.length).split('/')[0]);
     if(row&&(row.game_key===object.key||row.cover_key===object.key||row.portrait_key===object.key))continue;
     if(row&&row.status==='waiting'&&row.code_expires_at>at)continue;
     await bucket().delete(object.key);
    }
    cursor=page.truncated?page.cursor:undefined;
   }while(cursor&&read<SWEEP_KEYS);
   return Boolean(cursor);
  }
  if(!await pass(start))await pass(null,start);
 }
 async function cleanup(){
  const at=stamp(),old=new Date(now().getTime()-AGENT_HANDOFF.recordDays*86400000).toISOString();
  const {results}=await sql("SELECT * FROM ft_agent_handoffs WHERE (game_key IS NOT NULL OR cover_key IS NOT NULL OR portrait_key IS NOT NULL) AND (status<>'uploaded' OR keep_until<=?) ORDER BY created_at LIMIT 50",at).all();
  for(const row of results||[])await release(row);
  await sql('DELETE FROM ft_agent_handoffs WHERE id IN (SELECT id FROM ft_agent_handoffs WHERE created_at<? AND game_key IS NULL AND cover_key IS NULL AND portrait_key IS NULL ORDER BY created_at LIMIT 50)',old).run();
  try{await sweep();}catch{console.warn('Agent handoff orphan sweep deferred.');}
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
  const form=await readForm(request,HTML_MAX_BYTES+2*COVER_MAX_BYTES+MULTIPART_OVERHEAD_BYTES);
  for(const field of ['devices','cover','portrait'])if(form.getAll(field).length>1)fail(400,'INVALID_FORM','上传表单无效');
  const name=requiredText(form.get('name'),'作品名',NAME_MAX),description=requiredText(form.get('desc'),'作品简介',DESC_MAX),category=form.get('category')??'game';
  if(!isPickableCategory(category))fail(422,'INVALID_CATEGORY','现在仅支持游戏，请填写 game。');
  const files=new FormData();for(const key of ['file','cover'])if(form.has(key))files.set(key,form.get(key));
  const {gameBytes,coverBytes,coverMime}=await publicationArtifact(files,'html',owner,null,null);
  const portrait=form.get('portrait'),devices=deviceSelection(category,form.get('devices'),portrait!==null);
  if(portrait!==null&&typeof portrait==='string')fail(422,'INVALID_COVER','封面须为图片文件');
  if(portrait?.size>COVER_MAX_BYTES)fail(413,'COVER_TOO_LARGE','封面须在 4 MiB 以内');
  const vertical=portrait?portraitFields(new Uint8Array(await portrait.arrayBuffer()),portrait.type):{};
  return {name,description,category,devices,filename:shortName(form.get('file').name),gameBytes,coverBytes,coverMime,...vertical};
 }
 // A form too large to hold whole (multipart-stream.mjs reads it as it arrives). The HTML file goes to storage a
 // part at a time and is never in memory; the texts and the covers are small and are kept. The checks are
 // readWork's, in its order, made once the form has been read; the file is inspected where it was stored, the
 // way a large upload from the page is. A refused or broken-off upload leaves nothing stored.
 async function readLargeWork(request,row,cap,declared){
  if(declared>cap+2*COVER_MAX_BYTES+MULTIPART_OVERHEAD_BYTES)fail(413,'BODY_TOO_LARGE','请求内容过大');
  const key=`${PREFIX}${row.id}/${crypto.randomUUID()}.html`,megabytes=Math.floor(cap/1000000),texts=new Map(),malformed=()=>fail(400,'INVALID_FORM','上传表单无效');
  const tooLarge=()=>{throw Object.assign(new ApiError(413,'HTML_TOO_LARGE',`HTML 文件不能为空，且必须在 ${megabytes} MB 以内`),{messageEn:`The HTML file is empty or larger than ${megabytes} MB (1 MB is 1,000,000 bytes). Pack it into one smaller self-contained file.`});};
  let file=null,writer=null,stored=false,spare=0,parts=0;
  const images=new Map();
  const checkedTexts=()=>{
   const name=requiredText(texts.get('name'),'作品名',NAME_MAX),description=requiredText(texts.get('desc'),'作品简介',DESC_MAX),category=texts.get('category')??'game';
   if(!isPickableCategory(category))fail(422,'INVALID_CATEGORY','现在仅支持游戏，请填写 game。');
   return {name,description,category};
  };
  try{
   await readMultipart(request.body,request.headers.get('content-type'),(part,offset)=>{
    // An upload has up to seven fields. A few more are passed over; a form that keeps adding parts is not an upload.
    if(++parts>FORM_PARTS)malformed();
    if(part.name==='file'&&part.filename!==undefined){
     if(file)malformed();
     // What is known before the file's bytes is checked before any of them is stored or charged to the
     // creator. The prompt's command sends the three texts first, so a wrong text is refused here; a form
     // that sends them after the file has them checked at the end. A text field called file ahead of the
     // file is what a buffered form reads as the file, and so is no file.
     if(['name','desc','category'].every(key=>texts.has(key)))checkedTexts();
     if(texts.has('file'))fail(422,'FILE_REQUIRED','请选择 HTML 文件');
     if(part.type!=='text/html'||!/\.html?$/i.test(part.filename))fail(415,'INVALID_HTML','请选择 text/html 类型的 HTML 文件');
     file={name:part.filename,type:part.type,size:0};
     return {
      // Reserved when the first bytes arrive: what is left of the request is the most the file can be.
      async write(bytes){file.size+=bytes.length;if(file.size>cap)tooLarge();writer??=await openObject(row.owner_id,key,Math.min(cap,declared-offset),{httpMetadata:{contentType:'text/html'}});await writer.write(bytes);},
      async end(){if(writer){await writer.close();stored=true;}},
     };
    }
    if(part.name==='devices'&&(part.filename!==undefined||texts.has(part.name)))malformed();
    if(part.name==='cover'||part.name==='portrait'){
     if(images.has(part.name)||texts.has(part.name))malformed();
    }
    if((part.name==='cover'||part.name==='portrait')&&part.filename!==undefined){
     const cover={type:part.type,size:0,chunks:[]};
     images.set(part.name,cover);
     return {write(bytes){cover.size+=bytes.length;if(cover.size>COVER_MAX_BYTES)fail(413,'COVER_TOO_LARGE','封面须在 4 MiB 以内');cover.chunks.push(bytes.slice());},end(){}};
    }
    // The texts, and anything else a form may carry: together no more than a form's overhead. Only the fields
    // an upload has are kept, the first of each.
    const kept=part.filename===undefined&&FORM_TEXTS.includes(part.name)&&!texts.has(part.name),chunks=[];
    return {write(bytes){spare+=bytes.length;if(spare>MULTIPART_OVERHEAD_BYTES)fail(413,'BODY_TOO_LARGE','请求内容过大');if(kept)chunks.push(bytes.slice());},
     end(){if(kept)texts.set(part.name,new TextDecoder().decode(joined(chunks)));}};
   },{maxBytes:declared});
   const {name,description,category}=checkedTexts();
   if(!file)fail(422,'FILE_REQUIRED','请选择 HTML 文件');
   if(!stored)tooLarge();
   const contentHash=await inspect(await bucket().get(key),file.size);
   const cover=images.get('cover'),portrait=images.get('portrait');
   const devices=deviceSelection(category,texts.get('devices'),!!portrait);
   if(texts.get('cover')||texts.has('portrait'))fail(422,'INVALID_COVER','封面须为图片文件');
   const coverBytes=cover?.size?joined(cover.chunks):null,coverMime=coverBytes?coverType(coverBytes,cover.type):null;
   return {name,description,category,filename:shortName(file.name),gameKey:key,gameSize:file.size,contentHash,coverBytes,coverMime,devices,...(portrait?portraitFields(joined(portrait.chunks),portrait.type):{})};
  }catch(error){
   // Gives up a write still under way (no object, no storage charge); one already stored is deleted.
   await writer?.discard();
   if(stored)await bucket().delete(key).catch(()=>{});
   throw error;
  }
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
  let work,unstated=false;
  try{
   // A request of more than 16 MiB cannot be a buffered form. Where the page may upload more than that, it is
   // read as it arrives; curl states the length of what it sends, and a request that does not is a buffered form.
   const cap=openObject?await maxHtmlBytes():HTML_MAX_BYTES,declared=Number(request.headers.get('content-length'));
   unstated=cap>HTML_MAX_BYTES&&!(Number.isSafeInteger(declared)&&declared>0);
   work=cap>HTML_MAX_BYTES&&Number.isSafeInteger(declared)&&declared>HTML_MAX_BYTES?await readLargeWork(request,row,cap,declared):await readWork(request,row.owner_id);
  }catch(error){
   // Too large for a buffered form only because the request did not say how long it is: the Agent is told so.
   if(unstated&&error instanceof ApiError&&['HTML_TOO_LARGE','BODY_TOO_LARGE'].includes(error.code))error.messageEn=englishFor(error.code)+' '+UNSTATED_ENGLISH;
   // A 4xx after the code was accepted is the Agent's mistake and counts; the tenth locks the code. A 429 is
   // the creator's upload budget, not a mistake, and does not count.
   // Losing the count must not turn the Agent's 4xx into a 500, so a failed update is dropped.
   if(error instanceof ApiError&&error.status>=400&&error.status<500&&error.status!==429)try{await sql("UPDATE ft_agent_handoffs SET failed_attempts=failed_attempts+1,status=CASE WHEN failed_attempts+1>=? THEN 'locked' ELSE status END WHERE id=? AND status='waiting'",AGENT_HANDOFF.maxFailures,row.id).run();}catch{}
   throw error;
  }
  // A large work is already stored under its key, with its size and hash; a small one is stored now.
  const large=Boolean(work.gameKey),gameKey=large?work.gameKey:`agent-handoffs/${row.id}/${crypto.randomUUID()}.html`,coverKey=work.coverBytes?`agent-handoffs/${row.id}/${crypto.randomUUID()}.cover`:null;
  const portraitKey=work.portraitBytes?`agent-handoffs/${row.id}/${crypto.randomUUID()}.portrait`:null;
  const contentHash=large?work.contentHash:await hash(work.gameBytes),gameSize=large?work.gameSize:work.gameBytes.length;
  const moment=now(),at=moment.toISOString(),keep=new Date(moment.getTime()+AGENT_HANDOFF.keepHours*3600000).toISOString(),written=large?[gameKey]:[];
  let changes;
  try{
   if(!large){await putObject(row.owner_id,gameKey,work.gameBytes,{httpMetadata:{contentType:'text/html'}});written.push(gameKey);}
   if(coverKey){await putObject(row.owner_id,coverKey,work.coverBytes,{httpMetadata:{contentType:work.coverMime}});written.push(coverKey);}
   if(portraitKey){await putObject(row.owner_id,portraitKey,work.portraitBytes,{httpMetadata:{contentType:work.portraitMime}});written.push(portraitKey);}
   changes=(await sql("UPDATE ft_agent_handoffs SET status='uploaded',uploaded_at=?,keep_until=?,name=?,description=?,category=?,filename=?,game_key=?,game_bytes=?,content_hash=?,cover_key=?,cover_mime=?,devices=?,portrait_key=?,portrait_mime=? WHERE id=? AND status='waiting' AND code_expires_at>?",
    at,keep,work.name,work.description,work.category,work.filename,gameKey,gameSize,contentHash,coverKey,work.coverMime,work.devices,portraitKey,work.portraitMime??null,row.id,at).run()).meta?.changes;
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
   return privateJSON({error:{code:error.code,message:error.message,messageEn:error.messageEn||englishFor(error.code),...error.confirmUrl?{confirmUrl:error.confirmUrl}:{}}},error.status);
  }
 }
 return {handle,upload,cleanup};
}
