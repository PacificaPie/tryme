import test from 'node:test';
import assert from 'node:assert/strict';
import {publishStepIssue,normalizePublishDraft,retiredSourceNote,PUBLISH_SOURCES} from '../public/publish-wizard.js';
import {t,setLocale} from '../public/i18n.js';
const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
test('source step cannot pass until an upload, a packed folder or a completed build is present',()=>{
 assert.deepEqual([...PUBLISH_SOURCES],['html','folder','github']);
 assert.equal(publishStepIssue(0,{source:'html'}).field,'game-file');
 assert.equal(publishStepIssue(0,{source:'html',file:{name:'game.html'}}),null);
 assert.equal(publishStepIssue(0,{source:'folder'}).field,'folder-input');
 assert.equal(publishStepIssue(0,{source:'folder',file:{name:'site.html'}}),null);
 assert.equal(publishStepIssue(0,{source:'github',ready:false}).field,'github-url');
 assert.equal(publishStepIssue(0,{source:'github',ready:true}),null);
 // A file on its own never satisfies a GitHub import that has not finished.
 assert.equal(publishStepIssue(0,{source:'github',ready:false,file:{name:'game.html'}}).field,'github-url');
 // A link is not a source any more: however complete the address, a file is still required.
 for(const url of ['','example.com','https://github.com/owner/repo','https://bingosun.vercel.app/'])assert.equal(publishStepIssue(0,{source:'url',url}).field,'game-file');
 for(const source of [undefined,'','zip'])assert.equal(publishStepIssue(0,{source}).field,'game-file');
 setLocale('en');
 try{for(const state of [{source:'html'},{source:'folder'},{source:'github'}])assert.doesNotMatch(t(publishStepIssue(0,state).message),chinese);}
 finally{setLocale('zh-CN');}
});
test('details step requires a meaningful title, introduction and category before cover selection',()=>{
 const good={name:'作品',desc:'介绍',category:'game'};assert.equal(publishStepIssue(1,good),null);
 for(const [key,field] of [['name','publish-name'],['desc','publish-desc'],['category','publish-category']])assert.equal(publishStepIssue(1,{...good,[key]:' '}).field,field);
});
test('a draft saved with the retired link source returns as a file upload, keeps its text and is flagged once',()=>{
 const stale={name:'我的网站',desc:'一句介绍',category:'website',source:'url',url:'https://my-site.vercel.app/',key:'request-key',step:2,media:{key:'url:https://my-site.vercel.app/',id:'draft-id',coverChoice:'candidate'},githubURL:''};
 const before=structuredClone(stale),draft=normalizePublishDraft(stale);
 assert.deepEqual(stale,before,'the stored object is not edited in place');
 assert.deepEqual(draft,{name:'我的网站',desc:'一句介绍',category:'website',source:'html',key:'request-key',step:0,githubURL:'',retiredSource:'url'});
 // Nothing of the link survives, so it cannot be sent later by any path.
 assert.equal(JSON.stringify(draft).includes('vercel'),false);
 // Normalizing again changes nothing; the flag stays until the form clears it.
 assert.deepEqual(normalizePublishDraft(draft),draft);
 const acknowledged={...draft};delete acknowledged.retiredSource;assert.deepEqual(normalizePublishDraft(acknowledged),acknowledged);
 // The three current sources pass through, without any leftover link text.
 for(const source of PUBLISH_SOURCES){
  const current={name:'x',source,url:'https://old.example/',step:1,media:{key:'html:abc'},folderPack:{name:'site.html'}};
  assert.deepEqual(normalizePublishDraft(current),{name:'x',source,step:1,media:{key:'html:abc'},folderPack:{name:'site.html'}});
 }
 // An unknown source is reset too, but only a retired link is announced.
 assert.deepEqual(normalizePublishDraft({name:'x',source:'zip',step:1}),{name:'x',source:'html',step:0});
 assert.deepEqual(normalizePublishDraft(undefined),{source:'html',step:0});
 assert.equal(publishStepIssue(0,{...draft,file:null}).field,'game-file');
});
test('the retired-link notice says what happened and what to do, in both languages',()=>{
 const zh=retiredSourceNote();
 assert.match(zh,/外部链接不能再作为新作品发布/);assert.match(zh,/之前填写的链接没有发布/);assert.match(zh,/名称和介绍会保留/);assert.match(zh,/单个 HTML 文件或文件夹，或导入 GitHub 项目/);
 assert.match(zh,/<button type="button"[^>]*>知道了<\/button>/);
 setLocale('en');
 try{const en=retiredSourceNote();assert.doesNotMatch(en,chinese);assert.match(en,/External links can no longer be published/);assert.match(en,/was not published/);assert.match(en,/>Got it</);}
 finally{setLocale('zh-CN');}
});
