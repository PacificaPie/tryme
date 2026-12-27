import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nameFromFile,nameFromFolder,nameFromGithub,nextName,NAME_MAX} from '../public/publish-name.js';

test('an HTML file names the work after itself, without the extension',()=>{
  assert.equal(nameFromFile('铸剑大师.html'),'铸剑大师');
  assert.equal(nameFromFile('Salt Run.HTM'),'Salt Run');
  assert.equal(nameFromFile('sword-master_v2.html'),'sword-master_v2','Dashes and underscores are kept');
  assert.equal(nameFromFile('C:\\games\\orbit.html'),'orbit','Only the file name, never a path');
  assert.equal(nameFromFile('notes.html.txt'),'notes.html.txt');
  for(const generic of ['index.html','Index.htm','main.html','untitled.html'])assert.equal(nameFromFile(generic),'',generic);
  assert.equal(Array.from(nameFromFile('长'.repeat(120)+'.html')).length,NAME_MAX);
});

test('a folder names the work after itself; a build folder does not',()=>{
  assert.equal(nameFromFolder('Dogman 热狗大战中文版'),'Dogman 热狗大战中文版');
  for(const generic of ['dist','build','public','新建文件夹','',undefined])assert.equal(nameFromFolder(generic),'',String(generic));
});

test('a GitHub link names the work after its repository',()=>{
  assert.equal(nameFromGithub('https://github.com/someone/sword-master'),'sword-master');
  assert.equal(nameFromGithub('https://github.com/someone/sword-master.git'),'sword-master');
  assert.equal(nameFromGithub('https://github.com/someone/sword-master/blob/main/game/index.html'),'sword-master','A file link is named after the repository too');
  assert.equal(nameFromGithub('https://raw.githubusercontent.com/someone/orbit/main/orbit.html'),'orbit');
  for(const other of ['https://github.com/someone','https://gitlab.com/someone/x','not a url',''])assert.equal(nameFromGithub(other),'',other);
});

test('the name follows each choice until the creator writes their own',()=>{
  assert.equal(nextName('','', '铸剑大师'),'铸剑大师','An empty field is filled');
  assert.equal(nextName('铸剑大师','铸剑大师','Salt Run'),'Salt Run','Still our name: it follows the new choice');
  assert.equal(nextName('铸剑大师','铸剑大师',''),'','Our name goes when the new choice gives none');
  assert.equal(nextName('我的游戏','铸剑大师','Salt Run'),null,'The creator\'s own name is never replaced');
  assert.equal(nextName('我的游戏','','Salt Run'),null);
  assert.equal(nextName('','', ''),null,'Nothing to do');
  assert.equal(nextName('Salt Run','Salt Run','Salt Run'),null);
  assert.equal(nextName('   ','', 'orbit'),'orbit','Blank counts as empty');
});

test('the publish page fills the name from a file, a folder, a GitHub link and a live link',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/await selectGameFile\(file\);suggestName\(nameFromFile\(file\.name\)\);/,'A chosen HTML file');
  assert.match(site,/onPacked:async\(file,summary\)=>\{await selectGameFile\(file,summary\);suggestName\(nameFromFolder\(summary\?\.folder\)\);suggestDesc\(file\);\}/,'A packed folder');
  assert.match(site,/repositoryImportBlocked\(publishAvailability\?\.state,url\)\)\{refreshPublishState\(\);return;\}\n  publishDesc\?\.invalidate\(\);suggestName\(nameFromGithub\(url\)\);/,'Reading a GitHub link');
  assert(site.includes("input.addEventListener('change',inspect)"));
  assert(site.includes('current!==revision||chosenLink()!==url'));
  assert.match(site,/const next=nextName\(publishDraft\.name,publishDraft\.autoName,value\);if\(next===null\)return;\n  input\.value=next;input\.dispatchEvent\(new Event\('input',\{bubbles:true\}\)\);publishDraft\.autoName=next;savePublish\(\);/,'The field is set the way typing sets it, and our name is remembered');
});

test('only explicit framing refusal recommends a file and a stale response cannot overwrite the new URL',async()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const draft={source:'url',url:''},status={getClientRects:()=>[{}]},handlers={},pending=[];
  const input={value:'',addEventListener:(key,fn)=>handlers[key]=fn};
  const form={isConnected:true,querySelector:key=>key==='#publish-url'?input:status,addEventListener:input.addEventListener};
  const mount=Function('publishDraft','api','t','chosenLink','suggestName',site.slice(site.indexOf('function watchLink('),site.indexOf('// Files are read'))+';return watchLink;');
  mount(draft,(_,opts)=>new Promise(resolve=>pending.push({resolve,opts})),v=>v,()=>draft.url,()=>{})(form);
  const edit=value=>{input.value=draft.url=value;handlers.input({target:{name:'url'}});return handlers.change();};
  const first=edit('https://one.invalid'),second=edit('https://two.invalid');
  assert.equal(pending[0].opts.body.checkEmbed,true);
  pending[1].resolve({embed:{allowed:true}});await second;
  pending[0].resolve({embed:{allowed:false,reason:'REFUSED'}});await first;
  assert.match(status.textContent,/未发现/);
  for(const reason of ['UNREACHABLE','REFUSED']){
    const check=edit('https://three.invalid');
    pending.at(-1).resolve({embed:{allowed:false,reason}});await check;
    assert.match(status.textContent,reason==='REFUSED'?/HTML.*文件夹/:/暂时无法确认/);
  }
});
