import {landingPicks} from '../../public/landing/selection.js';
import {eventId, fail, requiredText} from './rules.mjs';
import {GAME_DISCOVERY} from './discovery-service.mjs';
import {OPERATIONS_RECOMMENDABLE} from './operations-service.mjs';
import {HOME_AREAS, HOME_RULES, HOME_TITLE, defaultHomepage, pinState} from '../../public/homepage-rules.js';

const KEY = 'feed.homepage';
const areas = Object.keys(HOME_AREAS);
const publicAreas = ['featured','game'];
const eligible = GAME_DISCOVERY+' AND '+OPERATIONS_RECOMMENDABLE;
const invalid = message => fail(422, 'INVALID_HOMEPAGE', message);
function fields(value, allowed) {
  if (!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(k=>!allowed.includes(k)))
    invalid('推荐设置格式有误，请检查后重试。');
}
function timestamp(value) {
  if (typeof value!=='string' || value.length!==24 || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString()!==value)
    invalid('请填写有效的展示时间。');
  return value;
}
function validate(config) {
  fields(config,['title',...areas]);
  fields(config.title,['zh','en']);
  const result = {title:{}};
  for (const locale of ['zh','en']) {
    const title = config.title[locale];
    if (typeof title!=='string' || title.length>48 || /[\x00-\x1f\x7f]/.test(title)) invalid('栏目名称请使用 48 字以内的单行文字。');
    result.title[locale] = title.trim() || HOME_TITLE[locale];
  }
  for (const area of areas) {
    const ids = new Set(), slots = config[area];
    if (!Array.isArray(slots) || slots.length!==HOME_AREAS[area]) invalid('请保留每个区域的全部推荐位。');
    result[area] = slots.map(slot => {
      fields(slot,['rule','pin']);
      if (typeof slot.rule!=='string' || !Object.hasOwn(HOME_RULES,slot.rule)) invalid('请选择有效的排序规则。');
      const item = {rule:slot.rule};
      if (slot.pin!==undefined) {
        fields(slot.pin,['workId','start','end']);
        const workId = eventId(slot.pin.workId);
        if (ids.has(workId)) invalid('同一区域不能重复指定一件作品。');
        ids.add(workId);
        const start = slot.pin.start==null ? null : timestamp(slot.pin.start);
        const end = slot.pin.end==null ? null : timestamp(slot.pin.end);
        if (start && end && end<=start) invalid('结束时间须晚于开始时间。');
        item.pin = {workId,start,end};
      }
      return item;
    });
  }
  return result;
}

