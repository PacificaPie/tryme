import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {guideSummary,guideQuery,guideMarkup} from '../public/search-console.js';

const sample=JSON.parse(readFileSync('tests/fixtures/gsc-aggregate.example.json','utf8'));
const valid={responseAggregationType:'byPage',rows:[{clicks:17,impressions:250,position:8.6,ctr:0.068}]};
test('Search Console accepts only an aggregate for the canonical guide, keeps missing distinct from zero',()=>{
  assert.deepEqual(guideSummary(sample,valid),{...sample,example:false});
  assert.match(guideMarkup(sample),/合成样例/);assert.match(guideMarkup(sample),/6.8%/);
  assert.match(guideMarkup(guideSummary(sample,{responseAggregationType:'byPage'})),/无可用数据/);
  for(const change of [{host:'trymecard.cn'},{from:'2026-11-31'},{clicks:-2},{position:0},{query:'secret'},
    {host:'<img>'},{from:'2026-01-01'},{position:'bad'},{clicks:null}])assert.throws(()=>guideMarkup({...sample,...change}));
  for(const result of [{}, {...valid,responseAggregationType:'byProperty'},{...valid,rows:[...valid.rows,...valid.rows]},
    {...valid,rows:[{...valid.rows[0],keys:['sensitive']}]},{...valid,rows:[{}]}])assert.throws(()=>guideSummary(sample,result));
  assert.doesNotMatch(readFileSync('public/search-console.js','utf8'),/fetch\(|sendBeacon|localStorage|sessionStorage/);
});
test('read-only CLI checks the exact property, no raw queries or tokens in the 0600 output',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'tryme-gsc-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const run=(property,permission)=>spawnSync(process.execPath,['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    const property=${JSON.stringify(property)};
    let calls=0;
    globalThis.fetch=async(url,init)=>{
      const base='https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Atrymecard.com';
      assert.equal(init.headers.Authorization,'Bearer mock-read-only');
      assert.equal(init.redirect,'error');
      if(++calls===1){
        assert.equal(url,base);
        return Response.json({siteUrl:property,permissionLevel:${JSON.stringify(permission)}});
      }
      assert.equal(url,base+'/searchAnalytics/query');assert.equal(init.method,'POST');
      assert.deepEqual(JSON.parse(init.body),${JSON.stringify(guideQuery(sample))});
      return Response.json(${JSON.stringify(valid)});
    };
    process.argv=['node','script','--fetch',property,'2026-12-25','2026-12-31'];
    await import('${new URL('../scripts/search-console-summary.mjs',import.meta.url).href}');
    assert.equal(calls,2);
  `],{cwd,encoding:'utf8',env:{GSC_READ_TOKEN:'mock-read-only'}});
  const domain='sc-domain:trymecard.com';
  assert.notEqual(run(domain,'siteUnverifiedUser').status,0);
  assert.notEqual(run('private','siteOwner').status,0);
  const ok=run(domain,'siteRestrictedUser');assert.equal(ok.status,0,ok.stderr);
  const file=resolve(cwd,ok.stdout.trim());
  assert.equal(statSync(file).mode&0o777,0o600);
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{...sample,example:false});
});
