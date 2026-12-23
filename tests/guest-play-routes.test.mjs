import test from 'node:test';
import assert from 'node:assert/strict';
import {guestPlayRoute,guestGameRoute,guestActor,GUEST_HEADER} from '../lib/funtrack/guest-play-routes.mjs';

const at=(path,method='GET',headers={})=>new Request('https://site.test'+path,{method,headers});
const work='work-1234',version='11111111-2222-4333-8444-555555555555';

test('the signed-out play allowlist names exactly six routes, each with its own method',()=>{
  assert.deepEqual(guestPlayRoute(at('/api/public/works/'+work)),{kind:'work',workId:work});
  assert.deepEqual(guestPlayRoute(at('/api/public/works/'+work,'HEAD')),{kind:'work',workId:work});
  assert.deepEqual(guestPlayRoute(at('/api/public/works/'+work+'/embed')),{kind:'embed',workId:work});
  assert.deepEqual(guestPlayRoute(at('/api/public/sessions','POST')),{kind:'session'});
  assert.deepEqual(guestPlayRoute(at('/api/public/sessions/'+version+'/events','POST')),{kind:'sessionEvents',sessionId:version});
  assert.deepEqual(guestPlayRoute(at('/api/public/events','POST')),{kind:'event'});
  // The query string never widens a route.
  assert.deepEqual(guestPlayRoute(at('/api/public/works/'+work+'?mine=1')),{kind:'work',workId:work});
});

test('nothing next to those routes is open: other methods, longer paths, private twins and odd ids stay closed',()=>{
  for(const method of ['POST','PATCH','PUT','DELETE'])for(const path of ['/api/public/works/'+work,'/api/public/works/'+work+'/embed'])
    assert.equal(guestPlayRoute(at(path,method)),null,method+' '+path);
  for(const method of ['GET','HEAD','PATCH','PUT','DELETE'])for(const path of ['/api/public/sessions','/api/public/sessions/'+version+'/events','/api/public/events'])
    assert.equal(guestPlayRoute(at(path,method)),null,method+' '+path);
  for(const path of ['/api/public/works','/api/public/works/','/api/public/works/'+work+'/','/api/public/works/'+work+'/game','/api/public/works/'+work+'/save',
    '/api/public/works/'+work+'/like','/api/public/works/'+work+'/comments','/api/public/works/'+work+'/embed/x','/api/public/works/short','/api/public/works/a%2Fb-12345',
    '/api/public/works/'+'x'.repeat(129),'/api/works/'+work,'/api/works/'+work+'/embed','/api/public/me','/api/public/sessions/'+version,'/api/public/sessions/'+version+'/events/x',
    '/api/public/events/x','/api/sessions','/api/events','/api/public/saves','/API/public/works/'+work])
    for(const method of ['GET','POST'])assert.equal(guestPlayRoute(at(path,method)),null,method+' '+path);
});

test('a visitor\'s page asks for the game document by name: only a GET of /game/<version>?guest=1 is theirs',()=>{
  assert.deepEqual(guestGameRoute(at('/game/'+version+'?guest=1')),{versionId:version});
  assert.deepEqual(guestGameRoute(at('/game/'+version+'?from=feed&guest=1')),{versionId:version});
  // Without the mark it is the route it always was, which needs an account.
  for(const path of ['/game/'+version,'/game/'+version+'?guest=0','/game/'+version+'?guest=','/game/'+version+'?guest=true','/game/'+version+'?Guest=1','/game/'+version+'?guest=0&guest=1'])
    assert.equal(guestGameRoute(at(path)),null,path);
  for(const path of ['/game','/game/','/game/'+version+'/','/game/'+version+'/save','/game/short','/media/'+version,'/api/game/'+version])
    assert.equal(guestGameRoute(at(path+'?guest=1')),null,path);
  for(const method of ['HEAD','POST','PUT','DELETE'])assert.equal(guestGameRoute(at('/game/'+version+'?guest=1',method)),null,method);
});

test('a guest is named by the random id their browser made, and by nothing else',()=>{
  const id='0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal(GUEST_HEADER,'x-funtrack-guest');
  assert.deepEqual(guestActor(new Headers({[GUEST_HEADER]:id})),{id:'guest:'+id,guest:true});
  // An account id, a longer string, capitals or anything that is not that one shape is no guest at all.
  for(const value of ['','guest:'+id,'clerk:user_1',id.toUpperCase(),id+'0',id.slice(1),id+','+id,'publication-owner','../'+id])
    assert.equal(guestActor(new Headers(value?{[GUEST_HEADER]:value}:{})),null,JSON.stringify(value));
  // An identity header someone forged does not make a guest into an account.
  assert.deepEqual(guestActor(new Headers({[GUEST_HEADER]:id,'oai-authenticated-user-id':'publication-owner'})),{id:'guest:'+id,guest:true});
});
