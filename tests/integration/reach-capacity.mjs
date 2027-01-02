// In-memory D1 only. Seed a retained day with synthetic data, deliberately bypassing admission.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
import {reachReport} from '../../lib/funtrack/site-reach.mjs';
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',
  compatibilityDate:'2026-05-15',d1Databases:['DB']});
try{
  const db=await mf.getD1Database('DB');
  for(const file of ['0046_site_reach','0047_reach_dimensions']){
    const migration=readFileSync('drizzle/'+file+'.sql','utf8').replace(/^--.*$/gm,'').trim();
    for(const part of migration.split(/;\s*(?=CREATE |ALTER )/))await db.prepare(part).run();
  }
  const daily=()=>db.prepare(readFileSync('scripts/reach-daily.sql','utf8')).first();
  assert.equal((await daily()).state,'empty');
  const add=async(count,prefix)=>db.prepare(`WITH RECURSIVE numbers(i) AS (
    SELECT 1 UNION ALL SELECT i+1 FROM numbers WHERE i<?)
    INSERT INTO ft_site_reach(day,visit,channel,device,entry,surface,stage,direct,second)
    SELECT date('now','-1 day'),?||i,'social','mobile','feed','grid',1,0,0 FROM numbers`).bind(count,prefix).run();
  const report=async params=>{
    const reads=[];
    const source={prepare(sql){return {bind(...args){return {async all(){
      const res=await db.prepare(sql).bind(...args).all();reads.push(res.meta.rows_read);return res;
    }};}};}};
    const start=performance.now();
    const r=await reachReport(new URLSearchParams(params),{env:{FUNTRACK_SITE_REACH:'1'},db:()=>source});
    console.log('window',params,'state',r.state,'visits',r.totals?.visits,'D1 reads',reads,'local ms',Math.round(performance.now()-start));
    return r;
  };
  await add(20000,'a');
  assert.equal((await report('days=7')).totals.visits,20000);
  await add(1,'b');
  const over=await report('days=7');assert.equal(over.state,'overflow');assert(!over.totals);
  assert.equal((await report('days=1')).state,'empty');
  const fallback=await daily();assert.equal(fallback.visits,20001);
  await add(10000,'c');
  const huge=await daily();assert.equal(huge.state,'overflow');assert.equal(huge.visits,null);
  console.log('PASS bounded warm window, refusal at 20001 and offline totals / refusal at 30001');
}finally{await mf.dispose();}
