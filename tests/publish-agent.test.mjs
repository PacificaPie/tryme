import test from 'node:test';
import assert from 'node:assert/strict';
import {mountAgentPanel,handoffImages,receiveHandoff,agentPendingMarkup,agentLoadingMarkup,agentNotices,rememberedVia,rememberVia,forgetHandoff,draftVia} from '../public/publish-agent.js';
import {agentPublishPrompt} from '../public/publish-prompts.js';
import {AGENT_HANDOFF,AGENT_CODE_PATTERN} from '../public/agent-handoff-rules.js';
import {setLocale,t} from '../public/i18n.js';
import {setUploadCapabilities} from '../public/import-status.js';

const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
const NOW=Date.parse('2026-12-06T10:00:00.000Z'),ORIGIN='https://trymecard.com',KEY='tryme.agent.handoff:user-1',MINUTE=60000;
const iso=ms=>new Date(ms).toISOString();
const codeOf=n=>('tma_c'+n).padEnd(47,'x');
const handoff=(id,status='waiting',extra={})=>({id,status,codeExpiresAt:iso(NOW+AGENT_HANDOFF.codeHours*3600000),keepUntil:null,name:null,desc:null,category:null,filename:null,hasCover:false,coverMime:null,confirmUrl:ORIGIN+'/site.html#/publish?agent='+id,...extra});
const apiError=(status,code,message)=>Object.assign(new Error(message),{status,code});
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// A tiny stand-in for the DOM: every opening tag of the panel's markup becomes a node that
// `querySelector` finds by tag, `[attr]` or `[attr="value"]`.
function fakeRoot(){
  const listeners={};let nodes=[];
  const parse=html=>[...html.matchAll(/<([a-z0-9]+)((?:\s[^>]*)?)>/g)].map(match=>{
    const [whole,tag,source]=match,attrs=new Map([...source.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([,name,value])=>[name,value??'']));
    const inner=/^([^<]*)<\//.exec(html.slice(match.index+whole.length));
    const node={tag,attrs,hidden:attrs.has('hidden'),textContent:inner?inner[1]:'',value:'',disabled:false,open:false,href:'',dataset:{},focused:false,selected:false,
      focus(){this.focused=true;},select(){this.selected=true;},
      matches(selector){const [,name,attr,value]=/^([a-z0-9]+)?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(selector)||[];return Boolean((name||attr)&&(!name||name===tag)&&(!attr||attrs.has(attr)&&(value===undefined||attrs.get(attr)===value)));},
      closest(selector){return this.matches(selector)?this:null;}};
    return node;
  });
  const root={html:'',addEventListener:(type,handler)=>{listeners[type]=handler;},removeEventListener:(type,handler)=>{if(listeners[type]===handler)delete listeners[type];},querySelector:selector=>nodes.find(node=>node.matches(selector))||null};
  Object.defineProperty(root,'innerHTML',{get:()=>root.html,set(html){root.html=html;nodes=parse(html);}});
  return {root,listeners,node:selector=>root.querySelector(selector),nodes:()=>nodes,click:async node=>{await listeners.click({target:node});await settle();}};
}
function fakeTimers(){
  let next=1;const pending=new Map();
  return {pending,setTimeout(fn,ms){const id=next++;pending.set(id,{fn,ms});return id;},clearTimeout(id){pending.delete(id);},
    polls:()=>[...pending.values()].filter(timer=>timer.ms===AGENT_HANDOFF.pollMs).length,
    async fire(ms=AGENT_HANDOFF.pollMs){for(const [id,timer] of [...pending])if(timer.ms===ms){pending.delete(id);timer.fn();}await settle();}};
}
const memory=(entries={})=>{const map=new Map(Object.entries(entries));return {map,getItem:key=>map.has(key)?map.get(key):null,setItem:(key,value)=>{map.set(key,String(value));},removeItem:key=>{map.delete(key);}};};
// The server side of the panel: codes are numbered, each handoff answers with its status.
function server(){
  const s={count:0,statuses:{},create:null,read:null,list:null,waiting:null};
  s.handler=(path,options={})=>{
    if(path==='/api/agent/handoffs'&&!options.method){if(s.list)return s.list();return {pending:null,waiting:s.waiting?handoff(s.waiting,'waiting',s.waitingUntil?{codeExpiresAt:s.waitingUntil}:{}):null};}
    if(path==='/api/agent/handoffs'&&options.method==='POST'){if(s.create)return s.create();s.count++;const id='h'+s.count;s.statuses[id]='waiting';return {handoff:handoff(id),code:codeOf(s.count)};}
    const match=/^\/api\/agent\/handoffs\/([\w-]+)$/.exec(path);
    if(match&&!options.method){if(s.read)return s.read(match[1]);return {handoff:handoff(match[1],s.statuses[match[1]]??'waiting')};}
    throw new Error('Unexpected request '+path);
  };
  return s;
}
async function setup({srv=server(),stored,visible=true,now=NOW}={}){
  const block=fakeRoot(),timers=fakeTimers(),listeners={},calls=[],uploaded=[],written=[];
  const ctx={...block,srv,timers,calls,uploaded,written,visible,now,board:{writeText:async value=>{written.push(value);}},
    session:memory(stored===undefined?{}:{[KEY]:typeof stored==='string'?stored:JSON.stringify(stored)}),events:{listeners,addEventListener:(type,handler)=>{listeners[type]=handler;},removeEventListener:(type,handler)=>{if(listeners[type]===handler)delete listeners[type];}}};
  ctx.api=async(path,options={})=>{calls.push([options.method||'GET',path,options.body]);return srv.handler(path,options);};
  // gets(): the questions about one handoff. lists(): the questions about what is waiting.
  ctx.gets=()=>calls.filter(call=>call[0]==='GET'&&call[1]!=='/api/agent/handoffs').map(call=>call[1]);
  ctx.lists=()=>calls.filter(call=>call[0]==='GET'&&call[1]==='/api/agent/handoffs').length;
  ctx.posts=()=>calls.filter(call=>call[0]==='POST').length;
  ctx.text=()=>[ctx.node('[data-agent-state]').textContent,ctx.node('[data-agent-left]').textContent];
  ctx.visibility=async()=>{await listeners.visibilitychange?.();await settle();};
  ctx.panel=mountAgentPanel(block.root,{api:ctx.api,owner:'user-1',origin:ORIGIN,session:ctx.session,clipboard:()=>ctx.board,timers,visible:()=>ctx.visible,events:ctx.events,now:()=>ctx.now,signinURL:()=>'/sign-in?redirect=publish',onUploaded:value=>{uploaded.push(value);ctx.atUpload=ctx.text();}});
  await settle();
  return ctx;
}

test('the creator\'s choice between 自己上传 and 交给 Agent is remembered',()=>{
  const store=memory();
  assert.equal(rememberedVia(store),'self');
  rememberVia('agent',store);assert.equal(store.getItem('tryme.publish.via'),'agent');assert.equal(rememberedVia(store),'agent');
  rememberVia('self',store);assert.equal(rememberedVia(store),'self');
  rememberVia('robot',store);assert.equal(store.getItem('tryme.publish.via'),'self');
  store.setItem('tryme.publish.via','robot');assert.equal(rememberedVia(store),'self');
  // Private browsing can refuse storage; the page still works.
  const refusing={getItem(){throw new Error('denied');},setItem(){throw new Error('denied');}};
  assert.equal(rememberedVia(refusing),'self');assert.doesNotThrow(()=>rememberVia('agent',refusing));
  assert.equal(rememberedVia(null),'self');
});

