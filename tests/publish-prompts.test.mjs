import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {agentPublishPrompt,publishPrompt,publishPromptsMarkup,mountPublishPrompts,PROMPT_SOURCES,PROMPT_FACTS} from '../public/publish-prompts.js';
import {HTML_MAX_BYTES,setUploadCapabilities,setRepositoryCapabilities} from '../public/import-status.js';
import {ASSET_TYPES} from '../public/folder-pack.js';
import {setLocale,t} from '../public/i18n.js';
import {GAME_CSP,gameDocument} from '../lib/funtrack/rules.mjs';
import {SAVE_MAX_BYTES} from '../public/game-save-rules.js';
import {HTML_MAX_BYTES as SERVER_HTML_MAX_BYTES} from '../lib/funtrack/limits.mjs';
import {REPOSITORY_LIMITS} from '../scripts/build-toolkit/limits.mjs';
import {LIMITS} from '../scripts/repo-builder.mjs';
import {NAME_MAX} from '../public/publication-fields.js';
import {AGENT_HANDOFF} from '../public/agent-handoff-rules.js';
import {COVER_MAX_BYTES} from '../public/cover-limits.js';
import {CAPTURE_SIZE} from '../public/cover-capture-agent.js';
import {PICKABLE_CATEGORIES} from '../public/work-categories.js';

