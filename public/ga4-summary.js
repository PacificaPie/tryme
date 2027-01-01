// A single aggregate file. No CSV/HTML interpretation, no storage and no network access.
const allowedHosts=['trymecard.com','trymecard.cn'];
const groups=['Direct','Organic Search','Organic Social','Organic Video','Organic Shopping','Paid Search',
  'Paid Social','Paid Video','Paid Shopping','Paid Other','Cross-network','Display','Email','Referral',
  'Affiliates','Audio','SMS','Mobile Push Notifications','Unassigned','(not set)','(other)','Other channels'];
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s);
const check=value=>{if(!value)throw Error('Invalid GA4 summary');};
const exact=(obj,keys)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)));
const metric=n=>Number.isSafeInteger(n)&&n>=0;

export function validateScope({from,to,host}){
  check(validDay(from)&&validDay(to)&&from<=to&&Date.parse(to)-Date.parse(from)<90*86400000&&allowedHosts.includes(host));
}
export function validateSummary(data){
  exact(data,['format','example','host','from','to','zone','warning','totals','channels']);
  check(data.format==='tryme-ga4-v1'&&typeof data.example==='boolean'&&typeof data.warning==='boolean');
  validateScope(data);
  check(typeof data.zone==='string'&&/^[A-Za-z0-9_+\/-]{1,64}$/.test(data.zone));
  new Intl.DateTimeFormat('en',{timeZone:data.zone});
  exact(data.totals,['uv','pv']);
  check(metric(data.totals.uv)&&metric(data.totals.pv));
  check(Array.isArray(data.channels)&&data.channels.length<=32);
  const seen=new Set();
  for(const row of data.channels){
    exact(row,['channel','uv','pv']);
    check(groups.includes(row.channel)&&!seen.has(row.channel)&&metric(row.uv)&&metric(row.pv));
    seen.add(row.channel);
  }
  return data;
}

export function ga4Requests(scope){
  validateScope(scope);
  const common={dateRanges:[{startDate:scope.from,endDate:scope.to}],
    metrics:[{name:'totalUsers'},{name:'screenPageViews'}],limit:'32',
    dimensionFilter:{andGroup:{expressions:[['platform','web'],['hostName',scope.host]].map(([fieldName,value])=>
      ({filter:{fieldName,stringFilter:{matchType:'EXACT',caseSensitive:false,value}}}))}}};
  return {requests:[common,{...common,dimensions:[{name:'sessionDefaultChannelGroup'}]}]};
}

export function summarizeGA4({from,to,host},result){
  check(result.reports?.length===2);
  const [whole,channels]=result.reports;
  // Never add up users by day or by channel. The first report is dimensionless.
  const rows=(report,dimension)=>{
    check((report.dimensionHeaders??[]).map(h=>h.name).join(',')===dimension);
    check(report.metricHeaders.map(h=>h.name).join(',')==='totalUsers,screenPageViews');
    check(report.rows?.length===report.rowCount&&report.rowCount>0&&report.rowCount<=32);
    return report.rows.map(row=>{
      const [uv,pv]=row.metricValues.map(v=>{check(/^\d+$/.test(v.value));return Number(v.value);});
      if(!dimension)return {uv,pv};
      const name=row.dimensionValues[0].value;
      return {channel:groups.includes(name)?name:'Other channels',uv,pv};
    });
  };
  check(whole.rowCount===1&&whole.metadata?.timeZone===channels.metadata?.timeZone);
  const warning=result.reports.some(({metadata:m})=>m.subjectToThresholding||m.dataLossFromOtherRow||m.samplingMetadatas?.length);
  return validateSummary({format:'tryme-ga4-v1',example:false,from,to,host,zone:whole.metadata.timeZone,
    totals:rows(whole,'')[0],channels:rows(channels,'sessionDefaultChannelGroup'),warning});
}

const fmt=n=>n.toLocaleString('zh-CN');
export function ga4Markup(input){
  const data=validateSummary(input);
  return `<h3>${data.example?'合成样例 · 不代表真实流量':'GA4 本地导入 · 未核验文件来源'}</h3>
    <p>${data.host} · ${data.from} 至 ${data.to} · ${data.zone}</p>
    ${data.warning?'<p role="status">报表标记有采样、阈值或合并行，可能缺数。</p>':''}
    <div class="reach-cards"><div>UV · 全期去重用户<strong>${fmt(data.totals.uv)}</strong></div>
      <div>PV · 页面浏览次数<strong>${fmt(data.totals.pv)}</strong></div></div>
    <div class="works-table-wrap"><table class="works-table"><thead><tr><th>会话默认渠道组</th><th>用户数</th><th>浏览次数</th></tr></thead>
    <tbody>${data.channels.map(r=>`<tr><th scope="row">${r.channel}</th><td>${fmt(r.uv)}</td><td>${fmt(r.pv)}</td></tr>`).join('')}</tbody></table></div>
    <p>来源为 Google Analytics Data API 的 Web 数据。UV 采用 totalUsers，同一用户可能属于多个渠道，请勿相加。PV 采用 screenPageViews，含重复浏览。与下方站内访问样本分开计算。</p>`;
}

export function mountGA4(root){
  const picker=root.querySelector('input'),output=root.querySelector('[data-ga4-output]');
  const initial=output.textContent;
  let revision=0;
  root.querySelector('[data-clear-ga4]').onclick=()=>{revision++;picker.value='';output.textContent=initial;};
  picker.onchange=async()=>{
    const file=picker.files[0],ticket=++revision;
    output.textContent=initial;
    try{
      check(file&&file.size<=16384);
      const markup=ga4Markup(JSON.parse(await file.text()));
      if(ticket===revision)output.innerHTML=markup;
    }catch{
      if(ticket===revision)output.textContent='无法读取。请用配套脚本导出完整汇总，限 16 KiB，请勿导入原始明细。';
    }finally{if(ticket===revision)picker.value='';}
  };
}