test('a fresh panel creates one code and shows the prompt with it',async()=>{
  const p=await setup();
  // It first asks whether a code is still waiting; none is, so it makes one.
  assert.deepEqual(p.calls,[['GET','/api/agent/handoffs',undefined],['POST','/api/agent/handoffs',{}]]);
  assert.match(codeOf(1),AGENT_CODE_PATTERN);
  assert.equal(p.node('[data-agent-prompt]').value,agentPublishPrompt({code:codeOf(1),origin:ORIGIN}));
  assert.equal(p.node('[data-agent-code]').hidden,false);assert.equal(p.node('[data-agent-intro]').hidden,false);
  assert.deepEqual(JSON.parse(p.session.getItem(KEY)),{id:'h1',code:codeOf(1),codeExpiresAt:iso(NOW+2*3600000)});
  // The copy is the design's, and the code only ever reaches the page as a value, never as markup.
  assert(p.root.html.includes('把下面这段话复制给你电脑上的 Agent（Claude Code、Cursor、Codex 等）。它会把作品打包成一个网页文件，传到这里等你确认。'));
  assert(p.root.html.includes('这段话里的码 2 小时内有效，只能用一次，只能把作品传到这里等你确认，不能直接发布。'));
  assert.match(p.root.html,/data-agent-copy-prompt[^>]*>复制提示词</);
  assert(!p.root.html.includes(codeOf(1)));
  assert.deepEqual(p.text(),['等 Agent 上传…','还剩 2 小时 0 分']);
  assert.equal(p.node('[data-agent-renew]').hidden,false);assert.equal(p.node('[data-agent-renew]').textContent,'换一个码');
  // The short paste belongs to a renewal only.
  assert.equal(p.node('[data-agent-renewal]').hidden,true);
  // The code was just made, so the first question waits one interval.
  assert.deepEqual(p.gets(),[]);assert.equal(p.timers.polls(),1);
});

test('the prompt on show follows the upload limit once the page has learned it',async()=>{
  const p=await setup();
  try{
    // The page asks what it may upload after the panel is up; until the answer the prompt states 16 MB.
    assert.match(p.node('[data-agent-prompt]').value,/不能超过 16 MB/);
    setUploadCapabilities({enabled:true,maxBytes:100000000});
    p.panel.refresh();
    assert.equal(p.node('[data-agent-prompt]').value,agentPublishPrompt({code:codeOf(1),origin:ORIGIN}));
    assert.match(p.node('[data-agent-prompt]').value,/不能超过 100 MB/);assert.doesNotMatch(p.node('[data-agent-prompt]').value,/16 MB/);
    // Refreshing asks the server nothing and makes no new code.
    assert.equal(p.posts(),1);assert.deepEqual(p.gets(),[]);
    // Copying always writes the prompt as it stands now.
    setUploadCapabilities(null);await p.click(p.node('[data-agent-copy-prompt]'));
    assert.match(p.written[0],/不能超过 16 MB/);assert.equal(p.node('[data-agent-prompt]').value,p.written[0]);
    // A panel that picked up a code from another page has no prompt to show, before or after.
    const srv=server();srv.waiting='h9';const other=await setup({srv});
    setUploadCapabilities({enabled:true,maxBytes:100000000});other.panel.refresh();
    assert.equal(other.node('[data-agent-prompt]').value,'');assert.equal(other.node('[data-agent-code]').hidden,true);
    // After the panel is gone a late answer changes nothing and does not throw.
    p.panel.dispose();p.node('[data-agent-prompt]').value='left as it was';p.panel.refresh();
    assert.equal(p.node('[data-agent-prompt]').value,'left as it was');
  }finally{setUploadCapabilities(null);}
});

test('a stored code that has not expired is reused',async()=>{
  const stored={id:'h7',code:codeOf(7),codeExpiresAt:iso(NOW+60*MINUTE)},p=await setup({stored});
  assert.equal(p.posts(),0);assert.equal(p.lists(),0);assert.deepEqual(p.gets(),['/api/agent/handoffs/h7']);
  assert.equal(p.node('[data-agent-prompt]').value,agentPublishPrompt({code:codeOf(7),origin:ORIGIN}));assert.equal(p.node('[data-agent-intro]').hidden,false);
  assert.equal(p.node('[data-agent-state]').textContent,'等 Agent 上传…');assert.equal(p.timers.polls(),1);
  // A hidden page waits until it is shown before it asks.
  const hidden=await setup({stored,visible:false});
  assert.deepEqual(hidden.gets(),[]);hidden.visible=true;await hidden.visibility();assert.deepEqual(hidden.gets(),['/api/agent/handoffs/h7']);
  // An expired, unreadable or malformed entry is ignored and a new code is made.
  for(const entry of [{...stored,codeExpiresAt:iso(NOW)},'{not json',{id:'h7',code:'tma_short',codeExpiresAt:iso(NOW+MINUTE)},{code:codeOf(7),codeExpiresAt:iso(NOW+MINUTE)},{id:'h7',code:codeOf(7)}]){
    const fresh=await setup({stored:entry});
    assert.equal(fresh.posts(),1,JSON.stringify(entry));assert.deepEqual(JSON.parse(fresh.session.getItem(KEY)).id,'h1');
  }
  // The entry belongs to one account.
  const other=memory({'tryme.agent.handoff:user-2':JSON.stringify(stored)}),block=fakeRoot(),calls=[];
  mountAgentPanel(block.root,{api:async(path,options={})=>{calls.push(options.method||'GET');return server().handler(path,options);},owner:'user-1',origin:ORIGIN,session:other,timers:fakeTimers(),visible:()=>true,events:{addEventListener(){},removeEventListener(){}},now:()=>NOW});
  await settle();assert.deepEqual(calls,['GET','POST']);
});

