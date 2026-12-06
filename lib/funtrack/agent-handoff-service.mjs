import {fail} from './rules.mjs';
import {AGENT_HANDOFF} from '../../public/agent-handoff-rules.js';

const privateJSON=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');

export function createAgentHandoffService({db,bucket,putObject,readForm,hash,enabled,origin,now=()=>new Date(),randomBytes=n=>crypto.getRandomValues(new Uint8Array(n))}) {
 const sql=(query,...values)=>db().prepare(query).bind(...values), first=(query,...values)=>sql(query,...values).first(), stamp=()=>now().toISOString();
 function status(row){
  const at=stamp();
  if(row.status==='waiting'&&row.code_expires_at<=at)return 'expired';
  if(row.status==='uploaded'&&row.keep_until<=at)return 'expired';
  return row.status;
 }
 const dto=(row,request)=>({id:row.id,status:status(row),codeExpiresAt:row.code_expires_at,keepUntil:row.keep_until,name:row.name,desc:row.description,category:row.category,filename:row.filename,hasCover:Boolean(row.cover_key),coverMime:row.cover_mime,confirmUrl:origin(request)+'/site.html#/publish?agent='+row.id});
 async function create(request,user){
  const id=crypto.randomUUID(),code='tma_'+base64url(randomBytes(32)),moment=now(),at=moment.toISOString(),expires=new Date(moment.getTime()+AGENT_HANDOFF.codeHours*3600000).toISOString(),day=at.slice(0,10);
  const [inserted]=await db().batch([
   sql(`INSERT INTO ft_agent_handoffs(id,owner_id,code_hash,created_at,code_expires_at) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM ft_agent_handoffs WHERE owner_id=? AND created_at>=?)<?`,id,user.id,await hash(code),at,expires,user.id,day,AGENT_HANDOFF.dailyCodes),
   sql("UPDATE ft_agent_handoffs SET status='replaced' WHERE owner_id=? AND status='waiting' AND id<>? AND EXISTS(SELECT 1 FROM ft_agent_handoffs WHERE id=?)",user.id,id,id)
  ]);
  if(!inserted.meta?.changes)fail(429,'AGENT_CODE_LIMIT','今天生成的码太多了，明天再试，或者自己上传。');
  return privateJSON({handoff:dto(await first('SELECT * FROM ft_agent_handoffs WHERE id=?',id),request),code},201);
 }
 async function pending(request,user){
  const row=await first("SELECT * FROM ft_agent_handoffs WHERE owner_id=? AND status='uploaded' AND keep_until>? ORDER BY uploaded_at DESC,rowid DESC LIMIT 1",user.id,stamp());
  return privateJSON({pending:row?dto(row,request):null});
 }
 async function read(request,user,id){
  const row=await first('SELECT * FROM ft_agent_handoffs WHERE id=? AND owner_id=?',id,user.id);
  if(!row)fail(404,'HANDOFF_NOT_FOUND','找不到这次交接，请用生成码的账号登录。');
  return privateJSON({handoff:dto(row,request)});
 }
 async function handle(request,user){
  const match=/^\/api\/agent\/(capabilities|handoffs(?:\/([\w-]+))?)$/.exec(new URL(request.url).pathname);if(!match)return null;
  const get=request.method==='GET',route=match[1];
  if(route==='capabilities')return get?privateJSON({enabled:enabled()}):null;
  const known=route==='handoffs'?get||request.method==='POST':get;if(!known)return null;
  if(!enabled())fail(503,'AGENT_PUBLISH_DISABLED','交给 Agent 暂未开放，请自己上传。');
  if(match[2])return read(request,user,match[2]);
  return get?pending(request,user):create(request,user);
 }
 return {handle};
}
