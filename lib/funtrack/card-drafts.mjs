import {eventId,fail,requiredText} from './rules.mjs';

const conflict=()=>fail(409,'DRAFT_CHANGED','这份草稿已在别处更新、发布或删除。请重新打开草稿箱。');
export function draftRef(value,creating=false){
  const id=eventId(value?.id),revision=value.revision;
  if(!Number.isSafeInteger(revision)||revision<(creating?0:1))fail(422,'INVALID_DRAFT','草稿版本无效');
  return {id,revision};
}

export async function handleCardDrafts(request,user,{sql,rows,first,bodyJSON,json,iso}){
  const owner=user.id;
  if(request.method==='GET'){
    const result=await rows('SELECT id,revision,content_json,updated_at FROM ft_card_drafts WHERE owner_id=? AND content_json IS NOT NULL ORDER BY updated_at DESC,rowid DESC',owner);
    return json({drafts:result.map(row=>({id:row.id,revision:row.revision,updatedAt:row.updated_at,draft:JSON.parse(row.content_json)}))});
  }
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请求方式无效');
  const input=await bodyJSON(request);
  const {id,revision}=draftRef(input,input.action==='save');
  if(input.action==='delete'){
    const result=await sql('UPDATE ft_card_drafts SET content_json=NULL,revision=revision+1,updated_at=? WHERE owner_id=? AND id=? AND revision=? AND content_json IS NOT NULL',iso(),owner,id,revision).run();
    if(!result.meta.changes)conflict();
    return json({deleted:true});
  }
  if(input.action!=='save')fail(422,'INVALID_DRAFT','草稿操作无效');
  const ids=input.draft?.ids;
  if(!Array.isArray(ids)||ids.length>30||new Set(ids).size!==ids.length)fail(422,'INVALID_DRAFT','最多选择 30 件不同作品');
  ids.forEach(eventId);
  const draft={ids,signature:requiredText(input.draft.signature??'','签名',80,0),template:'city',backStyle:'ink'};
  // Only store editable fields. Obtain pinned works from the owner's saved snapshot.
  if(input.draft.baseId){
    const baseId=eventId(input.draft.baseId);
    const card=await first('SELECT snapshot_json FROM ft_cards WHERE author_id=? AND id=? AND deleted_at IS NULL',owner,baseId);
    if(!card)fail(409,'CARD_CHANGED','原名片不可用');
    const saved=JSON.parse(card.snapshot_json);
    if(input.draft.fromHistory===true)draft.fromHistory=true;
    draft.editingCardId=baseId;
    draft.update={baseId,works:saved.works,initialSignature:saved.signature||''};
  }
  if(ids.length){
    const owned=await rows('SELECT id FROM ft_works WHERE author_id=? AND archived_at IS NULL AND id IN ('+ids.map(()=>'?').join(',')+')',owner,...ids);
    if(owned.length!==ids.length)fail(422,'INVALID_DRAFT','部分作品不可用');
  }
  const content=JSON.stringify(draft);
  const result=revision===0
    ?await sql('INSERT INTO ft_card_drafts(owner_id,id,revision,content_json,updated_at) VALUES(?,?,1,?,?) ON CONFLICT(owner_id,id) DO NOTHING',owner,id,content,iso()).run()
    :await sql('UPDATE ft_card_drafts SET content_json=?,updated_at=?,revision=revision+1 WHERE owner_id=? AND id=? AND revision=? AND content_json IS NOT NULL',content,iso(),owner,id,revision).run();
  if(!result.meta.changes){
    // A lost response can replay the same change, never overwrite a later one.
    const same=await first('SELECT revision FROM ft_card_drafts WHERE owner_id=? AND id=? AND revision=? AND content_json=?',owner,id,revision+1,content);
    if(!same)conflict();
  }
  return json({id,revision:revision+1});
}