test('a new page picks up the code still waiting instead of making one',async()=>{
  const waitingServer=()=>{const srv=server();srv.waiting='h5';srv.waitingUntil=iso(NOW+30*MINUTE);return srv;};
  const p=await setup({srv:waitingServer()});
  // The Agent may hold that code, so no new one is made. Only the page that made it knew the code, so there is nothing to copy.
  assert.equal(p.posts(),0);assert.equal(p.lists(),1);
  assert.equal(p.node('[data-agent-code]').hidden,true);assert.equal(p.node('[data-agent-prompt]').value,'');
  assert.equal(p.node('[data-agent-intro]').hidden,true);
  const note=p.node('[data-agent-elsewhere]');assert.equal(note.hidden,false);
  assert.equal(note.textContent,'已经有一个码在等 Agent 上传，是在之前打开的页面里生成的。Agent 传上来后，这里会自动载入。想重新复制提示词，就点「换一个码」，旧码会作废。');
  assert.deepEqual(p.text(),['等 Agent 上传…','还剩 30 分']);assert.equal(p.node('[data-agent-renew]').hidden,false);
  assert.equal(p.session.getItem(KEY),null);
  // It is asked about like a code of the page's own, and its upload is handed over.
  assert.deepEqual(p.gets(),[]);assert.equal(p.timers.polls(),1);
  await p.timers.fire();assert.deepEqual(p.gets(),['/api/agent/handoffs/h5']);assert.equal(note.hidden,false);
  p.srv.statuses.h5='uploaded';await p.timers.fire();
  assert.equal(p.uploaded.length,1);assert.equal(p.uploaded[0].id,'h5');
  assert.equal(note.hidden,true);assert.deepEqual(p.text(),['正在载入 Agent 传来的作品…','']);
  // The copy buttons are hidden with the prompt; a click on them copies nothing.
  const c=await setup({srv:waitingServer()});await c.click(c.node('[data-agent-copy-prompt]'));await c.click(c.node('[data-agent-copy-renewal]'));
  assert.deepEqual(c.written,[]);assert.equal(c.node('[data-agent-copy-status]').textContent,'');
  // 换一个码 from it: a new code with its prompt, and the short paste for the Agent that holds the old one.
  const q=await setup({srv:waitingServer()});await q.click(q.node('[data-agent-renew]'));
  assert.equal(q.posts(),1);assert.equal(q.node('[data-agent-code]').hidden,false);
  assert.equal(q.node('[data-agent-intro]').hidden,false);assert.equal(q.node('[data-agent-elsewhere]').hidden,true);
  assert.equal(q.node('[data-agent-prompt]').value,agentPublishPrompt({code:codeOf(1),origin:ORIGIN}));
  assert.equal(q.node('[data-agent-renewal]').hidden,false);assert.equal(q.node('[data-agent-renewal-text]').value,'上传请改用这个新码：'+codeOf(1)+'（2 小时内有效）');
  assert.equal(JSON.parse(q.session.getItem(KEY)).id,'h1');
  await q.timers.fire();assert.equal(q.gets().at(-1),'/api/agent/handoffs/h1');
  // Replaced or expired meanwhile: the note goes, the state says so, and a new code is one click away.
  for(const [status,copy] of [['replaced','这个码已经换成新码了。'],['expired','这个码已经过期了。']]){
    const r=await setup({srv:waitingServer()});r.srv.statuses.h5=status;await r.timers.fire();
    assert.deepEqual(r.text(),[copy,''],status);assert.equal(r.node('[data-agent-elsewhere]').hidden,true,status);assert.equal(r.node('[data-agent-renew]').hidden,false,status);
  }
  // An answer that does not name a waiting code by its id means none: a new code is made.
  for(const waiting of [{id:7,status:'waiting'},{id:'h9',status:'expired'},{status:'waiting'}]){
    const srv=server();srv.list=()=>({pending:null,waiting});const o=await setup({srv});
    assert.equal(o.posts(),1,JSON.stringify(waiting));assert.equal(o.node('[data-agent-code]').hidden,false,JSON.stringify(waiting));
  }
  // While it asks, the panel does not yet say 「把下面这段话复制…」: there may be nothing to copy.
  const asking=server();asking.list=()=>new Promise(()=>{});const a=await setup({srv:asking});
  assert.equal(a.node('[data-agent-intro]').hidden,true);assert.equal(a.posts(),0);
  // A handoff the server no longer knows: its message, and the note goes too.
  const lost=await setup({srv:waitingServer()});lost.srv.read=()=>{throw apiError(404,'HANDOFF_NOT_FOUND','找不到这次交接，请用生成码的账号登录。');};await lost.timers.fire();
  assert.equal(lost.node('[data-agent-state]').textContent,'找不到这次交接，请用生成码的账号登录。');assert.equal(lost.node('[data-agent-elsewhere]').hidden,true);
});

test('when the question about a waiting code fails, no code is made behind the Agent\'s back',async()=>{
  // Signed out, switched off or refused: said once. A refusal is not the daily code limit.
  for(const [error,state,renew] of [[apiError(401,'AUTH_REQUIRED','请先登录。'),'登录已过期，',false],[apiError(503,'AGENT_PUBLISH_DISABLED','交给 Agent 暂未开放，请自己上传。'),'交给 Agent 暂未开放，请自己上传。',false],[apiError(429,'RATE_LIMITED','请求太频繁，请稍后再试。'),'请求太频繁，请稍后再试。',true]]){
    const srv=server();srv.list=()=>{throw error;};const f=await setup({srv});
    assert.equal(f.posts(),0,error.code);assert.equal(f.node('[data-agent-state]').textContent,state,error.code);
    assert.equal(f.node('[data-agent-renew]').hidden,!renew,error.code);assert.equal(f.timers.pending.size,0,error.code);
    assert.equal(f.node('[data-agent-code]').hidden,true,error.code);assert.equal(f.node('[data-agent-elsewhere]').hidden,true,error.code);
  }
  // Network or server trouble: it says so and asks again by itself. It offers no new code, which could void the Agent's.
  const srv=server();srv.list=()=>{throw apiError(0,'NETWORK','连接暂时中断，请重试。');};const f=await setup({srv});
  assert.equal(f.node('[data-agent-state]').textContent,'连接暂时中断，请重试。');assert.equal(f.node('[data-agent-renew]').hidden,true);
  assert.equal(f.lists(),1);await f.timers.fire();assert.equal(f.lists(),2);assert.equal(f.posts(),0);
  // Hidden, it waits to be shown before it asks again.
  f.visible=false;await f.timers.fire();assert.equal(f.lists(),2);f.visible=true;await f.timers.fire();assert.equal(f.lists(),3);
  // Once the server answers, a waiting code is picked up...
  srv.list=null;srv.waiting='h5';await f.timers.fire();
  assert.equal(f.lists(),4);assert.equal(f.posts(),0);assert.equal(f.node('[data-agent-elsewhere]').hidden,false);assert.equal(f.node('[data-agent-state]').textContent,'等 Agent 上传…');
  // ...or, with none waiting, a code is made.
  const none=server();none.list=()=>{throw apiError(500,'INTERNAL_ERROR','服务暂不可用，请保留内容后重试');};const g=await setup({srv:none});
  assert.equal(g.posts(),0);none.list=null;await g.timers.fire();assert.equal(g.posts(),1);assert.equal(g.node('[data-agent-code]').hidden,false);
  // dispose() ends the retries.
  const stop=server();stop.list=()=>{throw apiError(0,'NETWORK','连接暂时中断，请重试。');};const h=await setup({srv:stop});
  h.panel.dispose();assert.equal(h.timers.pending.size,0);
  // Disposed before the answer: nothing more happens.
  const slow=server();let release;slow.list=()=>new Promise(resolve=>{release=resolve;});
  const d=await setup({srv:slow});d.panel.dispose();release({pending:null,waiting:null});await settle();
  assert.equal(d.posts(),0);assert.equal(d.timers.polls(),0);
  const late=server();let answer;late.list=()=>new Promise(resolve=>{answer=resolve;});
  const e=await setup({srv:late});e.panel.dispose();answer({pending:null,waiting:handoff('h5')});await settle();
  assert.equal(e.node('[data-agent-elsewhere]').hidden,true);assert.equal(e.timers.polls(),0);
});

test('a code made while the panel was closing is kept for the next time it opens',async()=>{
  const srv=server();let finish;srv.create=()=>new Promise(resolve=>{finish=resolve;});
  const p=await setup({srv});p.panel.dispose();
  finish({handoff:handoff('h3'),code:codeOf(3)});await settle();
  // The closed panel stays as it was...
  assert.equal(p.node('[data-agent-code]').hidden,true);assert.equal(p.timers.polls(),0);
  // ...but the server voided the old code for this one, so it is kept: opening the panel again shows its prompt.
  assert.deepEqual(JSON.parse(p.session.getItem(KEY)),{id:'h3',code:codeOf(3),codeExpiresAt:iso(NOW+2*3600000)});
  const again=fakeRoot(),calls=[];
  mountAgentPanel(again.root,{api:async(path,options={})=>{calls.push((options.method||'GET')+' '+path);return server().handler(path,options);},owner:'user-1',origin:ORIGIN,session:p.session,timers:fakeTimers(),visible:()=>true,events:{addEventListener(){},removeEventListener(){}},now:()=>NOW});
  await settle();assert.deepEqual(calls,['GET /api/agent/handoffs/h3']);
  assert.equal(again.node('[data-agent-prompt]').value,agentPublishPrompt({code:codeOf(3),origin:ORIGIN}));
});

