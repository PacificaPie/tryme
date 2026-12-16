import {ApiError,fail,eventId,requiredText} from './rules.mjs';
import {DESCRIBE_SYSTEM_PROMPT,DESCRIBE_SHOT_SYSTEM_PROMPT,CHECK_SYSTEM_PROMPT,POLISH_SYSTEM_PROMPT,COVER_PROMPT,TEXT_COVER_PROMPT,PORTRAIT_PROMPT} from './ai-prompts.mjs';

const prompt=(key,label,description,value)=>({key,label,description,group:'prompts',type:'text',default:value,min:20,max:8000});
const quota=(key,label,env,fallback,max)=>({key,label,description:'按 UTC 自然日计算；修改影响之后的请求，已完成的用量继续计入。',group:'limits',type:'integer',env,default:fallback,min:0,max});
export const AI_CONFIG_DEFINITIONS=Object.freeze([
  prompt('prompt.describe','一句话介绍','发布页自动预填的一句话介绍，只由 DeepSeek 生成。作品材料由服务端另行追加，输出结构固定为 desc。',DESCRIBE_SYSTEM_PROMPT),
  prompt('prompt.describeShot','看截图写一句话介绍','作品读不出文字时，看作品第一屏截图写一句话介绍，只由 DeepSeek 生成。截图和作品材料由服务端另行追加；看不出作品是什么时留空，输出结构固定为 desc。',DESCRIBE_SHOT_SYSTEM_PROMPT),
  prompt('prompt.check','上传检查','文件夹传不上去或传上去会出问题时，向创作者说明原因，只由 DeepSeek 生成。检查结果由服务端另行追加，输出结构固定为 summary / steps / liveSite。',CHECK_SYSTEM_PROMPT),
  prompt('prompt.polish','作品简介润色','控制简介的语言、风格和内容。输出结构由服务端固定为 desc / questions。',POLISH_SYSTEM_PROMPT),
  prompt('prompt.cover','截图生成封面','网站默认展示浏览器窗口。游戏会重新构图，截图仅作玩法参考。自定义提示词对两者生效，游戏构图规则由服务端追加。',COVER_PROMPT),
  prompt('prompt.textCover','文字生成封面','游戏优先使用标题和一句话介绍，简介为空时参考作品材料。服务器追加构图和标题留白规则。',TEXT_COVER_PROMPT),
  prompt('prompt.portrait','照片生成形象','根据已获授权的照片生成个人形象。照片同意、大小和格式检查保持有效。',PORTRAIT_PROMPT),
  ...[['describe','一句话介绍'],['describeShot','看截图写一句话介绍'],['check','上传检查'],['polish','简介润色'],['cover','封面生成'],['portrait','形象生成']].map(([kind,label])=>({key:'enabled.'+kind,label:label+'开关',
    description:kind==='describeShot'?'关闭后，读不出文字的作品不再截图写介绍，读得到文字的照常写。一句话介绍开关和部署层总开关始终优先。':'关闭后停止这项 AI 功能的新请求。部署层总开关和地区限制始终优先。',group:'limits',type:'boolean',default:true})),
  quota('limit.describe','每人每日一句话介绍次数','FUNTRACK_AI_DESCRIBE_DAILY',20,100),
  quota('limit.check','每人每日上传检查次数','FUNTRACK_AI_CHECK_DAILY',20,100),
  quota('limit.polish','每人每日简介次数','FUNTRACK_AI_POLISH_DAILY',10,100),
  quota('limit.cover','每人每日封面次数','FUNTRACK_AI_COVER_DAILY',3,20),
  quota('limit.portrait','每人每日形象次数','FUNTRACK_AI_PORTRAIT_DAILY',3,20),
  quota('limit.siteText','全站每日文字次数','FUNTRACK_AI_SITE_TEXT_DAILY',3000,10000),
  quota('limit.siteImage','全站每日图片次数','FUNTRACK_AI_SITE_IMAGE_DAILY',300,1000),
]);
const definitions=new Map(AI_CONFIG_DEFINITIONS.map(d=>[d.key,d]));
const missingTable=error=>/no such table:\s*ft_runtime_config\b/i.test(String(error?.message||error));
function baseline(d,env){
  const value=d.env?env[d.env]:undefined;
  if(d.type==='integer'&&(typeof value==='number'||typeof value==='string'&&/^\d{1,9}$/.test(value.trim()))){const n=Number(value);if(Number.isSafeInteger(n)&&n>=0)return n;}
  return d.default;
}
function checkedValue(d,value){
  if(value===null)return null;
  if(d.type==='text'){
    if(typeof value!=='string'||value.trim().length<d.min||value.length>d.max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))fail(422,'INVALID_CONFIG_VALUE',`${d.label}须为 ${d.min}–${d.max} 字的文字。`);
    return value.trim();
  }
  if(d.type==='boolean'&&typeof value==='boolean')return value;
  if(d.type==='integer'&&Number.isSafeInteger(value)&&value>=d.min&&value<=d.max)return value;
  fail(422,'INVALID_CONFIG_VALUE',d.type==='boolean'?'功能开关须为开启或关闭。':`${d.label}须为 ${d.min}–${d.max} 的整数。`);
}
// The screenshot is a way of writing the description: whatever turns the description off turns it off too.
function deploymentDisabled(env,setting){
  const kind=setting==='describeShot'?'describe':setting,value=env.FUNTRACK_AI_DISABLED;
  if(value===undefined||value===null||value==='')return false;
  if(typeof value!=='string')return true;
  const kinds=value.split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
  return kinds.some(v=>!['describe','check','polish','cover','portrait'].includes(v))||kinds.includes(kind);
}
// No cross-request cache: a published change affects the next AI request. A storage
// outage must not silently remove an administrator's disabled flag or lower quota.
export async function readRuntimeAI(db,env={}){
  let rows=[];
  try{rows=(await db().prepare("SELECT key,value_json,revision,updated_at,updated_by FROM ft_runtime_config WHERE key NOT LIKE 'feed.%'").all()).results;}
  catch(error){if(!missingTable(error))throw new ApiError(503,'CONFIG_UNAVAILABLE','AI 配置暂不可用，请稍后重试。');}
  const saved=new Map(rows.map(row=>[row.key,row]));
  return AI_CONFIG_DEFINITIONS.map(d=>{
    const row=saved.get(d.key);let value=null;
    if(row)try{value=checkedValue(d,JSON.parse(row.value_json));}catch{throw new ApiError(503,'CONFIG_UNAVAILABLE','AI 配置暂不可用，请稍后重试。');}
    const base=baseline(d,env),blockedByDeployment=d.key.startsWith('enabled.')&&deploymentDisabled(env,d.key.slice(8));
    return {...d,default:base,value,effective:blockedByDeployment?false:value??base,blockedByDeployment,revision:row?.revision||0,updatedAt:row?.updated_at||null,updatedBy:row?.updated_by||null};
  });
}

