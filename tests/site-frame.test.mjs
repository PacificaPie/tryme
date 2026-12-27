import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {embedFeedback,SITE_FRAME_SANDBOX,SITE_FRAME_REVEAL_MS,frameableAddress,siteFrameMarkup,mountSiteFrame} from '../public/site-frame.js';
import {embedTarget} from '../lib/funtrack/external-embed.mjs';
import {GAME_CSP} from '../lib/funtrack/rules.mjs';
import {t,setLocale} from '../public/i18n.js';
import '../public/site.messages.js';

const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),styles=readFileSync(new URL('../public/surface.css',import.meta.url),'utf8');
const esc=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const work={id:'work-1',versionId:'version-1',name:'A <b>site</b> & "more"'};

// The few DOM pieces the module touches.
function stage(){
  const listeners=new Map(),attributes=new Map([['aria-hidden','true'],['tabindex','-1']]);
  const frame={src:'',addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:(name,handler)=>{if(listeners.get(name)===handler)listeners.delete(name);},removeAttribute:name=>attributes.delete(name),hasAttribute:name=>attributes.has(name)};
  const state={hidden:false},button={hidden:true};
  const shell={dataset:{gameStatus:'loading'},busy:'true',setAttribute(name,value){if(name==='aria-busy')this.busy=value;},querySelector:selector=>({'#game-frame':frame,'.game-load-state':state,'#expand-game':button})[selector]};
  const area={html:'',set innerHTML(value){this.html=value;},get innerHTML(){return this.html;},querySelector:selector=>selector==='.game-shell'?shell:null};
  let timer=null,cleared=0;const timers={setTimeout:(callback,ms)=>{timer={callback,ms};return 7;},clearTimeout:id=>{if(id===7){cleared++;timer=null;}}};
  const displays=[];const mountDisplay=(target,options)=>{const display={target,options,disposed:0,dispose(){this.disposed++;}};displays.push(display);return display;};
  return {area,shell,frame,state,button,listeners,timers,displays,mountDisplay,timer:()=>timer,cleared:()=>cleared};
}
const mount=(s,extra={})=>mountSiteFrame(s.area,{work,url:'https://open.example.org/',esc,loading:'正在打开网站…',labels:{enter:'全屏'},mountDisplay:s.mountDisplay,timers:s.timers,...extra});

test('the page frames only an https address on another host, by the same rule as the server',()=>{
  const origin='https://trymecard.com';
  for(const value of ['https://example.org/','https://www.example.org/a?b=1#c','https://sub.pages.dev/'])assert.equal(frameableAddress(value,origin),value);
  for(const value of ['http://example.org/','https://user:pw@example.org/','https://trymecard.com/','https://trymecard.com/game/abc','https://www.trymecard.com/x','javascript:alert(1)','data:text/html,x','blob:https://example.org/1','','nonsense',null,undefined])
    assert.equal(frameableAddress(value,origin),'',String(value));
  assert.equal(frameableAddress('https://example.org/','https://app.example.org'),'');assert.equal(frameableAddress('https://example.org/','not an origin'),'');
  // Whatever the page would frame, the server would also consider (it is stricter: public names and the default port only).
  for(const value of ['https://example.org/','https://trymecard.com/','https://www.trymecard.com/x','http://example.org/'])assert.equal(Boolean(frameableAddress(value,origin)),Boolean(embedTarget(value,origin)),value);
  // The local preview runs on http://localhost and still frames https sites.
  assert.equal(frameableAddress('https://example.org/','http://localhost:18831'),'https://example.org/');
});

test('the frame may run the site but never navigate the page that holds it',()=>{
  const flags=SITE_FRAME_SANDBOX.split(' ');
  assert.deepEqual([...flags].sort(),['allow-forms','allow-pointer-lock','allow-popups','allow-popups-to-escape-sandbox','allow-same-origin','allow-scripts']);
  for(const flag of flags)assert.doesNotMatch(flag,/top-navigation|modals|downloads|orientation|presentation/);
  // An uploaded work never gets same-origin rights; that rule is untouched.
  assert.doesNotMatch(GAME_CSP,/allow-same-origin/);
  assert.match(site,/<iframe id="game-frame" class="game-frame" sandbox="allow-scripts allow-pointer-lock" referrerpolicy="no-referrer"/);
});

