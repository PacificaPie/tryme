import test from 'node:test';
import assert from 'node:assert/strict';
import {gameDocumentStream} from '../lib/funtrack/game-stream.mjs';
import {gameDocument,GAME_CSP} from '../lib/funtrack/rules.mjs';
import {fixture,OWNER,gameResponse} from './helpers/router-fixture.mjs';

test('streaming injects the bounded save first and preserves split UTF-8 bytes without buffering the game',async()=>{
  const bytes=new TextEncoder().encode('<!doctype html><body>雨天 🎮</body>');
  let reads=0,at=0;
  const source=new ReadableStream({pull(c){reads++;if(at===bytes.length)c.close();else c.enqueue(bytes.slice(at,++at));}},{highWaterMark:0});
  const save={level:'3',note:'</script>'},reader=gameDocumentStream(source,'https://site.test',save).getReader();
  assert.equal(reads,0);
  const first=await reader.read();
  assert.equal(new TextDecoder().decode(first.value),gameDocument('','https://site.test',save));
  assert.equal(reads,0,'Writing the prefix must not eagerly consume R2');
  const collected=[];for(;;){const item=await reader.read();if(item.done)break;collected.push(...item.value);}
  assert.deepEqual(new Uint8Array(collected),bytes);
  assert.equal(source.locked,false);
});

test('leaving before or during playback cancels the upstream body and frees its reader',async()=>{
  for(const consumeBody of [false,true]){
    let reason=null,reads=0;
    const source=new ReadableStream({pull(c){reads++;c.enqueue(new Uint8Array(1024));},cancel(value){reason=value;}},{highWaterMark:0});
    const reader=gameDocumentStream(source,'https://site.test').getReader();
    await reader.read();if(consumeBody)await reader.read();
    await reader.cancel('player left');
    assert.equal(reason,'player left');assert.equal(reads,consumeBody?1:0);assert.equal(source.locked,false);
  }
});

test('an R2 read failure rejects the response instead of silently truncating a successful game',async()=>{
  const source=new ReadableStream({pull(c){c.error(new Error('R2 interrupted'));}},{highWaterMark:0});
  await assert.rejects(new Response(gameDocumentStream(source,'https://site.test')).arrayBuffer(),/R2 interrupted/);
  assert.equal(source.locked,false);
});

test('the real game route streams R2 while keeping authentication, per-player saves and sandbox headers',async t=>{
  const f=fixture(t,{bindings:{FUNTRACK_GUEST_PLAY_ENABLED:'1'}}),seed=f.seed(),content='<!doctype html><body>small game 雨</body>',data=new TextEncoder().encode(content);
  const kept=await f.api('/api/works/'+seed.id+'/save',{method:'POST',body:{data:{level:'2'}}});assert.equal(kept.status,200);
  // Only the first bytes may be read apart from the stream: that is how a visitor's request tells a connected package from a page.
  f.bucket.get=async(key,options)=>options?.range
    ?{size:data.length,arrayBuffer:async()=>data.slice(options.range.offset,options.range.offset+options.range.length).buffer}
    :{size:data.length,body:new ReadableStream({start(c){c.enqueue(data);c.close();}}),text(){throw Error('must not buffer R2');},arrayBuffer(){throw Error('must not buffer R2');}};
  const request=owner=>new Request('https://site.test/game/'+seed.versionId,{headers:owner?{'oai-authenticated-user-id':owner,'oai-authenticated-user-email':owner+'@example.test'}:{}});
  assert.equal((await gameResponse(request(null),seed.versionId)).status,401);
  // Since 2026-12-23 a visitor's page may ask for the same document by name (tests/guest-play.test.mjs). That copy is
  // streamed the same way and never holds a save, not even the save of an account that asks for it.
  for(const owner of [null,OWNER]){
    const open=await gameResponse(new Request('https://site.test/game/'+seed.versionId+'?guest=1',{headers:owner?{'oai-authenticated-user-id':owner,'oai-authenticated-user-email':owner+'@example.test'}:{}}),seed.versionId);
    assert.equal(open.status,200);assert.equal(open.headers.get('Content-Security-Policy'),GAME_CSP);assert.equal(open.headers.get('Cache-Control'),'no-store');
    assert.equal(await open.text(),gameDocument(content,'https://site.test',null));
  }
  const response=await gameResponse(request(OWNER),seed.versionId);
  assert.equal(response.status,200);assert.equal(response.headers.get('Content-Security-Policy'),GAME_CSP);assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal(await response.text(),gameDocument(content,'https://site.test',{level:'2'}));
});
