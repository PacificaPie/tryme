import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,REVIEWER,handleAPI} from './helpers/router-fixture.mjs';
import {readRuntimeAI} from '../lib/funtrack/runtime-config-service.mjs';
import {DESCRIBE_SHOT_SYSTEM_PROMPT} from '../lib/funtrack/ai-prompts.mjs';
const setup=(t,bindings={})=>fixture(t,{bindings:{FUNTRACK_ADMIN_IDS:REVIEWER,...bindings}});
const inspect=(f,key='prompt.polish',before='')=>f.api('/api/operations/config/'+key+before,{owner:REVIEWER});
const publish=(f,key,value,expectedRevision=0,extra={})=>f.api('/api/operations/config/'+key,{owner:REVIEWER,method:'POST',body:{value,expectedRevision,reason:'Local verified configuration change'},...extra});
const prompt='请以简洁、自然的中文解释作品的用途，只根据作者提供的材料写作。';

test('configuration inherits deployment defaults and exposes no credentials; only administrators can read or publish',async t=>{
  const f=setup(t,{FUNTRACK_AI_POLISH_DAILY:'7',OPENAI_API_KEY:'test-sensitive-secret',FUNTRACK_AI_DISABLED:'cover'});
  const data=await f.api('/api/operations/config',{owner:REVIEWER});assert.equal(data.status,200);assert.equal(data.configs.length,20);
  assert(!JSON.stringify(data).includes('test-sensitive-secret'));assert(!data.configs.some(c=>/ADMIN|API_KEY/.test(c.key)));
  assert.equal(data.configs.find(c=>c.key==='limit.polish').effective,7);
  assert.equal(data.configs.find(c=>c.key==='enabled.cover').effective,false);
  // The one-line description has its own prompt, switch and daily limit (20 unless the deployment says otherwise).
  assert.equal(data.configs.find(c=>c.key==='limit.describe').effective,20);assert.equal(data.configs.find(c=>c.key==='enabled.describe').effective,true);assert.ok(data.configs.find(c=>c.key==='prompt.describe').effective.includes('一句话介绍'));
  assert(data.configs.every(c=>c.revision===0&&c.value===null));
  for(const owner of [OWNER,OTHER])for(const method of ['GET','POST'])assert.equal((await f.api('/api/operations/config/prompt.polish',{owner,method,body:{value:prompt,expectedRevision:0,reason:'x'}})).status,403);
  assert.equal((await handleAPI(new Request('https://site.test/api/operations/config'))).status,401);
  for(const key of ['OPENAI_API_KEY','FUNTRACK_ADMIN_IDS','prompt.unknown'])assert.equal((await publish(f,key,prompt)).status,404);
  for(const headers of [{'X-Funtrack-CSRF':''},{Origin:'https://evil.test'}])assert.equal((await publish(f,'prompt.polish',prompt,0,{extraHeaders:headers})).status,403);
  assert.equal((await publish(f,'prompt.polish',prompt,0,{extraHeaders:{'X-Funtrack-Expected-User':OTHER}})).status,409);
  assert.equal(f.count('ft_runtime_config_revisions'),0);
});

test('strict values, hard bounds, expected revision and required reason guard every publish',async t=>{
  const f=setup(t);
  for(const [key,value] of [['prompt.polish','short'],['prompt.polish','x'.repeat(8001)],['prompt.polish',prompt+'\x00'],['enabled.cover','false'],['enabled.cover',0],['limit.polish',-1],['limit.polish',101],['limit.polish',1.5],['limit.polish','10'],['limit.cover',21],['limit.siteImage',1001]])assert.equal((await publish(f,key,value)).status,422,key);
  for(const body of [{value:prompt,reason:'x'}, {value:prompt,reason:'',expectedRevision:0},{value:prompt,reason:'x',expectedRevision:-1},{value:prompt,reason:'x',expectedRevision:0,secret:'x'}])assert.equal((await publish(f,'prompt.polish',prompt,0,{body})).status,422);
  assert.equal(f.count('ft_runtime_config_revisions'),0);
  assert.equal((await publish(f,'limit.polish',0)).config.effective,0);
});

