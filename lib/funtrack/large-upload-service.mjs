import {ApiError,fail,eventId} from './rules.mjs';
import {createUploadGuardrails} from './upload-guardrails.mjs';
import {UploadGuardError,uploadGuardPolicy,uploadGuardCapabilities,UPLOAD_PART_BYTES} from './upload-guardrails-policy.mjs';
import {writeUploadPart,inspectUploadedHTML} from './upload-stream.mjs';

const privateJSON=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export function createLargeUploadService({db,bucket,env=()=>({}),bodyJSON,now=()=>new Date(),writePart=writeUploadPart,inspect=inspectUploadedHTML}){
  const guard=createUploadGuardrails({db,env,now}),sql=(query,...args)=>db().prepare(query).bind(...args),first=(query,...args)=>sql(query,...args).first();
  const stamp=()=>now().toISOString(),enabled=()=>env().FUNTRACK_LARGE_UPLOAD_ENABLED==='1';
  const policy=()=>uploadGuardPolicy(env());
  const current=()=>{const p=policy();if(!p.valid||p.paused)fail(503,'UPLOAD_PAUSED','上传暂时暂停，已发布作品仍可正常访问');return p;};
  async function own(id,owner){eventId(id);const row=await first('SELECT * FROM ft_large_uploads WHERE id=? AND owner_id=?',id,owner);if(!row)fail(404,'UPLOAD_NOT_FOUND','上传记录不存在或不属于当前账号');return row;}
  const alive=row=>{if(row.expires_at<=stamp()||['cleanup','deleted'].includes(row.status))fail(410,'UPLOAD_EXPIRED','上传已过期，请重新上传');};
  async function usable(row){
    const r=await first('SELECT state FROM ft_upload_guard_reservations WHERE id=?',row.id);
    if(!['active','retained'].includes(r?.state))fail(410,'UPLOAD_EXPIRED','上传已取消或过期，请重新上传');
    if(row.status==='creating'&&row.lease_until<=stamp()){
      await guard.requestCleanup({uploadId:row.id,owner:row.owner_id});
      await sql("UPDATE ft_large_uploads SET status='cleanup' WHERE id=? AND status='creating'",row.id).run();
      fail(410,'UPLOAD_EXPIRED','上传初始化中断，请重新上传');
    }
    alive(row);
  }
  async function dto(row){return {id:row.id,size:row.byte_size,name:row.filename,status:row.status,expiresAt:row.expires_at,partBytes:UPLOAD_PART_BYTES,contentHash:row.content_hash||null,parts:(await sql('SELECT part_number FROM ft_large_upload_parts WHERE upload_id=? ORDER BY part_number',row.id).all()).results.map(x=>x.part_number)};}
  async function create(request,user){
    current();const input=await bodyJSON(request),id=eventId(input.id),size=input.size,name=input.name,parts=input.parts;
    if(typeof name!=='string'||name.length>200||!/^.+\.html?$/i.test(name)||!Number.isSafeInteger(size)||size<=0||!Array.isArray(parts)||parts.length!==Math.ceil(size/UPLOAD_PART_BYTES)||parts.length>12||parts.some(x=>typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x))||Object.keys(input).some(x=>!['id','name','size','parts'].includes(x)))fail(422,'INVALID_UPLOAD','请选择有效的 HTML 文件');
    const manifest=JSON.stringify(parts),existing=await first('SELECT * FROM ft_large_uploads WHERE id=?',id);
    if(existing){if(existing.owner_id!==user.id)fail(404,'UPLOAD_NOT_FOUND','上传记录不存在');if(existing.byte_size!==size||existing.manifest_json!==manifest)fail(409,'UPLOAD_CONFLICT','文件内容已变化，请重新上传');await usable(existing);return privateJSON(await dto(existing));}
    const reservation=await guard.reserve({uploadId:id,owner:user.id,bytes:size});if(reservation.state!=='active'||reservation.expiresAt<=stamp())fail(410,'UPLOAD_EXPIRED','上传已过期，请重新上传');
    const at=stamp(),key='games/uploads/'+id+'.html',lease=crypto.randomUUID();
    const inserted=await sql("INSERT OR IGNORE INTO ft_large_uploads(id,owner_id,filename,byte_size,manifest_json,object_key,status,lease_token,lease_until,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,'creating',?,?,?,?,?)",id,user.id,name,size,manifest,key,lease,new Date(now().getTime()+120000).toISOString(),reservation.expiresAt,at,at).run();
    if(!inserted.meta?.changes){const saved=await own(id,user.id);if(saved.manifest_json!==manifest||saved.byte_size!==size)fail(409,'UPLOAD_CONFLICT','文件内容已变化，请重新上传');await usable(saved);return privateJSON(await dto(saved));}
    let multipart;
    try{
      multipart=await bucket().createMultipartUpload(key,{httpMetadata:{contentType:'text/html; charset=utf-8'},customMetadata:{uploadId:id,ownerId:user.id}});
      await sql("UPDATE ft_large_uploads SET multipart_id=?,status='uploading',lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND status='creating' AND lease_token=?",multipart.uploadId,stamp(),id,lease).run();
      const saved=await own(id,user.id);if(saved.multipart_id!==multipart.uploadId)throw Error('Upload initialization interrupted');
      return privateJSON(await dto(saved),201);
    }catch(error){
      // A lost D1 response must not abort an initialized upload that did commit.
      const saved=await own(id,user.id);if(multipart&&saved.multipart_id===multipart.uploadId&&saved.status==='uploading')return privateJSON(await dto(saved),201);
      if(multipart)await multipart.abort();
      await guard.requestCleanup({uploadId:id,owner:user.id});throw error;
    }
  }
  async function part(request,user,id,number){
    const p=current();let row=await own(id,user.id);alive(row);if(p.largePaused&&row.byte_size>16*1024*1024)fail(503,'LARGE_UPLOAD_PAUSED','大文件上传暂时暂停，请稍后重试');
    if(row.status!=='uploading')fail(409,'UPLOAD_BUSY','文件正在准备或校验，请稍后重试');
    const manifest=JSON.parse(row.manifest_json),expected=manifest[number-1];
    if(!Number.isInteger(number)||number<1||!expected)fail(422,'UPLOAD_PART_INVALID','上传分片编号无效');
    const previous=await first('SELECT etag FROM ft_large_upload_parts WHERE upload_id=? AND part_number=?',id,number);
    if(previous){await request.body?.cancel();return privateJSON({partNumber:number,complete:true});}
    const bytes=Math.min(UPLOAD_PART_BYTES,row.byte_size-(number-1)*UPLOAD_PART_BYTES);
    const declared=request.headers.get('content-length');if(declared!==null&&Number(declared)!==bytes)fail(413,'UPLOAD_PART_SIZE','上传分片大小不符');
    const {lease}=await guard.acquirePart({uploadId:id,owner:user.id,partNumber:number,bytes});
    try{
      row=await own(id,user.id);alive(row);if(row.status!=='uploading')fail(409,'UPLOAD_BUSY','文件正在校验，请稍后重试');
      if(await first('SELECT etag FROM ft_large_upload_parts WHERE upload_id=? AND part_number=?',id,number)){await request.body?.cancel();return privateJSON({partNumber:number,complete:true});}
      const multipart=bucket().resumeMultipartUpload(row.object_key,row.multipart_id);
      const result=await writePart(request.body,bytes,expected,stream=>multipart.uploadPart(number,stream));
      await sql(`INSERT OR IGNORE INTO ft_large_upload_parts(upload_id,part_number,etag,byte_size) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM ft_large_uploads WHERE id=? AND status='uploading') AND EXISTS(SELECT 1 FROM ft_upload_guard_reservations WHERE id=? AND state='active')`,id,number,result.etag,bytes,id,id).run();
      if(!await first('SELECT etag FROM ft_large_upload_parts WHERE upload_id=? AND part_number=?',id,number))fail(410,'UPLOAD_EXPIRED','上传已取消或过期');
      return privateJSON({partNumber:number,complete:true});
    }finally{await guard.releasePart({uploadId:id,owner:user.id,lease});}
  }
  async function complete(user,id){
    const p=current();let row=await own(id,user.id);alive(row);if(p.largePaused&&row.byte_size>16*1024*1024)fail(503,'LARGE_UPLOAD_PAUSED','大文件上传暂时暂停，请稍后重试');if(row.status==='ready')return privateJSON(await dto(row));
    const parts=(await sql('SELECT part_number,etag FROM ft_large_upload_parts WHERE upload_id=? ORDER BY part_number',id).all()).results;
    if(parts.length!==Math.ceil(row.byte_size/UPLOAD_PART_BYTES))fail(409,'UPLOAD_INCOMPLETE','还有分片未完成，请继续上传');
    const token=crypto.randomUUID(),at=stamp();
    const lock=await sql(`UPDATE ft_large_uploads SET status='verifying',lease_token=?,lease_until=?,updated_at=? WHERE id=? AND (status='uploading' OR (status='verifying' AND lease_until<?)) AND NOT EXISTS(SELECT 1 FROM ft_upload_guard_parts WHERE upload_id=?) AND EXISTS(SELECT 1 FROM ft_upload_guard_reservations WHERE id=? AND state='active' AND expires_at>?)`,token,new Date(now().getTime()+120000).toISOString(),at,id,at,id,id,at).run();
    if(!lock.meta?.changes)fail(409,'UPLOAD_BUSY','文件正在上传或校验，请稍后重试');
    try{
      let object=await bucket().head(row.object_key);
      if(!object)await bucket().resumeMultipartUpload(row.object_key,row.multipart_id).complete(parts.map(p=>({partNumber:p.part_number,etag:p.etag})));
      object=await bucket().get(row.object_key);
      if(object?.customMetadata?.uploadId!==id)fail(422,'UPLOAD_OBJECT_CHANGED','上传文件校验失败');
      const hash=await inspect(object,row.byte_size);
      await sql(`UPDATE ft_large_uploads SET status='ready',content_hash=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND status='verifying' AND lease_token=? AND EXISTS(SELECT 1 FROM ft_upload_guard_reservations WHERE id=? AND state='active' AND expires_at>?)`,hash,stamp(),id,token,id,stamp()).run();
      row=await own(id,user.id);if(row.status!=='ready')fail(410,'UPLOAD_EXPIRED','上传已取消或过期');
      return privateJSON(await dto(row));
    }catch(error){
      // Integrity failures cannot be retried into a valid publication.
      if(error instanceof ApiError&&error.status===422)await guard.requestCleanup({uploadId:id,owner:user.id});
      else await sql("UPDATE ft_large_uploads SET lease_until=? WHERE id=? AND status='verifying' AND lease_token=?",stamp(),id,token).run();
      throw error;
    }
  }
  async function artifact(id,owner){
    if(!enabled())fail(503,'LARGE_UPLOAD_DISABLED','上传功能暂不可用，请稍后重试');current();
    const row=await own(id,owner),reservation=await first('SELECT state FROM ft_upload_guard_reservations WHERE id=?',id);
    if(row.status!=='ready'||!['active','retained'].includes(reservation?.state))fail(409,'UPLOAD_NOT_READY','请等待文件上传校验完成');
    if(reservation.state!=='retained')alive(row);
    return {uploadId:id,gameKey:row.object_key,contentHash:row.content_hash,gameSize:row.byte_size,uploadExpiresAt:row.expires_at};
  }
  async function publicationStatements(id,owner,versionId){
    await artifact(id,owner);
    return [sql(`UPDATE ft_large_uploads SET status=CASE WHEN status='ready' AND EXISTS(SELECT 1 FROM ft_work_versions WHERE id=? AND game_key=ft_large_uploads.object_key) THEN status ELSE 'publication_conflict' END WHERE id=? AND owner_id=?`,versionId,id,owner),await guard.publicationStatement({uploadId:id,owner})];
  }
  async function cancel(user,id){await own(id,user.id);await guard.requestCleanup({uploadId:id,owner:user.id});return privateJSON({cancelled:true});}
  async function cleanup(){
    if(!enabled())return {cleaned:0};
    await sql("UPDATE ft_upload_guard_reservations SET state='cleanup' WHERE state='active' AND expires_at<=?",stamp()).run();
    const candidates=(await sql("SELECT u.* FROM ft_large_uploads u JOIN ft_upload_guard_reservations r ON r.id=u.id WHERE r.state='cleanup' AND u.status<>'deleted' ORDER BY u.expires_at LIMIT 20").all()).results;
    let cleaned=0;
    for(const row of candidates){
      try{
        // The reservation was fenced first, so publication's transaction now fails.
        if(await first('SELECT id FROM ft_work_versions WHERE game_key=? LIMIT 1',row.object_key))continue;
        if(row.status==='creating'&&row.lease_until>stamp())continue;
        await sql("UPDATE ft_large_uploads SET status='cleanup' WHERE id=?",row.id).run();
        const object=await bucket().head(row.object_key);
        if(!object&&row.multipart_id){
          try{await bucket().resumeMultipartUpload(row.object_key,row.multipart_id).abort();}
          catch(error){if(!/NoSuchUpload|multipart upload.*(?:not found|does not exist)/i.test(String(error)))throw error;}
        }
        await guard.confirmMultipartAborted({uploadId:row.id,owner:row.owner_id});
        await bucket().delete(row.object_key);
        if(await bucket().head(row.object_key))throw Error('Object still exists');
        await guard.confirmDeleted({uploadId:row.id,owner:row.owner_id});
        await sql("UPDATE ft_large_uploads SET status='deleted',updated_at=? WHERE id=?",stamp(),row.id).run();cleaned++;
      }catch{console.warn('Upload cleanup deferred; reservation retained.');}
    }
    return {cleaned};
  }
  // What the publish page is told it may upload. Other upload routes that must agree with the page read it here.
  async function capabilities(){
    const p=policy();let ready=false;
    if(enabled())try{ready=(await first("SELECT ready FROM ft_upload_guard_inventory WHERE owner_id='*'"))?.ready===1;}catch{}
    return {...uploadGuardCapabilities(p,{largeRouteReady:enabled()&&ready}),enabled:enabled()&&ready,partBytes:UPLOAD_PART_BYTES};
  }
  async function handle(request,user){
    const path=new URL(request.url).pathname;
    if(path==='/api/uploads/capabilities'&&request.method==='GET')return privateJSON({uploads:await capabilities()});
    const match=/^\/api\/uploads(?:\/([\w-]+)(?:\/(complete|cancel|parts)(?:\/(\d+))?)?)?$/.exec(path);if(!match)return null;
    if(!enabled())fail(503,'LARGE_UPLOAD_DISABLED','上传功能尚未开放，请刷新页面');
    try{
      if(request.method==='POST'&&!match[1])return await create(request,user);
      if(request.method==='GET'&&match[1]&&!match[2]){const row=await own(match[1],user.id);await usable(row);return privateJSON(await dto(row));}
      if(request.method==='POST'&&match[2]==='parts'&&match[3])return await part(request,user,match[1],Number(match[3]));
      if(request.method==='POST'&&match[2]==='complete'&&!match[3])return await complete(user,match[1]);
      if(request.method==='POST'&&match[2]==='cancel'&&!match[3])return await cancel(user,match[1]);
      fail(405,'METHOD_NOT_ALLOWED','不支持该上传请求');
    }catch(error){
      if(error instanceof UploadGuardError)return new Response(JSON.stringify({error:{code:error.code,message:error.status===429?'上传额度或并发已达上限，请稍后重试':'上传暂不可用，请稍后重试'}}),{status:error.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...(error.retryAfter?{'Retry-After':String(error.retryAfter)}:{})}});
      throw error;
    }
  }
  return {handle,artifact,publicationStatements,cleanup,guard,enabled,capabilities};
}
