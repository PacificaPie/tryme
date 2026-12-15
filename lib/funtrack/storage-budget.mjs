import {createUploadGuardrails} from './upload-guardrails.mjs';
import {UploadGuardError,uploadGuardPolicy,UPLOAD_PART_BYTES} from './upload-guardrails-policy.mjs';
import {ApiError} from './rules.mjs';

// All the existing single-object writers are bounded (at most 16 MiB). Charge
// them alongside multipart uploads, including generated media and build output.
// Ambiguous/failed writes retain their bytes: uncertainty never grants capacity.
// One writer is not bounded that way: open() stores a single larger object as it
// arrives, under the same reservation, and settles its own unfinished writes.
// A streamed write: how long without a part before it is taken for abandoned, how long an open() may take to
// record itself, and how many are received at once (each holds one 8 MiB part in memory).
const STREAM_IDLE_MS=30*60*1000,STREAM_OPEN_MS=5*60*1000,STREAMS_PER_OWNER=2,STREAMS_IN_ALL=6;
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
  // is in memory, never the object. `bytes` is the most it may be; that much is reserved before anything is
  // stored, so a streamed write passes the same budgets, pauses and size limit as a multipart upload. Once
  // stored it is charged at its real size.
  //   write(piece)  takes the next bytes; a full part goes to R2 before more is taken
  //   close()       stores the object and records it; answers {size}
  //   discard()     gives the write up: no object is left and its storage charge is released
  // The request that writes it can end without either (the client leaves and the Worker is stopped). The
  // multipart upload and the time of the last part are therefore recorded as the write goes, and cleanup()
  // below settles a write that has gone quiet.
  async function open(owner,key,bytes,options){
    if(!enabled())throw new ApiError(503,'LARGE_UPLOAD_DISABLED','分片上传尚未开放');
    // Each write under way holds a part in memory, so only a few are received at once.
    const busy=await sql(`SELECT COUNT(*) AS total,COALESCE(SUM(r.owner_id=?),0) AS own FROM ft_storage_writes w JOIN ft_upload_guard_reservations r ON r.id=w.id
      WHERE w.id LIKE 'object:stream:%' AND w.succeeded=0 AND r.state IN ('active','cleanup')`,owner).first();
    if(busy.own>=STREAMS_PER_OWNER||busy.total>=STREAMS_IN_ALL)throw new ApiError(429,'UPLOAD_BUSY','正在接收其他大文件，请稍后再传');
    const id='object:stream:'+crypto.randomUUID();
    // What stands between a write and its reservation being given back. A failure leaves it to cleanup().
    const release=async()=>{await guard.requestCleanup({uploadId:id,owner});await guard.confirmDeleted({uploadId:id,owner});};
    try{await guard.reserve({uploadId:id,owner,bytes});}
    catch(error){
      if(error instanceof UploadGuardError)throw new ApiError(error.status,error.code,error.status===429?'上传额度或并发已达上限，请稍后重试':error.status===413?'文件超过了上传大小上限':'上传暂不可用，请稍后重试');
      throw error;
    }
    const stamp=()=>now().toISOString();
    try{const at=stamp();await sql('INSERT INTO ft_storage_writes(id,object_key,succeeded,created_at,active_at) VALUES(?,?,0,?,?)',id,key,at,at).run();}
    catch(error){await release().catch(()=>{});throw error;}
    let part=new Uint8Array(UPLOAD_PART_BYTES),filled=0,size=0,multipart=null,state='open';
    const parts=[];
    const gone=()=>{throw new ApiError(410,'UPLOAD_EXPIRED','上传已取消或过期，请重新上传');};
    // Every part but the last has the same size, as R2 requires. The upload's id is recorded before its first
    // part, and each part moves the time the write was last seen alive.
    async function flush(){
      if(!multipart){
        multipart=await bucket().createMultipartUpload(key,options);
        await sql('UPDATE ft_storage_writes SET multipart_id=?,active_at=? WHERE id=?',multipart.uploadId,stamp(),id).run();
      }
      parts.push(await multipart.uploadPart(parts.length+1,part.subarray(0,filled)));
      filled=0;
      await sql('UPDATE ft_storage_writes SET active_at=? WHERE id=?',stamp(),id).run();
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
        await release();
      }catch{console.warn('Streamed write not released; cleanup will settle it.');}
    }
    async function close(){
      if(state!=='open')gone();
      if(!size){await discard();return {size:0};}
      // The reservation can be taken away while the bytes arrive (it ran out, or cleanup settled a write it
      // took for abandoned). Nothing may be stored under it then.
      const reservation=await sql('SELECT state,expires_at FROM ft_upload_guard_reservations WHERE id=?',id).first();
      if(reservation?.state!=='active'||reservation.expires_at<=stamp())gone();
      if(filled)await flush();
      state='closing';
      await multipart.complete(parts);
      const [,kept]=await db().batch([
        sql('UPDATE ft_storage_writes SET succeeded=1,active_at=? WHERE id=?',stamp(),id),
        sql("UPDATE ft_upload_guard_reservations SET state='retained',bytes=? WHERE id=? AND state IN ('active','cleanup')",size,id),
      ]);
      // Given back in the instant the object was completed: an object with no charge behind it does not stay.
      if(!kept?.meta?.changes){state='discarded';part=null;await bucket().delete(key).catch(()=>{});gone();}
      state='closed';part=null;
      return {size};
    }
    return {write,close,discard};
  }
  // Streamed writes that were neither closed nor discarded: the Worker stopped while one ran. A write is
  // taken for abandoned when no part has arrived for STREAM_IDLE_MS (an upload slower than a part in that
  // time cannot finish in the life of an Agent's code either), or when its reservation has run out. Its
  // multipart upload is aborted; then the bucket decides. No object: nothing was stored and the charge is
  // released. An object: it was stored after all and is recorded as such. A failure leaves the write for
  // the next run; it is never written off as stored without having been looked at.
  async function settleStreams(stamp){
    const idle=new Date(now().getTime()-STREAM_IDLE_MS).toISOString(),unrecorded=new Date(now().getTime()-STREAM_OPEN_MS).toISOString();
    const quiet=(await sql(`SELECT w.id,w.object_key,w.multipart_id,r.owner_id FROM ft_storage_writes w JOIN ft_upload_guard_reservations r ON r.id=w.id
      WHERE w.id LIKE 'object:stream:%' AND w.succeeded=0 AND r.state IN ('active','cleanup') AND (r.expires_at<=? OR COALESCE(w.active_at,w.created_at)<=?)
      ORDER BY COALESCE(w.active_at,w.created_at),w.id LIMIT 20`,stamp,idle).all()).results;
    for(const row of quiet){
      try{
        if(row.multipart_id)try{await bucket().resumeMultipartUpload(row.object_key,row.multipart_id).abort();}
          catch(error){if(!/NoSuchUpload|multipart upload.*(?:not found|does not exist)/i.test(String(error)))throw error;}
        if(await bucket().head(row.object_key)){
          await db().batch([
            sql('UPDATE ft_storage_writes SET succeeded=1 WHERE id=?',row.id),
            sql("UPDATE ft_upload_guard_reservations SET state='retained' WHERE id=? AND state IN ('active','cleanup')",row.id),
          ]);
          continue;
        }
        await guard.requestCleanup({uploadId:row.id,owner:row.owner_id});
        await guard.confirmDeleted({uploadId:row.id,owner:row.owner_id});
      }catch{console.warn('Unfinished streamed write not settled; it will be tried again.');}
    }
    // A reservation whose write was never recorded: open() stopped between the two. Nothing can have been stored.
    const bare=(await sql(`SELECT r.id,r.owner_id FROM ft_upload_guard_reservations r WHERE r.id LIKE 'object:stream:%' AND r.state IN ('active','cleanup') AND r.created_at<=?
      AND NOT EXISTS(SELECT 1 FROM ft_storage_writes w WHERE w.id=r.id) ORDER BY r.created_at,r.id LIMIT 20`,unrecorded).all()).results;
    for(const row of bare){
      try{await guard.requestCleanup({uploadId:row.id,owner:row.owner_id});await guard.confirmDeleted({uploadId:row.id,owner:row.owner_id});}
      catch{console.warn('Unrecorded streamed reservation not released; it will be tried again.');}
    }
  }
  async function cleanup(){
    if(!enabled())return;
    const stamp=now().toISOString();
    await settleStreams(stamp);
    // Crashes remain charged, but cannot occupy concurrency slots forever.
    // Streamed writes are settled above, one by one, and are not part of this.
    await sql("UPDATE ft_upload_guard_reservations SET state='retained' WHERE id LIKE 'object:%' AND id NOT LIKE 'object:stream:%' AND state IN ('active','cleanup') AND expires_at<=?",stamp).run();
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
