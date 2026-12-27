import test from 'node:test';
import assert from 'node:assert/strict';
import {framingAllowed,embedTarget,createEmbedCheck,EMBED_CHECK} from '../lib/funtrack/external-embed.mjs';
import {fixture} from './helpers/router-fixture.mjs';

const SITE='https://trymecard.com';
const headers=values=>new Headers(values);
// A stand-in for the public Internet: DNS answers per host, and one response per address.
function internet(pages,{dns={}}={}){
  const calls=[];
  const fetcher=async(input,init={})=>{
    const address=String(input);calls.push(address);
    if(address.startsWith('https://cloudflare-dns.com/dns-query')){
      const query=new URL(address).searchParams,host=query.get('name'),type=query.get('type');
      const answers=(dns[host]||['93.184.216.34']).filter(ip=>(type==='A')===/^\d+\./.test(ip));
      return Response.json({Status:0,Answer:answers.map(data=>({type:type==='A'?1:28,data}))});
    }
    const page=pages[address];
    if(page===undefined)return new Response('missing',{status:404,headers:{'Content-Type':'text/html'}});
    if(page==='hang')return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new Error('aborted'))));
    if(page instanceof Error)throw page;
    return new Response(page.body??'<!doctype html><title>site</title>',{status:page.status??200,headers:{'Content-Type':'text/html; charset=utf-8',...page.headers}});
  };
  return {fetcher,calls,pagesAsked:()=>calls.filter(address=>!address.startsWith('https://cloudflare-dns.com/'))};
}

test('response headers decide framing the way browsers apply them',()=>{
  const allowed=[
    {},{'x-frame-options':'ALLOWALL'},{'x-frame-options':'ALLOW-FROM https://other.example.org'},
    {'content-security-policy':"default-src 'self'; img-src *"},
    {'content-security-policy':'frame-ancestors *'},{'content-security-policy':'frame-ancestors https:'},{'content-security-policy':'frame-ancestors http:'},
    {'content-security-policy':"frame-ancestors 'self' https://trymecard.com"},{'content-security-policy':'frame-ancestors trymecard.com'},
    {'content-security-policy':'frame-ancestors https://*.example.org https://TRYMECARD.com/'},{'content-security-policy':'frame-ancestors https://trymecard.com:443'},
    {'content-security-policy':'frame-ancestors https://*'},{'content-security-policy':'frame-ancestors https://trymecard.com:*'},
    // Where frame-ancestors is present, X-Frame-Options is ignored.
    {'x-frame-options':'DENY','content-security-policy':'frame-ancestors https://trymecard.com'},
    // Every policy that names the directive must allow; a policy that does not name it has no say.
    {'content-security-policy':"frame-ancestors https://trymecard.com, default-src 'none', frame-ancestors *"},
  ];
  const refused=[
    {'x-frame-options':'DENY'},{'x-frame-options':'SAMEORIGIN'},{'x-frame-options':'sameorigin'},{'x-frame-options':'SAMEORIGIN, SAMEORIGIN'},{'x-frame-options':'ALLOWALL, DENY'},
    {'content-security-policy':"frame-ancestors 'none'"},{'content-security-policy':"frame-ancestors 'self'"},{'content-security-policy':'frame-ancestors'},
    {'content-security-policy':"default-src *; FRAME-ANCESTORS 'none'"},
    {'content-security-policy':'frame-ancestors https://other.example.org'},{'content-security-policy':'frame-ancestors https://*.trymecard.com'},
    {'content-security-policy':'frame-ancestors https://nottrymecard.com'},{'content-security-policy':'frame-ancestors https://trymecard.com.evil.example.org'},
    {'content-security-policy':'frame-ancestors https://trymecard.com:8443'},{'content-security-policy':'frame-ancestors https://trymecard.com/app/'},
    {'content-security-policy':'frame-ancestors wss:'},{'content-security-policy':'frame-ancestors data:'},
    {'content-security-policy':"frame-ancestors https://trymecard.com, frame-ancestors 'none'"},
    // A permissive X-Frame-Options does not rescue a refusing policy.
    {'x-frame-options':'ALLOWALL','content-security-policy':"frame-ancestors 'self'"},
  ];
  for(const value of allowed)assert.equal(framingAllowed(headers(value),SITE),true,JSON.stringify(value));
  for(const value of refused)assert.equal(framingAllowed(headers(value),SITE),false,JSON.stringify(value));
  // A report-only policy is never enforced, and plain objects work as well as Headers.
  assert.equal(framingAllowed(headers({'content-security-policy-report-only':"frame-ancestors 'none'"}),SITE),true);
  assert.equal(framingAllowed({'x-frame-options':'DENY'},SITE),false);
  // A site served over http (local preview) is never matched by a source without a scheme or by https sources.
  assert.equal(framingAllowed(headers({'content-security-policy':'frame-ancestors localhost'}),'http://localhost:18831'),false);
  assert.equal(framingAllowed(headers({}),'http://localhost:18831'),true);
});

