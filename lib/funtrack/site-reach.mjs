import {channels,entries,surfaces} from '../../public/reach-contract.js';
import {fail,verifyWrite} from './rules.mjs';

const enabled=env=>env?.FUNTRACK_SITE_REACH==='1';
const day=ms=>new Date(ms).toISOString().slice(0,10);
const budget=env=>/^[1-9]\d{0,2}$/.test(env.FUNTRACK_REACH_PER_MINUTE||'')?Number(env.FUNTRACK_REACH_PER_MINUTE):120;
const MAX_ROWS=20000;
const keys=['visit','device','entry','channel','surface','stage','direct','second'];
export async function publicReach(request,{env,db,bodyJSON,json}){
  const url=new URL(request.url);
  if(url.pathname!=='/api/public/reach')return null;
  const active=enabled(env)&&request.headers.get('DNT')!=='1'&&request.headers.get('Sec-GPC')!=='1';
  if(url.search)fail(422,'INVALID_QUERY','不支持额外参数');
  if(request.method==='GET')return json({enabled:active});
  if(request.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','请求方法无效');
  verifyWrite(request);
  if(!active)return json({enabled:false});
  // Bound anonymous POST traffic per colo, including malformed requests. Domestic requests share a gateway.
  // Treat an unavailable production limiter as unavailable telemetry, never a reason to block gameplay.
  if(env.REACH_LIMIT||env.APP_ORIGIN==='https://trymecard.com'){
    try{
      if(!(await env.REACH_LIMIT.limit({key:'site-reach'})).success)return json({advanced:false},429);
    }catch{return json({available:false},503);}
  }
  const data=await bodyJSON(request,512);
  const {visit,device,entry,channel,surface,stage,direct,second}=data;
  if(Object.keys(data).some(k=>!keys.includes(k))||typeof visit!=='string'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(visit)||
    !channels.includes(channel)||!entries.includes(entry)||!surfaces.includes(surface)||
    !['desktop','mobile'].includes(device)||!Number.isInteger(stage)||stage<0||stage>5||
    ![0,1].includes(second)||(second&&direct<2)||!Number.isInteger(direct)||direct<0||direct>3||direct<stage-2||(stage===0)!==(surface==='none'))
    fail(422,'INVALID_REACH','统计格式无效');
  // Client reports are advisory. Bound anonymous D1 writes regardless of attacker-controlled visit keys.
  const cap=budget(env);
  try{
    const result=await db().prepare(`INSERT INTO ft_site_reach(day,visit,channel,device,entry,surface,stage,direct,second)
      SELECT date('now'),?,?,?,?,?,?,?,?
      WHERE NOT EXISTS(SELECT 1 FROM ft_reach_budget WHERE day=date('now') AND minute=strftime('%H:%M','now') AND writes>=?)
      ON CONFLICT(day,visit) DO UPDATE SET second=max(second,excluded.second),stage=max(stage,excluded.stage),direct=max(direct,excluded.direct),
        surface=CASE WHEN excluded.stage>stage THEN excluded.surface ELSE surface END
      WHERE excluded.stage>stage OR excluded.direct>direct OR excluded.second>second`)
      .bind(visit,channel,device,entry,surface,stage,direct,second,cap).run();
    return json({advanced:result.meta.changes>0});
  }catch{return json({available:false},503);}
}

export async function reachReport(params,{env,db},now=Date.now()){
  const days=params.get('days')||'7';
  if(!['1','7'].includes(days)||params.size>1||[...params.keys()].some(k=>k!=='days'))
    fail(422,'INVALID_QUERY','仅支持今天或最近七天');
  const window={from:day(now-(Number(days)-1)*86400000),through:day(now),utc:true};
  if(!enabled(env))return {...window,state:'disabled'};
  try{
    // Index prefix, strict row ceiling before grouping. Never serve truncated totals as complete.
    const {results}=await db().prepare(`WITH sample AS (
      SELECT channel,entry,stage,direct,second FROM ft_site_reach WHERE day BETWEEN ? AND ? LIMIT ?)
      SELECT channel,count(*) visits,sum(entry='guide') guides,sum(stage>=1) seen,sum(stage>=2) details,sum(stage>=3) ready,
        sum(stage>=4) started,sum(stage>=5) engaged,sum(direct>=2) allStarts,sum(direct>=3) allEngaged,sum(second) second
      FROM sample GROUP BY channel ORDER BY visits DESC,channel`).bind(window.from,window.through,MAX_ROWS+1).all();
    if(!results.length)return {...window,state:'empty'};
    const totals={};
    for(const row of results)for(const key of Object.keys(row))if(key!=='channel')totals[key]=(totals[key]||0)+row[key];
    if(totals.visits>MAX_ROWS)return {...window,state:'overflow'};
    // At most seven daily counters, separate from conversion totals. The cap can change over time.
    const {peak}=await db().prepare('SELECT max(peak) peak FROM ft_reach_budget WHERE day BETWEEN ? AND ?')
      .bind(window.from,window.through).first();
    return {...window,state:'ok',totals,channels:results,peak:peak||0,cap:budget(env)};
  }catch{return {...window,state:'unavailable'};}
}

export async function expireReach(db){
  await db.prepare("DELETE FROM ft_reach_budget WHERE day IN (SELECT day FROM ft_reach_budget WHERE day<date('now','-7 days') LIMIT 32)").run();
  return db.prepare(`DELETE FROM ft_site_reach WHERE (day,visit) IN
    (SELECT day,visit FROM ft_site_reach WHERE day<date('now','-7 days') LIMIT 1000)`).run();
}