export function createRuntimeConfigService({db,env=()=>({}),bodyJSON,json,hash}){
  const sql=(query,...values)=>db().prepare(query).bind(...values);
  const inspect=async key=>(await readRuntimeAI(db,env())).find(d=>d.key===key);
  async function history(key,before){
    if(before!==null&&(!/^\d+$/.test(before)||!Number.isSafeInteger(Number(before))||Number(before)<1))fail(422,'INVALID_QUERY','配置记录游标无效。');
    const rows=(await sql(`SELECT revision,value_json,previous_json,actor_id,reason,created_at FROM ft_runtime_config_revisions WHERE key=?${before?' AND revision<?':''} ORDER BY revision DESC LIMIT 21`,key,...before?[Number(before)]:[]).all()).results;
    return {history:rows.slice(0,20).map(r=>({revision:r.revision,value:JSON.parse(r.value_json),previous:JSON.parse(r.previous_json),actorId:r.actor_id,reason:r.reason,createdAt:r.created_at})),next:rows.length>20?String(rows[19].revision):null};
  }
  async function publish(request,user,key){
    const input=await bodyJSON(request),d=definitions.get(key);
    if(Object.keys(input).some(k=>!['value','expectedRevision','reason'].includes(k))||!Object.hasOwn(input,'value')||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0)fail(422,'INVALID_CONFIG','请刷新配置后重试。');
    const value=checkedValue(d,input.value),reason=requiredText(input.reason,'修改原因',1000),idempotency=eventId(request.headers.get('Idempotency-Key'));
    const requestHash=await hash(JSON.stringify({key,value,reason,expectedRevision:input.expectedRevision}));
    async function replay(){
      const row=await sql('SELECT key,revision,request_hash FROM ft_runtime_config_revisions WHERE actor_id=? AND idempotency_key=?',user.id,idempotency).first();
      if(!row)return null;
      if(row.request_hash!==requestHash)fail(409,'IDEMPOTENCY_CONFLICT','同一提交标识不能用于不同配置修改。');
      return {config:await inspect(key),receipt:{key,revision:row.revision}};
    }
    const previous=await replay();if(previous)return json({...previous,duplicate:true});
    try{await sql(`INSERT INTO ft_runtime_config_revisions(key,revision,value_json,previous_json,actor_id,reason,idempotency_key,request_hash,created_at)
      SELECT ?,COALESCE(c.revision,0)+1,?,COALESCE(c.value_json,'null'),?,?,?,?,? FROM (SELECT 1) seed
      LEFT JOIN ft_runtime_config c ON c.key=? WHERE COALESCE(c.revision,0)=?`,
      key,JSON.stringify(value),user.id,reason,idempotency,requestHash,new Date().toISOString(),key,input.expectedRevision).run();}
    catch(error){const saved=await replay();if(saved)return json({...saved,duplicate:true});throw error;}
    const saved=await replay();if(saved)return json({...saved,duplicate:false});
    const error=new ApiError(409,'CONFIG_CONFLICT','其他管理员已修改此配置，请刷新后重新确认。');error.current={config:await inspect(key)};throw error;
  }
  // Called only after the operations service's administrator check.
  async function handle(request,user){
    const url=new URL(request.url),parts=url.pathname.split('/').filter(Boolean);
    if(parts[2]!=='config')return null;
    if(parts.length===3&&request.method==='GET')return json({configs:await readRuntimeAI(db,env())});
    const key=parts[3];if(parts.length!==4||!definitions.has(key))fail(404,'CONFIG_NOT_FOUND','配置不存在。');
    if(request.method==='GET')return json({config:await inspect(key),...await history(key,url.searchParams.get('before'))});
    if(request.method==='POST')return publish(request,user,key);
    fail(405,'METHOD_NOT_ALLOWED','不支持该请求方法。');
  }
  return {handle};
}
