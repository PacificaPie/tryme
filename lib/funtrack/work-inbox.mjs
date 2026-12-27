import {eventId,fail} from './rules.mjs';
import {HTML_MAX_BYTES,COVER_MAX_BYTES,PUBLICATION_MAX_BYTES} from './limits.mjs';
const stale=()=>fail(409,'DRAFT_CHANGED','草稿已更新、发布或删除，请重新打开草稿箱。');
const lookup='SELECT prefix FROM ft_work_inbox WHERE owner_id=? AND id=? AND revision=?';
export function inboxRef(id,revision){
  eventId(id);
  if(!Number.isSafeInteger(revision)||revision<1)stale();
  return {id,revision};
}
// A missing revision produces NULL, aborting the entire batch including publication.
export function consumeInbox(sql,owner,{id,revision}){
  return [
    sql(`INSERT INTO ft_work_inbox_cleanup(prefix,owner_id) VALUES((${lookup}),?)`,owner,id,revision,owner),
    sql('DELETE FROM ft_work_inbox WHERE owner_id=? AND id=? AND revision=?',owner,id,revision)
  ];
}
export async function cleanInbox(owner,{rows,sql,bucket}){
  try{
    for(const {prefix} of await rows('SELECT prefix FROM ft_work_inbox_cleanup WHERE owner_id=? LIMIT 10',owner)){
      await bucket().delete([prefix+'/game',prefix+'/cover',prefix+'/portrait']);
      await sql('DELETE FROM ft_work_inbox_cleanup WHERE prefix=? AND owner_id=?',prefix,owner).run();
    }
  }catch{/* Retry on later inbox operations. */}
}
export async function workInbox(request,user,h){
  const {first,rows,sql,db,bodyJSON,readPublicationForm,json,uuid,iso,bucket,put}=h;
  const owner=user.id,url=new URL(request.url);
  if(request.method==='GET'){
    const part=url.searchParams.get('part');
    if(part){
      if(!['game','cover','portrait'].includes(part))fail(422,'BAD_PART','文件类型无效');
      const {id,revision}=inboxRef(url.searchParams.get('id'),Number(url.searchParams.get('revision')));
      const row=await first(lookup,owner,id,revision);
      if(!row)stale();
      const object=await bucket().get(row.prefix+'/'+part);
      if(!object)fail(404,'FILE_MISSING','草稿文件不可用');
      return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment',
        'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
    }
    const items=await rows('SELECT id,revision,updated_at,content_json FROM ft_work_inbox WHERE owner_id=? ORDER BY updated_at DESC',owner);
    return json({items:items.map(r=>({id:r.id,revision:r.revision,updatedAt:r.updated_at,...JSON.parse(r.content_json)}))});
  }
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请求方式无效');
  if(request.headers.get('content-type')?.startsWith('application/json')){
    const data=await bodyJSON(request);
    if(data.action!=='delete')fail(422,'BAD_ACTION','操作无效');
    const ref=inboxRef(data.id,data.revision);
    if(!await first(lookup,owner,ref.id,ref.revision))stale();
    try{await db().batch(consumeInbox(sql,owner,ref));}
    catch(e){if(String(e).includes('ft_work_inbox_cleanup.prefix'))stale();throw e;}
    await cleanInbox(owner,h);
    return json({deleted:true});
  }
  const form=await readPublicationForm(request,PUBLICATION_MAX_BYTES+COVER_MAX_BYTES);
  let draft;
  try{draft=JSON.parse(form.get('draft'));}catch{fail(422,'BAD_DRAFT','草稿格式错误');}
  if(!draft||!['url','html','folder','github','runtime'].includes(draft.source)||JSON.stringify(draft).length>16000)
    fail(422,'BAD_DRAFT','草稿格式错误');
  for(const k of ['name','desc','url','githubURL','category'])if(draft[k]!=null&&typeof draft[k]!=='string')fail(422,'BAD_DRAFT','草稿格式错误');
  const ref=form.has('id')?inboxRef(form.get('id'),Number(form.get('revision'))):null;
  if(ref&&!await first(lookup,owner,ref.id,ref.revision))stale();
  const id=ref?.id||uuid(),prefix='work-inbox/'+uuid(),files={},bytes=[];
  for(const part of ['game','cover','portrait']){
    const file=form.get(part);
    if(!file)continue;
    if(typeof file==='string'||!file.size||file.size>(part==='game'?HTML_MAX_BYTES:COVER_MAX_BYTES))
      fail(413,'DRAFT_SIZE','文件超出草稿大小限制');
    files[part]={name:file.name.slice(0,256),type:file.type};
    bytes.push([prefix+'/'+part,new Uint8Array(await file.arrayBuffer())]);
  }
  const content=JSON.stringify({draft,files});
  try{
    for(const [key,value] of bytes)await put(owner,key,value,{httpMetadata:{contentType:'application/octet-stream'}});
    const result=ref?
      await sql('UPDATE ft_work_inbox SET content_json=?,prefix=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=?',content,prefix,iso(),id,owner,ref.revision).run():
      await sql('INSERT INTO ft_work_inbox SELECT ?,?,1,?,?,? WHERE (SELECT count(*) FROM ft_work_inbox WHERE owner_id=?)<50',id,owner,content,prefix,iso(),owner).run();
    if(!result.meta.changes){
      if(ref)stale();
      fail(409,'INBOX_FULL','草稿箱已满，请先清理草稿。');
    }
  }catch(e){
    // A lost acknowledgement must not erase the committed files.
    if(!await first('SELECT 1 FROM ft_work_inbox WHERE prefix=?',prefix)){
      await sql('INSERT OR IGNORE INTO ft_work_inbox_cleanup VALUES(?,?)',prefix,owner).run();
      await cleanInbox(owner,h);throw e;
    }
  }
  await cleanInbox(owner,h);
  return json({id,revision:(ref?.revision||0)+1});
}