const MiB=1024*1024,chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const unescape=value=>value.replace(/&(amp|lt|gt|quot|#39);/g,(_,name)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"})[name]);

test('each source has a Chinese and an English prompt that states the real upload limit',()=>{
  assert.deepEqual([...PROMPT_SOURCES],['html','folder','github']);
  assert.equal(HTML_MAX_BYTES,SERVER_HTML_MAX_BYTES);
  // Sizes are stated in MB only, rounded down: 16,777,216 bytes is stated as 16 MB.
  const limit=Math.floor(HTML_MAX_BYTES/1000000)+' MB';assert.equal(limit,'16 MB');
  for(const name of PROMPT_SOURCES){
    const zh=publishPrompt(name,'zh-CN'),en=publishPrompt(name,'en');
    assert.match(zh,chinese,name);assert.doesNotMatch(en,chinese,name);
    for(const text of [zh,en]){assert(text.includes(limit),name);assert.doesNotMatch(text,/TODO|undefined|NaN|\[object|\$\{/,name);assert(text.length>600&&text.length<9000,name);assert.doesNotMatch(text,/MiB/,name);}
    // A prompt is sent with a project, so it must name the platform and end by asking for a report.
    assert.match(zh,/TryMe/);assert.match(zh,/做完后请告诉我/);assert.match(en,/TryMe/);assert.match(en,/When you finish, tell me/);
    // The AI checks and asks before changing anything, and checks its output before handing it over.
    assert.match(zh,/第一步问完我再动手/);assert.match(en,/ask me what step 1 asks before you change anything/);
    assert.match(zh,/交付前自检/);assert.match(en,/Check before you deliver/);
    // Network and multiplayer are not promised: they are named as what this source cannot do, with the way out.
    assert.match(zh,/多人游戏.*不能联网.*先停下来告诉我.*「已有网站」发布.*不要为了能上传就删掉/s);
    assert.match(en,/multiplayer.*no network access.*stop and tell me.*"Live website" source.*Do not remove these features/s);
    // A save is asked about, not added unasked.
    assert.match(zh,/没有：问我要不要加存档。我说要再加，我说不要就不加。/);assert.match(en,/ask me whether to add saving\. Add it only if I say yes/);
    // The work is kept as it is.
    assert.match(zh,/不要为了变小而降帧、降分辨率/);assert.match(en,/Do not lower the frame rate or resolution/);
    // Every pre-delivery check is there.
    for(const item of [/打开试玩：/,/控制台没有报错/,/搜索产物：.*eval、new Function、import\(、new Worker、WebAssembly、indexedDB、document\.cookie/,/量大小：.*不超过 /,/对比原作品：帧率、分辨率/,/390×844 竖屏再试一次/,/交付前自检每一项的结果/])assert.match(zh,item,name);
    for(const item of [/Play it: /,/console shows no errors/,/Search the output: .*eval, new Function, import\(, new Worker, WebAssembly, indexedDB or document\.cookie/,/Measure it: .*must not exceed /,/Compare with the original: the same frame rate/,/390×844 portrait screen and try again/,/The result of each pre-delivery check/])assert.match(en,item,name);
  }
  // The interface language picks the prompt; an unknown source or language falls back safely.
  setLocale('en');try{assert.equal(publishPrompt('folder'),publishPrompt('folder','en'));}finally{setLocale('zh-CN');}
  assert.equal(publishPrompt('folder'),publishPrompt('folder','zh-CN'));
  assert.equal(publishPrompt('url','zh-CN'),publishPrompt('html','zh-CN'));assert.equal(publishPrompt('html','fr'),publishPrompt('html','zh-CN'));
  const html=publishPrompt('html','zh-CN'),folder=publishPrompt('folder','zh-CN');
  assert.doesNotMatch(html,/尽量控制在|先压缩再内嵌/);assert.match(html,/1280×800.*390×844/);assert.match(html,/<!doctype html>/);assert.match(html,/UTF-8/);
  assert.match(folder,/dist\/artifact\.html/);assert.match(folder,/相对路径/);assert.match(folder,/关闭代码分割/);assert.match(folder,/不要用 import 互相加载/);
  assert.match(folder,/实测打包后的总字节数/);
});

test('the sandbox rules in the prompts are the ones the game policy enforces',()=>{
  const directives=Object.fromEntries(GAME_CSP.split(';').map(part=>part.trim().split(/\s+/)).map(([name,...values])=>[name,values]));
  // Each statement in the prompt is tied to the directive that makes it true.
  const claims=[
    [/未在打包时转换的 fetch、XMLHttpRequest、WebSocket 都会失败/,()=>directives['connect-src'].join()==="'none'"],
    [/动态 import\(\)、动态插入 <script src>/,()=>directives['script-src'].join()==="'unsafe-inline'"],
    [/Web Worker、Service Worker 都不行/,()=>directives['child-src'].join()==="'none'"&&!('worker-src' in directives)],
    [/IndexedDB 和 cookie 一访问就报错/,()=>!directives.sandbox.includes('allow-same-origin')],
    // The page that runs the work gives it localStorage and sessionStorage, and reports localStorage for saving.
    [/存档用 localStorage：TryMe 会让它跟着玩家的账号保存/,()=>{const sdk=gameDocument('','https://tryme.example');return sdk.includes("expose('localStorage',local.view)")&&sdk.includes("send('save',null,{data:out})");}],
    [/sessionStorage 可以用，但不会保存/,()=>gameDocument('','https://tryme.example').includes("expose('sessionStorage',session.view)")],
    [new RegExp('整份存档不能超过 '+SAVE_MAX_BYTES/1024+' KB'),()=>PROMPT_FACTS.saveKB===SAVE_MAX_BYTES/1024&&Number.isInteger(PROMPT_FACTS.saveKB)],
    [/alert、confirm、prompt 不会弹出/,()=>!directives.sandbox.includes('allow-modals')],
    [/<form> 提交没有反应/,()=>!directives.sandbox.includes('allow-forms')&&directives['form-action'].join()==="'none'"],
    [/eval、new Function、WebAssembly 会被拦截/,()=>!directives['script-src'].some(value=>/unsafe-eval|wasm-unsafe-eval/.test(value))],
    [/不能打开新窗口/,()=>!directives.sandbox.some(value=>value.startsWith('allow-popups')||value.startsWith('allow-top-navigation'))],
    [/不能用 iframe/,()=>directives['child-src'].join()==="'none'"&&directives['default-src'].join()==="'none'"],
    [/图片、字体、音频、视频都转成 data: 地址/,()=>['img-src','font-src','media-src'].every(name=>directives[name].includes('data:'))&&directives['style-src'].join()==="'unsafe-inline'"],
  ];
  const zh=publishPrompt('html','zh-CN');
  for(const [statement,holds] of claims){assert.match(zh,statement);assert.equal(holds(),true,String(statement));}
  for(const name of ['folder','github'])for(const [statement] of claims.slice(0,-1))assert.match(publishPrompt(name,'zh-CN'),statement,name);
  for(const name of PROMPT_SOURCES){const en=publishPrompt(name,'en');assert.match(en,new RegExp('Save with localStorage: TryMe keeps it with the player.s account'));assert(en.includes('under '+SAVE_MAX_BYTES/1024+' KB'),name);assert.doesNotMatch(en,/Nothing can be stored/);}
  assert.deepEqual(directives.sandbox,['allow-scripts','allow-pointer-lock']);
  const rules=source('public/game-document.js');assert.match(rules,/complete:function/);assert.match(zh,/window\.funtrack\?\.complete/);
  for(const name of PROMPT_SOURCES)for(const locale of ['zh-CN','en'])assert.doesNotMatch(publishPrompt(name,locale),/自动截|录制|screenshot about|automatic preview recording|undefined/);

});

test('the GitHub prompt states the limits and project rules the repository builder applies',()=>{
  const builder=source('scripts/repo-builder.mjs'),bundle=source('scripts/build-toolkit/bundle.mjs'),zh=publishPrompt('github','zh-CN'),en=publishPrompt('github','en');
  assert.deepEqual({archiveMiB:PROMPT_FACTS.archiveMiB,unpackedMiB:PROMPT_FACTS.unpackedMiB,fileMiB:PROMPT_FACTS.fileMiB,entries:PROMPT_FACTS.entries,htmlMiB:PROMPT_FACTS.htmlMiB},
    {archiveMiB:REPOSITORY_LIMITS.archive/MiB,unpackedMiB:REPOSITORY_LIMITS.unpacked/MiB,fileMiB:REPOSITORY_LIMITS.file/MiB,entries:REPOSITORY_LIMITS.files,htmlMiB:REPOSITORY_LIMITS.html/MiB});
  assert.deepEqual([PROMPT_FACTS.installMinutes,PROMPT_FACTS.buildMinutes],[LIMITS.installMs/60000,LIMITS.buildMs/60000]);
  assert.match(builder,new RegExp('AbortSignal\\.timeout\\('+PROMPT_FACTS.totalMinutes+'\\*60\\*1000\\)'));
  assert.match(bundle,new RegExp('major<'+PROMPT_FACTS.viteFrom+'\\|\\|major>'+PROMPT_FACTS.viteTo));
  assert.match(builder,new RegExp('\\['+PROMPT_FACTS.lockfiles.join(',')+'\\]\\.includes\\(lock\\.lockfileVersion\\)'));
  const types=new Function('return '+bundle.match(/const types=(\{[^}]+\})/)[1])();
  assert.deepEqual(PROMPT_FACTS.assetTypes,Object.keys(types).map(key=>key.slice(1)));
  for(const type of PROMPT_FACTS.assetTypes)assert(ASSET_TYPES[type],type);
  for(const fact of ['64 MB','256 MB','100 MB','5000 项','16 MB','版本 5–7','v2 或 v3','最多 4 分钟','最多 3 分钟','最多 8 分钟','registry.npmjs.org','LICENSE','package-lock.json','dist/index.html','.env'])assert(zh.includes(fact),fact);
  for(const fact of ['64 MB','256 MB','100 MB','5000 files','16 MB','version 5–7','v2 or v3','up to 4 minutes','up to 3 minutes','up to 8 minutes','registry.npmjs.org','LICENSE','package-lock.json','dist/index.html','.env'])assert(en.includes(fact),fact);
  // The rules the builder checks, each named in the prompt.
  for(const [rule,statement] of [[/pkg\.workspaces/,/不支持 workspaces/],[/pkg\.scripts\?\.build/,/有 build 脚本/],[/registry\.npmjs\.org/,/npm 官方源/],[/\(license\|licence\)\(\\\.\(txt\|md\)\)\?/,/LICENSE、LICENSE\.txt 或 LICENSE\.md/],[/get\('dist\/index\.html'\)\|\|get\('index\.html'\)/,/两个都有时用 dist\/index\.html/],[/--ignore-scripts/,/不会运行安装脚本/],[/part==='\.env'/,/读不到 \.env 文件/]]){assert.match(builder,rule);assert.match(zh,statement);}
  assert.match(bundle,/srcset.*throw|throw Error\('当前不支持未内联的响应式资源集合/);assert.match(bundle,/base.*throw|不支持的 base 标签/);assert.match(zh,/不要用 srcset 和 <base>/);
  assert.match(bundle,/Runtime dependency requires license review/);assert.match(zh,/dependencies 里的包和它们的依赖，包内必须带有许可证文件/);
});

function fakeBlock(markup){
  const nodes={status:{className:'',textContent:''},area:{value:'',focused:false,selected:false,focus(){this.focused=true;},select(){this.selected=true;}},details:{open:false},button:{disabled:false,textContent:t('复制提示词')}};
  const listeners={},root={dataset:{promptSource:/data-prompt-source="([^"]*)"/.exec(markup)[1]},addEventListener:(type,handler)=>{listeners[type]=handler;},removeEventListener:type=>{delete listeners[type];},
    querySelector:selector=>({'.publish-prompts-status':nodes.status,textarea:nodes.area,details:nodes.details})[selector]||null};
  Object.defineProperty(root,'innerHTML',{set(html){nodes.area.value=unescape(/<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html)[1]);nodes.status.textContent='';nodes.status.className='';nodes.details.open=false;nodes.button={disabled:false,textContent:/data-prompt-copy>([^<]*)</.exec(html)[1]};root.html=html;}});
  root.innerHTML=markup.replace(/^<section[^>]*>/,'');
  const formListeners={},form={addEventListener:(type,handler)=>{formListeners[type]=handler;},removeEventListener:type=>{delete formListeners[type];}};
  return {root,nodes,form,press:()=>listeners.click({target:{closest:selector=>selector==='[data-prompt-copy]'?nodes.button:null}}),choose:value=>formListeners.input({target:{name:'source',value}}),type:name=>formListeners.input({target:{name,value:'x'}}),listeners,formListeners};
}
test('the prompt block shows the prompt for the selected source and copies it, with a visible fallback',async()=>{
  const markup=publishPromptsMarkup('folder');
  assert.match(markup,/^<section id="publish-prompts" class="publish-prompts"[^>]*data-prompt-source="folder">/);
  assert.match(markup,/<h3 id="publish-prompts-title">让 AI 帮你打包<\/h3>/);assert.match(markup,/<button type="button" class="button small" data-prompt-copy>复制提示词<\/button>/);
  assert.equal(unescape(/<textarea readonly[^>]*>([\s\S]*?)<\/textarea>/.exec(markup)[1]),publishPrompt('folder','zh-CN'));
  // The prompt contains markup-like text; none of it may become markup of the page.
  assert.doesNotMatch(/<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(markup)[1],/<(?:script|form|button|!doctype)/i);
  setLocale('en');
  try{for(const name of PROMPT_SOURCES){const english=publishPromptsMarkup(name);assert.doesNotMatch(english,chinese,name);assert.match(english,/Copy prompt/);assert.match(english,/Let your AI package it/);}}
  finally{setLocale('zh-CN');}
  // Clipboard available: exactly the visible prompt is written and the user is told.
  const written=[],timers={setTimeout:(fn)=>{timers.pending=fn;return 1;},clearTimeout(){}},block=fakeBlock(markup);
  const mounted=mountPublishPrompts(block.root,{form:block.form,clipboard:()=>({writeText:async value=>{written.push(value);}}),timers});
  await block.press();
  assert.deepEqual(written,[publishPrompt('folder','zh-CN')]);assert.equal(block.nodes.status.textContent,'已复制。把它和你的项目一起发给 AI 就行。');assert.equal(block.nodes.status.className,'publish-prompts-status success');
  assert.equal(block.nodes.button.textContent,'已复制');assert.equal(block.nodes.button.disabled,false);assert.equal(block.nodes.details.open,false);
  timers.pending();assert.equal(block.nodes.button.textContent,'复制提示词');
  // Changing the source swaps the prompt; other fields of the form do not touch it.
  block.type('name');assert.equal(block.nodes.area.value,publishPrompt('folder','zh-CN'));
  block.choose('github');assert.equal(block.root.dataset.promptSource,'github');assert.equal(block.nodes.area.value,publishPrompt('github','zh-CN'));
  await block.press();assert.equal(written[1],publishPrompt('github','zh-CN'));
  mounted.dispose();assert.deepEqual([Object.keys(block.listeners),Object.keys(block.formListeners)],[[],[]]);
  // A copy that works and then one that is refused: the button no longer claims success.
  let refuse=false;const flaky=fakeBlock(markup);
  mountPublishPrompts(flaky.root,{form:flaky.form,clipboard:()=>({writeText:async()=>{if(refuse)throw new Error('denied');}}),timers});
  await flaky.press();assert.equal(flaky.nodes.button.textContent,'已复制');
  refuse=true;await flaky.press();
  assert.equal(flaky.nodes.button.textContent,'复制提示词');assert.equal(flaky.nodes.status.textContent,'没能自动复制。提示词已展开并选中，请手动复制。');
  // No clipboard, or a refused write: the prompt is opened and selected for manual copying.
  for(const clipboard of [()=>undefined,()=>({}),()=>({writeText:async()=>{throw new Error('denied');}}),()=>{throw new Error('blocked');}]){
    const manual=fakeBlock(publishPromptsMarkup('html'));mountPublishPrompts(manual.root,{form:manual.form,clipboard,timers});
    await manual.press();
    assert.equal(manual.nodes.details.open,true);assert.equal(manual.nodes.area.focused&&manual.nodes.area.selected,true);
    assert.equal(manual.nodes.status.textContent,'没能自动复制。提示词已展开并选中，请手动复制。');assert.equal(manual.nodes.status.className,'publish-prompts-status');
    assert.equal(manual.nodes.button.disabled,false);assert.equal(manual.nodes.area.value,publishPrompt('html','zh-CN'));
  }
});

test('a link needs no packaging, so that source shows no prompt',()=>{
  for(const source of PROMPT_SOURCES)assert.doesNotMatch(publishPromptsMarkup(source),/<section id="publish-prompts"[^>]* hidden>/,source);
  assert.match(publishPromptsMarkup('url'),/<section id="publish-prompts"[^>]* hidden>/);
  // Choosing the link source hides the block; choosing a packaged source brings its prompt back.
  const listeners={},root={dataset:{promptSource:'html'},hidden:false,innerHTML:'',addEventListener(){},removeEventListener(){}};
  const form={addEventListener:(type,handler)=>{listeners[type]=handler;},removeEventListener(){}};
  mountPublishPrompts(root,{form,clipboard:()=>null,timers:{setTimeout:()=>0,clearTimeout(){}}});
  listeners.input({target:{name:'source',value:'url'}});assert.equal(root.hidden,true);assert.equal(root.dataset.promptSource,'url');
  listeners.input({target:{name:'source',value:'folder'}});assert.equal(root.hidden,false);assert(root.innerHTML.includes('data-prompt-copy'));
  listeners.input({target:{name:'name',value:'x'}});assert.equal(root.hidden,false);
});

test('live capabilities distinguish repository capacity from direct HTML links',()=>{
 try{
  setUploadCapabilities({enabled:true,maxBytes:100000000});
  for(const name of ['html','folder'])for(const locale of ['zh-CN','en']){
   const text=publishPrompt(name,locale);assert.match(text,/不能超过 100 MB。1 MB 按 1,000,000 字节算。|must not exceed 100 MB\. 1 MB is 1,000,000 bytes\./);assert.doesNotMatch(text,/MiB|95\.37/);
   assert.doesNotMatch(text,/8 MiB|11 MiB|undefined/);
  }
  assert.match(publishPrompt('github','en'),/no larger than 16 MB;/);
  setRepositoryCapabilities({limits:{repositoryBytes:100000000}});
  assert.match(publishPrompt('github','en'),/no larger than 100 MB; direct HTML file links remain limited to 16 MB/);
  const b=fakeBlock(publishPromptsMarkup('html')),written=[],mounted=mountPublishPrompts(b.root,{form:b.form,clipboard:()=>({writeText:async s=>written.push(s)}),timers:{setTimeout:()=>0,clearTimeout(){}}});
  setUploadCapabilities({enabled:false,maxBytes:100000000});mounted.refresh();assert.match(b.nodes.area.value,/不能超过 16 MB/);assert.doesNotMatch(b.nodes.area.value,/100 MB/);
  setUploadCapabilities({enabled:true,maxBytes:100000000});return b.press().then(()=>{assert.match(written[0],/100 MB/);mounted.dispose();});
 }finally{setUploadCapabilities(null);setRepositoryCapabilities(null);}
});

test('the Agent prompt packs like the HTML prompt and uploads with one safe curl command',()=>{
  const code='tma_'+'A'.repeat(43),origin='https://trymecard.com';
  const between=(text,from,to)=>text.slice(text.indexOf(from),text.indexOf(to));
  try{
    setUploadCapabilities({enabled:true,maxBytes:100000000});
    for(const locale of ['zh-CN','en']){
      const zh=locale==='zh-CN',text=agentPublishPrompt({code,origin},locale),html=publishPrompt('html',locale);
      // Packing rules, sandbox and self-check are the HTML prompt's own, word for word.
      for(const [from,to] of zh?[['一、先检查','二、只交付'],['三、沙箱里的限制','四、体验'],['五、交付前自检','做完后请告诉我']]:[['1. Check first','2. Deliver'],['3. Limits of the sandbox','4. Experience'],['5. Check before you deliver','When you finish']]){
        const part=between(html,from,to).trim();assert(part.length>200,from);assert(text.includes(part),from);
      }
      // The limit is the page's own: what the creator's page may upload is what the Agent may send.
      assert(text.includes('100 MB')&&!text.includes('16 MB'),locale);
      assert.doesNotMatch(text,/TODO|undefined|NaN|\[object|\$\{|MiB/);
      assert.equal(chinese.test(text),zh,locale);
      for(const line of zh?['封面由我手动上传或用 AI 制作']:['I will upload a cover or create one with AI'])assert(!text.includes(line),line);
      assert(text.includes(zh?'封面按第六步处理。':'Handle the cover as step 6 says.'));
      assert(text.includes(zh?'请把这个项目发布到 TryMe（trymecard.com）。':'Publish this project to TryMe (trymecard.com).'));
      assert(text.includes(zh?'第一步问完我再动手':'Ask me what step 1 asks before you change anything'));
      // The command is one line and never lets curl read a text value as a file.
      const lines=text.split('\n').filter(line=>line.startsWith('curl -sS')),command=lines[0];
      assert.equal(lines.length,1);
      assert(command.startsWith('curl -sS https://trymecard.com/api/agent/upload -H "Authorization: Bearer '+code+'"'));
      assert(command.includes('-F "file=@index.html;type=text/html"'));
      for(const key of ['name','desc','category'])assert(command.includes('--form-string "'+key+'='),key);
      assert(command.includes('-F "cover=@cover.png;type=image/png"'));
      assert.doesNotMatch(command,/-F "(?:name|desc|category)=/);
      // The texts come first: the server checks them before it takes the file. Both optional images follow the game file.
      const order=['--form-string "name=','--form-string "desc=','--form-string "category=','--form-string "devices=','-F "file=@index.html;type=text/html"','-F "cover=@cover.png;type=image/png"'].map(piece=>command.indexOf(piece));
      assert(order.every((at,index)=>at>0&&(index===0||at>order[index-1])),command);assert(command.endsWith('-F "portrait=@portrait.png;type=image/png"'));
      for(const word of ['devices=both','desktop','mobile','3:4','16:10',zh?'已有的封面':'existing artwork'])assert(text.includes(word),word);
      for(const word of ['image/jpeg','image/webp','curl.exe','--form-string'])assert(text.includes(word),word);
      assert(text.includes('"ok":true'));
      // The placeholders go, brackets and all; the Agent reads the English line of an error.
      assert(text.includes(zh?'把方括号连同里面的内容一起换掉':'Replace each [placeholder], brackets included'),locale);
      assert(!text.includes(zh?'把方括号里的内容换掉':'Replace everything in square brackets'),locale);
      assert(text.includes(zh?'按 message 改好再传':'fix what its messageEn says'),locale);
      // Every number comes from its constant.
      for(const fact of [`${NAME_MAX} `,Math.floor(COVER_MAX_BYTES/1e6)+' MB',CAPTURE_SIZE.width+'×'+CAPTURE_SIZE.height,AGENT_HANDOFF.codeHours+(zh?' 小时':' hours'),...PICKABLE_CATEGORIES.map(c=>c.id)])assert(text.includes(fact),fact);
      assert.equal(NAME_MAX,80);assert.equal(AGENT_HANDOFF.codeHours,2);assert.deepEqual(PICKABLE_CATEGORIES.map(c=>c.id).sort(),['game','website']);
      assert(text.includes(zh?'内嵌了哪些资源，以及上传返回的结果':'the result the upload returned'));
      assert(text.includes(zh?'不要把它写进项目文件或提交到仓库':'Do not write it into project files or commit it to a repository'));
    }
  }finally{setUploadCapabilities(null);setRepositoryCapabilities(null);}
  assert.equal(agentPublishPrompt({code,origin}),agentPublishPrompt({code,origin},'zh-CN'));
  // Whatever the page may upload right now is the size the Agent is given: 16 MB until large uploads are
  // known to be on, then the live limit. The number is stated twice (packing, self-check) and no other is.
  try{
    for(const [capabilities,limit] of [[null,'16 MB'],[{enabled:false,maxBytes:100000000},'16 MB'],[{enabled:true,maxBytes:100000000},'100 MB'],[{enabled:true,maxBytes:50000000},'50 MB']]){
      setUploadCapabilities(capabilities);
      const zh=agentPublishPrompt({code,origin},'zh-CN'),en=agentPublishPrompt({code,origin},'en'),label=JSON.stringify(capabilities);
      assert(zh.includes(`- 最终 HTML 文件不能超过 ${limit}。1 MB 按 1,000,000 字节算。`),label);assert(zh.includes(`看文件的实际字节数，不超过 ${limit}。`),label);
      assert(en.includes(`- The final HTML file must not exceed ${limit}. 1 MB is 1,000,000 bytes.`),label);assert(en.includes(`It must not exceed ${limit}.`),label);
      for(const other of ['16 MB','50 MB','100 MB'].filter(size=>size!==limit)){assert(!zh.includes(other),label+' '+other);assert(!en.includes(other),label+' '+other);}
      assert.equal(zh.split(limit).length,3,label);assert.equal(en.split(limit).length,3,label);
      // A large file takes minutes to send and the answer only comes at the end, so the Agent is told to let the command run.
      assert(zh.includes('- 文件大时上传要几分钟甚至更久：给这条命令留足运行时间，等它返回再继续，不要中途打断。'),label);
      assert(en.includes('- A large file takes minutes to upload, sometimes longer: give this command enough time to run, wait for it to return, and do not interrupt it.'),label);
    }
  }finally{setUploadCapabilities(null);}
  // The existing prompts keep their cover line.
  assert.match(publishPrompt('html','zh-CN'),/封面由我手动上传或用 AI 制作。/);assert.match(publishPrompt('html','en'),/I will upload a cover or create one with AI\./);
});