// Reserve all active pins before filling even the first automatic position. A pool
// of N per metric suffices: at most N-1 distinct works can have been used.
// The optional preview clock selects a pin window only. Neither present-day
// eligibility nor the ranking pool can be reconstructed from a supplied time.
export function deviceCondition(device) {
  if(device==null)return '1';
  if(device==='mobile')return "(d.category<>'game' OR w.devices IN ('mobile','both'))";
  if(device==='desktop')return "(d.category<>'game' OR w.devices IS NULL OR w.devices IN ('desktop','both'))";
  throw fail(422,'INVALID_QUERY','无效的设备类型');
}
export async function selectShelf(db, workQuery, area, slots, pinAt, device) {
  const eligibleForDevice=eligible+' AND '+deviceCondition(device);
  const readAt = new Date().toISOString();
  // Fixed picks must survive pagination and never be auto-filled by ranking.
  if (area==='landing') {
    const ids = slots.map(([,id])=>id);
    const query = workQuery+' WHERE '+eligibleForDevice+' AND w.created_at<=? AND w.id IN ('+ids.map(()=>'?').join(',')+')';
    return (await db().prepare(query).bind(readAt,...ids).all()).results;
  }
  const pins = slots.map(s=>pinState(s.pin,pinAt)==='active'?s.pin.workId:null);
  const ids = pins.filter(Boolean), rules = [...new Set(slots.map(s=>s.rule))];
  const metrics = {
    // Accounts' views only, like the Feed's own order (recommendation-service.mjs): a signed-out visitor's are not a ranking signal.
    views:"(SELECT COUNT(*) FROM ft_events e WHERE e.work_id=w.id AND e.event_type='work_view' AND e.actor_id<>w.author_id AND e.actor_id NOT LIKE 'guest:%' AND e.received_at<=?) DESC,",
    likes:"(SELECT COUNT(*) FROM ft_work_likes l WHERE l.work_id=w.id AND l.created_at<=?) DESC,",
    newest:''
  };
  const positions = rules.map(rule=>'ROW_NUMBER() OVER (ORDER BY '+metrics[rule]+'w.created_at DESC,w.id DESC) AS pos_'+rule);
  const category = area==='featured'?[]:[area];
  const predicate = rules.map(rule=>'r.pos_'+rule+'<='+slots.length);
  if (ids.length) predicate.push('r.id IN ('+ids.map(()=>'?').join(',')+')');
  const query = `WITH ranked AS (SELECT w.id,${positions.join(',')}
    FROM ft_works w JOIN ft_work_discovery d ON d.work_id=w.id
    WHERE w.created_at<=? AND ${eligibleForDevice} ${category.length?'AND d.category=?':''})
    ${workQuery.replace('SELECT ','SELECT '+rules.map(rule=>'r.pos_'+rule).join(',')+',')}
    JOIN ranked r ON r.id=w.id WHERE ${predicate.join(' OR ')}`;
  const cutoffs = rules.filter(rule=>rule!=='newest').map(()=>readAt);
  const {results} = await db().prepare(query).bind(...cutoffs,readAt,...category,...ids).all();
  const byId = new Map(results.map(w=>[w.id,w]));
  const used = new Set(ids);
  return slots.map(({rule},i)=>{
    if (byId.has(pins[i])) return byId.get(pins[i]);
    const key = 'pos_'+rule;
    let best = null;
    for (const w of results) if (!used.has(w.id) && (!best || w[key]<best[key])) best=w;
    if (best) used.add(best.id);
    return best;
  });
}

