import test from 'node:test';
import assert from 'node:assert/strict';
import {smokeShots} from '../diagnostics/describe-shot-smoke.mjs';

// The manual DeepSeek check, run against a fake network: what it sends, what it prints, and that a key never shows.
const KEY='test-deepseek-key-9b1f3c7e';
const jpeg=new Uint8Array([255,216,255,224,...new Array(600).fill(7),255,217]);
const answer=(content,status=200)=>new Response(JSON.stringify(status===200?{choices:[{message:{role:'assistant',content},finish_reason:'stop'}],usage:{prompt_tokens:1500,completion_tokens:40}}:{error:{code:'invalid_request',type:'bad '+KEY}}),{status,headers:{'Content-Type':'application/json'}});

test('the screenshot smoke check sends each picture the production way and prints the sentence, tokens and cost',async()=>{
  const lines=[],sent=[];
  const replies=[answer('{"desc":"街头乱斗的 3D 格斗小游戏。"}'),answer('{"desc":""}'),answer('',400)];
  const ok=await smokeShots(['乱入 GATECRASH.jpg','loading.jpg','broken.jpg','notes.txt'],{env:{DEEPSEEK_API_KEY:KEY},log:line=>lines.push(line),
    read:file=>file.endsWith('.txt')?new TextEncoder().encode('not a picture'):jpeg,
    fetchImpl:async(url,init)=>{sent.push({url,body:JSON.parse(init.body),auth:new Headers(init.headers).get('authorization')});return replies.shift();}});
  assert.equal(ok,false,'One call failed and one file was not a picture');
  assert.equal(sent.length,3);assert.equal(sent[0].url,'https://api.deepseek.com/chat/completions');assert.equal(sent[0].auth,'Bearer '+KEY);
  const [text,picture]=sent[0].body.messages[1].content;
  assert(text.text.includes('"作品名":"乱入 GATECRASH"'));assert(picture.image_url.url.startsWith('data:image/jpeg;base64,'));
  const out=lines.join('\n');
  assert(!out.includes(KEY),'The key is never printed');
  assert.match(out,/乱入 GATECRASH\.jpg：http 200，\d+ ms，输入 1500 \/ 输出 40 token，约 0\.00050 美元（高峰价）\n  「街头乱斗的 3D 格斗小游戏。」/);
  assert.match(out,/loading\.jpg：http 200[^\n]*\n  （空：模型说看不出作品是什么）/);
  assert.match(out,/broken\.jpg：http 400[^\n]*\n  失败 AI_UPSTREAM（DeepSeek 错误码：invalid_request）/);
  assert.match(out,/notes\.txt：不是 4 MiB 以内的 PNG、JPEG 或 WebP，跳过/);
});

test('without a key the screenshot smoke check sends nothing',async()=>{
  const lines=[];let calls=0;
  assert.equal(await smokeShots(['a.jpg'],{env:{},log:line=>lines.push(line),read:()=>jpeg,fetchImpl:async()=>{calls++;}}),false);
  assert.equal(calls,0);assert.match(lines.join('\n'),/DEEPSEEK_API_KEY/);
});
