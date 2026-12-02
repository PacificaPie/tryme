import {fail} from './rules.mjs';
import {normalizeSave} from '../../public/game-save-rules.js';

// Player progress for hosted works (drizzle/0025_game_saves.sql).
//
// The game runs in a sandboxed frame without storage or network access. Its page asks this service to
// keep the game's localStorage contents with the signed-in account, and the game document is served with
// that save already in it, so the game finds its data the moment it starts.
//
// A save belongs to one player and one work. It is never shown to anyone else, never enters a public
// response, and never counts as a play.
export function createSaveService({db,getWork,bodyJSON}){
  const sql=(query,...values)=>db().prepare(query).bind(...values);
  const reply=save=>Response.json({save},{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  const parse=text=>{try{const value=JSON.parse(text);return value&&typeof value==='object'&&!Array.isArray(value)?value:null;}catch{return null;}};
  const dto=row=>{const data=row&&parse(row.data_json);return data?{data,bytes:row.bytes,revision:row.revision,updatedAt:row.updated_at}:null;};
  const read=(actorId,workId)=>sql('SELECT data_json,bytes,revision,updated_at FROM ft_work_saves WHERE actor_id=? AND work_id=?',actorId,workId).first();
  async function hosted(id){
    const work=await getWork(id);
    if(work.source!=='html')fail(422,'NOT_HOSTED_GAME','只有平台托管的作品可以保存进度');
    return work;
  }
  // For the game document. A missing table or an unreadable row must never stop a game from opening,
  // so every failure here means "no save".
  async function forVersion(actorId,versionId){
    try{
      const row=await sql('SELECT s.data_json FROM ft_work_versions v JOIN ft_work_saves s ON s.work_id=v.work_id AND s.actor_id=? WHERE v.id=?',actorId,versionId).first();
      return row?parse(row.data_json):null;
    }catch{return null;}
  }
  async function handle(request,user){
    const parts=new URL(request.url).pathname.split('/').filter(Boolean);
    if(parts.length!==4||parts[0]!=='api'||parts[1]!=='works'||parts[3]!=='save')return null;
    if(request.method==='GET'){const work=await hosted(parts[2]);return reply(dto(await read(user.id,work.id)));}
    if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','不支持该请求方法');
    const work=await hosted(parts[2]),input=await bodyJSON(request);
    const clear=()=>sql('DELETE FROM ft_work_saves WHERE actor_id=? AND work_id=?',user.id,work.id).run();
    if(input.reset===true){await clear();return reply(null);}
    const save=normalizeSave(input.data);
    if(!save.ok){
      if(save.reason==='size')fail(413,'SAVE_TOO_LARGE','存档超过上限，无法保存');
      fail(422,'INVALID_SAVE','存档格式无效');
    }
    // A game that empties its storage has no save left to keep.
    if(save.empty){await clear();return reply(null);}
    const now=new Date().toISOString();
    await sql(`INSERT INTO ft_work_saves(actor_id,work_id,data_json,bytes,revision,created_at,updated_at) VALUES(?,?,?,?,1,?,?)
      ON CONFLICT(actor_id,work_id) DO UPDATE SET data_json=excluded.data_json,bytes=excluded.bytes,revision=ft_work_saves.revision+1,updated_at=excluded.updated_at`,
      user.id,work.id,save.json,save.bytes,now,now).run();
    return reply(dto(await read(user.id,work.id)));
  }
  return {handle,forVersion};
}
