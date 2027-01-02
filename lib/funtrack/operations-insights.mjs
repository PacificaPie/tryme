import {reportWindow} from './site-reach.mjs';
import {uploadGuardPolicy} from './upload-guardrails-policy.mjs';

// Administrator reads only. Limit the driving table BEFORE filters and joins where
// appropriate. Refuse partial results instead of silently sampling a busy database.
const inventory=`WITH works AS MATERIALIZED (
  SELECT id,source,author_id,created_at,archived_at,devices,gameplay,current_metadata_id,current_version_id
  FROM ft_works LIMIT 5001
), games AS (
  SELECT w.*,d.category='game' game,
    w.archived_at IS NULL AND d.visibility='listed' AND coalesce(o.hidden,0)=0 listed,
    coalesce(o.excluded,0)=0 eligible,CASE WHEN m.id IS NOT NULL THEN m.cover_key ELSE v.cover_key END cover
  FROM works w LEFT JOIN ft_work_discovery d ON d.work_id=w.id
    LEFT JOIN ft_work_operations o ON o.work_id=w.id
    LEFT JOIN ft_work_metadata m ON m.id=w.current_metadata_id AND m.work_id=w.id
    LEFT JOIN ft_work_versions v ON v.id=w.current_version_id
), catalog AS (
  SELECT *,game AND listed visible,created_at>=? AND created_at<? recent FROM games
)
SELECT count(*) scanned,count(*) FILTER(WHERE game) games,
  count(*) FILTER(WHERE game AND recent) published,
  count(DISTINCT author_id) FILTER(WHERE game AND recent) publishers,
  count(*) FILTER(WHERE visible AND recent) recentVisible,
  count(*) FILTER(WHERE visible) visible,count(DISTINCT author_id) FILTER(WHERE visible) authors,
  count(*) FILTER(WHERE visible AND eligible) eligible,
  count(*) FILTER(WHERE visible AND source='html') hosted,
  count(*) FILTER(WHERE visible AND source='url') linked,
  count(*) FILTER(WHERE visible AND devices IN ('mobile','both')) mobile,
  count(*) FILTER(WHERE visible AND devices IN ('desktop','both')) desktop,
  count(*) FILTER(WHERE visible AND devices IS NULL) unknown,
  count(*) FILTER(WHERE visible AND gameplay IS NULL) missingGameplay,
  count(*) FILTER(WHERE visible AND coalesce(cover,'')='') missingCover,
  count(*) FILTER(WHERE visible AND NOT EXISTS(SELECT 1 FROM ft_game_portraits p WHERE p.source_key=catalog.cover)) missingPortrait
FROM catalog`;

const uploads=`WITH reservations AS (
  SELECT state,bytes,expires_at FROM ft_upload_guard_reservations INDEXED BY ft_upload_guard_day
  WHERE day BETWEEN ? AND ? LIMIT 5001
)
SELECT count(*) scanned,coalesce(sum(bytes),0) reservedBytes,
  count(*) FILTER(WHERE state='retained') retained,count(*) FILTER(WHERE state='active') active,
  count(*) FILTER(WHERE state='active' AND expires_at<=?) expired,
  count(*) FILTER(WHERE state='cleanup') cleanup,count(*) FILTER(WHERE state='deleted') deleted
FROM reservations`;

// Use the existing (work_id, received_at) range index for each bounded game.
// Account and guest identifiers never leave SQL, even for small windows.
const activity=`WITH events AS (
  SELECT e.event_type,
    CASE WHEN e.actor_id=w.author_id THEN 'author' WHEN e.actor_id GLOB 'guest:*' THEN 'guest' ELSE 'member' END audience
  FROM ft_works w CROSS JOIN ft_work_discovery d CROSS JOIN ft_events e INDEXED BY ft_events_work_received
  WHERE d.work_id=w.id AND d.category='game' AND e.work_id=w.id AND e.received_at>=? AND e.received_at<?
  LIMIT 10001
)
SELECT audience,count(*) scanned,count(*) FILTER(WHERE event_type='work_view') views,
  count(*) FILTER(WHERE event_type='play_start') starts,count(*) FILTER(WHERE event_type='game_complete') completions,
  count(*) FILTER(WHERE event_type='outbound_click') outbound FROM events GROUP BY audience`;

const health=`SELECT (SELECT ready FROM ft_upload_guard_inventory WHERE owner_id='*') inventoryReady,
  (SELECT writes FROM ft_guest_budget WHERE id=1 AND minute=?) guestWrites,
  EXISTS(SELECT 1 FROM ft_site_reach WHERE day<date('now','-7 days') LIMIT 1) overdue`;

async function bounded(query){
  try{
    const row=await query();
    return row.scanned>5000?{state:'overflow'}:{state:'ok',...row};
  }catch{return {state:'unavailable'};}
}
export async function insightsReport(params,{db,env},now=Date.now()){
  const window=reportWindow(params,now);
  const start=window.from+'T00:00:00.000Z',end=new Date(Date.parse(window.through)+86400000).toISOString();
  const stamp=new Date(now).toISOString();
  const catalog=await bounded(()=>db().prepare(inventory).bind(start,end).first());
  const reservations=await bounded(()=>db().prepare(uploads).bind(window.from,window.through,stamp).first());
  const system=await bounded(()=>db().prepare(health).bind(stamp.slice(0,16)).first());
  const policy=uploadGuardPolicy(env);
  const raw=env.FUNTRACK_GUEST_WRITES_PER_MINUTE;
  const flags={guard:env.FUNTRACK_UPLOAD_GUARDRAILS_ENABLED==='1',paused:policy.paused,largePaused:policy.largePaused,
    guest:env.FUNTRACK_GUEST_PLAY_ENABLED==='1',guestCap:/^\d{1,6}$/.test(String(raw??''))?+raw:240};
  let ledger={state:catalog.state};
  if(catalog.state==='ok')try{
    const {results}=await db().prepare(activity).bind(start,end).all();
    ledger=results.reduce((sum,row)=>sum+row.scanned,0)>10000?{state:'overflow'}:{state:'ok',rows:results};
  }catch{ledger={state:'unavailable'};}
  return {...window,asOf:stamp,catalog,reservations,ledger,system,flags};
}
