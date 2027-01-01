const labels={direct:'无来源信息',internal:'站内',search:'搜索引擎',ai:'AI 工具',social:'社交平台',creator:'创作者',community:'社群',other:'其他'};
const status={
  disabled:'站点统计未开启。创作者原有统计独立运行。',
  unavailable:'统计暂不可用，请检查数据库迁移和服务状态。',
  empty:'已开启，所选日期尚无收到的样本。请检查浏览器拦截、采集和限流。',
  overflow:'超过单次 20,000 行统计上限，未展示部分结果。请缩短时间窗或离线汇总。'
};
const rate=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
export function reachMarkup(report){
  if(report.state!=='ok')return '<p role="status">'+(status[report.state]||status.unavailable)+'</p>';
  const t=report.totals;
  const stages=[['卡片可见',t.seen],['同款托管游戏详情',t.details],['收到就绪信号',t.ready],['首次操作',t.started],['持续操作',t.engaged]];
  const row=(label,d)=>`<tr><th scope="row">${label}</th><td>${d.visits}</td><td>${d.guides}</td><td>${d.seen}</td><td>${d.started}</td><td>${d.engaged}</td><td>${rate(d.engaged,d.seen)}</td><td>${d.allStarts}</td><td>${d.allEngaged}</td></tr>`;
  return `<p>${report.from} 至 ${report.through} · UTC，含未完结的今天</p>
    <p>窗口内每分钟最高写入 ${report.peak} 次，当前预算 ${report.cap} 次。${report.peak>=report.cap?'<strong role="status">已达到当前预算，可能漏记高峰流量和后续操作，请勿据此比较渠道或调整推荐。</strong>':''}</p>
    <div class="reach-cards">${[['页面加载记录',t.visits],['再玩另一款 / 全入口首次',rate(t.second,t.allStarts)],['首次操作 / 可见',rate(t.started,t.seen)],['持续操作 / 可见',rate(t.engaged,t.seen)],['持续 / 首次操作',rate(t.engaged,t.started)]].map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join('')}</div>
    <h2>发现页试玩路径</h2>
    <ol>${stages.map(([name,n])=>`<li><span>${name}</span><progress max="${t.seen||1}" value="${n}"></progress><b>${n}</b></li>`).join('')}</ol>
    <p>卡片至少一半连续可见 1 秒，含外链游戏。后续步骤只统计同款托管游戏按顺序到达的最深一步。就绪由网页脚本报告，游戏仍可能加载失败。</p>
    <h2>访问来源</h2>
    <div class="works-table-wrap"><table class="works-table"><thead><tr><th>来源</th><th>访问</th><th>发布指南</th><th>可见</th><th>首次操作</th><th>持续操作</th><th>持续 / 可见</th><th>全入口首次</th><th>全入口持续</th></tr></thead><tbody>
    ${row('合计',t)}${report.channels.map(d=>row(labels[d.channel]||'其他',d)).join('')}</tbody></table></div>
    <p>全入口包括分享直达。再玩另一款指同次访问在两款不同的托管游戏中首次操作。本期再玩另一款共 ${t.second} 次访问。来源取首次加载时的指定渠道或来源站点，可能缺失。一次页面加载最多计 30 分钟，刷新另计，站内切换不重复。各步按访问去重，不代表人数。</p>
    <p>持续操作要求前台同局至少 3 次输入，首尾相隔至少 5 秒，相邻间隔 0.25 到 12 秒。客户端上报可能被拦截、限流或伪造，包含自测。没有可用分母时显示 —。</p>`;
}

export function mountReach(root,api){
  let request=0;
  const output=root.querySelector('[data-output]'),days=root.querySelector('select');
  async function load(){
    const id=++request;
    output.textContent='正在读取…';
    try{
      const report=await api('/api/operations/reach?days='+days.value);
      if(id===request)output.innerHTML=reachMarkup(report);
    }catch{if(id===request)output.textContent='无法读取统计，请检查权限或稍后重试。';}
  }
  root.querySelector('[data-refresh-reach]').onclick=days.onchange=load;
  return load;
}