test('atomic publish, concurrent conflict, durable idempotency and restore create immutable history',async t=>{
  const f=setup(t),key=randomUUID(),options={key};
  const first=await publish(f,'prompt.polish',prompt,0,options);assert.equal(first.status,200);assert.equal(first.config.effective,prompt);assert.equal(first.receipt.revision,1);
  const repeat=await publish(f,'prompt.polish',prompt,0,options);assert.equal(repeat.duplicate,true);assert.equal(f.count('ft_runtime_config_revisions'),1);
  assert.equal((await publish(f,'prompt.cover',prompt,0,options)).status,409);
  assert.equal((await publish(f,'prompt.polish',prompt+'修改',0,options)).status,409);
  const competing=await Promise.all([publish(f,'prompt.polish',prompt+'甲',1),publish(f,'prompt.polish',prompt+'乙',1)]);assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
  const restored=await publish(f,'prompt.polish',first.config.value,2);assert.equal(restored.config.revision,3);assert.equal(restored.config.effective,prompt);
  const reset=await publish(f,'prompt.polish',null,3);assert.equal(reset.config.value,null);assert.equal(reset.config.effective,reset.config.default);assert.equal(reset.config.revision,4);
  const replay=await publish(f,'prompt.polish',prompt,0,options);assert.equal(replay.receipt.revision,1);assert.equal(replay.config.revision,4);assert.equal(replay.config.value,null);
  const history=(await inspect(f)).history;assert.equal(history.length,4);assert.equal(history[0].previous,prompt);assert.equal(history[3].previous,null);assert.equal(history[3].actorId,REVIEWER);
  assert.throws(()=>f.database.exec('UPDATE ft_runtime_config_revisions SET reason=\'rewrite\''),/CONFIG_AUDIT_IMMUTABLE/);
  assert.throws(()=>f.database.exec('DELETE FROM ft_runtime_config_revisions'),/CONFIG_AUDIT_IMMUTABLE/);
  f.database.exec("CREATE TRIGGER injected_config_failure BEFORE UPDATE ON ft_runtime_config BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  assert.equal((await publish(f,'prompt.polish',prompt,4)).status,500);assert.equal(f.count('ft_runtime_config_revisions'),4);assert.equal((await inspect(f)).config.revision,4);
});

test('version history pages without duplicates and reset uses current deployment baseline',async t=>{
  const f=setup(t,{FUNTRACK_AI_POLISH_DAILY:'6'});
  for(let i=0;i<24;i++)assert.equal((await publish(f,'limit.polish',i,i)).status,200);
  const first=await inspect(f,'limit.polish');assert.equal(first.history.length,20);assert.equal(first.next,'5');
  const second=await inspect(f,'limit.polish','?before='+first.next);assert.deepEqual(second.history.map(r=>r.revision),[4,3,2,1]);assert.equal(second.next,null);
  assert.equal((await publish(f,'limit.polish',null,24)).config.effective,6);
  assert.equal((await inspect(f,'limit.polish','?before=-1')).status,422);
});

test('deployment kill switch wins and unexpected storage errors or invalid stored values fail closed',async t=>{
  const f=setup(t,{FUNTRACK_AI_DISABLED:'polish'});
  assert.equal((await publish(f,'enabled.polish',true)).config.effective,false);
  await assert.rejects(()=>readRuntimeAI(()=>{throw Error('D1 unreachable');}),{status:503,code:'CONFIG_UNAVAILABLE'});
  f.database.exec("UPDATE ft_runtime_config SET value_json='123' WHERE key='enabled.polish'");
  assert.equal((await inspect(f,'enabled.polish')).status,503);
});

test('0031 migration preserves existing works and controls, begins with no overrides',async t=>{
  const f=fixture(t,{through:30}),work=f.seed(),before=f.readWork(work.id);f.migrate();
  assert.equal(f.readWork(work.id).devices,null);before.devices=null;before.gameplay=null;assert.deepEqual(f.readWork(work.id),before);assert.equal(f.count('ft_runtime_config'),0);assert.equal(f.count('ft_runtime_config_revisions'),0);
  assert.equal((await readRuntimeAI(()=>f.db)).length,20);
});

test('a deployment can switch off only the one-line description',async()=>{
  const configs=await readRuntimeAI(()=>({prepare:()=>({all:async()=>({results:[]})})}),{FUNTRACK_AI_DISABLED:'describe',FUNTRACK_AI_DESCRIBE_DAILY:'5'});
  const value=key=>configs.find(c=>c.key===key).effective;
  assert.equal(value('enabled.describe'),false);assert.equal(value('limit.describe'),5);
  for(const kind of ['polish','cover','portrait'])assert.equal(value('enabled.'+kind),true,kind);
});

test('describe configuration reuses deployment defaults, immutable history and administrator guards',async t=>{
  const f=setup(t,{FUNTRACK_AI_DESCRIBE_DAILY:'4',FUNTRACK_AI_DISABLED:'describe'});
  assert.equal((await inspect(f,'limit.describe')).config.effective,4);
  const enabled=await publish(f,'enabled.describe',true);assert.equal(enabled.config.effective,false);assert.equal(enabled.config.blockedByDeployment,true);
  assert.equal((await inspect(f,'enabled.polish')).config.effective,true,'A describe-only kill switch leaves other helpers alone');
  for(const [key,value] of [['prompt.describe',prompt],['enabled.describe',false],['limit.describe',3]]){
    assert.equal((await publish(f,key,value,0,{owner:OWNER})).status,403);
  }
  assert.equal((await publish(f,'limit.describe',101)).status,422);
  assert.equal((await publish(f,'prompt.describe','too short')).status,422);
  const saved=await publish(f,'prompt.describe',prompt);assert.equal(saved.config.revision,1);
  assert.equal((await inspect(f,'prompt.describe')).history[0].actorId,REVIEWER);
});

test('the screenshot description has its own prompt and switch; the description\'s deployment switch turns it off too',async t=>{
  const f=setup(t,{FUNTRACK_AI_DISABLED:'describe'});
  const data=await f.api('/api/operations/config',{owner:REVIEWER}),keys=data.configs.map(c=>c.key);
  const shot=data.configs.find(c=>c.key==='enabled.describeShot'),prompt=data.configs.find(c=>c.key==='prompt.describeShot');
  assert.equal(shot.type,'boolean');assert.equal(shot.default,true);assert.equal(shot.effective,false);assert.equal(shot.blockedByDeployment,true);
  assert.equal(prompt.default,DESCRIBE_SHOT_SYSTEM_PROMPT);assert.equal(prompt.effective,DESCRIBE_SHOT_SYSTEM_PROMPT);
  assert.equal(keys.indexOf('prompt.describeShot'),keys.indexOf('prompt.describe')+1,'Listed beside the description it belongs to');
  assert.equal(keys.indexOf('enabled.describeShot'),keys.indexOf('enabled.describe')+1);
  const open=setup(t);
  assert.equal((await inspect(open,'enabled.describeShot')).config.effective,true);
  const off=await publish(open,'enabled.describeShot',false);assert.equal(off.status,200);assert.equal(off.config.effective,false);
  assert.equal((await inspect(open,'enabled.describe')).config.effective,true,'Turning the screenshot off leaves the description on');
});