test('copy writes the prompt, and without a clipboard opens and selects it',async()=>{
  const p=await setup(),button=p.node('[data-agent-copy-prompt]');
  await p.click(button);
  assert.deepEqual(p.written,[agentPublishPrompt({code:codeOf(1),origin:ORIGIN})]);
  assert.equal(button.textContent,'已复制');assert.equal(button.disabled,false);assert.equal(p.node('details').open,false);
  await p.timers.fire(2500);assert.equal(button.textContent,'复制提示词');
  for(const clipboard of [undefined,{},{writeText:async()=>{throw new Error('denied');}}]){
    const manual=await setup();manual.board=clipboard;
    await manual.click(manual.node('[data-agent-copy-prompt]'));
    assert.equal(manual.node('details').open,true);
    const area=manual.node('[data-agent-prompt]');assert.equal(area.focused&&area.selected,true);
    assert.equal(manual.node('[data-agent-copy-status]').textContent,'没能自动复制。提示词已展开并选中，请手动复制。');
    assert.equal(manual.node('[data-agent-copy-prompt]').textContent,'复制提示词');assert.equal(manual.node('[data-agent-copy-prompt]').disabled,false);
    assert.equal(area.value,agentPublishPrompt({code:codeOf(1),origin:ORIGIN}));
  }
});

test('polling follows visibility, stops on upload and after dispose',async()=>{
  const p=await setup();
  // Every interval while the page is visible.
  await p.timers.fire();assert.deepEqual(p.gets(),['/api/agent/handoffs/h1']);assert.equal(p.timers.polls(),1);
  await p.timers.fire();assert.equal(p.gets().length,2);assert.equal(p.timers.polls(),1);
  // None while hidden; the next visibilitychange resumes at once.
  p.visible=false;await p.timers.fire();assert.equal(p.gets().length,2);assert.equal(p.timers.polls(),0);
  await p.visibility();assert.equal(p.gets().length,2);
  p.visible=true;await p.visibility();assert.equal(p.gets().length,3);assert.equal(p.timers.polls(),1);
  // A visibilitychange while a question is out does not ask twice.
  let answer;p.srv.read=()=>new Promise(resolve=>{answer=resolve;});
  await p.timers.fire();await p.visibility();assert.equal(p.gets().length,4);
  answer({handoff:handoff('h1')});await settle();assert.equal(p.timers.polls(),1);p.srv.read=null;
  // Network trouble is not a state: it asks again.
  p.srv.read=()=>{throw apiError(0,'NETWORK','连接暂时中断，请重试。');};
  await p.timers.fire();assert.equal(p.timers.polls(),1);assert.equal(p.node('[data-agent-state]').textContent,'等 Agent 上传…');p.srv.read=null;
  // An upload is handed over once, and the panel stops asking.
  p.srv.statuses.h1='uploaded';await p.timers.fire();
  assert.equal(p.uploaded.length,1);assert.equal(p.uploaded[0].id,'h1');assert.equal(p.uploaded[0].status,'uploaded');
  assert.equal(p.timers.polls(),0);const asked=p.gets().length;
  await p.visibility();await p.timers.fire();assert.equal(p.gets().length,asked);assert.equal(p.uploaded.length,1);
  assert.equal(p.session.getItem(KEY),null);
  // dispose() removes the timer and the listeners.
  const q=await setup();q.panel.dispose();
  assert.equal(q.timers.polls(),0);assert.equal(q.events.listeners.visibilitychange,undefined);assert.equal(q.listeners.click,undefined);
  await q.visibility();assert.deepEqual(q.gets(),[]);
  // An answer that arrives after dispose() is dropped.
  const late=await setup();let release;late.srv.read=()=>new Promise(resolve=>{release=resolve;});
  await late.timers.fire();late.panel.dispose();release({handoff:handoff('h1','uploaded')});await settle();
  assert.deepEqual(late.uploaded,[]);assert.equal(late.timers.polls(),0);
});

test('each code state shows its copy and stops polling',async()=>{
  for(const [status,copy,renew] of [['expired','这个码已经过期了。',true],['replaced','这个码已经换成新码了。',true],['locked','这个码失败次数太多，已经作废。',true],['claimed','Agent 传来的作品已经在另一个页面载入了。',false]]){
    const p=await setup();p.srv.statuses.h1=status;await p.timers.fire();
    assert.deepEqual(p.text(),[copy,''],status);assert.equal(p.node('[data-agent-renew]').hidden,!renew,status);
    assert.equal(p.timers.polls(),0,status);const asked=p.gets().length;await p.visibility();assert.equal(p.gets().length,asked,status);
    assert.equal(p.uploaded.length,0);assert.equal(p.session.getItem(KEY),null,status);
  }
  // Signed out while waiting: stop, offer sign-in, keep the code for later.
  const out=await setup();out.srv.read=()=>{throw apiError(401,'AUTH_REQUIRED','请先登录。');};await out.timers.fire();
  assert.equal(out.node('[data-agent-state]').textContent,'登录已过期，');
  const link=out.node('[data-agent-signin]');assert.equal(link.hidden,false);assert.equal(link.textContent,'重新登录');assert.equal(link.href,'/sign-in?redirect=publish');
  assert.equal(out.node('[data-agent-renew]').hidden,true);assert.equal(out.timers.polls(),0);
  assert.equal(JSON.parse(out.session.getItem(KEY)).id,'h1');
  // A handoff the server does not know: its message, a way to a new code, and the entry forgotten.
  const gone=await setup();gone.srv.read=()=>{throw apiError(404,'HANDOFF_NOT_FOUND','找不到这次交接，请用生成码的账号登录。');};await gone.timers.fire();
  assert.equal(gone.node('[data-agent-state]').textContent,'找不到这次交接，请用生成码的账号登录。');assert.equal(gone.node('[data-agent-renew]').hidden,false);
  assert.equal(gone.timers.polls(),0);assert.equal(gone.session.getItem(KEY),null);
  // Create refused: the daily limit, a sign-in, or the feature switched off. None of them retries by itself.
  const limitServer=server();limitServer.create=()=>{throw apiError(429,'AGENT_CODE_LIMIT','今天生成的码太多了，明天再试，或者自己上传。');};
  const limit=await setup({srv:limitServer});
  assert.deepEqual(limit.text(),['今天生成的码太多了，明天再试，或者自己上传。','']);assert.equal(limit.node('[data-agent-code]').hidden,true);
  assert.equal(limit.node('[data-agent-renew]').hidden,true);assert.equal(limit.timers.polls(),0);assert.equal(limit.session.getItem(KEY),null);
  const offServer=server();offServer.create=()=>{throw apiError(503,'AGENT_PUBLISH_DISABLED','交给 Agent 暂未开放，请自己上传。');};
  const off=await setup({srv:offServer});
  assert.equal(off.node('[data-agent-state]').textContent,'交给 Agent 暂未开放，请自己上传。');assert.equal(off.posts(),1);
  assert.equal(off.node('[data-agent-renew]').hidden,true);assert.equal(off.timers.polls(),0);assert.equal(off.timers.pending.size,0);
  const signedOutServer=server();signedOutServer.create=()=>{throw apiError(401,'AUTH_REQUIRED','请先登录。');};
  const signedOut=await setup({srv:signedOutServer});
  assert.equal(signedOut.node('[data-agent-state]').textContent,'登录已过期，');assert.equal(signedOut.node('[data-agent-signin]').hidden,false);
  // Any other failure to create shows the message and lets the creator try again.
  const brokenServer=server();brokenServer.create=()=>{throw apiError(0,'NETWORK','连接暂时中断，请重试。');};
  const broken=await setup({srv:brokenServer});
  assert.equal(broken.node('[data-agent-state]').textContent,'连接暂时中断，请重试。');assert.equal(broken.node('[data-agent-renew]').hidden,false);
  brokenServer.create=null;await broken.click(broken.node('[data-agent-renew]'));
  assert.equal(broken.node('[data-agent-code]').hidden,false);assert.equal(broken.node('[data-agent-state]').textContent,'等 Agent 上传…');
  // Nothing was shown before, so there is no new code to point to.
  assert.equal(broken.node('[data-agent-renewal]').hidden,true);
});

