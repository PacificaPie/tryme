import {fail,commentPageLimit,encodeDiscoverCursor} from './rules.mjs';

// A favourite is a private bookmark. Only its own account reads it: there is no
// public count, creator notification, recommendation credit or analytics event.
export const FAVORITES_PER_MINUTE=60;
// A favourite never widens access. Hiding from the Feed keeps the direct link,
// so the bookmark stays; an archived work is returned only to its author, as
// in the notification inbox. The row is kept and returns when the work does.
const AVAILABLE='(w.archived_at IS NULL OR w.author_id=?)';
const FROM='FROM ft_work_favorites f JOIN ft_works w ON w.id=f.work_id WHERE f.actor_id=?';
function favoriteState(value){if(typeof value!=='boolean')fail(422,'INVALID_FAVORITE','favorite 必须明确为 true 或 false');return value;}
function decodeCursor(value,owner){
  if(value===null||value===undefined||value==='')return null;
  try{
    if(typeof value!=='string'||value.length>1024||!/^[A-Za-z0-9_-]+$/.test(value))throw new Error();
    const cursor=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));
    if(cursor.v!==1||cursor.owner!==owner||typeof cursor.at!=='string'||new Date(cursor.at).toISOString()!==cursor.at)throw new Error();
    if(typeof cursor.id!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(cursor.id))throw new Error();
    return cursor;
  }catch{fail(400,'INVALID_CURSOR','收藏分页游标无效，请重新加载');}
}

export function createFavoriteService({db,bodyJSON,json,getWork,readWorks}){
  const sql=(query,...values)=>db().prepare(query).bind(...values);
  async function workFavorite(request,user,workId){
    // Same existence rule as likes: any work the signed-in work page can open.
    await getWork(workId);
    const stateQuery=sql('SELECT EXISTS(SELECT 1 FROM ft_work_favorites WHERE work_id=? AND actor_id=?) favorite',workId,user.id);
    const respond=row=>json({workId,favorite:Boolean(row.favorite)});
    if(request.method==='GET')return respond(await stateQuery.first());
    const favorite=favoriteState((await bodyJSON(request)).favorite),now=new Date();
    // An explicit set, never a toggle: repeating true keeps the original row
    // and time, repeating false deletes nothing. The cap counts only this
    // account's rows from the last minute inside the same statement, so
    // concurrent requests cannot exceed it; removal is never limited.
    const mutation=favorite
      ?sql(`INSERT OR IGNORE INTO ft_work_favorites (work_id,actor_id,created_at)
        SELECT ?,?,? WHERE (SELECT COUNT(*) FROM ft_work_favorites WHERE actor_id=? AND created_at>=?)<?`,workId,user.id,now.toISOString(),user.id,new Date(now.getTime()-60000).toISOString(),FAVORITES_PER_MINUTE)
      :sql('DELETE FROM ft_work_favorites WHERE work_id=? AND actor_id=?',workId,user.id);
    const results=await db().batch([mutation,stateQuery]),row=results[1].results[0];
    if(favorite&&!row.favorite)fail(429,'RATE_LIMITED','收藏太频繁，请稍后重试');
    return respond(row);
  }
  async function list(url,user){
    const limit=commentPageLimit(url.searchParams.get('limit'),12,48),cursor=decodeCursor(url.searchParams.get('cursor'),user.id);
    // Keyset on (created_at, work_id): later additions sort before every
    // cursor and removals leave no gap, so pages never shift or repeat.
    const results=await db().batch([
      sql(`SELECT f.work_id,f.created_at ${FROM} AND ${AVAILABLE}${cursor?' AND (f.created_at,f.work_id)<(?,?)':''} ORDER BY f.created_at DESC,f.work_id DESC LIMIT ?`,user.id,user.id,...cursor?[cursor.at,cursor.id]:[],limit+1),
      sql(`SELECT COUNT(*) stored,COALESCE(SUM(${AVAILABLE}),0) available ${FROM}`,user.id,user.id),
    ]);
    const page=results[0].results.slice(0,limit),last=page[page.length-1],counts=results[1].results[0];
    // Recheck on the rows actually returned, in case a work was archived between the two reads.
    const works=(await readWorks(page.map(row=>row.work_id),user)).filter(item=>!item.archivedAt||item.authorId===user.id);
    return json({works,nextCursor:results[0].results.length>limit?encodeDiscoverCursor({v:1,owner:user.id,at:last.created_at,id:last.work_id}):null,
      total:Number(counts.available),unavailableCount:Number(counts.stored)-Number(counts.available)});
  }
  // Viewer-only flag for the signed-in work DTO. Batches stay below D1's bound-parameter limit.
  async function marks(userId,workIds){
    const batches=[];for(let at=0;at<workIds.length;at+=80)batches.push(workIds.slice(at,at+80));
    // This flag decorates every signed-in work read. If its table is not there yet (the code went out ahead
    // of migration 0024), the Feed and work pages must keep working: report no bookmarks instead of failing.
    // The favourites endpoints themselves still fail loudly, and any other error is not hidden.
    try{
      const found=await Promise.all(batches.map(batch=>sql(`SELECT work_id FROM ft_work_favorites WHERE actor_id=? AND work_id IN (${batch.map(()=>'?').join(',')})`,userId,...batch).all()));
      return new Set(found.flatMap(result=>result.results.map(row=>row.work_id)));
    }catch(error){if(/no such table/i.test(String(error?.message||error)))return new Set();throw error;}
  }
  async function handle(request,user){
    const url=new URL(request.url),parts=url.pathname.split('/').filter(Boolean);
    if(parts[0]!=='api')return null;
    const single=parts.length===4&&parts[1]==='works'&&parts[3]==='favorite',mine=parts.length===2&&parts[1]==='favorites';
    if(!single&&!mine)return null;
    if(request.method==='GET')return single?workFavorite(request,user,parts[2]):list(url,user);
    if(single&&request.method==='POST')return workFavorite(request,user,parts[2]);
    fail(405,'METHOD_NOT_ALLOWED','不支持该请求方法');
  }
  return {handle,marks};
}
