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
  // A failed read must not start a fresh game that could overwrite existing progress.
  async function forVersion(actorId,versionId){
    try{
      const row=await sql('SELECT s.data_json FROM ft_work_versions v JOIN ft_work_saves s ON s.work_id=v.work_id AND s.actor_id=? WHERE v.id=?',actorId,versionId).first();
      if(row&&!normalizeSave(parse(row.data_json)).ok)fail(503,'SAVE_UNAVAILABLE','暂时无法读取游戏进度，请稍后重试');
      return row?parse(row.data_json):null;
    }catch{fail(503,'SAVE_UNAVAILABLE','暂时无法读取游戏进度，请稍后重试');}
  }
  async function handle(request,user){
    const parts=new URL(request.url).pathname.split('/').filter(Boolean);
    if(parts.length!==4||parts[0]!=='api'||parts[1]!=='works'||parts[3]!=='save')return null;
    if(request.method==='GET'){const work=await hosted(parts[2]);return reply(dto(await read(user.id,work.id)));}
    if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','不支持该请求方法');
    const work=await hosted(parts[2]),input=await bodyJSON(request,128*1024);
    const clear=()=>sql('DELETE FROM ft_work_saves WHERE actor_id=? AND work_id=?',user.id,work.id).run();
    if(input.reset===true){await clear();return reply(null);}
    const save=normalizeSave(input.data);
    const conditional=Object.hasOwn(input,'expectedData'),expected=input.expectedData===null?null:normalizeSave(input.expectedData);
    if(conditional&&expected!==null&&!expected.ok)fail(422,'INVALID_SAVE','存档格式无效');
    const expectedJSON=expected===null?null:expected?.json;
    const conflict=()=>fail(409,'SAVE_CONFLICT','另一处的游戏进度已更新，请重新打开后继续');
    if(!save.ok){
      if(save.reason==='size')fail(413,'SAVE_TOO_LARGE','存档超过上限，无法保存');
      fail(422,'INVALID_SAVE','存档格式无效');
    }
    // A game that empties its storage has no save left to keep.
    if(save.empty){if(conditional){const row=await read(user.id,work.id);if(row&&row.data_json!==expectedJSON)conflict();const result=await sql('DELETE FROM ft_work_saves WHERE actor_id=? AND work_id=? AND data_json IS ?',user.id,work.id,expectedJSON).run();if(row&&!result.meta.changes)conflict();}else await clear();return reply(null);}
    const now=new Date().toISOString();
    const result=await sql(`INSERT INTO ft_work_saves(actor_id,work_id,data_json,bytes,revision,created_at,updated_at) SELECT ?,?,?,?,1,?,? WHERE ?=0 OR (? IS NULL AND NOT EXISTS(SELECT 1 FROM ft_work_saves WHERE actor_id=? AND work_id=?)) OR EXISTS(SELECT 1 FROM ft_work_saves WHERE actor_id=? AND work_id=? AND (data_json=? OR data_json=?))
      ON CONFLICT(actor_id,work_id) DO UPDATE SET data_json=excluded.data_json,bytes=excluded.bytes,revision=ft_work_saves.revision+1,updated_at=excluded.updated_at`,
      user.id,work.id,save.json,save.bytes,now,now,conditional?1:0,expectedJSON??null,user.id,work.id,user.id,work.id,expectedJSON??null,save.json).run();
    if(conditional&&!result.meta.changes)conflict();
    return reply(dto(await read(user.id,work.id)));
  }
  return {handle,forVersion};
}