test('换一个码 makes a new code, a short paste for it, and polls the new handoff',async()=>{
  const p=await setup();p.srv.statuses.h1='expired';await p.timers.fire();
  await p.click(p.node('[data-agent-copy-prompt]'));assert.equal(p.node('[data-agent-copy-prompt]').textContent,'已复制');
  await p.click(p.node('[data-agent-renew]'));
  assert.equal(p.posts(),2);
  // What was copied was the old code, so the button no longer says it is copied.
  assert.equal(p.node('[data-agent-copy-prompt]').textContent,'复制提示词');
  const sentence='上传请改用这个新码：'+codeOf(2)+'（2 小时内有效）';
  assert.equal(p.node('[data-agent-renewal]').hidden,false);assert.equal(p.node('[data-agent-renewal-text]').value,sentence);
  assert.match(p.root.html,/data-agent-copy-renewal[^>]*>复制</);
  assert.equal(p.node('[data-agent-prompt]').value,agentPublishPrompt({code:codeOf(2),origin:ORIGIN}));
  assert.deepEqual(JSON.parse(p.session.getItem(KEY)),{id:'h2',code:codeOf(2),codeExpiresAt:iso(NOW+2*3600000)});
  assert.deepEqual(p.text(),['等 Agent 上传…','还剩 2 小时 0 分']);
  await p.timers.fire();assert.equal(p.gets().at(-1),'/api/agent/handoffs/h2');
  // The short paste has its own copy button and its own manual fallback.
  await p.click(p.node('[data-agent-copy-renewal]'));
  assert.deepEqual(p.written.slice(1),[sentence]);assert.equal(p.node('[data-agent-copy-renewal]').textContent,'已复制');assert.equal(p.node('[data-agent-copy-prompt]').textContent,'复制提示词');
  p.board=undefined;await p.click(p.node('[data-agent-copy-renewal]'));
  const area=p.node('[data-agent-renewal-text]');assert.equal(area.focused&&area.selected,true);assert.equal(p.node('details').open,false);
  assert.equal(p.node('[data-agent-copy-status]').textContent,'没能自动复制。这句话已选中，请手动复制。');assert.equal(p.node('[data-agent-copy-renewal]').textContent,'复制');
  // Renewing while waiting drops the answer still on its way for the old code.
  const w=await setup();let answer;w.srv.read=()=>new Promise(resolve=>{answer=resolve;});
  w.board=undefined;await w.click(w.node('[data-agent-copy-prompt]'));assert.notEqual(w.node('[data-agent-copy-status]').textContent,'');
  await w.timers.fire();w.srv.read=null;await w.click(w.node('[data-agent-renew]'));
  assert.equal(w.node('[data-agent-copy-status]').textContent,'');
  answer({handoff:handoff('h1','replaced')});await settle();
  assert.deepEqual(w.text(),['等 Agent 上传…','还剩 2 小时 0 分']);assert.equal(w.timers.polls(),1);
  await w.timers.fire();assert.equal(w.gets().at(-1),'/api/agent/handoffs/h2');
  // A renewal refused by the daily limit says so.
  const l=await setup();l.srv.create=()=>{throw apiError(429,'AGENT_CODE_LIMIT','今天生成的码太多了，明天再试，或者自己上传。');};
  await l.click(l.node('[data-agent-renew]'));
  assert.equal(l.node('[data-agent-state]').textContent,'今天生成的码太多了，明天再试，或者自己上传。');assert.equal(l.timers.polls(),0);
});

test('the countdown shows the time left on the code, never below zero',async()=>{
  const srv=server(),base=srv.handler;
  srv.handler=(path,options)=>{const result=base(path,options);if(result.handoff)result.handoff.codeExpiresAt=iso(NOW+119*MINUTE);return result;};
  const p=await setup({srv});
  assert.equal(p.node('[data-agent-left]').textContent,'还剩 1 小时 59 分');
  p.now=NOW+89*MINUTE;await p.timers.fire();assert.equal(p.node('[data-agent-left]').textContent,'还剩 30 分');
  p.now=NOW+88*MINUTE+1000;await p.timers.fire();assert.equal(p.node('[data-agent-left]').textContent,'还剩 30 分');
  p.now=NOW+60*MINUTE;await p.timers.fire();assert.equal(p.node('[data-agent-left]').textContent,'还剩 59 分');
  // Past the time the server still says waiting: the panel shows 0 and keeps asking; the server decides "expired".
  p.now=NOW+200*MINUTE;await p.timers.fire();assert.deepEqual(p.text(),['等 Agent 上传…','还剩 0 分']);assert.equal(p.timers.polls(),1);
});

test('receiveHandoff downloads the work and its cover, then claims it',async()=>{
  const uploaded=handoff('h1','uploaded',{name:'乱入 GATECRASH',desc:'雨夜古风庭院里的双人格斗游戏。',category:'game',filename:'gatecrash.html',hasCover:true,coverMime:'image/webp'});
  const run=async({record=uploaded,claim=()=>({handoff:{...record,status:'claimed'}}),download}={})=>{
    const calls=[];
    const api=async(path,options={})=>{calls.push([options.method||'GET',path]);return path.endsWith('/claim')?claim():{handoff:record};};
    const fetchBlob=download||(async path=>{calls.push(['DOWNLOAD',path]);return new Blob([path.endsWith('/file')?'<!doctype html><p>hi</p>':'RIFFWEBP']);});
    try{return {calls,result:await receiveHandoff({api,download:fetchBlob,id:'h1'})};}catch(error){return {calls,error};}
  };
  const {calls,result}=await run();
  assert.deepEqual(calls,[['GET','/api/agent/handoffs/h1'],['DOWNLOAD','/api/agent/handoffs/h1/file'],['DOWNLOAD','/api/agent/handoffs/h1/cover'],['POST','/api/agent/handoffs/h1/claim']]);
  assert(result.file instanceof File);assert.equal(result.file.name,'gatecrash.html');assert.equal(result.file.type,'text/html');assert.equal(await result.file.text(),'<!doctype html><p>hi</p>');
  assert(result.cover instanceof File);assert.equal(result.cover.type,'image/webp');assert.equal(await result.cover.text(),'RIFFWEBP');
  assert.deepEqual([result.handoff.name,result.handoff.desc,result.handoff.category],['乱入 GATECRASH','雨夜古风庭院里的双人格斗游戏。','game']);
  // No cover: only the file, and a default name when the Agent gave none.
  const bare=await run({record:{...uploaded,hasCover:false,coverMime:null,filename:null}});
  assert.deepEqual(bare.calls.map(call=>call[0]+' '+call[1]),['GET /api/agent/handoffs/h1','DOWNLOAD /api/agent/handoffs/h1/file','POST /api/agent/handoffs/h1/claim']);
  assert.equal(bare.result.cover,null);assert.equal(bare.result.file.name,'work.html');
  // Loaded in another tab between the download and the claim.
  const late=await run({claim:()=>{throw apiError(409,'HANDOFF_CLAIMED','已经在另一个页面载入了。');}});
  assert.equal(late.error.code,'HANDOFF_CLAIMED');
  // A download that fails is not claimed.
  const failed=await run({download:async()=>{throw apiError(410,'HANDOFF_EXPIRED','Agent 传来的作品已经过期了，请重新生成码。');}});
  assert.equal(failed.error.code,'HANDOFF_EXPIRED');assert.deepEqual(failed.calls,[['GET','/api/agent/handoffs/h1']]);
  // Anything but an upload is refused before a single download.
  for(const [status,code,message] of [['waiting','HANDOFF_EXPIRED','Agent 传来的作品已经过期了，请重新生成码。'],['expired','HANDOFF_EXPIRED','Agent 传来的作品已经过期了，请重新生成码。'],['replaced','HANDOFF_EXPIRED','Agent 传来的作品已经过期了，请重新生成码。'],['locked','HANDOFF_EXPIRED','Agent 传来的作品已经过期了，请重新生成码。'],['claimed','HANDOFF_CLAIMED','已经在另一个页面载入了。']]){
    const refused=await run({record:{...uploaded,status}});
    assert.equal(refused.error.code,code,status);assert.equal(refused.error.message,message,status);
    assert.deepEqual(refused.calls,[['GET','/api/agent/handoffs/h1']],status);
  }
});

