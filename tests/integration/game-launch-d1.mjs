// Local Workers D1, real SQL and service code. No external credentials, requests or persistent state.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
import {publicReach,reachReport,expireReach} from '../../lib/funtrack/site-reach.mjs';
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',
  compatibilityDate:'2026-05-15',d1Databases:['DB']});
try{
  const db=await mf.getD1Database('DB');
  const migrate=async file=>{
    const sql=readFileSync('drizzle/'+file,'utf8').replace(/^--.*$/gm,'').trim();
    for(const part of sql.split(/;\s*(?=CREATE |ALTER )/))await db.prepare(part).run();
  };
  await db.prepare('CREATE TABLE ft_works(id TEXT PRIMARY KEY)').run();
  await db.prepare('CREATE TABLE ft_work_discovery(work_id TEXT PRIMARY KEY, category TEXT)').run();
  await db.prepare("INSERT INTO ft_works VALUES('old')").run();
  await db.prepare("INSERT INTO ft_work_discovery VALUES('old','game')").run();
  await migrate('0045_gameplay.sql');
  const gameplay=()=>db.prepare('SELECT gameplay FROM ft_works').first('gameplay');
  assert.equal(await gameplay(),null);
  await db.prepare("UPDATE ft_works SET gameplay='action'").run();
  assert.equal(await gameplay(),'action');
  await db.prepare("UPDATE ft_work_discovery SET category='other'").run();
  assert.equal(await gameplay(),null);
  await migrate('0046_site_reach.sql');
  await db.prepare("INSERT INTO ft_site_reach VALUES('2019-01-01','legacy','direct','mobile','feed','grid',1,0,0)").run();
  await migrate('0047_reach_dimensions.sql');
  assert.equal(await db.prepare("SELECT site FROM ft_site_reach WHERE visit='legacy'").first('site'),null);
  await expireReach(db);
  const ctx={env:{FUNTRACK_SITE_REACH:'1',FUNTRACK_REACH_PER_MINUTE:'3'},db:()=>db,
    bodyJSON:r=>r.json(),json:(data,status=200)=>Response.json(data,{status})};
  const read=()=>reachReport(new URLSearchParams(),ctx);
  const send=async data=>(await publicReach(new Request('https://local.test/api/public/reach',{
    method:'POST',headers:{'X-Funtrack-CSRF':'1',Origin:'https://local.test','Content-Type':'application/json'},
    body:JSON.stringify(data)}),ctx)).json();
  assert.equal((await read()).state,'empty');
  // Give the three-statement assertion room before minute rollover.
  if(new Date().getUTCSeconds()>=58)await new Promise(r=>setTimeout(r,2200));
  const data={visit:crypto.randomUUID(),device:'mobile',entry:'feed',channel:'ai',surface:'grid',stage:1,direct:0,second:0};
  assert.equal((await send(data)).advanced,true);
  assert.equal((await send(data)).advanced,false);
  assert.equal((await send({...data,stage:5,direct:3,second:1})).advanced,true);
  const attempts=await Promise.all(Array.from({length:8},()=>send({...data,entry:'guide',surface:'none',stage:0,visit:crypto.randomUUID()})));
  assert.equal(attempts.filter(r=>r.advanced).length,1);assert.equal(attempts.filter(r=>r.limited).length,7);
  const report=await read();
  assert.equal(report.peak,3);
  assert.equal(report.totals.visits,2);assert.equal(report.totals.guides,1);
  assert.equal(report.totals.engaged,1);assert.equal(report.totals.second,1);
  assert.equal(report.channels.length,1);
  console.log('D1 gameplay migration, deduplication, concurrent write limit and report passed',report.totals);
  // Moving visits in this fixture also runs the update trigger for the synthetic past day.
  await db.prepare("UPDATE ft_reach_budget SET day='2020-01-01'").run();
  await db.prepare("UPDATE ft_site_reach SET day='2020-01-01'").run();
  await expireReach(db);
  for(const table of ['ft_reach_budget','ft_site_reach'])assert.equal(await db.prepare('SELECT count(*) n FROM '+table).first('n'),0);
  console.log('D1 retention cleanup passed');
}finally{await mf.dispose();}
