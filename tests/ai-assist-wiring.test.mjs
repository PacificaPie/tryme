import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,OWNER,OTHER} from './helpers/router-fixture.mjs';
import {pageTextFromHTML} from '../public/publish-ai.js';

// The real router with a stand-in key and a stand-in provider: what the browser's
// three AI entries send is what the server accepts, and what comes back is what
// they expect. No network; the key below is not a key.
const KEY='stand-in-key-for-tests';
const picture=readFileSync(new URL('../public/examples/orbit.png',import.meta.url));
function provider(t){
  const original=globalThis.fetch,calls=[];t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(input,init={})=>{
    const url=String(typeof input==='string'?input:input.url);calls.push({url,init});
    if(url.endsWith('/chat/completions'))return Response.json({choices:[{message:{content:JSON.stringify({desc:'一个点星星过关的小游戏。\n点五下过一关。',questions:['用什么键操作？']})}}]});
    if(url.endsWith('/images/edits'))return Response.json({data:[{b64_json:picture.toString('base64')}]});
    return new Response('{}',{status:404});
  };
  return calls;
}

test('with no key the three entries are reported off, so the browser never shows them',async t=>{
  const f=fixture(t),calls=provider(t),answer=await f.api('/api/ai/capabilities');
  assert.equal(answer.status,200);
  for(const kind of ['polish','cover','portrait'])assert.deepEqual(answer.capabilities[kind],{enabled:false,remaining:0},kind);
  assert.equal((await f.api('/api/ai/polish',{method:'POST',body:{name:'小小宇宙'}})).error.code,'AI_UNAVAILABLE');assert.deepEqual(calls,[]);
});

test('with a key the browser’s requests are accepted as sent and answered in the shape it reads',async t=>{
  const f=fixture(t,{bindings:{OPENAI_API_KEY:KEY}}),calls=provider(t);
  const before=(await f.api('/api/ai/capabilities')).capabilities;
  assert.deepEqual(before,{describe:{enabled:false,remaining:0,shot:false},check:{enabled:false,remaining:0},polish:{enabled:true,remaining:10},cover:{enabled:true,remaining:3},portrait:{enabled:true,remaining:3}});
  // Polish: exactly the body public/publish-ai.js builds.
  const pageText=pageTextFromHTML('<h1>小小宇宙</h1><script>x()</script><p>点 5 下星星过关</p>');
  const polished=await f.api('/api/ai/polish',{method:'POST',body:{name:'小小宇宙',category:'game',draft:'点星星',pageText}});
  assert.equal(polished.status,200,JSON.stringify(polished));assert.equal(polished.desc,'一个点星星过关的小游戏。\n点五下过一关。');assert.deepEqual(polished.questions,['用什么键操作？']);
  // Cover: the form public/publish-ai.js posts.
  const cover=new FormData();cover.set('image',new File([picture],'source',{type:'image/png'}));cover.set('name','小小宇宙');cover.set('desc','点星星');
  const drawn=await f.api('/api/ai/cover',{method:'POST',body:cover});
  assert.equal(drawn.status,200,JSON.stringify(drawn).slice(0,300));assert.equal(drawn.image.mime,'image/png');assert.equal(drawn.image.base64,picture.toString('base64'));
  // Portrait: the form public/card-face-step.js posts, consent included.
  const photo=new FormData();photo.set('photo',new File([picture],'photo.jpg',{type:'image/jpeg'}));photo.set('consent','1');
  const portrait=await f.api('/api/ai/portrait',{method:'POST',body:photo});
  assert.equal(portrait.status,200,JSON.stringify(portrait).slice(0,300));assert.equal(portrait.image.mime,'image/png');
  const refused=new FormData();refused.set('photo',new File([picture],'photo.png',{type:'image/png'}));
  assert.equal((await f.api('/api/ai/portrait',{method:'POST',body:refused})).error.code,'AI_CONSENT_REQUIRED');
  // One provider call per accepted request, each carrying the key; nothing the browser receives contains it.
  assert.deepEqual(calls.map(call=>new URL(call.url).pathname),['/v1/chat/completions','/v1/images/edits','/v1/images/edits']);
  for(const call of calls){assert.equal(new URL(call.url).origin,'https://api.openai.com');assert.equal(new Headers(call.init.headers).get('authorization'),'Bearer '+KEY);}
  for(const answer of [before,polished,drawn,portrait])assert(!JSON.stringify(answer).includes(KEY));
  // The allowance moves by what was used, and belongs to the account that used it.
  const after=(await f.api('/api/ai/capabilities')).capabilities;
  assert.deepEqual([after.polish.remaining,after.cover.remaining,after.portrait.remaining],[9,2,2]);
  assert.equal((await f.api('/api/ai/capabilities',{owner:OTHER})).capabilities.portrait.remaining,3);
  assert.deepEqual(f.database.prepare('SELECT owner_id,kind,status,provider FROM ft_ai_attempts ORDER BY created_at,kind').all().map(row=>row.kind+':'+row.status+':'+row.provider+':'+(row.owner_id===OWNER)).sort(),['cover:done:openai:true','polish:done:openai:true','portrait:done:openai:true']);
  // Nothing of the request or the result is kept anywhere but that ledger.
  assert.equal(f.objects.size,0);
});
