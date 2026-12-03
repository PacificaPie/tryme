import {UploadGuardError,uploadGuardPolicy,assertUploadAdmission} from './upload-guardrails-policy.mjs';

const fail=(code,status=429)=>{throw new UploadGuardError(code,status);};
const id=value=>typeof value==='string'&&value.length>0&&value.length<=256&&value!=='*';
// Integration contract: reserve BEFORE reading a body/creating multipart, then
// acquire a lease before each part. Release a part only after its I/O has ended.
// Bucket abort/delete/reference checks remain the uploader's responsibility.
export function createUploadGuardrails({db,env=()=>({}),now=()=>new Date()}){
  const sql=(text,...args)=>db().prepare(text).bind(...args);
  const first=(text,...args)=>sql(text,...args).first();
  const policy=()=>uploadGuardPolicy(env());
  async function owned(uploadId,owner){
    if(!id(uploadId)||!id(owner))fail('UPLOAD_NOT_FOUND',404);
    const row=await first('SELECT * FROM ft_upload_guard_reservations WHERE id=? AND owner_id=?',uploadId,owner);
    if(!row)fail('UPLOAD_NOT_FOUND',404);
    return row;
  }
  const dto=row=>({id:row.id,bytes:row.bytes,state:row.state,expiresAt:row.expires_at,transferredBytes:row.transferred_bytes});
  async function reserve({uploadId,owner,bytes,admissionBytes=bytes}){
    if(!id(uploadId)||!id(owner))fail('INVALID_UPLOAD_ID',422);
    const current=policy();
    if(!current.valid||current.paused)fail(current.valid?'UPLOAD_PAUSED':'UPLOAD_CONFIG_INVALID',503);
    const existing=await first('SELECT * FROM ft_upload_guard_reservations WHERE id=?',uploadId);
    const replay=row=>{
      if(row.owner_id!==owner)fail('UPLOAD_NOT_FOUND',404);
      if(row.bytes!==bytes)fail('UPLOAD_CONFLICT',409);
      return dto(row);
    };
    if(existing)return replay(existing);
    if(!Number.isSafeInteger(bytes)||bytes<1||bytes>100_000_000||!Number.isSafeInteger(admissionBytes)||admissionBytes<1||admissionBytes>bytes)fail('UPLOAD_SIZE_INVALID',413);
    assertUploadAdmission(current,admissionBytes);
    const at=now(),stamp=at.toISOString(),day=stamp.slice(0,10);
    // D1 serializes this single conditional write. Both retained bytes and
    // failed-but-not-yet-deleted objects count; failed uploads also keep daily budget.
    await sql(`INSERT OR IGNORE INTO ft_upload_guard_reservations
      (id,owner_id,bytes,day,state,expires_at,policy_json,created_at)
      SELECT ?,?,?,?,'active',?,?,?
      WHERE EXISTS(SELECT 1 FROM ft_upload_guard_inventory WHERE owner_id='*' AND ready=1)
      AND COALESCE((SELECT SUM(bytes) FROM ft_upload_guard_reservations WHERE owner_id=? AND day=?),0)+?<=?
      AND COALESCE((SELECT SUM(bytes) FROM ft_upload_guard_reservations WHERE day=?),0)+?<=?
      AND COALESCE((SELECT bytes FROM ft_upload_guard_inventory WHERE owner_id=?),0)
        +COALESCE((SELECT SUM(bytes) FROM ft_upload_guard_reservations WHERE owner_id=? AND state<>'deleted'),0)+?<=?
      AND (SELECT bytes FROM ft_upload_guard_inventory WHERE owner_id='*')
        +COALESCE((SELECT SUM(bytes) FROM ft_upload_guard_reservations WHERE state<>'deleted'),0)+?<=?
      AND (SELECT COUNT(*) FROM ft_upload_guard_reservations WHERE owner_id=? AND state IN ('active','cleanup'))<?
      AND (SELECT COUNT(*) FROM ft_upload_guard_reservations WHERE state IN ('active','cleanup'))<?`,
      uploadId,owner,bytes,day,new Date(at.getTime()+current.sessionSeconds*1000).toISOString(),JSON.stringify(current),stamp,
      owner,day,bytes,current.ownerDailyBytes,day,bytes,current.siteDailyBytes,
      owner,owner,bytes,current.ownerStorageBytes,bytes,current.siteStorageBytes,
      owner,current.ownerSessions,current.siteSessions).run();
    const row=await first('SELECT * FROM ft_upload_guard_reservations WHERE id=?',uploadId);
    if(row)return replay(row);
    const inventory=await first("SELECT ready FROM ft_upload_guard_inventory WHERE owner_id='*'");
    if(!inventory?.ready)fail('UPLOAD_INVENTORY_UNVERIFIED',503);
    fail('UPLOAD_BUDGET_LIMIT');
  }
  async function acquirePart({uploadId,owner,partNumber,bytes}){
    const live=policy();
    if(!live.valid||live.paused)fail(live.valid?'UPLOAD_PAUSED':'UPLOAD_CONFIG_INVALID',503);
    const row=await owned(uploadId,owner),saved=JSON.parse(row.policy_json),stamp=now().toISOString();
    if(row.state!=='active'||row.expires_at<=stamp)fail('UPLOAD_EXPIRED',410);
    const parts=Math.ceil(row.bytes/saved.partBytes);
    if(!Number.isInteger(partNumber)||partNumber<1||partNumber>parts)fail('UPLOAD_PART_INVALID',422);
    const expected=Math.min(saved.partBytes,row.bytes-(partNumber-1)*saved.partBytes);
    if(bytes!==expected)fail('UPLOAD_PART_SIZE',413);
    const lease=crypto.randomUUID();
    await db().batch([
      sql(`INSERT OR IGNORE INTO ft_upload_guard_parts(id,upload_id,owner_id,part_number,bytes,created_at)
        SELECT ?,r.id,r.owner_id,?,?,? FROM ft_upload_guard_reservations r
        WHERE r.id=? AND r.owner_id=? AND r.state='active' AND r.expires_at>?
          AND r.transferred_bytes+?<=?
          AND (SELECT COUNT(*) FROM ft_upload_guard_parts WHERE owner_id=?)<?`,
        lease,partNumber,bytes,stamp,uploadId,owner,stamp,bytes,row.bytes*saved.transferMultiplier,owner,saved.ownerParts),
      sql(`UPDATE ft_upload_guard_reservations SET transferred_bytes=transferred_bytes+?
        WHERE id=? AND EXISTS(SELECT 1 FROM ft_upload_guard_parts WHERE id=?)`,bytes,uploadId,lease),
    ]);
    if(!await first('SELECT id FROM ft_upload_guard_parts WHERE id=?',lease)){
      const latest=await owned(uploadId,owner);
      if(latest.transferred_bytes+bytes>row.bytes*saved.transferMultiplier)fail('UPLOAD_RETRY_EXHAUSTED',410);
      fail('UPLOAD_PART_LIMIT');
    }
    return {lease,bytes};
  }
  async function releasePart({uploadId,owner,lease}){
    await owned(uploadId,owner);
    await sql('DELETE FROM ft_upload_guard_parts WHERE id=? AND upload_id=? AND owner_id=?',lease,uploadId,owner).run();
  }
  async function publicationStatement({uploadId,owner}){
    await owned(uploadId,owner);
    // MUST be in the same D1 batch as creating the publication/reference. A
    // failed precondition violates the state CHECK and rolls the entire batch
    // back, including writes preceding this statement. Reservation rows are
    // tombstoned, never removed. Do not replace this with a post-commit call.
    return sql(`UPDATE ft_upload_guard_reservations SET state=CASE
      WHEN state='retained' OR (state='active' AND expires_at>?
        AND NOT EXISTS(SELECT 1 FROM ft_upload_guard_parts WHERE upload_id=?))
      THEN 'retained' ELSE 'publication_conflict' END WHERE id=? AND owner_id=?`,
      now().toISOString(),uploadId,uploadId,owner);
  }
  async function requestCleanup({uploadId,owner}){
    await owned(uploadId,owner);
    await sql("UPDATE ft_upload_guard_reservations SET state='cleanup' WHERE id=? AND owner_id=? AND state='active'",uploadId,owner).run();
    return dto(await owned(uploadId,owner));
  }
  async function cleanupCandidates(limit=30){
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new TypeError('Invalid cleanup batch size');
    // Marking expired does not free reservations or live part leases.
    await sql("UPDATE ft_upload_guard_reservations SET state='cleanup' WHERE state='active' AND expires_at<=?",now().toISOString()).run();
    return (await sql(`SELECT id,owner_id FROM ft_upload_guard_reservations r WHERE state='cleanup'
      AND NOT EXISTS(SELECT 1 FROM ft_upload_guard_parts WHERE upload_id=r.id) ORDER BY expires_at,id LIMIT ?`,limit).all()).results;
  }
  async function confirmDeleted({uploadId,owner}){
    // Caller must have aborted multipart, deleted all unreferenced objects and
    // confirmed no publication/reference won a race. Never expose this directly to clients.
    await owned(uploadId,owner);
    await sql(`UPDATE ft_upload_guard_reservations SET state='deleted' WHERE id=? AND owner_id=? AND state='cleanup'
      AND NOT EXISTS(SELECT 1 FROM ft_upload_guard_parts WHERE upload_id=?)`,uploadId,owner,uploadId).run();
    const next=await owned(uploadId,owner);if(next.state!=='deleted')fail('UPLOAD_STATE_CONFLICT',409);return dto(next);
  }
  async function confirmMultipartAborted({uploadId,owner}){
    // Recovery for crashed requests: only the server-side R2 adapter may call
    // this AFTER aborting/fencing the multipart so no old part can still write.
    const row=await owned(uploadId,owner);
    if(row.state!=='cleanup')fail('UPLOAD_STATE_CONFLICT',409);
    await sql('DELETE FROM ft_upload_guard_parts WHERE upload_id=? AND owner_id=?',uploadId,owner).run();
  }
  return {reserve,acquirePart,releasePart,publicationStatement,requestCleanup,cleanupCandidates,confirmDeleted,confirmMultipartAborted};
}
