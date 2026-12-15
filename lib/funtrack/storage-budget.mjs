import {createUploadGuardrails} from './upload-guardrails.mjs';
import {UploadGuardError,uploadGuardPolicy,UPLOAD_PART_BYTES} from './upload-guardrails-policy.mjs';
import {ApiError} from './rules.mjs';

// All the existing single-object writers are bounded (at most 16 MiB). Charge
// them alongside multipart uploads, including generated media and build output.
// Ambiguous/failed writes retain their bytes: uncertainty never grants capacity.
// One writer is not bounded that way: open() stores a single larger object as it
// arrives, under the same reservation, and settles its own unfinished writes.
export function createStorageBudget({db,bucket,env=()=>({}),now=()=>new Date()}){
  const enabled=()=>env().FUNTRACK_UPLOAD_GUARDRAILS_ENABLED==='1'||env().FUNTRACK_LARGE_UPLOAD_ENABLED==='1';
  const guard=createUploadGuardrails({db,env,now}),sql=(q,...v)=>db().prepare(q).bind(...v);
  async function put(owner,key,bytes,options){
    if(!enabled())return bucket().put(key,bytes,options);
    const size=bytes.byteLength;
    if(!Number.isSafeInteger(size)||size<1||size>16*1024*1024)throw new ApiError(413,'UPLOAD_PART_SIZE','请通过分片上传较大的文件');
    const id='object:'+crypto.randomUUID(),at=now().toISOString();
    try{
      await guard.reserve({uploadId:id,owner,bytes:size,admissionBytes:options?.httpMetadata?.contentType?.startsWith('text/html')?size:1});
      await sql('INSERT INTO ft_storage_writes(id,object_key,succeeded,created_at) VALUES(?,?,0,?)',id,key,at).run();
    }catch(error){
      if(error instanceof UploadGuardError)throw new ApiError(error.status,error.code,'上传额度或并发已达上限，请稍后重试');
      throw error;
    }
    let succeeded=false;
    try{const result=await bucket().put(key,bytes,options);succeeded=true;return result;}
    finally{
      // A write can have committed even when the response was lost. Hold its
      // budget, but release its concurrency slot. D1 outages keep it reserved.
      await db().batch([
        sql('UPDATE ft_storage_writes SET succeeded=? WHERE id=?',succeeded?1:0,id),
        sql("UPDATE ft_upload_guard_reservations SET state='retained' WHERE id=? AND state IN ('active','cleanup')",id),
      ]);
    }
  }
  // One object larger than the bounded writers hold, stored while its bytes arrive: at most one part (8 MiB)
  // is in memory, never the object. `bytes` is the most it may be; that much is reserved and charged before
  // anything is stored, so a streamed write passes the same budgets, pauses and size limit as a multipart upload.
  //   write(piece)  takes the next bytes; a full part goes to R2 before more is taken
  //   close()       stores the object and records it; answers {size}
  //   discard()     gives the write up: no object is left and its storage charge is released
  // A write that is neither closed nor discarded (the Worker stopped) is settled by cleanup() below.
  async function open(owner,key,bytes,options){
    if(!enabled())throw new ApiError(503,'LARGE_UPLOAD_DISABLED','分片上传尚未开放');
    const id='object:stream:'+crypto.randomUUID();
    try{
      await guard.reserve({uploadId:id,owner,bytes});
      await sql('INSERT INTO ft_storage_writes(id,object_key,succeeded,created_at) VALUES(?,?,0,?)',id,key,now().toISOString()).run();
    }catch(error){
      if(error instanceof UploadGuardError)throw new ApiError(error.status,error.code,error.status===429?'上传额度或并发已达上限，请稍后重试':error.status===413?'文件超过了上传大小上限':'上传暂不可用，请稍后重试');
      throw error;
    }
    let part=new Uint8Array(UPLOAD_PART_BYTES),filled=0,size=0,multipart=null,state='open';
    const parts=[];
    const gone=()=>{throw new ApiError(410,'UPLOAD_EXPIRED','上传已取消或过期，请重新上传');};
    // Every part but the last has the same size, as R2 requires.
    async function flush(){
      multipart??=await bucket().createMultipartUpload(key,options);
      parts.push(await multipart.uploadPart(parts.length+1,part.subarray(0,filled)));
      filled=0;
    }
    async function write(piece){
      if(state!=='open')gone();
      if(size+piece.byteLength>bytes)throw new ApiError(413,'UPLOAD_PART_SIZE','文件超过了预留的大小');
      size+=piece.byteLength;
      for(let at=0;at<piece.byteLength;){
        const count=Math.min(part.length-filled,piece.byteLength-at);
        part.set(piece.subarray(at,at+count),filled);filled+=count;at+=count;
        if(filled===part.length)await flush();
      }
    }
    async function discard(){
      if(state==='closed'||state==='discarded')return;
      state='discarded';part=null;
      // Fails when the upload was already completed or is already gone; what is in the bucket decides below.
      if(multipart)await multipart.abort().catch(()=>{});
      try{
        await bucket().delete(key);
        if(await bucket().head(key))return;
        await guard.requestCleanup({uploadId:id,owner});
        await guard.confirmDeleted({uploadId:id,owner});
      }catch{console.warn('Streamed write not released; cleanup will settle it.');}
    }
    async function close(){
      if(state!=='open')gone();
      if(!size){await discard();return {size:0};}
      // The reservation can be taken away while the bytes arrive (it ran out, or cleanup fenced it). Nothing may be stored under it then.
      const reservation=await sql('SELECT state,expires_at FROM ft_upload_guard_reservations WHERE id=?',id).first();
      if(reservation?.state!=='active'||reservation.expires_at<=now().toISOString())gone();
      if(filled)await flush();
      state='closing';
      await multipart.complete(parts);
      await db().batch([
        sql('UPDATE ft_storage_writes SET succeeded=1 WHERE id=?',id),
        sql("UPDATE ft_upload_guard_reservations SET state='retained' WHERE id=? AND state IN ('active','cleanup')",id),
      ]);
      state='closed';part=null;
      return {size};
    }
    return {write,close,discard};
  }
  async function cleanup(){
    if(!enabled())return;
    const stamp=now().toISOString();
    // A streamed write that was neither closed nor discarded: the Worker stopped while it ran. Once its
    // reservation has run out nothing can still be writing it. With no object in the bucket nothing was
    // stored, so its charge is released; an object that is there was stored after all and is recorded as such.
    const unfinished=(await sql("SELECT w.id,w.object_key,r.owner_id FROM ft_storage_writes w JOIN ft_upload_guard_reservations r ON r.id=w.id WHERE w.id LIKE 'object:stream:%' AND w.succeeded=0 AND r.state IN ('active','cleanup') AND r.expires_at<=? ORDER BY r.expires_at,w.id LIMIT 20",stamp).all()).results;
    for(const row of unfinished){
      try{
        if(await bucket().head(row.object_key)){await sql('UPDATE ft_storage_writes SET succeeded=1 WHERE id=?',row.id).run();continue;}
        await guard.requestCleanup({uploadId:row.id,owner:row.owner_id});
        await guard.confirmDeleted({uploadId:row.id,owner:row.owner_id});
      }catch{console.warn('Unfinished streamed write not settled; it stays reserved.');}
    }
    // Crashes remain charged, but cannot occupy concurrency slots forever.
    await sql("UPDATE ft_upload_guard_reservations SET state='retained' WHERE id LIKE 'object:%' AND state IN ('active','cleanup') AND expires_at<=?",stamp).run();
    const rows=(await sql("SELECT w.id,w.object_key FROM ft_storage_writes w JOIN ft_upload_guard_reservations r ON r.id=w.id WHERE w.succeeded=1 AND r.state='retained' ORDER BY COALESCE(w.checked_at,''),w.id LIMIT 30").all()).results;
    for(const row of rows){
      if(!await bucket().head(row.object_key))await sql("UPDATE ft_upload_guard_reservations SET state='deleted' WHERE id=? AND state='retained'",row.id).run();
      await sql('UPDATE ft_storage_writes SET checked_at=? WHERE id=?',stamp,row.id).run();
    }
  }
  async function usage(){
    const p=uploadGuardPolicy(env()),day=now().toISOString().slice(0,10);
    const r=await sql("SELECT (SELECT bytes FROM ft_upload_guard_inventory WHERE owner_id='*')+COALESCE(SUM(CASE WHEN state<>'deleted' THEN bytes ELSE 0 END),0) storage,COALESCE(SUM(CASE WHEN day=? THEN bytes ELSE 0 END),0) daily,COUNT(CASE WHEN state IN ('active','cleanup') THEN 1 END) sessions FROM ft_upload_guard_reservations",day).first();
    return {...r,storageLimit:p.siteStorageBytes,dailyLimit:p.siteDailyBytes,sessionLimit:p.siteSessions};
  }
  return {put,open,cleanup,usage,enabled};
}
