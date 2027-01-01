import test from 'node:test';
import assert from 'node:assert/strict';
import {publishStepIssue,normalizePublishDraft,PUBLISH_SOURCES,mountPublishWizard} from '../public/publish-wizard.js';
import * as wizard from '../public/publish-wizard.js';
import {t,setLocale} from '../public/i18n.js';
// The page registers these while loading; one of the messages below lives there.
import '../public/site.messages.js';
const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
test('source step cannot pass until an upload, a packed folder, a completed build or a website address is present',()=>{
 assert.deepEqual([...PUBLISH_SOURCES],['html','folder','github','url','runtime']);
 assert.equal(publishStepIssue(0,{source:'html'}).field,'game-file');
 assert.equal(publishStepIssue(0,{source:'html',file:{name:'game.html'}}),null);
 assert.equal(publishStepIssue(0,{source:'folder'}).field,'folder-input');
 assert.equal(publishStepIssue(0,{source:'folder',file:{name:'site.html'}}),null);
 assert.equal(publishStepIssue(0,{source:'github',ready:false}).field,'github-url');
 assert.equal(publishStepIssue(0,{source:'github',ready:true}),null);
 // A file on its own never satisfies a GitHub import that has not finished.
 assert.equal(publishStepIssue(0,{source:'github',ready:false,file:{name:'game.html'}}).field,'github-url');
 // A link needs a complete address; a repository page belongs to the GitHub import.
 for(const url of [undefined,'','example.com','javascript:alert(1)','https://github.com/owner/repo'])assert.equal(publishStepIssue(0,{source:'url',url}).field,'publish-url');
 assert.equal(publishStepIssue(0,{source:'url',url:'https://bingosun.vercel.app/'}),null);
 // A file left over from another tab does not stand in for the address.
 assert.equal(publishStepIssue(0,{source:'url',url:'',file:{name:'game.html'}}).field,'publish-url');
 for(const source of [undefined,'','zip'])assert.equal(publishStepIssue(0,{source}).field,'game-file');
 setLocale('en');
 try{for(const state of [{source:'html'},{source:'folder'},{source:'github'},{source:'url'},{source:'url',url:'https://github.com/owner/repo'}])assert.doesNotMatch(t(publishStepIssue(0,state).message),chinese);}
 finally{setLocale('zh-CN');}
});
test('details step requires a meaningful title, introduction and category before cover selection',()=>{
 const good={name:'作品',desc:'介绍',category:'game',devices:'desktop'};assert.equal(publishStepIssue(1,good),null);
 for(const [key,field] of [['name','publish-name'],['desc','publish-desc'],['category','publish-category']])assert.equal(publishStepIssue(1,{...good,[key]:' '}).field,field);
});
test('a stored draft keeps its link; only a source this page does not know is reset',()=>{
 const link={name:'我的网站',desc:'一句介绍',category:'website',source:'url',url:'https://my-site.vercel.app/',key:'request-key',step:2,media:{key:'url:https://my-site.vercel.app/',id:'draft-id',coverChoice:'candidate'},githubURL:''};
 const before=structuredClone(link),draft=normalizePublishDraft(link);
 assert.deepEqual(link,before,'the stored object is not edited in place');
 assert.deepEqual(draft,{...link,category:'game',confirmGame:true,devices:'desktop'});
 // Every source the form offers passes through with its own fields.
 for(const source of PUBLISH_SOURCES){
  const current={name:'x',source,url:'https://old.example/',step:1,media:{key:'html:abc'},folderPack:{name:'site.html'}};
  assert.deepEqual(normalizePublishDraft(current),{...current,category:'game',devices:'desktop'});
 }
 // An unknown source becomes a file upload from the first step; media prepared for it is not reused.
 assert.deepEqual(normalizePublishDraft({name:'x',source:'zip',url:'https://old.example/',step:1,media:{key:'zip:1'}}),{category:'game',devices:'desktop',name:'x',source:'html',url:'https://old.example/',step:0});
 assert.deepEqual(normalizePublishDraft(undefined),{category:'game',devices:'desktop',source:'html',step:0});
 assert.equal(publishStepIssue(0,{...draft,file:null}),null);
 // The notice written for the short time the link source was withdrawn is gone with it.
 assert.equal('retiredSourceNote' in wizard,false);
});
test('the details step holds the cover slot, not the old existing-cover button or status box',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../public/publish-wizard.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/data-existing-cover|publish-background-status/);
 assert.match(source,/<section class="publish-cover-slot" data-cover-slot>/);
 for(const text of ['封面已选好。','先填写介绍，随后选择封面。','选择已有封面'])assert.doesNotMatch(source,new RegExp(text));
 setLocale('en');
 try{for(const text of ['封面','选择游戏','填写介绍','预览结果'])assert.doesNotMatch(t(text),chinese);}
 finally{setLocale('zh-CN');}
});
test('publishing has three steps and the details step is the last form step',()=>{
 assert.equal(wizard.PUBLISH_LAST_FORM_STEP,1);
 const bar=wizard.publishProgress(1);
 assert.deepEqual([...bar.matchAll(/<span>([^<]+)<\/span>/g)].map(m=>m[1]),['选择游戏','填写介绍','预览结果']);
 assert.doesNotMatch(bar,/选择封面/);
 assert.match(bar,/class="current" aria-current="step"><b>2<\/b><span>填写介绍/);
 // The published page marks the first two done and the result current.
 assert.equal((wizard.publishProgress(2).match(/class="complete"/g)||[]).length,2);
});
test('the wizard brings a draft saved on the retired cover step back to the details step',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../public/publish-wizard.js',import.meta.url),'utf8');
 assert.match(source,/let step=Math\.max\(0,Math\.min\(last,Number\(initialStep\)\|\|0\)\)/);
 assert.match(source,/Array\.from\(\{length:last\+1\}/);
 // Upload status and the cover helper move into the details step, which shows the publish button.
 assert.match(source,/move\(1,\[form\.querySelector\('#publish-upload-status'\)\]\)/);
 assert.match(source,/next\.hidden=step===last;submit\.hidden=step!==last;/);
 assert.doesNotMatch(source,/move\(2,/);
});

// A small stand-in for the DOM: enough for the wizard to build its steps, move the form's blocks into them and switch between them.
class FakeNode{
 constructor(tag,attrs={}){this.tagName=tag.toUpperCase();this.attrs={...attrs};this.children=[];this.parentNode=null;this.hidden='hidden' in attrs;this.textContent='';this.dataset={};this.classList={add:name=>{this.className=[this.className,name].filter(Boolean).join(' ');}};}
 get id(){return this.attrs.id||'';}
 get className(){return this.attrs.class||'';}set className(value){this.attrs.class=value;}
 setAttribute(name,value){this.attrs[name]=String(value);}
 matches(selector){
  if(selector.startsWith('#'))return this.id===selector.slice(1);
  if(selector.startsWith('.'))return this.className.split(' ').includes(selector.slice(1));
  const attr=/^\[([\w-]+)="([^"]*)"\]$/.exec(selector);if(attr)return this.attrs[attr[1]]===attr[2];
  return this.tagName===selector.toUpperCase();
 }
 querySelector(selector){for(const child of this.children){if(child.matches(selector))return child;const found=child.querySelector(selector);if(found)return found;}return null;}
 closest(selector){let node=this;while(node&&!node.matches(selector))node=node.parentNode;return node;}
 detach(){if(this.parentNode)this.parentNode.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null;}
 insert(at,nodes){nodes.forEach(node=>node.detach());const index=typeof at==='function'?at():at;nodes.forEach((node,i)=>{node.parentNode=this;this.children.splice(index+i,0,node);});}
 append(...nodes){this.insert(()=>this.children.length,nodes);}
 prepend(...nodes){this.insert(0,nodes);}
 before(...nodes){const parent=this.parentNode;parent.insert(()=>parent.children.indexOf(this),nodes);}
 after(...nodes){const parent=this.parentNode;parent.insert(()=>parent.children.indexOf(this)+1,nodes);}
 set innerHTML(html){this.children.slice().forEach(node=>node.detach());this.append(...fakeParse(html));}
 insertAdjacentHTML(position,html){this.append(...fakeParse(html));}
 addEventListener(){}removeEventListener(){}animate(){}focus(){}scrollIntoView(){}
}
function fakeParse(html){
 const root=new FakeNode('root'),stack=[root];
 for(const [,close,tag,attrs,text] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)){
  if(text!==undefined){stack.at(-1).textContent+=text;continue;}
  if(close){stack.pop();continue;}
  const node=new FakeNode(tag,Object.fromEntries([...attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([,name,value])=>[name,value??''])));
  stack.at(-1).append(node);if(!/^(input|img|br)$/i.test(tag))stack.push(node);
 }
 return root.children.slice();
}
function mountedWizard(state,initialStep=0){
 const saved={document:globalThis.document,matchMedia:globalThis.matchMedia};
 globalThis.document={createElement:tag=>new FakeNode(tag)};globalThis.matchMedia=()=>({matches:true});
 const [form]=fakeParse('<form><div id="agent-pending" hidden></div><fieldset id="publish-via" hidden></fieldset><section id="agent-panel" hidden></section><fieldset class="field source-picker"></fieldset><div class="field"><input id="game-file"></div><div class="field"><input id="publish-name"></div><div class="field"><textarea id="publish-desc"></textarea></div><div class="field"><select id="publish-category"></select></div><div id="agent-ready" hidden></div><section id="publish-upload-status"></section><div class="form-footer"><button type="submit">发布作品</button><a>保存草稿并返回</a></div></form>');
 const steps=[],wizard=mountPublishWizard(form,{initialStep,getState:()=>state,onStep:step=>steps.push(step),onError(){}});
 const [first,second]=form.querySelector('.publish-stage').children,next=form.querySelector('.form-footer').children.find(node=>node.textContent==='下一步');
 return {form,wizard,steps,first,second,next,restore(){wizard.dispose();Object.assign(globalThis,saved);}};
}
test('交给 Agent holds the first step until the Agent\'s work arrives',()=>{
 for(const source of ['html','folder','github','url'])assert.equal(publishStepIssue(0,{via:'agent',source,file:{},ready:true,url:'https://my-site.vercel.app/'}).field,'agent-panel',source);
 assert.deepEqual(publishStepIssue(0,{via:'agent'}),{field:'agent-panel',message:'等 Agent 传上来，或者改成自己上传。'});
 assert.equal(publishStepIssue(0,{via:'self',source:'html',file:{}}),null);
 // The details step does not depend on how the work arrived.
 assert.equal(publishStepIssue(1,{via:'agent',name:'作品',desc:'介绍',category:'game',devices:'desktop'}),null);
 setLocale('en');
 try{assert.doesNotMatch(t(publishStepIssue(0,{via:'agent'}).message),chinese);}
 finally{setLocale('zh-CN');}
});
test('the Agent\'s blocks lead the first step, and its note leads the details step',()=>{
 const w=mountedWizard({source:'html',file:null,via:'self'});
 try{
  const order=w.first.children.map(node=>node.id||node.className);
  assert.deepEqual(order.slice(0,5),['publish-step-intro','agent-pending','publish-via','agent-panel','field source-picker']);
  assert.deepEqual(w.second.children.map(node=>node.id||node.className).slice(0,2),['publish-step-intro','agent-ready']);
 }finally{w.restore();}
});
test('goTo lands on a later step only when every earlier step is done, as a normal step does',()=>{
 const state={source:'html',file:null,via:'self',name:'',desc:'',category:''},w=mountedWizard(state);
 try{
  assert.deepEqual([w.first.hidden,w.second.hidden],[false,true]);assert.deepEqual(w.steps,[0]);
  w.wizard.goTo(1);
  assert.deepEqual([w.first.hidden,w.second.hidden],[false,true],'no file yet: it stays on the first step');assert.equal(w.steps.at(-1),0);
  state.file={name:'game.html'};w.wizard.goTo(1);
  assert.deepEqual([w.first.hidden,w.second.hidden],[true,false]);assert.equal(w.steps.at(-1),1);
  assert.equal(w.next.hidden,true,'the details step publishes');
  w.wizard.goTo(0);assert.deepEqual([w.first.hidden,w.second.hidden],[false,true]);assert.equal(w.steps.at(-1),0);
 }finally{w.restore();}
});
test('in 交给 Agent the first step has no 下一步; it returns with 自己上传',()=>{
 const state={source:'html',file:{name:'game.html'},via:'self'},w=mountedWizard(state);
 try{
  assert.equal(w.next.hidden,false);
  state.via='agent';w.wizard.refresh();assert.equal(w.next.hidden,true);
  // The Agent's upload is not here yet, so going on is not possible either.
  w.wizard.goTo(1);assert.deepEqual([w.first.hidden,w.second.hidden],[false,true]);assert.equal(w.next.hidden,true);
  state.via='self';w.wizard.refresh();assert.equal(w.next.hidden,false);
 }finally{w.restore();}
});

