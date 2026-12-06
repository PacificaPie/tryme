import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pageTitleFrom,createPageTitle,readPageHead,PAGE_TITLE} from '../lib/funtrack/page-title.mjs';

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
    if(page==='hang')return new Promise((_,reject)=>{if(init.signal.aborted)reject(new Error('aborted'));init.signal.addEventListener('abort',()=>reject(new Error('aborted')));});
    return new Response(page.body??'',{status:page.status??200,headers:{'Content-Type':'text/html; charset=utf-8',...page.headers}});
  };
  return {fetcher,calls,pagesAsked:()=>calls.filter(address=>!address.startsWith('https://cloudflare-dns.com/'))};
}

test('a page names itself with <title>, or else with its link-preview title',()=>{
  assert.equal(pageTitleFrom('<!doctype html><html><head><title>铸剑大师</title></head></html>'),'铸剑大师');
  assert.equal(pageTitleFrom('<title data-x="1">\n  Sword   Master\n</title>'),'Sword Master','Spaces and line breaks fold to one space');
  assert.equal(pageTitleFrom('<title>Tom &amp; Jerry &#8212; &#x4E00;&nbsp;个</title>'),'Tom & Jerry — 一 个','Entities are decoded');
  assert.equal(pageTitleFrom('<title> </title><meta property="og:title" content="从分享卡片来的名字">'),'从分享卡片来的名字','An empty <title> falls back to og:title');
  assert.equal(pageTitleFrom("<meta content='Tweet name' name=twitter:title>"),'Tweet name');
  assert.equal(pageTitleFrom('<h1>No title here</h1>'),'');
  assert.equal(pageTitleFrom(''),'');
  assert.equal(Array.from(pageTitleFrom(`<title>${'长'.repeat(200)}</title>`)).length,PAGE_TITLE.maxLength,'Cut to what the name field holds');
});

test('the title is read from the live page, following safe redirects',async()=>{
  const net=internet({
    'https://game.example.org/':{status:301,headers:{location:'/play/'}},
    'https://game.example.org/play/':{body:'<html><head><meta charset="utf-8"><title>Salt Run - 在线小游戏</title></head><body>…</body></html>'},
  });
  const title=createPageTitle({fetcher:net.fetcher});
  assert.equal(await title('https://game.example.org/'),'Salt Run - 在线小游戏','The site name stays; the creator trims it if they want');
  assert.deepEqual(net.pagesAsked(),['https://game.example.org/','https://game.example.org/play/']);
  await title('https://game.example.org/');
  assert.equal(net.pagesAsked().length,2,'Asked once, then remembered');
});

test('a page in another charset is decoded in that charset',async()=>{
  // "游戏" in GBK, declared only in the page's own <meta>.
  const body=new Uint8Array([...new TextEncoder().encode('<meta charset="gbk"><title>'),0xd3,0xce,0xcf,0xb7,...new TextEncoder().encode('</title>')]);
  const net=internet({'https://cn.example.org/':{body,headers:{'Content-Type':'text/html'}}});
  assert.equal(await createPageTitle({fetcher:net.fetcher})('https://cn.example.org/'),'游戏');
});

test('anything unsafe, unreachable or not a page gives no title, and nothing private is asked',async()=>{
  const net=internet({
    'https://private.example.org/':{body:'<title>secret</title>'},
    'https://hop.example.org/':{status:302,headers:{location:'http://plain.example.org/'}},
    'https://image.example.org/':{body:'<title>x</title>',headers:{'Content-Type':'image/png'}},
    'https://gone.example.org/':{status:500,body:'<title>Error</title>'},
    'https://slow.example.org/':'hang',
  },{dns:{'private.example.org':['10.0.0.5']}});
  // The time limit, shortened: a page that never answers is given up on.
  const timers={setTimeout:fn=>setTimeout(fn,30),clearTimeout:id=>clearTimeout(id)};
  const title=createPageTitle({fetcher:net.fetcher,timers});
  for(const address of ['http://game.example.org/','https://localhost/','https://127.0.0.1/','https://private.example.org/','https://hop.example.org/','https://image.example.org/','https://gone.example.org/','https://slow.example.org/','not a url'])
    assert.equal(await title(address),'',address);
  assert(!net.pagesAsked().includes('https://private.example.org/'),'A host that resolves to a private address is never fetched');
  assert(!net.pagesAsked().some(address=>address.startsWith('http:')),'Plain http is never fetched, not even after a redirect');
});

test('only the head of a large page is read',async()=>{
  const body='<title>Big</title>'+'x'.repeat(PAGE_TITLE.headBytes*4);
  const net=internet({'https://big.example.org/':{body}});
  assert.equal(await createPageTitle({fetcher:net.fetcher})('https://big.example.org/'),'Big');
});

test('description page reader rechecks redirected DNS, omits credentials, caps bytes and redirects',async()=>{
  const net=internet({
    'https://game.example.org/':{status:302,headers:{location:'https://mixed.example.org/'}},
    'https://loop.example.org/':{status:302,headers:{location:'/'}},
    'https://large.example.org/':{body:'x'.repeat(PAGE_TITLE.headBytes*2)},
  },{dns:{'mixed.example.org':['93.184.216.34','127.0.0.1']}});
  const fetched=[];
  const fetcher=(url,init)=>{fetched.push({url,init});return net.fetcher(url,init);};
  assert.equal(await readPageHead('https://game.example.org/',{fetcher}),'');
  assert(!net.pagesAsked().includes('https://mixed.example.org/'));
  assert.equal(await readPageHead('https://name:password@game.example.org/',{fetcher}),'');
  assert.equal(await readPageHead('https://loop.example.org/',{fetcher}),'');
  assert.equal(net.pagesAsked().filter(url=>url.includes('loop')).length,PAGE_TITLE.redirects+1);
  assert.equal((await readPageHead('https://large.example.org/',{fetcher})).length,PAGE_TITLE.headBytes);
  for(const {url,init} of fetched.filter(call=>!call.url.includes('cloudflare-dns.com'))){
    assert.equal(init.redirect,'manual');assert.equal(init.credentials,'omit');assert(init.signal instanceof AbortSignal);
    assert.equal(new Headers(init.headers).get('authorization'),null);assert.equal(new Headers(init.headers).get('cookie'),null);
  }
});

test('the API route is signed-in only and answers with the title',()=>{
  const server=readFileSync(new URL('../lib/funtrack/server.ts',import.meta.url),'utf8');
  assert.match(server,/if\(parts\[0\]==='imports'&&parts\.length===2&&parts\[1\]==='title'\)return await importTitle\(request,user\);/);
  assert.match(server,/async function importTitle\(request:Request,user:User\|null\) \{if\(!user\)fail\(401,'AUTH_REQUIRED'/);
});
