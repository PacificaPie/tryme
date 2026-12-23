import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatAnalyticsNumber,formatAnalyticsDuration,analyticsChange,validateAnalyticsDates,normalizeAnalyticsQuery,analyticsQuery,sortAnalyticsWorks,analyticsMetricSet,analyticsCardTotals,comparisonCount} from '../public/analytics.js';

test('unknown duration stays unknown and known zero is not replaced by a missing value',()=>{
  assert.equal(formatAnalyticsDuration(null),'—');
  assert.equal(formatAnalyticsDuration(undefined),'—');
  assert.equal(formatAnalyticsDuration(0),'0 秒');
  assert.equal(formatAnalyticsDuration(250),'不足 1 秒');
  assert.equal(formatAnalyticsDuration(65000),'1 分 5秒');
  assert.equal(formatAnalyticsDuration(3600000),'1 小时');
  assert.equal(formatAnalyticsNumber(null),'—');
  assert.equal(formatAnalyticsNumber(0),'0');
});
test('period comparison does not divide by zero or treat missing samples as a decline',()=>{
  assert.deepEqual(analyticsChange(5,0),{label:'新增',direction:'new'});
  assert.deepEqual(analyticsChange(0,0),{label:'—',direction:'none'});
  assert.deepEqual(analyticsChange(null,5000),{label:'—',direction:'none'});
  assert.deepEqual(analyticsChange(0,5),{label:'↓ 100%',direction:'down'});
  assert.deepEqual(analyticsChange(12,10),{label:'↑ 20%',direction:'up'});
});
test('custom periods use inclusive UTC dates with leap-day and 90-day boundaries',()=>{
  assert.equal(validateAnalyticsDates('2024-01-01','2024-03-30','2024-04-01'),'');
  assert.match(validateAnalyticsDates('2024-01-01','2024-03-31','2024-04-01'),/90/);
  assert.equal(validateAnalyticsDates('2024-02-29','2024-02-29','2024-04-01'),'');
  assert.notEqual(validateAnalyticsDates('2023-02-29','2023-03-01','2024-04-01'),'');
  assert.notEqual(validateAnalyticsDates('2024-04-02','2024-04-02','2024-04-01'),'');
  assert.notEqual(validateAnalyticsDates('1969-12-31','1970-01-01','2024-04-01'),'');
});
test('work drilldown and return preserve date filters and omit orphan version filters',()=>{
  const state=normalizeAnalyticsQuery({from:'2026-11-01',to:'2026-11-07',work:'one',version:'v1',excludeSelf:'1',granularity:'week',metric:'avgActiveMs'});
  assert.deepEqual(analyticsQuery(state),{from:'2026-11-01',to:'2026-11-07',work:'one',version:'v1',excludeSelf:'1',granularity:'week'});
  const all={...state,work:'',version:''};
  assert.deepEqual(analyticsQuery(all),{from:'2026-11-01',to:'2026-11-07',excludeSelf:'1',granularity:'week'});
  assert.equal(normalizeAnalyticsQuery({version:'v1'}).version,'');
  assert.equal(normalizeAnalyticsQuery({metric:'returningPlayers'}).metric,'uv');
  assert.equal(normalizeAnalyticsQuery({days:'1'}).days,1);
});
test('missing duration sorts after known zero in both directions without changing API rows',()=>{
  const rows=[{workId:'missing',avgActiveMs:null},{workId:'long',avgActiveMs:6000},{workId:'zero',avgActiveMs:0}];
  assert.deepEqual(sortAnalyticsWorks(rows,'avgActiveMs').map(row=>row.workId),['long','zero','missing']);
  assert.deepEqual(sortAnalyticsWorks(rows,'avgActiveMs','asc').map(row=>row.workId),['zero','long','missing']);
  assert.equal(rows[0].workId,'missing');
});

test('overview prioritizes visits and separates hosted engagement from external clicks',()=>{
 assert.deepEqual(analyticsMetricSet(true).primary,['uv','pv','outboundClicks','comments']);
 assert.deepEqual(analyticsMetricSet(false,true).primary,['uv','pv','players','outboundClicks']);
 assert(analyticsMetricSet(false).primary.includes('avgActiveMs'));
 for(const key of ['players','avgActiveMs','totalActiveMs','opens','starts','completions'])assert(!analyticsMetricSet(true).trend.includes(key));
 assert.equal(analyticsMetricSet(false,true).sortable.length,5);
});

test('the data page shows the card\'s three numbers as the card prints them: same order, same words, all time',async()=>{
  assert.deepEqual(analyticsCardTotals({works:8,viewers:12,plays:57}),[{key:'works',label:'件作品',value:8},{key:'viewers',label:'人看过',value:12},{key:'plays',label:'次试玩',value:57}]);
  // Whatever else the server sends is not a number of the card's; a missing or odd value reads as 0.
  assert.deepEqual(analyticsCardTotals({works:'3',viewers:-1,plays:4.9,favorites:9}).map(item=>item.value),[3,0,4]);
  // No numbers from the server (an older deployment, or the counters not there yet): nothing is shown.
  for(const none of [null,undefined,'',0])assert.deepEqual(analyticsCardTotals(none),[]);
  // The card face prints the same three, in the same order and under the same words.
  const face=readFileSync(new URL('../public/lit-city/portrait-face.js',import.meta.url),'utf8');
  const printed=[...face.slice(face.indexOf('const stats='),face.indexOf('return {',face.indexOf('const stats='))).matchAll(/author\.stats\.(\w+),english\),english\?'[A-Z]+':'([^']+)'/g)].map(match=>[match[1],match[2]]);
  assert.deepEqual(printed,analyticsCardTotals({}).map(item=>[item.key,item.label]));
  const page=readFileSync(new URL('../public/analytics.js',import.meta.url),'utf8'),messages=readFileSync(new URL('../public/analytics.messages.js',import.meta.url),'utf8');
  // They are the creator's totals, so they are shown with all works and not inside one work; and the page says they are all time.
  assert.match(page,/const items = state\.work \? \[\] : analyticsCardTotals\(data\.card\);/);
  assert.match(page,/<section class="an-card-totals" [^>]*><h2 [^>]*>\$\{t\('账号概览'\)\}<\/h2>/);assert.match(page,/<span class="an-card-totals-scope">\$\{t\('累计 · 含本人 · 不受筛选影响'\)\}<\/span>/);
  assert.match(page,/\$\{cardTotals\(\)\}<div class="an-metrics">/,'Above the period\'s own numbers');
  // How they are counted is written where the page explains its numbers, in both languages.
  const method=page.slice(page.indexOf("function methodology()"),page.indexOf("async function load()"));
  for(const words of ['当前公开作品数','登录账号去重','打开试玩','外链点击','包含自己的活动','不受日期和筛选影响'])assert(method.slice(0,900).includes(words),words);
  for(const key of ['账号概览','件作品','人看过','次试玩','累计 · 含本人 · 不受筛选影响'])assert(messages.includes(`'${key}': '`),key);
  assert(messages.includes("'On your card'")&&messages.includes("'viewers'")&&messages.includes("'All time · includes you'"));
});

test('work comparison labels use the archives present in the result only',()=>{
  assert.equal(comparisonCount([{archivedAt:null}]),'1 件');
  assert.equal(comparisonCount([{archivedAt:'2026-01-01'},{}]),'2 件 · 含 1 件已归档');
});