test('a resumed details step can return to the source without submitting or clearing fields',()=>{
 const state={source:'html',file:{name:'sample.html'},name:'Example',desc:'A test',category:'game',devices:'desktop'};
 const before=structuredClone(state);
 const w=mountedWizard(state,1);
 try{
  const button=w.form.querySelector('.publish-step-back');
  assert.equal(button.attrs.type,'button');
  state.pending=true;w.wizard.refresh();
  assert.equal(button.disabled,true);
  button.onclick();assert.deepEqual(w.steps,[1]);
  delete state.pending;w.wizard.refresh();
  assert.equal(button.disabled,false);
  button.onclick();
  assert.deepEqual(w.steps,[1,0]);
  assert.equal(w.first.hidden,false);
  assert.equal(w.form.querySelector('.publish-step-back'),null);
  w.wizard.goTo(1);
  assert.deepEqual(state,before);
  assert.equal(w.second.hidden,false);
  assert.doesNotMatch(wizard.publishProgress(2),/<button/);
 }finally{w.restore();}
});

test('game drafts and validation require at least one device, including legacy drafts',()=>{
 for(const devices of [undefined,'','unknown','desktop','mobile','both']){
  const draft={source:'html',name:'Game',desc:'Playable',category:'game',devices};
  const valid=['desktop','mobile','both'].includes(devices);
  assert.equal(publishStepIssue(1,draft)?.field,valid?undefined:'publish-devices');
  assert.equal(normalizePublishDraft(draft).devices,valid?devices:'desktop');
 }
 assert.equal(normalizePublishDraft({source:'url',category:'website'}).devices,'desktop');
});