test('receiveHandoff keeps the downloaded work when the claim gets no answer, and claims nothing for a page that has left',async()=>{
  const uploaded=handoff('h1','uploaded',{name:'弧线投篮',filename:'arc.html',hasCover:false});
  const run=async({claim=()=>({handoff:{...uploaded,status:'claimed'}}),still}={})=>{
    const calls=[];
    const api=async(path,options={})=>{calls.push(options.method||'GET');return path.endsWith('/claim')?claim():{handoff:uploaded};};
    const download=async()=>{calls.push('DOWNLOAD');return new Blob(['<!doctype html><p>arc</p>']);};
    const options=still?{still:()=>{calls.push('STILL');return still();}}:{};
    try{return {calls,result:await receiveHandoff({api,download,id:'h1',...options})};}catch(error){return {calls,error};}
  };
  // No answer to the claim: it may have gone through and the server deleted its copy, so the work in hand is used.
  for(const failure of [apiError(0,'NETWORK','连接暂时中断，请重试。'),apiError(500,'INTERNAL_ERROR','服务暂不可用，请保留内容后重试'),apiError(502,'BAD_RESPONSE','服务暂时不可用，请稍后重试。')]){
    const {result,error}=await run({claim:()=>{throw failure;}});
    assert.equal(error,undefined,failure.code);
    assert.equal(await result.file.text(),'<!doctype html><p>arc</p>',failure.code);assert.equal(result.file.name,'arc.html',failure.code);assert.equal(result.handoff.name,'弧线投篮',failure.code);
  }
  // A refusal stands: loaded in another page, signed out, expired.
  for(const failure of [apiError(409,'HANDOFF_CLAIMED','已经在另一个页面载入了。'),apiError(401,'AUTH_REQUIRED','请先登录。'),apiError(410,'HANDOFF_EXPIRED','Agent 传来的作品已经过期了，请重新生成码。')]){
    const {error}=await run({claim:()=>{throw failure;}});assert.equal(error?.code,failure.code);
  }
  // The page is asked right before the claim, after the downloads. One that has left claims nothing, so the upload stays for 去确认.
  const gone=await run({still:()=>false});
  assert.equal(gone.result,null);assert.deepEqual(gone.calls,['GET','DOWNLOAD','STILL']);
  const here=await run({still:()=>true});
  assert.deepEqual(here.calls,['GET','DOWNLOAD','STILL','POST']);assert.equal(here.result.handoff.status,'claimed');
});

test('forgetHandoff drops the code of a loaded upload, and only that one',async()=>{
  const entry=id=>JSON.stringify({id,code:codeOf(1),codeExpiresAt:iso(NOW+2*3600000)});
  // The loaded upload's code goes; another account's entry and the remembered choice stay.
  const store=memory({[KEY]:entry('h1'),'tryme.agent.handoff:user-2':entry('h1'),'tryme.publish.via':'agent'});
  forgetHandoff('user-1','h1',store);
  assert.equal(store.getItem(KEY),null);
  assert.equal(store.getItem('tryme.agent.handoff:user-2'),entry('h1'));assert.equal(store.getItem('tryme.publish.via'),'agent');
  // A code for a different handoff, still waiting, is left alone.
  const waiting=memory({[KEY]:entry('h2')});forgetHandoff('user-1','h1',waiting);assert.equal(waiting.getItem(KEY),entry('h2'));
  // Nothing stored, an unreadable entry, refused or missing storage: nothing changes and nothing throws.
  const empty=memory();forgetHandoff('user-1','h1',empty);assert.equal(empty.map.size,0);
  const broken=memory({[KEY]:'{not json'});forgetHandoff('user-1','h1',broken);assert.equal(broken.getItem(KEY),'{not json');
  assert.doesNotThrow(()=>forgetHandoff('user-1','h1',{getItem(){throw new Error('denied');},removeItem(){throw new Error('denied');}}));
  assert.doesNotThrow(()=>forgetHandoff('user-1','h1',null));
  // The next 交给 Agent in that tab makes a new code instead of asking about the used one.
  const used=memory({[KEY]:entry('h1')}),calls=[];forgetHandoff('user-1','h1',used);
  mountAgentPanel(fakeRoot().root,{api:async(path,options={})=>{calls.push(options.method||'GET');return server().handler(path,options);},owner:'user-1',origin:ORIGIN,session:used,timers:fakeTimers(),visible:()=>true,events:{addEventListener(){},removeEventListener(){}},now:()=>NOW});
  await settle();assert.deepEqual(calls,['GET','POST']);
});

test('agentLoadingMarkup says the work is loading, as a status',()=>{
  assert.match(agentLoadingMarkup(),/<p [^>]*role="status"[^>]*>正在载入 Agent 传来的作品…<\/p>/);
});

test('agentNotices: what the page says about Agent uploads outside the panel',()=>{
  const up=handoff('h2','uploaded',{name:'Arc'}),base={loading:false,notice:false,enabled:true,pending:null,loadedId:undefined,filled:false};
  const say=extra=>agentNotices({...base,...extra},esc);
  assert.deepEqual(say({}),{step0:'',ready:null});
  // A waiting upload is offered on step 0...
  assert.deepEqual(say({pending:up}),{step0:agentPendingMarkup(up,esc),ready:null});
  // ...unless it is the one already in the form, 交给 Agent is off or not known yet, or a load is running.
  for(const extra of [{loadedId:'h2'},{enabled:false},{loading:true},{loading:true,notice:false}])assert.equal(say({pending:up,...extra}).step0,'',JSON.stringify(extra));
  // A load the page started (the confirm link, 去确认) is said on both steps, over everything else,
  // even before the page knows 交给 Agent is on.
  for(const extra of [{},{enabled:false},{pending:up},{filled:true},{loadedId:'h2',filled:true}])assert.deepEqual(say({loading:true,notice:true,...extra}),{step0:agentLoadingMarkup(),ready:'loading'},JSON.stringify(extra));
  // A load the waiting panel started: the panel says it, the page adds nothing.
  assert.deepEqual(say({loading:true,notice:false}),{step0:'',ready:null});
  // The Agent's work in the form: the details step says so.
  assert.deepEqual(say({filled:true}),{step0:'',ready:'filled'});
  assert.deepEqual(say({loading:true,notice:false,filled:true}),{step0:'',ready:'filled'});
});