export function createHomepageService({db,bodyJSON,json,hash,renderShelves}) {
  const sql = (query,...values)=>db().prepare(query).bind(...values);
  async function inspect() {
    const row=await sql('SELECT value_json,revision,updated_at FROM ft_runtime_config WHERE key=?',KEY).first();
    const state=row?JSON.parse(row.value_json):{published:defaultHomepage(),draft:null,publishedRevision:0};
    return {...state,revision:row?.revision||0,updatedAt:row?.updated_at||null};
  }

  async function read(params,user) {
    const area=params.get('shelf');
    if (!user && area==='landing' && params.size===1) {
      const {landing}=await renderShelves({landing:landingPicks},[area],new Date().toISOString(),null);
      return json({works:landing});
    }
    if (!areas.includes(area) || [...params.keys()].some(k=>!['shelf','device','category','sort','limit'].includes(k)) ||
        (params.has('category') && params.get('category')!==area) ||
        (params.has('limit') && params.get('limit')!==String(HOME_AREAS[area])) ||
        (params.has('sort') && params.get('sort')!==(area==='featured'?'likes':'recommended')))
      fail(422,'INVALID_QUERY','首页推荐区域无效。');
    if(area==='website')return json({works:[],sort:'recommended',asOf:new Date().toISOString()});
    // No draft, operation metadata, time overrides or pin IDs reach this path.
    const row=await sql("SELECT json_extract(value_json,'$.published') AS live FROM ft_runtime_config WHERE key=?",KEY).first();
    const config=row?validate(JSON.parse(row.live)):defaultHomepage();
    const at=new Date().toISOString();
    const shelves=await renderShelves(config,[area],at,user,params.get('device'));
    const works=shelves[area].filter(Boolean);
    const sort=area==='featured'&&config.featured.every(s=>s.rule==='likes'&&pinState(s.pin,at)!=='active')?'likes':'recommended';
    return json({works,sort,asOf:at,...area==='featured'?{title:config.title}:{}});
  }

  async function preview(input) {
    fields(input,['config','at']);
    const config=validate(input.config),at=input.at==null?new Date().toISOString():timestamp(input.at);
    const ids=[...new Set(publicAreas.flatMap(a=>config[a].flatMap(s=>s.pin?[s.pin.workId]:[])))];
    const [shelves,pins]=await Promise.all([
      renderShelves(config,publicAreas,at,null),
      ids.length?sql(`SELECT w.id,w.name,d.category,(${eligible}) eligible
        FROM ft_works w JOIN ft_work_discovery d ON d.work_id=w.id WHERE w.id IN (${ids.map(()=>'?')})`,...ids).all():{results:[]}
    ]);
    return json({at,shelves,pins:pins.results,title:config.title});
  }

  async function save(request,user,action,input) {
    fields(input,['config','expectedRevision','reason']);
    const config=validate(input.config),expected=input.expectedRevision;
    if (!Number.isSafeInteger(expected)||expected<0) invalid('请刷新后重试。');
    const reason=action==='publish'?requiredText(input.reason,'发布原因',1000):'保存首页推荐草稿';
    const key=eventId(request.headers.get('Idempotency-Key'));
    const digest=await hash(JSON.stringify({key:KEY,action,config,expected,reason}));
    async function replay(duplicate=true) {
      const row=await sql('SELECT revision,request_hash FROM ft_runtime_config_revisions WHERE actor_id=? AND idempotency_key=?',user.id,key).first();
      if (!row) return null;
      if (row.request_hash!==digest) fail(409,'IDEMPOTENCY_CONFLICT','同一提交标识不能用于不同操作。');
      return json({state:await inspect(),receipt:{revision:row.revision},duplicate});
    }
    const prior=await replay();
    if (prior) return prior;
    const current=await inspect(),now=new Date().toISOString();
    const publishing=action==='publish';
    // Ignore even a stale client's submitted website layout. Do not promote a hidden draft.
    const websiteDraft=current.draft?.website??current.websiteDraft;
    config.website=publishing?current.published.website:(websiteDraft??current.published.website);
    const state=publishing?{published:config,draft:null,publishedRevision:expected+1,...(websiteDraft?{websiteDraft}:{})}:
      {published:current.published,draft:config,publishedRevision:current.publishedRevision};
    const checks=[];
    for (const area of publicAreas) for (const [i,{pin}] of config[area].entries()) {
      if (!pin) continue;
      // A stale pin already in the live layout is harmless. It must not prevent
      // editing an unrelated slot; visibility is always rechecked on reads.
      if (JSON.stringify(current.published[area][i].pin)===JSON.stringify(pin)) continue;
      if (pin.end && pin.end<=now) invalid('新指定作品的结束时间已过，请调整或取消指定。');
      checks.push({area,id:pin.workId});
    }
    // Existing runtime-config trigger commits one immutable audit row and the
    // entire layout together. Check revisions and eligible pins inside that write.
    try {
      await sql(`INSERT INTO ft_runtime_config_revisions(key,revision,value_json,previous_json,actor_id,reason,idempotency_key,request_hash,created_at)
        SELECT ?,COALESCE(c.revision,0)+1,?,COALESCE(c.value_json,'null'),?,?,?,?,? FROM (SELECT 1) seed
        LEFT JOIN ft_runtime_config c ON c.key=? WHERE COALESCE(c.revision,0)=?
        AND NOT EXISTS (SELECT 1 FROM json_each(?) p WHERE NOT EXISTS (
          SELECT 1 FROM ft_works w JOIN ft_work_discovery d ON d.work_id=w.id
          WHERE w.id=json_extract(p.value,'$.id') AND ${eligible}
          AND json_extract(p.value,'$.area') IN ('featured',d.category)))`,
        KEY,JSON.stringify(state),user.id,reason,key,digest,now,KEY,expected,JSON.stringify(checks)).run();
    } catch (error) {
      const saved=await replay();
      if (saved) return saved;
      throw error;
    }
    const saved=await replay(false);
    if (saved) return saved;
    if ((await inspect()).revision!==expected) fail(409,'CONFIG_CONFLICT','推荐设置已被其他管理员更新，请重新加载后再编辑。');
    invalid('指定作品已不可推荐或分类不符，请重新选择。');
  }

  // Called exclusively behind the existing operations administrator gate.
  async function handle(request,user,parts) {
    if (parts.length===3 && request.method==='GET') return json({state:await inspect()});
    if (parts.length!==4 || request.method!=='POST' || !['draft','publish','preview'].includes(parts[3]))
      fail(404,'NOT_FOUND','接口不存在。');
    const input=await bodyJSON(request);
    return parts[3]==='preview'?preview(input):save(request,user,parts[3],input);
  }
  return {read,handle};
}
