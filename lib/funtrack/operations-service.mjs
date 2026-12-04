import {ApiError,fail,eventId,requiredText,workCategory} from './rules.mjs';
import {WORK_CATEGORIES} from '../../public/work-categories.js';

export const OPERATIONS_VISIBLE="NOT EXISTS(SELECT 1 FROM ft_work_operations ops WHERE ops.work_id=w.id AND ops.hidden=1)";
export const OPERATIONS_RECOMMENDABLE="NOT EXISTS(SELECT 1 FROM ft_work_operations ops WHERE ops.work_id=w.id AND ops.excluded=1)";
const FROM=`FROM ft_works w JOIN ft_work_discovery d ON d.work_id=w.id
  LEFT JOIN ft_work_operations o ON o.work_id=w.id LEFT JOIN ft_profiles p ON p.id=w.author_id`;
const SELECT=`SELECT w.id,w.name,w.description,w.author_id,COALESCE(p.name,w.author_name) author_name,w.source,w.created_at,
  w.revision work_revision,w.current_version_id,w.current_metadata_id,w.archived_at,d.visibility,d.category,d.revision discovery_revision,
  COALESCE(o.revision,0) operations_revision,COALESCE(o.hidden,0) hidden,COALESCE(o.excluded,0) excluded,COALESCE(o.boost,0) boost ${FROM}`;
const BEFORE=`json_object('hidden',COALESCE(o.hidden,0),'excluded',COALESCE(o.excluded,0),'boost',COALESCE(o.boost,0),
  'category',d.category,'visibility',d.visibility,'authorId',w.author_id,'archivedAt',w.archived_at,'workRevision',w.revision,
  'versionId',w.current_version_id,'metadataId',w.current_metadata_id,'discoveryRevision',d.revision,'operationsRevision',COALESCE(o.revision,0))`;
function projection(w){return {id:w.id,name:w.name,description:w.description,authorId:w.author_id,authorName:w.author_name,source:w.source,
  category:w.category,authorVisibility:w.visibility,archivedAt:w.archived_at,versionId:w.current_version_id,
  eligible:w.visibility==='listed'&&!w.archived_at&&!w.hidden,
  operations:{hidden:Boolean(w.hidden),excluded:Boolean(w.excluded),boost:w.boost},
  revisions:{work:w.work_revision,discovery:w.discovery_revision,operations:w.operations_revision}};}