test('agentPendingMarkup shows the Agent\'s name as text',()=>{
  const html=agentPendingMarkup(handoff('h1','uploaded',{name:'<img src=x onerror=alert(1)>'}),esc);
  assert(!html.includes('<img'));
  assert(html.includes('Agent 传来的《&lt;img src=x onerror=alert(1)&gt;》等你确认'));
  assert.match(html,/<button type="button"[^>]*data-agent-confirm[^>]*>去确认<\/button>/);
  // A name that looks like a placeholder stays literal.
  assert(agentPendingMarkup(handoff('h1','uploaded',{name:'{name}'}),esc).includes('《{name}》'));
});

test('the panel says the work is loading from the moment the upload is handed over',async()=>{
  const p=await setup();
  p.srv.statuses.h1='uploaded';await p.timers.fire();
  assert.equal(p.uploaded.length,1);
  assert.deepEqual(p.atUpload,['正在载入 Agent 传来的作品…','']);
  assert.deepEqual(p.text(),['正在载入 Agent 传来的作品…','']);
  assert.equal(p.node('[data-agent-renew]').hidden,true);assert.equal(p.timers.polls(),0);
});

test('English: no Chinese is shown anywhere in the panel',async()=>{
  setLocale('en');
  try{
    const seen=[];
    const look=p=>{seen.push(p.root.html);for(const node of p.nodes())seen.push(node.textContent,node.value);};
    const p=await setup();look(p);
    assert.deepEqual(p.text(),['Waiting for the Agent to upload…','2 h 0 min left']);
    assert.equal(p.node('[data-agent-prompt]').value,agentPublishPrompt({code:codeOf(1),origin:ORIGIN},'en'));
    await p.click(p.node('[data-agent-copy-prompt]'));look(p);
    p.board=undefined;await p.click(p.node('[data-agent-copy-prompt]'));look(p);
    p.srv.statuses.h1='expired';await p.timers.fire();look(p);
    await p.click(p.node('[data-agent-renew]'));look(p);
    await p.click(p.node('[data-agent-copy-renewal]'));look(p);
    p.now=NOW+90*MINUTE;await p.timers.fire();look(p);
    const resumed=server();resumed.waiting='h5';look(await setup({srv:resumed}));
    const arrived=await setup();arrived.srv.statuses.h1='uploaded';await arrived.timers.fire();look(arrived);
    assert.deepEqual(arrived.atUpload,['Loading the work your Agent sent…','']);
    for(const status of ['replaced','locked','claimed']){const s=await setup();s.srv.statuses.h1=status;await s.timers.fire();look(s);}
    const out=await setup();out.srv.read=()=>{throw apiError(401,'AUTH_REQUIRED','请先登录。');};await out.timers.fire();look(out);
    const gone=await setup();gone.srv.read=()=>{throw apiError(404,'HANDOFF_NOT_FOUND','找不到这次交接，请用生成码的账号登录。');};await gone.timers.fire();look(gone);
    for(const [status,code,message] of [[429,'AGENT_CODE_LIMIT','今天生成的码太多了，明天再试，或者自己上传。'],[503,'AGENT_PUBLISH_DISABLED','交给 Agent 暂未开放，请自己上传。']]){
      const srv=server();srv.create=()=>{throw apiError(status,code,message);};look(await setup({srv}));
    }
    const leaked=seen.filter(text=>chinese.test(text));
    assert.deepEqual(leaked,[]);
    assert(!chinese.test(agentPendingMarkup(handoff('h1','uploaded',{name:'Gatecrash'}),esc)));
    assert(!chinese.test(agentLoadingMarkup()));
    for(const message of ['已经在另一个页面载入了。','Agent 传来的作品已经过期了，请重新生成码。','找不到这次交接，请用生成码的账号登录。'])assert(!chinese.test(t(message)),message);
  }finally{setLocale('zh-CN');}
});

