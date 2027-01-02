import {validateScope} from './ga4-summary.js';

function check(condition){if(!condition)throw Error('Invalid Search Console summary');}
const format='tryme-gsc-guide-v1';

// Only the public canonical guide. No arbitrary site, query dimension or URL input.
export function guideQuery({host,from,to}){
  validateScope({host,from,to});
  check(host==='trymecard.com');
  return {type:'web',startDate:from,endDate:to,dataState:'final',aggregationType:'byPage',rowLimit:1,
    dimensionFilterGroups:[{filters:[{dimension:'page',operator:'equals',expression:'https://trymecard.com/publish-games'}]}]};
}
export function validateGuide(data){
  check(data&&Object.keys(data).sort().join(',')==='clicks,example,format,from,host,impressions,position,to');
  guideQuery(data);
  check(data.format===format&&typeof data.example==='boolean');
  if(data.impressions===null)check(data.clicks===null&&data.position===null);
  else check(Number.isSafeInteger(data.clicks)&&data.clicks>=0&&Number.isSafeInteger(data.impressions)&&
    data.impressions>0&&Number.isFinite(data.position)&&data.position>=1);
  return data;
}
export function guideSummary({host,from,to},response){
  check(response?.responseAggregationType==='byPage');
  const rows=response.rows??[];
  check(Array.isArray(rows)&&rows.length<=1);
  if(rows.length)check(rows[0]&&(!rows[0].keys||rows[0].keys.length===0)&&rows[0].impressions>0);
  const {clicks,impressions,position}=rows[0]||{clicks:null,impressions:null,position:null};
  return validateGuide({format,example:false,host,from,to,clicks,impressions,position});
}
export function guideMarkup(data){
  const {example,host,from,to,clicks,impressions,position}=validateGuide(data);
  return `<h3>${example?'合成样例 · 不代表真实流量':'Search Console 本机导入 · 未核验文件来源'}</h3>
    <p>${host}/publish-games · ${from} 至 ${to} · 美国太平洋时间 · 网页搜索已定稿数据</p>`+
    (impressions===null?'<p>该报表无可用数据行，请检查收录与数据延迟。</p>':
      `<div class="reach-cards"><div>曝光<strong>${impressions}</strong></div><div>点击<strong>${clicks}</strong></div>
        <div>点击率<strong>${(100*clicks/impressions).toFixed(1)}%</strong></div><div>平均排名<strong>${position.toFixed(1)}</strong></div></div>`);
}
export function mountSearchConsole(root){
  const picker=root.querySelector('input'),output=root.querySelector('[data-gsc-output]'),initial=output.textContent;
  let revision=0;
  root.querySelector('[data-clear-gsc]').onclick=()=>{revision++;picker.value='';output.textContent=initial;};
  picker.onchange=async()=>{
    const file=picker.files[0],ticket=++revision;
    output.textContent=initial;
    try{
      check(file&&file.size<=4096);
      const markup=guideMarkup(JSON.parse(await file.text()));
      if(ticket===revision)output.innerHTML=markup;
    }catch{
      if(ticket===revision)output.textContent='无法读取搜索汇总。仅支持配套脚本生成的 4 KiB 以内文件。';
    }finally{if(ticket===revision)picker.value='';}
  };
}
