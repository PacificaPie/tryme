import {mountSearchConsole} from './search-console.js';

const labels={
  direct:'无来源信息',internal:'站内',search:'搜索',ai:'AI 工具',social:'其他或未细分社交',creator:'创作者分享',
  community:'社群',other:'其他',xhs:'小红书',wechat:'微信',mobile:'手机视口',desktop:'桌面视口',
  guest:'游客',member:'已登录',author:'作者本人',unknown:'未知',com:'trymecard.com',cn:'trymecard.cn',
  work:'作品直达',feed:'发现页',home:'首页',publish:'发布页',guide:'发布指南',featured:'精选',grid:'列表',
  recommend:'推荐位',library:'游戏库',none:'无来源',tag:'渠道标签',referrer:'来源站点'
};
const status={
  disabled:'站点统计未开启。创作者原有统计独立运行。',
  unavailable:'统计暂不可用，请检查服务、权限与数据库迁移。',
  empty:'此窗口未收到可用样本。请检查采集开关、拦截和限流。',
  overflow:'超出查询上限（20,000 次加载或 3,000 个分组）。未展示部分合计，请切换单日或离线汇总。'
};
const fmt=n=>typeof n==='number'?n.toLocaleString('zh-CN'):n??'—';
const rate=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
const note=text=>'<p>'+text+'</p>';
const alert=text=>'<p role="status" class="insight-notice">'+text+'</p>';
const title=text=>'<h2>'+text+'</h2>';
const label=key=>Object.hasOwn(labels,key)?labels[key]:'未知';
const cards=items=>'<div class="reach-cards">'+items.map(([name,value,detail])=>
  `<div>${name}<strong>${fmt(value)}</strong>${detail?`<small>${detail}</small>`:''}</div>`).join('')+'</div>';
const ratio=(name,n,d)=>[name,rate(n,d),fmt(n)+' / '+fmt(d)];
function table(headings,rows){
  if(!rows.length)return note('暂无对应样本。');
  return `<div class="insight-table" tabindex="0" role="region" aria-label="${headings[0]}统计，可横向滑动">
    <table><thead><tr>${headings.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead><tbody>
    ${rows.map(([name,...values])=>`<tr><th scope="row">${name}</th>${values.map(v=>'<td>'+fmt(v)+'</td>').join('')}</tr>`).join('')}
    </tbody></table></div>`;
}
const channelTable=(name,rows,key)=>table([name,'加载','指南','可见','首次¹','持续¹','第二款','再玩率'],
  rows.map(r=>[label(r[key]),r.visits,r.guides,r.seen,r.allStarts,r.allEngaged,r.second,rate(r.second,r.allStarts)]));
const pathTable=(name,rows,key)=>table([name,'可见','详情','就绪','首次','持续','持续 / 可见','全入口首次','第二款'],
  rows.map(r=>[label(r[key]),r.seen,r.details,r.ready,r.started,r.engaged,rate(r.engaged,r.seen),r.allStarts,r.second]));

