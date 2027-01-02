import {channels,entries,surfaces,sites,sources,methods,timings,audiences} from '../../public/reach-contract.js';
import {fail,verifyWrite} from './rules.mjs';

const enabled=env=>env?.FUNTRACK_SITE_REACH==='1';
const day=ms=>new Date(ms).toISOString().slice(0,10);
const budget=env=>/^[1-9]\d{0,2}$/.test(env.FUNTRACK_REACH_PER_MINUTE||'')?Number(env.FUNTRACK_REACH_PER_MINUTE):18;
const MAX_ROWS=20000;
const optional={site:sites,source:sources,attribution:methods,audience:audiences,latency:timings,ttfb:timings};
const keys=['visit','device','entry','channel','surface','stage','direct','second','landing',...Object.keys(optional)];
function invalidDimensions(data){
  for(const [key,values] of Object.entries(optional))if(key in data&&!values.includes(data[key]))return true;
  const {source,channel,landing,entry,direct,attribution,latency}=data;
  if(source&&(['xhs','wechat'].includes(source)?'social':source)!==channel)return true;
  if(attribution&&(attribution==='none')!==(channel==='direct'))return true;
  if(latency&&!direct)return true;
  return landing!==undefined&&(entry!=='work'||!Number.isInteger(landing)||landing<0||landing>4||landing>direct+1);
}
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
  if(invalidDimensions(data)||Object.keys(data).some(k=>!keys.includes(k))||typeof visit!=='string'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(visit)||
    !channels.includes(channel)||!entries.includes(entry)||!surfaces.includes(surface)||
    !['desktop','mobile'].includes(device)||!Number.isInteger(stage)||stage<0||stage>5||
    ![0,1].includes(second)||(second&&direct<2)||!Number.isInteger(direct)||direct<0||direct>3||direct<stage-2||(stage===0)!==(surface==='none'))
    fail(422,'INVALID_REACH','统计格式无效');
  // Client reports are advisory. Bound anonymous D1 writes regardless of attacker-controlled visit keys.
  const cap=budget(env);
  try{
    const result=await db().prepare(`INSERT INTO ft_site_reach(day,visit,channel,device,entry,surface,stage,direct,second,
        site,source,attribution,audience,latency,ttfb,landing)
      SELECT date('now'),?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
      WHERE NOT EXISTS(SELECT 1 FROM ft_reach_budget WHERE day=date('now') AND minute=strftime('%H:%M','now') AND writes>=?)
      ON CONFLICT(day,visit) DO UPDATE SET second=max(second,excluded.second),stage=max(stage,excluded.stage),direct=max(direct,excluded.direct),
        audience=coalesce(audience,excluded.audience),latency=coalesce(latency,excluded.latency),
        landing=CASE WHEN entry='work' AND coalesce(excluded.landing,-1)>coalesce(landing,-1) THEN excluded.landing ELSE landing END,
        surface=CASE WHEN excluded.stage>stage THEN excluded.surface ELSE surface END
      WHERE excluded.stage>stage OR excluded.direct>direct OR excluded.second>second
        OR (entry='work' AND coalesce(excluded.landing,-1)>coalesce(landing,-1))`)
      .bind(visit,channel,device,entry,surface,stage,direct,second,data.site??null,data.source??null,data.attribution??null,
        data.audience??null,data.latency??null,data.ttfb??null,data.landing??null,cap).run();
    if(result.meta.changes)return json({advanced:true});
    // Cold path only. A replay needs no retry. A blocked advancement should be
    // visible as 429 in platform metrics without writing another rejection log.
    const limited=await db().prepare(`SELECT 1 limited FROM ft_reach_budget
      WHERE day=date('now') AND minute=strftime('%H:%M','now') AND writes>=?
      AND NOT EXISTS(SELECT 1 FROM ft_site_reach WHERE day=date('now') AND visit=?
        AND stage>=? AND direct>=? AND second>=? AND (entry<>'work' OR coalesce(landing,-1)>=?))`)
      .bind(cap,visit,stage,direct,second,data.landing??-1).first();
    return limited?json({advanced:false,limited:true},429):json({advanced:false});
  }catch{return json({available:false},503);}
}