test('only a public https page on another host is ever a candidate',()=>{
  for(const value of ['https://example.org/','https://www.example.org/a/b?c=1#d','https://sub.pages.dev/'])assert.equal(embedTarget(value,SITE)?.href,value);
  for(const value of ['http://example.org/','ftp://example.org/','https://user:pw@example.org/','https://example.org:8443/','https://127.0.0.1/','https://[::1]/','https://localhost/','https://intranet/','https://printer.local/','https://a.internal/',
    'https://trymecard.com/','https://trymecard.com/game/abc','https://www.trymecard.com/','https://deep.user.trymecard.com/x','javascript:alert(1)','data:text/html,x','','not a url',null])assert.equal(embedTarget(value,SITE),null,String(value));
  // A host above the site is refused as well: a site on app.example.org never frames example.org with same-origin rights.
  assert.equal(embedTarget('https://example.org/','https://app.example.org'),null);
  assert.equal(embedTarget('https://example.org/','not an origin'),null);
});

test('the check asks the site once, follows safe redirects, and answers no whenever it cannot tell',async()=>{
  const cases=[
    ['a page with no framing rule',{'https://open.example.org/':{}},'https://open.example.org/',{allowed:true}],
    ['a page that refuses',{'https://closed.example.org/':{headers:{'X-Frame-Options':'DENY'}}},'https://closed.example.org/',{allowed:false,reason:'REFUSED'}],
    ['a page that names the site',{'https://picky.example.org/':{headers:{'Content-Security-Policy':"frame-ancestors 'self' https://trymecard.com"}}},'https://picky.example.org/',{allowed:true}],
    ['a redirect to a page that allows',{'https://short.example.org/':{status:301,headers:{Location:'https://www.long.example.org/home'}},'https://www.long.example.org/home':{}},'https://short.example.org/',{allowed:true}],
    ['a relative redirect',{'https://rel.example.org/':{status:302,headers:{Location:'/en/'}},'https://rel.example.org/en/':{headers:{'X-Frame-Options':'SAMEORIGIN'}}},'https://rel.example.org/',{allowed:false,reason:'REFUSED'}],
    ['a redirect to plain http',{'https://down.example.org/':{status:302,headers:{Location:'http://down.example.org/'}}},'https://down.example.org/',{allowed:false,reason:'ADDRESS'}],
    ['a redirect back to this site',{'https://loop.example.org/':{status:302,headers:{Location:'https://trymecard.com/site.html'}}},'https://loop.example.org/',{allowed:false,reason:'ADDRESS'}],
    ['a redirect to a private name',{'https://sneaky.example.org/':{status:302,headers:{Location:'https://router.local/'}}},'https://sneaky.example.org/',{allowed:false,reason:'ADDRESS'}],
    ['a missing page',{},'https://gone.example.org/',{allowed:false,reason:'UNREACHABLE'}],
    ['a server error',{'https://broken.example.org/':{status:503}},'https://broken.example.org/',{allowed:false,reason:'UNREACHABLE'}],
    ['a file that is not a page',{'https://files.example.org/a.pdf':{headers:{'Content-Type':'application/pdf'}}},'https://files.example.org/a.pdf',{allowed:false,reason:'NOT_A_PAGE'}],
    ['a network failure',{'https://dead.example.org/':new Error('connect failed')},'https://dead.example.org/',{allowed:false,reason:'UNREACHABLE'}],
    ['an address that is not public https',{},'http://plain.example.org/',{allowed:false,reason:'ADDRESS'}],
  ];
  for(const [name,pages,address,expected] of cases){
    const net=internet(pages),check=createEmbedCheck({fetcher:net.fetcher});
    assert.deepEqual(await check(address,SITE),expected,name);
    // No request carries credentials or follows a redirect by itself.
    if(expected.reason==='ADDRESS'&&address.startsWith('http://'))assert.deepEqual(net.calls,[],name);
  }
  // Too many redirects is a no, after exactly the allowed number of hops.
  const chain={};for(let i=0;i<10;i++)chain['https://hop'+i+'.example.org/']={status:302,headers:{Location:'https://hop'+(i+1)+'.example.org/'}};
  const long=internet(chain);assert.deepEqual(await createEmbedCheck({fetcher:long.fetcher})('https://hop0.example.org/',SITE),{allowed:false,reason:'UNREACHABLE'});
  assert.equal(long.pagesAsked().length,EMBED_CHECK.redirects+1);
  // A name that resolves to a private address is never contacted.
  const inside=internet({'https://inside.example.org/':{}},{dns:{'inside.example.org':['10.0.0.8']}});
  assert.deepEqual(await createEmbedCheck({fetcher:inside.fetcher})('https://inside.example.org/',SITE),{allowed:false,reason:'UNREACHABLE'});
  assert.deepEqual(inside.pagesAsked(),[]);
  // So is a redirect target that resolves to one.
  const hop=internet({'https://front.example.org/':{status:302,headers:{Location:'https://back.example.org/'}},'https://back.example.org/':{}},{dns:{'back.example.org':['192.168.1.5']}});
  assert.deepEqual(await createEmbedCheck({fetcher:hop.fetcher})('https://front.example.org/',SITE),{allowed:false,reason:'UNREACHABLE'});
  assert.deepEqual(hop.pagesAsked(),['https://front.example.org/']);
});

