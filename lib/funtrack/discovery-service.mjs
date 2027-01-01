import {isGameplay} from '../../public/gameplay.js';
import {OPERATIONS_VISIBLE} from './operations-service.mjs';
import {ApiError,fail,workCategory} from './rules.mjs';
import {expectedRevision} from './version-rules.mjs';
import {requireActiveWork,archiveConstraint} from './archive-service.mjs';

export function gamePlayChoice(category,value){
  if(value==null||value==='')return null;
  if(category!=='game'||!isGameplay(value))fail(422,'INVALID_GAMEPLAY','请选择有效的游戏主玩法。');
  return value;
}
export function gameDevices(category,value){
  if(value===null||value===undefined)return null;
  if(category!=='game'||!['desktop','mobile','both'].includes(value))fail(422,'INVALID_DEVICES','请选择有效的游戏设备。');
  return value;
}
export const DISCOVERY_COLUMNS=`d.visibility discovery_visibility,d.category work_category,d.review_status discovery_review_status,d.kind discovery_kind,
  d.play_description discovery_play_description,d.submitted_version_id discovery_submitted_version_id,
  d.approved_version_id discovery_approved_version_id,d.review_note discovery_review_note,
  d.revision discovery_revision,d.updated_at discovery_updated_at,
  EXISTS(SELECT 1 FROM ft_work_operations ops WHERE ops.work_id=w.id AND ops.hidden=1) operations_hidden`;
export const DISCOVERY_JOIN=' LEFT JOIN ft_work_discovery d ON d.work_id=w.id';
// Publishing creates a listed row. Missing rows remain fail-closed; review
// fields are retained only as historical data and never gate Feed visibility.
export const DISCOVERY_ELIGIBLE="d.visibility='listed' AND w.archived_at IS NULL AND "+OPERATIONS_VISIBLE;
// This narrower predicate must never govern direct links, historic cards or covers.
export const GAME_DISCOVERY=DISCOVERY_ELIGIBLE+" AND d.category='game'";
export function discoveryJSON(w) {
  return {visibility:w.discovery_visibility||'unlisted',reviewStatus:w.discovery_review_status||'unsubmitted',kind:w.discovery_kind||'unspecified',
    playDescription:w.discovery_play_description||'',submittedVersionId:w.discovery_submitted_version_id||null,
    approvedVersionId:w.discovery_approved_version_id||null,reviewNote:w.discovery_review_note||'',revision:w.discovery_revision||1,
    reviewRequired:false,eligible:w.discovery_visibility==='listed'&&!w.archived_at&&!w.operations_hidden,operationsHidden:Boolean(w.operations_hidden),
    updatedAt:w.discovery_updated_at||w.updated_at||w.created_at};
}
export function initialDiscovery(sql,workId,at,category='other'){return sql("INSERT INTO ft_work_discovery(work_id,visibility,updated_at,category) VALUES (?,'listed',?,?) ON CONFLICT(work_id) DO UPDATE SET category=excluded.category",workId,at,category);}
// Discovery revision concerns author-controlled visibility and category.
// Publishing a version, rolling back or editing metadata leaves it unchanged.
const reviewDisabled=()=>fail(410,'REVIEW_DISABLED','收录确认已停用，作品发布后直接进入 Feed。请刷新页面。');

export function createDiscoveryService({db,ownWork,getWork,workJSON,bodyJSON}) {
  const sql=(query,...values)=>db().prepare(query).bind(...values);
  const json=value=>Response.json(value,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  async function conflict(id){const error=new ApiError(409,'DISCOVERY_CONFLICT','展示状态已变化，请刷新后重试。');error.current={discovery:discoveryJSON(await getWork(id))};throw error;}
  async function fresh(id){return {work:workJSON(await getWork(id))};}
  async function owner(request,user,id) {
    const w=await ownWork(id,user),input=await bodyJSON(request),action=input.action;
    if(action==='submit')return reviewDisabled();
    if(action==='restore'||action==='categorize')requireActiveWork(w);
    const expected=expectedRevision(input.expectedRevision);
    const state=discoveryJSON(w),now=new Date().toISOString();
    if(state.revision!==expected)return conflict(id);
    if(!['hide','restore','categorize'].includes(action))fail(422,'INVALID_DISCOVERY_ACTION','展示操作无效。');
    if(action==='categorize'&&workCategory(input.category)!=='game'&&input.category!==w.work_category)
      fail(422,'GAME_ONLY','只可将旧类型保留或改为游戏。');
    const statement=action==='categorize'
      ?sql('UPDATE ft_work_discovery SET category=?,revision=revision+1,updated_at=? WHERE work_id=? AND revision=? AND EXISTS(SELECT 1 FROM ft_works WHERE id=? AND archived_at IS NULL)',workCategory(input.category),now,id,expected,id)
      :sql('UPDATE ft_work_discovery SET visibility=?,revision=revision+1,updated_at=? WHERE work_id=? AND revision=?',action==='hide'?'unlisted':'listed',now,id,expected);
    let result;
    try{
      if(action==='categorize'&&(input.devices!==undefined||input.gameplay!==undefined)){
        const fields=[],values=[];
        if(input.devices!==undefined){fields.push('devices=?');values.push(gameDevices(input.category,input.devices));}
        if(input.gameplay!==undefined){fields.push('gameplay=?');values.push(gamePlayChoice(input.category,input.gameplay));}
        // Check the same revision inside the transaction before incrementing it.
        const update=sql(`UPDATE ft_works SET ${fields.join(',')} WHERE id=? AND archived_at IS NULL
          AND EXISTS(SELECT 1 FROM ft_work_discovery WHERE work_id=? AND revision=?)`,...values,id,id,expected);
        [,result]=await db().batch([update,statement]);
      }else result=await statement.run();
    }catch(error){if(archiveConstraint(error))requireActiveWork(await getWork(id));throw error;}
    if(!result.meta.changes){if(action==='restore'||action==='categorize')requireActiveWork(await getWork(id));return conflict(id);}return json(await fresh(id));
  }
  return async function handle(request,user){
    const url=new URL(request.url),parts=url.pathname.split('/').filter(Boolean);
    if(parts[0]!=='api')return null;
    if(parts[1]==='works'&&parts.length===4&&parts[3]==='discovery'){
      if(request.method==='GET')return json(await fresh((await ownWork(parts[2],user)).id));
      if(!['POST','PATCH'].includes(request.method))fail(405,'METHOD_NOT_ALLOWED','不支持该请求方法');
      return owner(request,user,parts[2]);
    }
    if(parts[1]==='review')return reviewDisabled();
    return null;
  };
}