function trend(r){
  const rows=[];
  const max=Math.max(...r.days.map(d=>d.visits),1);
  for(let d=Date.parse(r.from);d<=Date.parse(r.through);d+=86400000){
    const date=new Date(d).toISOString().slice(0,10),row=r.days.find(item=>item.day===date);
    rows.push(`<div class="trend-row"><time datetime="${date}">${date.slice(5)}${r.partial&&date===r.through?' *':''}</time>
      <progress value="${row?.visits||0}" max="${max}" aria-label="${date} 加载"></progress>
      <b>${fmt(row?.visits)}</b><b>${fmt(row?.allStarts)}</b><b>${fmt(row?.allEngaged)}</b></div>`);
  }
  return title('每日趋势')+`<div class="insight-trend"><div class="trend-row"><span>UTC</span><span></span><b>加载</b><b>首次¹</b><b>持续¹</b></div>${rows.join('')}</div>`;
}
function traffic(r){
  const t=r.totals;
  return cards([['页面加载记录',t.visits,'主应用与发布指南'],['卡片可见',t.seen,'含外链游戏'],
    ['全入口首次操作',t.allStarts,'托管游戏'],ratio('持续操作 / 可见',t.engaged,t.seen)])+
    note('按首次可见的文档计数。刷新另计，页内切换不增加。没有跨页去重，无法给出站点 UV 或路由 PV。')+
    trend(r)+note('¹ 含直达等全部入口，按文档计。— 表示无样本或无分母，* 为未结束的今天。')+
    title('渠道表现')+channelTable('来源',r.sources,'source')+
    note('先读 utm_source，再看来源站点。来源缺失可能是浏览器限制。标签不验证真实来源，AI 来源不代表被模型引用。再玩率按第二款 / 全入口首次计算。')+
    title('设备与域名')+channelTable('视口',r.devices,'device')+channelTable('站点',r.sites,'site')+
    note('按初次采集时的手机布局分组，含部分横屏触控设备。旧版按宽度 ≤ 760px 分组，未记录域名。')+
    title('落地页与归因依据')+channelTable('落地页',r.entries,'entry')+channelTable('依据',r.methods,'attribution')+
    note('自测链接请使用 ?utm_source=qa#/feed。未标记的自测仍会计入。');
}
function steps(items){
  return '<ol class="insight-steps">'+items.map(([name,n],i)=>`<li><span>${name}</span><progress aria-label="${name}" max="${items[0][1]||1}" value="${n}"></progress>
    <b>${fmt(n)}</b><span>${i?rate(n,items[i-1][1]):'基数'}</span></li>`).join('')+'</ol>';
}
function play(r){
  const t=r.totals;
  return cards([ratio('首次 / 可见',t.started,t.seen),ratio('持续 / 可见',t.engaged,t.seen),
    ratio('持续 / 首次',t.engaged,t.started),ratio('第二款 / 全入口首次',t.second,t.allStarts)])+
    title('发现页试玩路径')+steps([['卡片可见',t.seen],['托管详情',t.details],['收到就绪',t.ready],['首次操作',t.started],['持续操作',t.engaged]])+
    note('横条对比第一步，右列为上一步转化率。卡片至少一半连续可见 1 秒，含外链。后续只计同款托管游戏，详情按打开页面计。每份文档只取最深路径。')+
    title('全部入口')+steps([['就绪',t.allReady],['首次操作',t.allStarts],['持续操作',t.allEngaged]])+
    note('首次为前台真实按键、触摸或指针按下。持续需同局至少 3 次操作，首尾相隔 ≥ 5 秒，相邻间隔 0.25 至 12 秒。第二款指同页操作两款不同托管游戏，无需先达到持续。')+
    title('作品直达 · 含分享')+steps([['直达加载',t.workEntries],['原游戏详情',t.workDetails],['就绪',t.workReady],['首次操作',t.workStarts],['持续操作',t.workEngaged]])+
    note('仅含新版本能识别初始作品的直达链接。后续步骤仅认原托管游戏，换作品不会归给原游戏。直达也可能来自书签或刷新。')+
    title('设备和登录覆盖')+pathTable('视口',r.devices,'device')+pathTable('首次可识别状态',r.audiences,'audience')+
    note('按首次可见卡片或首次就绪时的客户端登录状态分组。其余及历史样本归未知，不连接账号与游客。')+
    title('来源和展示位置')+pathTable('来源',r.sources,'source')+pathTable('最深路径所在位置',r.surfaces,'surface')+
    note('位置取本次最深路径首次到达时的归属，可能随进阶变化。不能据此比较单个推荐位点击率或推断因果。');
}
const problem=section=>section?.state==='overflow'?alert('超过业务汇总读取上限，未展示部分结果。'):alert('该项数据暂不可用。');
function supply(data){
  const c=data.catalog,u=data.reservations;
  return title('窗口内新发布')+(c.state==='ok'?cards([['发布作者',c.publishers,'账号去重'],['新增游戏',c.published,'含已隐藏及归档'],['其中仍可发现',c.recentVisible]])+
    note('按当前仍在库、分类为游戏的作品创建时间统计。版本更新不算新作，改类或删除会影响历史值。')+
    title('当前可发现库存')+cards([['可发现游戏',c.visible,'在库游戏共 '+c.games+' 款'],['创作者',c.authors,'可发现作者账号'],['站内托管',c.hosted,'外链 '+c.linked+' 款'],['可参与推荐',c.eligible,'尚未按设备筛选']])+
    table(['检查项','款数','下一步'],[['标注手机',c.mobile,'真机复核'],['标注桌面',c.desktop,'键鼠复核'],['设备未知',c.unknown,'先试玩再补标'],['缺主玩法',c.missingGameplay,'请作者确认'],['缺封面',c.missingCover,'补主图'],['缺竖版封面',c.missingPortrait,'检查手机裁切']])+
    note('公开、未下架且未归档。双端会重复计入两种设备，未知不推断支持。封面只核对存储记录，未检查实际图片。'):problem(c))+
    title('上传配额记录')+(u.state==='ok'?cards([['预留记录',u.scanned,'全站上传'],['已保留',u.retained],['活动中',u.active,'含过期未清理 '+u.expired],['待清理',u.cleanup,'已清理 '+u.deleted]])+
    note('按窗口内创建的配额记录查看当前状态，涵盖受保护的上传路径。重试、草稿与版本会影响计数。无完整的提交尝试与失败分母，不能用保留数计算发布成功率。'):problem(u))+
    note('供给与上传由两站共用，不分域名或客户端，也不受站内自测标签过滤。');
}
function timing(r){
  return title('加载耗时分布')+table(['指标','快','中','慢','未知'],[['文档首字节',r.ttfb],['首次就绪',r.latency]].map(([name,list])=>
    [name,...['fast','medium','slow','unknown'].map(key=>list.find(x=>x[name==='首次就绪'?'latency':'ttfb']===key)?.visits??0)]))+
    note('首字节从导航开始计，快 < 0.8 秒，慢 ≥ 1.8 秒。首次就绪从拿到会话后建队列计，快 < 2 秒，慢 ≥ 5 秒，仅覆盖收到就绪的文档。中间区间归中，失败和超时不计入就绪耗时。');
}
function health(r,data){
  const {system:s,flags:f,ledger:l}=data;
  return (r.state==='ok'?timing(r):'')+title('系统状态 · 当前')+
    (s.state==='ok'?cards([['上传库存',s.inventoryReady===1?'已核对':s.inventoryReady===0?'未就绪':'未知',f.guard?'守护已开启':'守护未开启'],
      ['上传策略',f.paused?'暂停':f.largePaused?'限制大文件':'未暂停','仅反映配置'],['游客分钟写入',fmt(s.guestWrites??0)+' / '+f.guestCap,f.guest?'业务预算，独立计数':'游客试玩关闭'],['统计过期积压',s.overdue?'有':'未发现','保留今天及此前 7 天']]):problem(s))+
    note('没有持续监控 API 的 p95、5xx、边缘 429 或数据库余量。需在平台监控中核对。')+
    title('业务事件对照')+(l.state==='ok'?table(['身份','作品浏览','首次操作','上报完成','外链点击'],
      ['guest','member','author'].map(key=>{const row=l.rows.find(x=>x.audience===key);return [label(key),row?.views??0,row?.starts??0,row?.completions??0,row?.outbound??0];})):problem(l))+
    note('基于两站共享的游戏事件，按事件次数计，已登录一行不含作者。完成由客户端上报，无法证明获胜。未过滤自测。游客降级、采集时点和去重方式不同，不能与文档数相减推算漏记。')+
    (r.state==='ok'&&r.totals.allStarts&&l.state==='ok'&&!l.rows.some(x=>x.starts)?alert('有站内首次操作，但业务开玩为零。请排查自测拦截、游客降级与业务接口。'):'')+
    title('统计质量')+(r.budgets?table(['UTC 日期','单分钟最高进阶','占当前预算'],r.budgets.map(x=>[x.day,x.peak,rate(x.peak,r.cap)])):'')+
    note('先到先记，可能漏掉高峰访问和后续操作。DNT、GPC、脚本拦截、配置加载慢、切后台或限流都会影响覆盖。峰值含自测，不能反推丢失量。');
}
function period(r){
  return r?.from?note(`${r.from} 至 ${r.through} · UTC${r.partial?' · 含未结束的今天':''}`):'';
}
export function reachMarkup(r,view='traffic',data){
  if(view==='supply')return data?period(data)+supply(data):alert('业务数据暂不可用。');
  const warning=r.peak>=r.cap?alert('已达到当前预算，可能漏记高峰流量和后续操作。暂停渠道比较。'):
    r.peak>=r.cap*.8?alert('峰值接近预算，请留意高峰漏记。'):'';
  const header=period(r.from?r:data)+(r.cap?note(`分钟峰值 ${r.peak} / 预算 ${r.cap} · 排除自测 ${r.qa} 次加载`):'')+warning+
    (r.state==='ok'?'':alert(status[r.state]||status.unavailable));
  if(view==='health')return header+(data?health(r,data):alert('系统与业务数据暂不可用。'));
  if(r.state!=='ok')return header;
  return header+(view==='play'?play(r):traffic(r));
}