test('requests are plain: no credentials, manual redirects, a named user agent',async()=>{
  const seen=[];
  const fetcher=async(input,init={})=>{
    const address=String(input);
    if(address.startsWith('https://cloudflare-dns.com/'))return Response.json({Status:0,Answer:new URL(address).searchParams.get('type')==='A'?[{type:1,data:'93.184.216.34'}]:[]});
    seen.push({address,method:init.method,redirect:init.redirect,credentials:init.credentials,agent:init.headers['User-Agent'],cookie:init.headers.Cookie,authorization:init.headers.Authorization});
    return new Response('<!doctype html>',{headers:{'Content-Type':'text/html'}});
  };
  assert.deepEqual(await createEmbedCheck({fetcher})('https://plain.example.org/',SITE),{allowed:true});
  assert.deepEqual(seen,[{address:'https://plain.example.org/',method:'GET',redirect:'manual',credentials:'omit',agent:'TryMe-Embed/1.0 (+https://trymecard.com)',cookie:undefined,authorization:undefined}]);
});

test('a slow site is given up on, and an answer is reused for a while',async()=>{
  // The timer is driven by hand: the check must abort the request when its time is up.
  let fire=null;const timers={setTimeout:callback=>{fire=callback;return 1;},clearTimeout(){}};
  const slow=internet({'https://slow.example.org/':'hang'}),pending=createEmbedCheck({fetcher:slow.fetcher,timers})('https://slow.example.org/',SITE);
  await new Promise(resolve=>setTimeout(resolve,20));fire();
  assert.deepEqual(await pending,{allowed:false,reason:'UNREACHABLE'});
  let clock=1000;const net=internet({'https://calm.example.org/':{}}),check=createEmbedCheck({fetcher:net.fetcher,now:()=>clock});
  assert.deepEqual(await check('https://calm.example.org/',SITE),{allowed:true});
  const asked=net.pagesAsked().length;
  clock+=EMBED_CHECK.ttlMs-1;assert.deepEqual(await check('https://calm.example.org/',SITE),{allowed:true});assert.equal(net.pagesAsked().length,asked);
  // Another embedding site is a different question.
  await check('https://calm.example.org/','https://staging.example.net');assert.equal(net.pagesAsked().length,asked+1);
  clock+=2;await check('https://calm.example.org/',SITE);assert.equal(net.pagesAsked().length,asked+2);
});