export function createOperationsService({db,bodyJSON,json,hash,administrators=()=>''}){
  const sql=(q,...values)=>db().prepare(q).bind(...values);
  const permitted=user=>Boolean(user?.id)&&new Set(String(administrators()||'').split(/[\s,]+/).filter(Boolean)).has(user.id);
  async function inspect(id){
    const row=await sql(SELECT+' WHERE w.id=?',id).first();if(!row)fail(404,'WORK_NOT_FOUND','作品不存在。');
    return projection(row);
  }
  async function conflict(id){const error=new ApiError(409,'OPERATIONS_CONFLICT','作品、作者展示设置或运营状态已变化，请刷新详情后重新确认。');error.current={work:await inspect(id)};throw error;}
  async function list(params){
    if([...params.keys()].some(k=>!['q','state','before','limit'].includes(k)))fail(422,'INVALID_QUERY','筛选条件无效。');
    const q=(params.get('q')||'').trim(),state=params.get('state')||'all',before=params.get('before'),limit=params.has('limit')?Number(params.get('limit')):24;
    if(q.length>100||!['all','visible','hidden','author-hidden','archived','excluded','boosted'].includes(state)||!Number.isSafeInteger(limit)||limit<1||limit>48||before!==null&&(!/^\d+$/.test(before)||!Number.isSafeInteger(Number(before))||Number(before)<1))fail(422,'INVALID_QUERY','筛选条件无效。');
    const conditions=['1=1'],values=[];
    if(q){conditions.push('instr(lower(w.id||char(10)||w.name||char(10)||w.author_id||char(10)||COALESCE(p.name,w.author_name)),lower(?))>0');values.push(q);}
    const states={visible:"w.archived_at IS NULL AND d.visibility='listed' AND COALESCE(o.hidden,0)=0",hidden:'o.hidden=1','author-hidden':"d.visibility='unlisted'",archived:'w.archived_at IS NOT NULL',excluded:'o.excluded=1',boosted:'o.boost>0'};
    if(states[state])conditions.push(states[state]);
    if(before){conditions.push('w.rowid<?');values.push(Number(before));}
    const rows=(await sql(SELECT.replace('SELECT ','SELECT w.rowid position,')+' WHERE '+conditions.join(' AND ')+' ORDER BY w.rowid DESC LIMIT ?',...values,limit+1).all()).results;
    return {works:rows.slice(0,limit).map(projection),next:rows.length>limit?String(rows[limit-1].position):null};
  }
  async function history(id,before){
    if(before!==null&&(!/^\d+$/.test(before)||!Number.isSafeInteger(Number(before))||Number(before)<1))fail(422,'INVALID_QUERY','审计游标无效。');
    const rows=(await sql(`SELECT seq,revision,action,actor_id,reason,before_json,after_json,created_at FROM ft_operation_actions WHERE work_id=?${before?' AND seq<?':''} ORDER BY seq DESC LIMIT 31`,id,...before?[Number(before)]:[]).all()).results;
    return {history:rows.slice(0,30).map(r=>({sequence:r.seq,revision:r.revision,action:r.action,actorId:r.actor_id,reason:r.reason,before:JSON.parse(r.before_json),after:JSON.parse(r.after_json),createdAt:r.created_at})),next:rows.length>30?String(rows[29].seq):null};
  }
  async function mutate(request,user,id){
    const input=await bodyJSON(request),action=input.action,expected=input.expected;
    const fields=['action','reason','expected',...(action==='categorize'?['category']:action==='recommend'?['boost','excluded']:[])];
    if(!['hide','restore','categorize','recommend'].includes(action)||Object.keys(input).some(k=>!fields.includes(k))||!expected||typeof expected!=='object'||Array.isArray(expected)||Object.keys(expected).length!==3||['work','discovery','operations'].some(k=>!Number.isSafeInteger(expected[k])||expected[k]<(k==='operations'?0:1)))fail(422,'INVALID_OPERATION','请刷新状态并选择有效操作。');
    const reason=requiredText(input.reason,'操作原因',1000),key=eventId(request.headers.get('Idempotency-Key'));
    const category=action==='categorize'?workCategory(input.category):null;
    if(action==='recommend'&&(!Number.isInteger(input.boost)||input.boost<0||input.boost>200||typeof input.excluded!=='boolean'||input.excluded&&input.boost!==0))fail(422,'INVALID_RECOMMENDATION','加权须为 0–200 的整数；排除推荐时加权须为 0。');
    const requestHash=await hash(JSON.stringify({id,action,reason,expected:{work:expected.work,discovery:expected.discovery,operations:expected.operations},category,boost:input.boost,excluded:input.excluded}));
    async function replay(){
      const r=await sql('SELECT work_id,revision,request_hash FROM ft_operation_actions WHERE actor_id=? AND idempotency_key=?',user.id,key).first();
      if(!r)return null;if(r.request_hash!==requestHash)fail(409,'IDEMPOTENCY_CONFLICT','同一提交标识不能用于不同操作，请刷新详情。');
      return {work:await inspect(id),receipt:{workId:r.work_id,revision:r.revision}};
    }
    const prior=await replay();if(prior)return json({...prior,duplicate:true});
    await inspect(id);
    const at=new Date().toISOString();
    const after=`json_set(${BEFORE},'$.operationsRevision',COALESCE(o.revision,0)+1${action==='categorize'?",'$.category',?,'$.discoveryRevision',d.revision+1":action==='recommend'?",'$.boost',?,'$.excluded',?":",'$.hidden',?"})`;
    const changes=action==='categorize'?[category]:action==='recommend'?[input.boost,Number(input.excluded)]:[Number(action==='hide')];
    // Author revision and discovery revision are checked in the same write as
    // the audit/control commit, including races after the preceding read.
    try{await sql(`INSERT INTO ft_operation_actions(work_id,revision,action,actor_id,reason,before_json,after_json,idempotency_key,request_hash,created_at)
      SELECT w.id,COALESCE(o.revision,0)+1,?,?,?,${BEFORE},${after},?,?,? ${FROM}
      WHERE w.id=? AND w.revision=? AND d.revision=? AND COALESCE(o.revision,0)=?`,
      action,user.id,reason,...changes,key,requestHash,at,id,expected.work,expected.discovery,expected.operations).run();}
    catch(error){const committed=await replay();if(committed)return json({...committed,duplicate:true});throw error;}
    const committed=await replay();if(committed)return json({...committed,duplicate:false});return conflict(id);
  }
  async function handle(request,user){
    const url=new URL(request.url),parts=url.pathname.split('/').filter(Boolean);
    if(parts[0]!=='api'||parts[1]!=='operations')return null;
    if(!permitted(user))fail(403,'OPERATIONS_FORBIDDEN','此账号没有运营管理权限。');
    if(parts.length===2&&request.method==='GET')return json({actorId:user.id,categories:WORK_CATEGORIES,maxBoost:200});
    if(parts[2]!=='works')fail(404,'NOT_FOUND','接口不存在。');
    if(parts.length===3&&request.method==='GET')return json(await list(url.searchParams));
    if(parts.length!==4)fail(404,'NOT_FOUND','接口不存在。');
    const id=eventId(parts[3]);
    if(request.method==='GET')return json({work:await inspect(id),...await history(id,url.searchParams.get('before'))});
    if(request.method==='POST')return mutate(request,user,id);
    fail(405,'METHOD_NOT_ALLOWED','不支持该请求方法。');
  }
  return {handle,permitted};
}
