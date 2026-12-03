import {createUploadGuardrails} from './upload-guardrails.mjs';
import {UploadGuardError,uploadGuardPolicy} from './upload-guardrails-policy.mjs';
import {ApiError} from './rules.mjs';

// All the existing single-object writers are bounded (at most 16 MiB). Charge
// them alongside multipart uploads, including generated media and build output.
// Ambiguous/failed writes retain their bytes: uncertainty never grants capacity.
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
  async function cleanup(){
    if(!enabled())return;
    const stamp=now().toISOString();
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
  return {put,cleanup,usage,enabled};
}
