import { eventId, fail } from './rules.mjs';

const inCards = "EXISTS(SELECT 1 FROM json_each(snapshot_json,'$.works') WHERE json_extract(value,'$.id')=?1)";
const inDrafts = "EXISTS(SELECT 1 FROM json_each(content_json,'$.ids') WHERE value=?1) OR EXISTS(SELECT 1 FROM json_each(content_json,'$.update.works') WHERE json_extract(value,'$.id')=?1)";
const counts = `(SELECT count(*) FROM ft_cards WHERE deleted_at IS NULL AND ${inCards}) AS cards,
  (SELECT count(*) FROM ft_card_drafts WHERE ${inDrafts}) AS drafts`;
const assets = ['game_portraits.object_key','work_versions.game_key','work_versions.cover_key','work_metadata.cover_key',
  'video_preview_jobs.object_key','cover_review_jobs.candidate_key','operation_cover_actions.cover_key'];
const refs = [...assets,'profile_avatars.object_key','publish_drafts.game_key','publish_captures.object_key',
  'cover_drafts.object_key','agent_handoffs.game_key','agent_handoffs.cover_key','build_jobs.artifact_key','large_uploads.object_key'];
const referenced=refs.map(field=>{
  const [table,column]=field.split('.');
  return `EXISTS(SELECT 1 FROM ft_${table} WHERE ${column}=?1)`;
}).join(' OR ');

// Object storage is not transactional. Retry unfinished removals on the next archive visit.
export async function drainPurge(owner,{rows,first,bucket,sql}){
  for(const {object_key:key} of await rows('SELECT object_key FROM ft_purge_objects WHERE owner_id=? LIMIT 64',owner)){
    try{
      if(!await first('SELECT 1 WHERE '+referenced,key))await bucket().delete(key);
      await sql('DELETE FROM ft_purge_objects WHERE owner_id=? AND object_key=?',owner,key).run();
    }catch{/* keep the key for retry */}
  }
}
const without=(column,path,objects)=>`(SELECT json_group_array(${objects?'json(value)':'value'})
  FROM json_each(${column},'${path}') WHERE ${objects?"json_extract(value,'$.id')":"value"}<>?1)`;

export async function purgeWork(request,user,raw,h){
  const {first,bodyJSON,json,db,sql}=h,id=eventId(raw),owner=user.id;
  const state=await first(`SELECT revision,archived_at,${counts} FROM ft_works WHERE id=?1 AND author_id=?2`,id,owner);
  if(!state)fail(404,'WORK_NOT_FOUND','作品不存在');
  if(!state.archived_at)fail(409,'NOT_ARCHIVED','请先归档作品');
  if(await first('SELECT 1 FROM ft_operation_actions WHERE work_id=? UNION ALL SELECT 1 FROM ft_operation_cover_actions WHERE work_id=? LIMIT 1',id,id))
    fail(409,'AUDIT_LOCKED','作品有关联的运营记录，暂时无法永久删除。');
  if(request.method==='GET')return json(state);
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请求方式无效');
  const input=await bodyJSON(request);
  const changed=()=>fail(409,'WORK_CHANGED','作品或关联名片发生变化，请重新确认');
  if(input.action!=='purge'||['revision','cards','drafts'].some(k=>input[k]!==state[k]))changed();
  const statements=[
    // A failed CHECK aborts the entire batch, even if restore won after preflight.
    sql(`INSERT INTO ft_purged_works(id,guard) SELECT ?1,EXISTS(
      SELECT 1 FROM (SELECT revision,${counts} FROM ft_works WHERE id=?1 AND author_id=?2 AND archived_at IS NOT NULL)
      WHERE revision=?3 AND cards=?4 AND drafts=?5)`,id,owner,state.revision,state.cards,state.drafts),
    ...assets.map(field=>{
      const [table,column]=field.split('.');
      return sql(`INSERT OR IGNORE INTO ft_purge_objects(owner_id,object_key)
        SELECT ?,${column} FROM ft_${table} WHERE work_id=? AND ${column} IS NOT NULL`,owner,id);
    }),
    sql(`UPDATE ft_cards SET snapshot_json=json_set(snapshot_json,
      '$.works',json(${without('snapshot_json','$.works',true)}),
      '$.workIds',json(${without('snapshot_json','$.workIds',false)})) WHERE ${inCards}`,id),
    sql(`UPDATE ft_card_drafts SET revision=revision+1,updated_at=?2,
      content_json=json_set(CASE WHEN json_type(content_json,'$.update.works')='array'
      THEN json_set(content_json,'$.update.works',json(${without('content_json','$.update.works',true)}))
      ELSE content_json END,'$.ids',json(${without('content_json','$.ids',false)})) WHERE ${inDrafts}`,id,h.iso()),
    sql('DELETE FROM ft_comment_likes WHERE comment_id IN (SELECT id FROM ft_comments WHERE work_id=?)',id),
    sql('DELETE FROM ft_contribution_credits WHERE target_work_id=?',id),
    // Transfer reservations atomically with deletion. Each attempt belongs to one job.
    ...['auto_cover','cover_review','video_preview'].map(name=>sql(`
      INSERT INTO ft_purged_media_usage(kind,day,reserved_seconds)
      SELECT ?,substr(a.created_at,1,10),sum(a.reserved_seconds)
      FROM ft_${name}_attempts a JOIN ft_${name}_jobs j ON j.id=a.job_id
      WHERE j.work_id=? GROUP BY substr(a.created_at,1,10)
      ON CONFLICT(kind,day) DO UPDATE SET reserved_seconds=reserved_seconds+excluded.reserved_seconds`,
      name==='video_preview'?'video':'cover',id)),
    // Fence new publication before the last version goes away. The scheduled multipart
    // cleaner verifies object deletion before releasing the storage reservation.
    sql(`UPDATE ft_upload_guard_reservations SET state='cleanup'
      WHERE state='retained' AND owner_id=?2 AND id IN (
        SELECT u.id FROM ft_large_uploads u JOIN ft_work_versions v ON v.game_key=u.object_key
        WHERE v.work_id=?1 AND u.owner_id=?2 AND u.status='ready'
          AND NOT EXISTS(SELECT 1 FROM ft_work_versions other
                         WHERE other.game_key=u.object_key AND other.work_id<>?1))`,id,owner),
    ...['auto_cover','video_preview','cover_review'].map(name=>sql(
      `DELETE FROM ft_${name}_attempts WHERE job_id IN (SELECT id FROM ft_${name}_jobs WHERE work_id=?)`,id)),
    ...['notifications','comments','feedback','events','play_sessions','work_likes','work_saves',
      'work_favorites','feed_impressions','version_operations','work_edit_operations','work_discovery',
      'work_fingerprints','auto_cover_jobs','video_preview_jobs','cover_review_jobs',
      'work_operations','work_metadata','work_versions'].map(name=>
        sql(`DELETE FROM ft_${name} WHERE work_id=?`,id)),
    sql('DELETE FROM ft_works WHERE id=? AND author_id=?',id,owner)
  ];
  try{await db().batch(statements);}
  catch(e){if(/guard=1|ft_purged_works/.test(String(e)))changed();throw e;}
  await drainPurge(owner,h);
  return json({deleted:true,id});
}