test('the markup escapes the work, links out with a real outbound click, and leaves the address unset until listeners exist',()=>{
  const html=siteFrameMarkup({work,url:'https://open.example.org/?a=1&b="2"',esc,loading:'<loading>'});
  assert.match(html,/^<section class="game-shell outside-site" data-game-status="loading" aria-busy="true">/);
  assert(html.includes('<span class="game-title">A &lt;b&gt;site&lt;/b&gt; &amp; &quot;more&quot;</span>'));assert.doesNotMatch(html,/<b>site<\/b>|<loading>/);
  assert(html.includes('href="https://open.example.org/?a=1&amp;b=&quot;2&quot;" target="_blank" rel="noopener noreferrer" data-outbound="work-1" data-version="version-1"'));
  assert(html.includes('<iframe id="game-frame" class="game-frame" sandbox="'+SITE_FRAME_SANDBOX+'" referrerpolicy="no-referrer" title="A &lt;b&gt;site&lt;/b&gt; &amp; &quot;more&quot;" aria-hidden="true" tabindex="-1"></iframe>'));
  assert.doesNotMatch(html,/<iframe[^>]*\ssrc=/);assert.match(html,/<button class="button quiet small" id="expand-game" type="button" aria-controls="game-frame" aria-pressed="false" hidden>全屏<\/button>/);
  // One link out and one button; no start, exit or save controls, which belong to hosted works.
  assert.equal((html.match(/<a\b/g)||[]).length,1);assert.equal((html.match(/<button\b/g)||[]).length,1);assert.doesNotMatch(html,/exit-game|reset-save|game-save-state|game-result/);
  setLocale('en');
  try{const english=siteFrameMarkup({work,url:'https://open.example.org/',esc,loading:'Opening'});assert(english.includes('Open in new window'));assert.doesNotMatch(english,/[㐀-鿿]/);assert.notEqual(t('全屏'),'全屏');}
  finally{setLocale('zh-CN');}
});

test('the site shows when it has loaded, with the full-screen control mounted once',()=>{
  const s=stage(),handle=mount(s);
  assert.equal(s.frame.src,'https://open.example.org/');assert.equal(s.shell.dataset.gameStatus,'loading');assert.equal(s.button.hidden,true);assert.equal(s.timer().ms,SITE_FRAME_REVEAL_MS);
  assert(s.listeners.has('load'));assert.equal(s.displays.length,0);
  s.listeners.get('load')();
  assert.equal(s.shell.dataset.gameStatus,'ready');assert.equal(s.shell.busy,'false');assert.equal(s.state.hidden,true);assert.equal(s.button.hidden,false);
  assert.equal(s.frame.hasAttribute('aria-hidden'),false);assert.equal(s.frame.hasAttribute('tabindex'),false);
  assert.equal(s.displays.length,1);assert.equal(s.displays[0].target,s.shell);assert.equal(s.displays[0].options.button,s.button);assert.deepEqual(s.displays[0].options.labels,{enter:'全屏'});
  assert.equal(s.timer(),null,'the reveal timer is cleared once the site is showing');
  // A site that navigates inside the frame fires load again; nothing is mounted twice.
  s.listeners.get('load')();assert.equal(s.displays.length,1);
  handle.dispose();assert.equal(s.displays[0].disposed,1);assert.equal(s.listeners.has('load'),false);
  handle.dispose();assert.equal(s.displays[0].disposed,1);
});