export function mountReach(root,api){
  mountSearchConsole(root.querySelector('#gsc-import'));
  let request=0,view='traffic';
  const output=root.querySelector('[data-output]'),days=root.querySelector('[data-days]');
  const cache=new Map();
  for(let i=2;i<=7;i++)days.add(new Option(i+' 天前','1,'+i));
  function read(name,query){
    const path='/api/operations/'+name+query;
    if(!cache.has(path))cache.set(path,api(path).catch(()=>{cache.delete(path);return null;}));
    return cache.get(path);
  }
  async function load(refresh=true){
    const id=++request;
    if(refresh)cache.clear();
    const [length,offset]=days.value.split(','),query='?days='+length+(offset?'&offset='+offset:'');
    root.querySelector('[data-google]').hidden=view!=='traffic';
    output.textContent='正在读取…';
    const report=view==='supply'?null:await read('reach',query);
    if(id!==request)return;
    const data=['health','supply'].includes(view)?await read('insights',query):null;
    if(id===request)output.innerHTML=reachMarkup(report||{state:'unavailable'},view,data);
  }
  root.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{
    view=button.dataset.view;
    root.querySelectorAll('[data-view]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
    void load(false);
  });
  root.querySelector('[data-refresh-reach]').onclick=days.onchange=()=>load();
  return load;
}