test('the work route answers for link works only, with an optional reason on refusal',async t=>{
  const f=fixture(t),original=globalThis.fetch;
  const net=internet({'https://open.example.org/':{},'https://closed.example.org/':{headers:{'Content-Security-Policy':"frame-ancestors 'none'"}}});
  globalThis.fetch=net.fetcher;t.after(()=>{globalThis.fetch=original;});
  const open=await f.publish({source:'url',url:'https://open.example.org/',name:'Open site'}),closed=await f.publish({source:'url',url:'https://closed.example.org/',name:'Closed site'}),hosted=await f.publish({name:'Hosted'});
  assert.equal(open.status,201,JSON.stringify(open));assert.equal(closed.status,201);assert.equal(hosted.status,201);
  assert.deepEqual(await f.api('/api/works/'+open.work.id+'/embed'),{status:200,embed:{allowed:true}});
  assert.deepEqual(await f.api('/api/works/'+closed.work.id+'/embed'),{status:200,embed:{allowed:false,reason:'REFUSED'}});
  // Another signed-in reader gets the same answer; it reveals nothing about the reader or the owner.
  assert.deepEqual(await f.api('/api/works/'+open.work.id+'/embed',{owner:'someone-else'}),{status:200,embed:{allowed:true}});
  // A hosted work is never an outside site, and no request leaves for it.
  const before=net.calls.length;
  assert.deepEqual(await f.api('/api/works/'+hosted.work.id+'/embed'),{status:200,embed:{allowed:false}});assert.equal(net.calls.length,before);
  assert.equal((await f.api('/api/works/does-not-exist/embed')).status,404);
  // It is a read: nothing is written, and other methods are not routed to it.
  assert.notEqual((await f.api('/api/works/'+open.work.id+'/embed',{method:'POST',body:{}})).status,200);
});

test('the approved game still requires a page that accepts this origin, including redirects',async()=>{
  const url='https://qmj.trymecard.cn/',cn='https://trymecard.cn';
  const pages={[url]:{headers:{'Content-Security-Policy':'frame-ancestors https://trymecard.com'}}};
  const {fetcher,pagesAsked}=internet(pages);
  const check=createEmbedCheck({fetcher});
  assert.deepEqual(await check(url,SITE),{allowed:true});
  assert.deepEqual(await check(url,cn),{allowed:false,reason:'REFUSED'});
  pages[url]={status:302,headers:{Location:SITE+'/site'}};
  assert.deepEqual(await createEmbedCheck({fetcher})(url,cn),{allowed:false,reason:'ADDRESS'});
  assert.deepEqual(pagesAsked(),[url,url,url]);
});

test('guest and member checks explain failures and a temporary error can be retried immediately',async t=>{
  const f=fixture(t,{bindings:{FUNTRACK_GUEST_PLAY_ENABLED:'1'}});
  const url='https://qmj.trymecard.cn/',pages={[url]:{status:503}};
  const old=globalThis.fetch;
  globalThis.fetch=internet(pages).fetcher;
  t.after(()=>{globalThis.fetch=old;});
  const {work}=await f.publish({source:'url',url,category:'game',name:'Link game',cover:true});
  const path='works/'+work.id+'/embed';
  for(const prefix of ['/api/public/','/api/']){
    assert.deepEqual((await f.api(prefix+path)).embed,{allowed:false,reason:'UNREACHABLE'});
  }
  pages[url]={};
  for(const prefix of ['/api/public/','/api/']){
    assert.deepEqual((await f.api(prefix+path)).embed,{allowed:true});
  }
});
