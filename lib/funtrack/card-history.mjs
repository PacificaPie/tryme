import {eventId,fail} from './rules.mjs';

// Deletion changes the head without changing its id. Include both in the guard.
export const headSQL="SELECT id || CASE WHEN deleted_at IS NULL THEN '' ELSE ':deleted' END FROM ft_cards WHERE author_id=? ORDER BY rowid DESC LIMIT 1";
export function historyToken(value){
  if(typeof value!=='string')fail(422,'INVALID_HISTORY','缺少当前名片信息');
  eventId(value.replace(/:deleted$/,''));
  return value;
}
export async function handleCardHistory(request,user,{first,rows,sql,bodyJSON,json,iso,uuid,identities}){
  const owner=user.id;
  if(request.method==='GET'){
    const before=new URL(request.url).searchParams.get('before');
    const head=await first('SELECT ('+headSQL+') AS token',owner);
    const page=await rows(`SELECT id,author_id,snapshot_json FROM ft_cards WHERE author_id=? AND deleted_at IS NULL
      AND id<>? AND (? IS NULL OR rowid<(SELECT rowid FROM ft_cards WHERE id=? AND author_id=?))
      ORDER BY rowid DESC LIMIT 10`,owner,head.token||'',before,before,owner);
    return json({head:head.token,cards:await identities(page.slice(0,9)),next:page.length>9?page[8].id:null});
  }
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请求方式无效');
  const input=await bodyJSON(request);
  if(input.action!=='restore')fail(422,'INVALID_HISTORY','操作无效');
  const source=eventId(input.id),head=historyToken(input.head);
  const row=await first('SELECT snapshot_json FROM ft_cards WHERE id=? AND author_id=? AND deleted_at IS NULL',source,owner);
  if(!row||source===head)fail(404,'CARD_NOT_FOUND','历史版本不可用');
  const id=uuid(),createdAt=iso();
  const card={...JSON.parse(row.snapshot_json),id,createdAt};
  // Append an immutable snapshot; no edits to existing links, drafts or account fields.
  const result=await sql(`INSERT INTO ft_cards(id,author_id,snapshot_json,created_at)
    SELECT ?,?,?,? FROM ft_cards WHERE id=? AND author_id=? AND deleted_at IS NULL
    AND ?=(${headSQL}) AND NOT EXISTS (
      SELECT 1 FROM json_each(ft_cards.snapshot_json,'$.works') w
      WHERE NOT EXISTS (SELECT 1 FROM ft_works WHERE author_id=? AND id=json_extract(w.value,'$.id') AND archived_at IS NULL)
    )`,id,owner,JSON.stringify(card),createdAt,source,owner,head,owner,owner).run();
  if(!result.meta.changes)fail(409,'CARD_CHANGED','名片已变化或作品不可用，请刷新后重试。');
  return json({id},201);
}