test('the publish page loads the Agent\'s work as the creator\'s own, and offers 先玩一下 on the details step',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const start=site.indexOf('const loadAgentWork=async(id,{panel=false}={})=>{');assert(start>0,'loadAgentWork lives in renderPublish');
  const load=site.slice(start,site.indexOf('\n  };\n',start));
  // Downloaded and claimed before the draft changes; then the paths a chosen file and an uploaded cover take.
  assert.match(load,/await receiveHandoff\(\{api,download:agentDownload,id,still:here\}\);[\s\S]*await selectGameFile\(file\);/);
  // Once claimed, the code is used: the panel must not bring it back, whichever way the load started.
  assert.match(load,/const received=await receiveHandoff\(\{api,download:agentDownload,id,still:here\}\);\s*if\(!received\)return;\s*const \{handoff,file\}=received;\s*forgetHandoff\(owner,id\);/);
  // Only this page and account: a page the creator left claims nothing (receiveHandoff asks `still`) and never writes
  // the shared draft, before or after any await, nor shows its error on the page the creator is on now.
  assert.match(load,/const here=\(\)=>\$\('#publish-form'\)===form&&owner===draftOwner;/);
  assert.match(load,/forgetHandoff\(owner,id\);\s*if\(!here\(\)\)return;/);
  assert.match(load,/await selectGameFile\(file\);if\(!here\(\)\)return;/);
  assert.match(load,/await Promise\.all\([\s\S]*?'phone-cover',phoneFile\)\]\);\s*if\(!here\(\)\)return;/);
  assert.match(load,/\}catch\(error\)\{\s*if\(!here\(\)\)return;/);
  assert.doesNotMatch(load,/if\(owner!==draftOwner\)return;/);
  // The Agent's words are the creator's: set as values, with no suggestion left to replace them and none asked for.
  assert.match(load,/input\.value=value\|\|'';/);
  assert.match(load,/delete publishDraft\.autoName;delete publishDraft\.autoDesc;/);
  assert.doesNotMatch(load,/suggestName|suggestDesc/);
  assert.match(load,/forgetHandoff\(owner,id\);[\s\S]*form\.autosaver\.beginHandoff\(\);[\s\S]*await selectGameFile\(file\)/);
  assert.match(load,/deviceField\.update\(images\.devices\)[\s\S]*coverFile=images\.desktop;phoneFile=images\.mobile;/);
  assert.match(load,/publishDraft\.via='self';publishDraft\.fromAgent=\{id\};savePublish\(\);refreshPublishState\(\);wizard\.goTo\(1\);/);
  // A second try in the page that already loaded it is not an error.
  assert.match(load,/if\(error\.code==='HANDOFF_CLAIMED'&&publishDraft\.fromAgent\?\.id===id\)return;/);
  // A work above 16 MiB needs the page to know it may upload that much. The page asks again before it downloads
  // and claims: once claimed, the server's copy is gone and nothing may come between the claim and the file being kept.
  assert.match(load,/await api\('\/api\/uploads\/capabilities'\)\.then\(\(\{uploads\}\)=>setUploadCapabilities\(uploads\),\(\)=>\{\}\);\s*if\(!here\(\)\)return;\s*(?:\/\/[^\n]*\n\s*)*const received=await receiveHandoff\(/);
  assert.doesNotMatch(load,/forgetHandoff\(owner,id\);[\s\S]*\/api\/uploads\/capabilities[\s\S]*selectGameFile/,'Nothing is asked between the claim and the file being kept');
  // The page learns what it may upload after the panel is mounted: the prompt on show is then brought up to date.
  assert.match(site,/api\('\/api\/uploads\/capabilities'\)\.then\(\(\{uploads\}\)=>\{setUploadCapabilities\(uploads\);agentPanel\?\.refresh\(\);/);
  // A work too large to run in the page's own frame (above 16 MiB, as for a file the creator chose) has no 先玩一下.
  assert.match(site,/play\.hidden=notices\.ready==='loading'\|\|publishFile\?\.size>HTML_MAX_BYTES;/);
  // 先玩一下 opens the cover slot's capture window over the Agent's file, under its own title.
  assert.match(site,/\$\('#agent-ready',form\)\.addEventListener\('click',[^\n]*openCapture\(\{mode:'frame',file:publishFile,title:'先玩一下'\}\)/);
  assert.match(site,/openCaptureWindow\(\{mode,file,link,title,server:/);
  // Off, or not answered yet: the page is the form it always was.
  assert.match(site,/via:agentEnabled\?publishDraft\.via:'self'/);
  // The confirm link from the Agent opens this page with the handoff, which is loaded and then dropped from the address.
  assert.match(site,/else if\(r\.path==='\/publish'\)renderPublish\(number,r\);/);
  assert.match(site,/history\.replaceState\(null,'','#\/publish'\)/);
});

test('the waiting panel is not mounted while an Agent upload is loading',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  // Mounting makes a code; during the jump to step 1 that code would be thrown away.
  assert.match(site,/if\(agent&&!agentPanel&&!agentLoading\)agentPanel=mountAgentPanel\(/);
  // A failed load ends the guard, and the page refreshes once so the panel can mount if the creator is still in agent mode.
  assert.match(site,/\}finally\{agentLoading=false;agentNotice=false;refreshPublishState\(\);\}/);
  // The id is handled on the same turn, before the capabilities answer can arrive.
  const start=site.indexOf('const loadAgentWork=async(id,{panel=false}={})=>{');
  assert.match(site.slice(start,start+200),/if\(agentLoading\|\|publishPending\)return;\s*const owner=draftOwner;agentLoading=true;/);
});

test('the page says the work is loading when the confirm link or 去确认 starts it',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const start=site.indexOf('const loadAgentWork=async(id,{panel=false}={})=>{');assert(start>0);
  const load=site.slice(start,site.indexOf('\n  };\n',start));
  // From the first moment, before any download, unless the panel that handed it over already says so.
  assert.match(load,/agentLoading=true;agentNotice=!panel;refreshPublishState\(\);[\s\S]*await receiveHandoff/);
  assert.match(site,/onUploaded:handoff=>void loadAgentWork\(handoff\.id,\{panel:true\}\)/);
  assert.match(site,/void loadAgentWork\(agentPending\.id\)/);assert.match(site,/void loadAgentWork\(agentId\)/);
  // What shows where is agentNotices' decision (tested above), fed with the page's own state.
  assert.match(site,/agentNotices\(\{loading:agentLoading,notice:agentNotice,enabled:agentEnabled,pending:agentPending,loadedId:publishDraft\.fromAgent\?\.id,filled:Boolean\(publishDraft\.fromAgent&&publishFile\)\},esc\)/);
  assert.match(site,/markup=notices\.step0;/);
  assert.match(site,/ready\.hidden=!notices\.ready;/);
  assert.match(site,/\$\('p',ready\)\.textContent=t\(notices\.ready==='loading'\?'正在载入 Agent 传来的作品…':'Agent 已经填好了，检查一下，没问题就点确认并发布。'\)/);
  // No 先玩一下 while it loads, nor for a work too large for the page's own frame.
  assert.match(site,/play\.hidden=notices\.ready==='loading'\|\|publishFile\?\.size>HTML_MAX_BYTES;/);
  // Screen readers hear the step-1 box change too.
  assert.match(site,/<div id="agent-ready" class="publish-agent-ready" hidden><p role="status">/);
});

test('the agent panel can take focus from the wizard',async()=>{
  const {readFileSync}=await import('node:fs');
  assert.match(readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),/<section id="agent-panel" tabindex="-1" hidden><\/section>/);
});

test('a restored draft past step 0 with no via of its own is a self upload',async()=>{
  const {readFileSync}=await import('node:fs');
  const remembers=memory({'tryme.publish.via':'agent'});
  // A draft saved before 交给 Agent existed has no via. Past step 0 the panel is hidden, so it must not take the remembered choice.
  assert.equal(draftVia({step:1},remembers),'self');
  assert.equal(draftVia({step:2,name:'x'},remembers),'self');
  // A fresh form, or one still on step 0, follows the remembered choice; a choice the draft made is kept.
  assert.equal(draftVia({step:0},remembers),'agent');assert.equal(draftVia({},remembers),'agent');
  assert.equal(draftVia({step:1,via:'agent'},remembers),'agent');assert.equal(draftVia({step:0,via:'self'},remembers),'self');
  assert.equal(draftVia({step:1,via:'robot'},remembers),'self');assert.equal(draftVia({step:0,via:'robot'},memory()),'self');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/publishDraft\.via=draftVia\(publishDraft\);/);assert.doesNotMatch(site,/publishDraft\.via=rememberedVia\(\)/);
});

test('receive both images before claiming, with a retry for an interrupted phone download',async()=>{
  const item=handoff('dual','uploaded',{category:'game',devices:'both',hasCover:true,coverMime:'image/png',hasPortrait:true,portraitMime:'image/jpeg'});
  let claims=0,failPortrait=true;
  const api=async path=>{
    if(path.endsWith('/claim'))claims++;
    return {handoff:item};
  };
  const download=async path=>{
    if(failPortrait&&path.endsWith('/portrait'))throw Error('interrupted');
    return new Blob([path.split('/').at(-1)]);
  };
  const get=()=>receiveHandoff({api,download,id:item.id});
  await assert.rejects(get(),/interrupted/);
  assert.equal(claims,0);
  failPortrait=false;
  const images=handoffImages(await get());
  assert.equal(claims,1);
  assert.equal(images.devices,'both');
  assert.deepEqual([await images.desktop.text(),images.desktop.type],['cover','image/png']);
  assert.deepEqual([await images.mobile.text(),images.mobile.type],['portrait','image/jpeg']);
  item.alreadyPublished=true;
  await assert.rejects(get(),{code:'HANDOFF_PUBLISHED'});
  assert.equal(claims,1);
});

test('legacy and single-device uploads only fill their own cover slot',()=>{
  const setup=(devices,cover,portrait,category='game')=>handoffImages({handoff:{category,devices},cover,portrait});
  assert.deepEqual(setup(undefined,'wide',null),{devices:'desktop',desktop:'wide',mobile:null});
  assert.deepEqual(setup('mobile',null,'tall'),{devices:'mobile',desktop:null,mobile:'tall'});
  assert.deepEqual(setup('mobile','single',null),{devices:'mobile',desktop:null,mobile:'single'});
  assert.deepEqual(setup('both','wide',null),{devices:'both',desktop:'wide',mobile:null});
  assert.deepEqual(setup(undefined,'wide',null,'website'),{devices:undefined,desktop:'wide',mobile:null});
});
