import test from 'node:test';
import assert from 'node:assert/strict';
import {publishStepIssue,normalizePublishDraft,PUBLISH_SOURCES} from '../public/publish-wizard.js';
import * as wizard from '../public/publish-wizard.js';
import {t,setLocale} from '../public/i18n.js';
// The page registers these while loading; one of the messages below lives there.
import '../public/site.messages.js';
const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
test('source step cannot pass until an upload, a packed folder, a completed build or a website address is present',()=>{
 assert.deepEqual([...PUBLISH_SOURCES],['html','folder','github','url']);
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
 const good={name:'作品',desc:'介绍',category:'game'};assert.equal(publishStepIssue(1,good),null);
 for(const [key,field] of [['name','publish-name'],['desc','publish-desc'],['category','publish-category']])assert.equal(publishStepIssue(1,{...good,[key]:' '}).field,field);
});
test('a stored draft keeps its link; only a source this page does not know is reset',()=>{
 const link={name:'我的网站',desc:'一句介绍',category:'website',source:'url',url:'https://my-site.vercel.app/',key:'request-key',step:2,media:{key:'url:https://my-site.vercel.app/',id:'draft-id',coverChoice:'candidate'},githubURL:''};
 const before=structuredClone(link),draft=normalizePublishDraft(link);
 assert.deepEqual(link,before,'the stored object is not edited in place');
 assert.deepEqual(draft,link);
 // Every source the form offers passes through with its own fields.
 for(const source of PUBLISH_SOURCES){
  const current={name:'x',source,url:'https://old.example/',step:1,media:{key:'html:abc'},folderPack:{name:'site.html'}};
  assert.deepEqual(normalizePublishDraft(current),current);
 }
 // An unknown source becomes a file upload from the first step; media prepared for it is not reused.
 assert.deepEqual(normalizePublishDraft({name:'x',source:'zip',url:'https://old.example/',step:1,media:{key:'zip:1'}}),{name:'x',source:'html',url:'https://old.example/',step:0});
 assert.deepEqual(normalizePublishDraft(undefined),{source:'html',step:0});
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
 try{for(const text of ['封面','选择作品','填写介绍','预览结果'])assert.doesNotMatch(t(text),chinese);}
 finally{setLocale('zh-CN');}
});
test('publishing has three steps and the details step is the last form step',()=>{
 assert.equal(wizard.PUBLISH_LAST_FORM_STEP,1);
 const bar=wizard.publishProgress(1);
 assert.deepEqual([...bar.matchAll(/<span>([^<]+)<\/span>/g)].map(m=>m[1]),['选择作品','填写介绍','预览结果']);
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