test('a site that never reports loading is shown after a while, and nothing happens once the page has moved on',()=>{
  const slow=stage();mount(slow);
  slow.timer().callback();
  assert.equal(slow.shell.dataset.gameStatus,'ready');assert.equal(slow.button.hidden,false);assert.equal(slow.displays.length,1);
  const left=stage(),handle=mount(left),load=left.listeners.get('load'),later=left.timer().callback;
  handle.dispose();
  assert.equal(left.cleared(),1);assert.equal(left.listeners.has('load'),false);
  load();later();
  assert.equal(left.shell.dataset.gameStatus,'loading');assert.equal(left.displays.length,0);assert.equal(left.button.hidden,true);
});

test('the work page frames a link work only after the server says its site allows it',()=>{
  const page=site.slice(site.indexOf('async function renderWork('),site.indexOf('function publicationHelpers('));
  // The cover and the outbound link are rendered first, exactly as before.
  assert.match(page,/const action=work\.source==='url'\?`<a class="button primary play-launch" href="\$\{esc\(href\)\}" target="_blank" rel="noopener noreferrer" data-outbound=/);
  assert.match(page,/<div class="work-launch"\$\{inline\?' hidden':''\}>\$\{action\}<\/div>/);
  const framed=page.slice(page.indexOf('const outside=frameableAddress'),page.indexOf("if(r.params.get('discussion')"));
  assert.match(framed,/frameableAddress\(href,location\.origin\)/);
  assert.match(framed,/if\(number!==routeNumber\|\|me\?\.id!==owner\|\|!area\)return;/);
  assert.match(framed,/if\(!embed\?\.allowed\)[\s\S]*?return;[\s\S]*?siteFrame=mountSiteFrame/);
  assert.match(framed,/node=>\{node.hidden=true;/);
  assert.doesNotMatch(framed,/startGame|\/api\/sessions|postAction|enqueueSession/);
  // Leaving the page releases the frame's full-screen control with everything else.
  assert.match(site,/const r=route\(\),number=\+\+routeNumber;siteFrame\?\.dispose\(\);siteFrame=null;/);
  // Only a click on a link marked outbound is recorded as an outbound click.
  assert.match(site,/const outbound=event\.target\.closest\('\[data-outbound\]'\);if\(outbound\)postAction\('outbound_click',/);
  // It gets the height of a website frame on desktop and on phones.
  assert.equal((styles.match(/\.work-media \.outside-site \.game-frame\{height:clamp\(/g)||[]).length,2);
});

test('both sites allow the reviewed game but never either app or an unapproved sibling',()=>{
  for(const site of ['https://trymecard.com','https://trymecard.cn']){
    for(const url of ['https://qmj.trymecard.cn/','https://qmj.trymecard.cn/play?a=b#join','https://other.example.org/']){
      assert.equal(frameableAddress(url,site),url);
      assert.equal(embedTarget(url,site)?.href,url);
    }
    for(const url of ['https://trymecard.cn/','https://trymecard.com/','https://other.trymecard.cn/',
      'https://www.trymecard.com/','https://sub.qmj.trymecard.cn/','https://qmj.trymecard.cn:444/',
      'https://qmj.trymecard.cn./','http://qmj.trymecard.cn/','https://user@qmj.trymecard.cn/']){
      assert.equal(frameableAddress(url,site),'',url);
      assert.equal(embedTarget(url,site),null,url);
    }
  }
  assert.equal(frameableAddress('https://qmj.trymecard.cn/','https://qmj.trymecard.cn'),'');
});

test('only a confirmed refusal claims the site disallows framing',()=>{
  assert.deepEqual(embedFeedback('REFUSED'),{message:'这个网站不允许在站内打开。',retry:false});
  assert.deepEqual(embedFeedback('ADDRESS'),{message:'这个链接不支持站内打开。',retry:false});
  for(const reason of ['NOT_A_PAGE','UNREACHABLE',undefined]){
    const feedback=embedFeedback(reason);
    assert.doesNotMatch(feedback.message,/不允许/);
    assert.equal(feedback.retry,true);
  }
});