export async function expireReach(db){
  await db.prepare("DELETE FROM ft_reach_budget WHERE day IN (SELECT day FROM ft_reach_budget WHERE day<date('now','-7 days') LIMIT 32)").run();
  return db.prepare(`DELETE FROM ft_site_reach WHERE (day,visit) IN
    (SELECT day,visit FROM ft_site_reach WHERE day<date('now','-7 days') LIMIT 1000)`).run();
}

export function reportWindow(params,now=Date.now()){
  const days=params.get('days')??'7',offset=params.get('offset')??'0';
  if(!['1','7'].includes(days)||!/^\d$/.test(offset)||+offset+(+days)>8||
    [...params.keys()].some(k=>!['days','offset'].includes(k)||params.getAll(k).length!==1))
    fail(422,'INVALID_QUERY','仅支持保留期内的单日或连续七天');
  return {from:day(now-(+offset+(+days)-1)*86400000),through:day(now-offset*86400000),utc:true,partial:offset==='0'};
}

const dimensions=['day','device','site','channel','source','attribution','entry','surface','audience','latency','ttfb'];
// D1 returns counts only. Bound both scanned visits and intermediate group cardinality.
// Never return the cross-product of dimensions or document IDs from the administrator API.
const groupedSQL=`WITH sample AS (
  SELECT ${dimensions.join(',')},stage,direct,second,landing FROM ft_site_reach WHERE day BETWEEN ? AND ? LIMIT ?)
  SELECT ${dimensions.join(',')},count(*) visits,sum(entry='guide') guides,sum(stage>=1) seen,
    sum(stage>=2) details,sum(stage>=3) ready,sum(stage>=4) started,sum(stage>=5) engaged,
    sum(direct>=1) allReady,sum(direct>=2) allStarts,sum(direct>=3) allEngaged,sum(second) second,
    count(landing) workEntries,count(*) FILTER(WHERE landing>=1) workDetails,
    count(*) FILTER(WHERE landing>=2) workReady,count(*) FILTER(WHERE landing>=3) workStarts,
    count(*) FILTER(WHERE landing=4) workEngaged
  FROM sample GROUP BY ${dimensions.join(',')} LIMIT 3001`;

function breakdown(rows,key){
  const map=new Map();
  for(const row of rows){
    const value=key==='source'&&!row.source?(row.channel==='social'?'social':row.channel):row[key]??'unknown';
    const item=map.get(value)||{[key]:value};
    for(const [metric,n] of Object.entries(row))if(!dimensions.includes(metric))item[metric]=(item[metric]||0)+n;
    map.set(value,item);
  }
  return [...map.values()].sort((a,b)=>key==='day'?a.day.localeCompare(b.day):b.visits-a.visits);
}
export async function reachReport(params,{env,db},now=Date.now()){
  const window=reportWindow(params,now);
  if(!enabled(env))return {...window,state:'disabled'};
  try{
    const {results}=await db().prepare(groupedSQL).bind(window.from,window.through,MAX_ROWS+1).all();
    if(results.length>3000||results.reduce((n,r)=>n+r.visits,0)>MAX_ROWS)return {...window,state:'overflow'};
    const {results:budgets}=await db().prepare('SELECT day,peak FROM ft_reach_budget WHERE day BETWEEN ? AND ? ORDER BY day')
      .bind(window.from,window.through).all();
    const rows=results.filter(r=>r.channel!=='qa');
    const status={...window,cap:budget(env),peak:Math.max(0,...budgets.map(r=>r.peak)),budgets,
      qa:results.reduce((n,r)=>n+(r.channel==='qa'?r.visits:0),0)};
    if(!rows.length)return {...status,state:'empty'};
    const totals=breakdown(rows,'total')[0];
    delete totals.total;
    return {...status,state:'ok',totals,channels:breakdown(rows,'channel'),days:breakdown(rows,'day'),
      devices:breakdown(rows,'device'),sites:breakdown(rows,'site'),sources:breakdown(rows,'source'),
      methods:breakdown(rows,'attribution'),entries:breakdown(rows,'entry'),audiences:breakdown(rows,'audience'),
      surfaces:breakdown(rows.filter(r=>r.surface!=='none'),'surface'),
      latency:breakdown(rows.filter(r=>r.allReady),'latency'),ttfb:breakdown(rows,'ttfb')};
  }catch{return {...window,state:'unavailable'};}
}
