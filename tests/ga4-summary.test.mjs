import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ga4Markup,ga4Requests,summarizeGA4,validateSummary} from '../public/ga4-summary.js';

const data=JSON.parse(readFileSync('tests/fixtures/ga4-aggregate.example.json','utf8'));
const headers=names=>names.map(name=>({name}));
const mock=(rows,dimensions=[])=>({
  metadata:{timeZone:data.zone},metricHeaders:headers(['totalUsers','screenPageViews']),
  dimensionHeaders:headers(dimensions),rowCount:rows.length,rows:rows.map(({channel,uv,pv})=>({
    dimensionValues:channel?[{value:channel}]:[],metricValues:[uv,pv].map(value=>({value:String(value)}))
  }))
});
const response=()=>({reports:[mock([data.totals]),mock(data.channels,['sessionDefaultChannelGroup'])]});

test('GA4 Web requests use a single full period with no user, day, path or query dimension',()=>{
  const {requests}=ga4Requests(data);
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0].dateRanges,[{startDate:data.from,endDate:data.to}]);
  assert.equal(requests[0].dimensions,undefined);
  assert.deepEqual(requests[1].dimensions,headers(['sessionDefaultChannelGroup']));
  for(const item of requests){
    assert.deepEqual(item.metrics,headers(['totalUsers','screenPageViews']));
    assert.deepEqual(item.dimensionFilter.andGroup.expressions.map(({filter:f})=>[f.fieldName,f.stringFilter.value,f.stringFilter.matchType]),
      [['platform','web','EXACT'],['hostName',data.host,'EXACT']]);
  }
  const summary=summarizeGA4(data,response());
  assert.deepEqual(summary,{...data,example:false});
  assert.notEqual(summary.totals.uv,summary.channels.reduce((n,row)=>n+row.uv,0));
  assert.match(ga4Markup(data),/合成样例/);
  assert.match(ga4Markup(summary),/未核验文件来源/);
  assert.doesNotMatch(ga4Markup(summary),/合成样例/);
});

test('GA4 threshold and sampling warnings survive, missing and truncated data never render as zero',()=>{
  for(const flag of ['subjectToThresholding','dataLossFromOtherRow','samplingMetadatas']){
    const report=response();
    report.reports[1].metadata[flag]=flag==='samplingMetadatas'?[{}]:true;
    assert.match(ga4Markup(summarizeGA4(data,report)),/可能缺数/);
  }
  for(const mutate of [r=>r.pop(),r=>r[0].rows.pop(),r=>r[1].rowCount++,r=>r[0].metricHeaders.reverse(),
    r=>r[1].metadata.timeZone='UTC',r=>r[1].dimensionHeaders=[],r=>r[0].rows[0].metricValues[1].value='1.2']){
    const report=response();
    mutate(report.reports);
    assert.throws(()=>summarizeGA4(data,report));
  }
  assert.match(ga4Markup({...data,channels:[],totals:{uv:0,pv:0}}),/<strong>0<\/strong>/);
});

test('reject arbitrary inputs, secrets, unexpected dimensions and unsafe interpolation',()=>{
  for(const fields of [{host:'example.com'},{from:'2026-02-29'},{to:'2027-06-01'},{to:'2026-11-30'},{zone:'<img>'},
    {url:'private'},{totals:{uv:-1,pv:0}},{totals:{uv:1,pv:2,email:'x'}},{example:'yes'},{zone:'Mars/Day'},
    {channels:[...data.channels,...data.channels]},{channels:[{uv:1,pv:1,channel:'<script>'}]}]){
    assert.throws(()=>ga4Markup({...data,...fields}));
  }
  assert.throws(()=>validateSummary([]));
  const report=response();report.reports[1].rows[0].dimensionValues[0].value='unexpected detail';
  assert.equal(summarizeGA4(data,report).channels[0].channel,'Other channels');
  assert.doesNotMatch(readFileSync('public/ga4-summary.js','utf8'),/fetch\(|sendBeacon|sessionStorage|localStorage|indexedDB/);
});

test('explicit CLI creates a private aggregate, without credentials or raw dimensions, using a local stub only',async t=>{
  const {mkdtempSync,rmSync,statSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join,resolve}=await import('node:path');
  const {spawnSync}=await import('node:child_process');
  const dir=mkdtempSync(join(tmpdir(),'tryme-summary-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const script=new URL('../scripts/ga4-summary.mjs',import.meta.url).href;
  const run=mode=>spawnSync(process.execPath,['--input-type=module','-e',[
    'import assert from "node:assert/strict";',
    'let calls=0;',
    'globalThis.fetch=async (url,init)=>{calls++;',
    'assert.equal(url,"https://analyticsdata.googleapis.com/v1beta/properties/123:batchRunReports");',
    'assert.equal(init.redirect,"error");',
    'assert.equal(init.headers.Authorization,"Bearer synthetic-local-token");',
    'assert.deepEqual(JSON.parse(init.body),'+JSON.stringify(ga4Requests(data))+');',
    'return Response.json('+JSON.stringify(response())+');};',
    'process.argv=["node","script",'+JSON.stringify(mode)+',"123","trymecard.com","2026-12-25","2026-12-31"];',
    'await import('+JSON.stringify(script)+');assert.equal(calls,1);'
  ].join('\n')],{cwd:dir,env:{GA4_READ_TOKEN:'synthetic-local-token'},encoding:'utf8'});
  const denied=run('--wrong');
  assert.notEqual(denied.status,0);assert(!denied.stderr.includes('synthetic-local-token'));
  const ok=run('--fetch');assert.equal(ok.status,0,ok.stderr);
  const file=resolve(dir,ok.stdout.trim());
  assert.equal(statSync(file).mode&0o777,0o600);
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{...data,example:false});
});
