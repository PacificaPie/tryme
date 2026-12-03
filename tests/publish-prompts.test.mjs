import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publishPrompt,publishPromptsMarkup,mountPublishPrompts,PROMPT_SOURCES,PROMPT_FACTS} from '../public/publish-prompts.js';
import {HTML_MAX_BYTES,HTML_RECOMMENDED_BYTES} from '../public/import-status.js';
import {ASSET_TYPES} from '../public/folder-pack.js';
import {setLocale,t} from '../public/i18n.js';
import {GAME_CSP,gameDocument} from '../lib/funtrack/rules.mjs';
import {SAVE_MAX_BYTES} from '../public/game-save-rules.js';
import {LIBRARY_HOSTS,FONT_HOSTS,ASSET_HOSTS} from '../public/work-network.js';
import {HTML_MAX_BYTES as SERVER_HTML_MAX_BYTES} from '../lib/funtrack/limits.mjs';
import {REPOSITORY_LIMITS} from '../scripts/build-toolkit/limits.mjs';
import {LIMITS} from '../scripts/repo-builder.mjs';

const MiB=1024*1024,chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const unescape=value=>value.replace(/&(amp|lt|gt|quot|#39);/g,(_,name)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"})[name]);

test('each source has a Chinese and an English prompt that states the real upload limit',()=>{
  assert.deepEqual([...PROMPT_SOURCES],['html','folder','github']);
  assert.equal(HTML_MAX_BYTES,SERVER_HTML_MAX_BYTES);
  const limit=String(HTML_MAX_BYTES/MiB)+' MiB';assert.equal(limit,'16 MiB');
  for(const name of PROMPT_SOURCES){
    const zh=publishPrompt(name,'zh-CN'),en=publishPrompt(name,'en');
    assert.match(zh,chinese,name);assert.doesNotMatch(en,chinese,name);
    for(const text of [zh,en]){assert(text.includes(limit),name);assert.doesNotMatch(text,/TODO|undefined|NaN|\[object|\$\{/,name);assert(text.length>600&&text.length<6000,name);}
    // A prompt is sent with a project, so it must name the platform and end by asking for a report.
    assert.match(zh,/TryMe/);assert.match(zh,/做完后请告诉我/);assert.match(en,/TryMe/);assert.match(en,/When you finish, tell me/);
    // Nothing the platform does not have is promised. Saves kept with the account do exist (see the next test).
    assert.doesNotMatch(zh,/排行榜|联机|多人/);assert.doesNotMatch(en,/leaderboard|multiplayer/i);
  }
  // The interface language picks the prompt; an unknown source or language falls back safely.
  setLocale('en');try{assert.equal(publishPrompt('folder'),publishPrompt('folder','en'));}finally{setLocale('zh-CN');}
  assert.equal(publishPrompt('folder'),publishPrompt('folder','zh-CN'));
  assert.equal(publishPrompt('url','zh-CN'),publishPrompt('html','zh-CN'));assert.equal(publishPrompt('html','fr'),publishPrompt('html','zh-CN'));
  const html=publishPrompt('html','zh-CN'),folder=publishPrompt('folder','zh-CN');
  assert(html.includes(HTML_RECOMMENDED_BYTES/MiB+' MiB'));assert.match(html,/1280×800.*390×844/);assert.match(html,/<!doctype html>/);assert.match(html,/UTF-8/);
  assert.match(folder,/根目录要有 index\.html/);assert.match(folder,/相对路径/);assert.match(folder,/关闭代码分割/);assert.match(folder,/不要用 import 互相加载/);
  // Base64 adds a third, so the folder advice must leave room under the limit.
  assert(folder.includes('不超过 '+PROMPT_FACTS.folderMiB+' MiB'));assert(PROMPT_FACTS.folderMiB*4/3<HTML_MAX_BYTES/MiB&&PROMPT_FACTS.folderMiB>=HTML_MAX_BYTES/MiB/2);
});

test('the sandbox rules in the prompts are the ones the game policy enforces',()=>{
  const directives=Object.fromEntries(GAME_CSP.split(';').map(part=>part.trim().split(/\s+/)).map(([name,...values])=>[name,values]));
  // The outside hosts a directive names. Anything broader than a named https host fails the test here.
  const hosts=name=>directives[name].filter(value=>!/^(?:'[a-z-]+'|data:|blob:)$/.test(value)).map(value=>{assert.match(value,/^https:\/\/[a-z0-9.-]+$/,name+' '+value);return value.slice(8);});
  const same=(a,b)=>a.length===b.length&&[...a].sort().join()===[...b].sort().join();
  // Each statement in the prompt is tied to the directive that makes it true.
  const claims=[
    // Only listed https hosts: no server of the author's, and no socket address at all.
    [/fetch、XMLHttpRequest、WebSocket 都会失败/,()=>same(hosts('connect-src'),[...LIBRARY_HOSTS,...ASSET_HOSTS])],
    [new RegExp('库、样式、字体和数据文件可以来自 '+LIBRARY_HOSTS.join('、').replaceAll('.','\\.')+'；'),()=>same(hosts('script-src'),LIBRARY_HOSTS)&&same(hosts('style-src'),[...LIBRARY_HOSTS,FONT_HOSTS.style])],
    [new RegExp('在线字体可以用 Google Fonts（'+[FONT_HOSTS.style,FONT_HOSTS.files].join('、').replaceAll('.','\\.')+'）'),()=>same(hosts('font-src'),[...LIBRARY_HOSTS,FONT_HOSTS.files])],
    [new RegExp('图片、音频和数据文件还可以来自 '+ASSET_HOSTS.join('、').replaceAll('.','\\.')+'。其他网址一律加载不到'),()=>same(hosts('img-src'),[...LIBRARY_HOSTS,...ASSET_HOSTS])&&same(hosts('media-src'),[...LIBRARY_HOSTS,...ASSET_HOSTS])],
    [/运行时加载代码也只能来自上面的公共库地址（<script src>、import、动态 import\(\) 都一样）/,()=>same(hosts('script-src'),LIBRARY_HOSTS)],
    [/Web Worker、Service Worker 都不行/,()=>directives['child-src'].join()==="'none'"&&!('worker-src' in directives)],
    [/IndexedDB 和 cookie 一访问就报错/,()=>!directives.sandbox.includes('allow-same-origin')],
    // The page that runs the work gives it localStorage and sessionStorage, and reports localStorage for saving.
    [/存档用 localStorage：TryMe 会让它跟着玩家的账号保存/,()=>{const sdk=gameDocument('','https://tryme.example');return sdk.includes("expose('localStorage',local.view)")&&sdk.includes("send('save',null,{data:out})");}],
    [/sessionStorage 可以用，但不会保存/,()=>gameDocument('','https://tryme.example').includes("expose('sessionStorage',session.view)")],
    [new RegExp('整份存档不能超过 '+SAVE_MAX_BYTES/1024+' KB'),()=>PROMPT_FACTS.saveKB===SAVE_MAX_BYTES/1024&&Number.isInteger(PROMPT_FACTS.saveKB)],
    [/alert、confirm、prompt 不会弹出/,()=>!directives.sandbox.includes('allow-modals')],
    [/<form> 提交没有反应/,()=>!directives.sandbox.includes('allow-forms')&&directives['form-action'].join()==="'none'"],
    [/不能打开新窗口/,()=>!directives.sandbox.some(value=>value.startsWith('allow-popups')||value.startsWith('allow-top-navigation'))],
    [/不能用 iframe/,()=>directives['child-src'].join()==="'none'"&&directives['default-src'].join()==="'none'"],
    [/图片、字体、音频、视频都转成 data: 地址/,()=>['img-src','font-src','media-src'].every(name=>directives[name].includes('data:'))&&directives['style-src'].includes("'unsafe-inline'")],
  ];
  const zh=publishPrompt('html','zh-CN');
  for(const [statement,holds] of claims){assert.match(zh,statement);assert.equal(holds(),true,String(statement));}
  for(const name of ['folder','github'])for(const [statement] of claims.slice(0,-1))assert.match(publishPrompt(name,'zh-CN'),statement,name);
  // Running text as code and WebAssembly are allowed, so no prompt may still say they are blocked.
  assert(directives['script-src'].includes("'unsafe-eval'")&&directives['script-src'].includes("'wasm-unsafe-eval'"));
  for(const name of PROMPT_SOURCES)for(const locale of ['zh-CN','en'])assert.doesNotMatch(publishPrompt(name,locale),/eval|WebAssembly|不能联网的沙箱|sandbox with no network access/,name+' '+locale);
  // English states the same hosts.
  for(const name of PROMPT_SOURCES){const en=publishPrompt(name,'en');for(const host of [...LIBRARY_HOSTS,FONT_HOSTS.style,FONT_HOSTS.files,...ASSET_HOSTS])assert(en.includes(host),name+' '+host);}
  // A GitHub import is checked more strictly than the sandbox itself, and its prompt says so.
  assert.match(publishPrompt('github','zh-CN'),/从 GitHub 导入时检查得更严：生成的 HTML 里一个外部网址都不能有/);assert.match(publishPrompt('github','en'),/may not contain a single external address/);
  for(const name of PROMPT_SOURCES){const en=publishPrompt(name,'en');assert.match(en,new RegExp('Save with localStorage: TryMe keeps it with the player.s account'));assert(en.includes('under '+SAVE_MAX_BYTES/1024+' KB'),name);assert.doesNotMatch(en,/Nothing can be stored/);}
  assert.deepEqual(directives.sandbox,['allow-scripts','allow-pointer-lock']);
  // The page SDK and the automatic cover and preview behave as described.
  const rules=source('lib/funtrack/rules.mjs'),preview=source('lib/funtrack/preview-interaction.mjs');
  assert.match(rules,/Object\.defineProperty\(window,'funtrack'/);assert.match(rules,/complete:function\(value\)/);assert.match(zh,/window\.funtrack\?\.complete\(\{ score: 分数, label: "一句话结果" \}\)/);
  assert(preview.includes(PROMPT_FACTS.startLabel)&&preview.includes(PROMPT_FACTS.startLabelEnglish.toLowerCase()));
  assert(new RegExp(preview.match(/const allowed=\/(.+)\/i;/)[1],'i').test(PROMPT_FACTS.startLabel)&&new RegExp(preview.match(/const allowed=\/(.+)\/i;/)[1],'i').test(PROMPT_FACTS.startLabelEnglish));
  assert.match(source('lib/funtrack/publish-draft-service.mjs'),new RegExp('waitMs=input\\.waitMs\\?\\?'+PROMPT_FACTS.coverSeconds*1000+'\\b'));
  assert(zh.includes('打开约 '+PROMPT_FACTS.coverSeconds+' 秒后自动截一张图')&&zh.includes('「'+PROMPT_FACTS.startLabel+'」'));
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
  for(const fact of ['64 MiB','256 MiB','32 MiB','5000 项','16 MiB','版本 5–7','v2 或 v3','最多 4 分钟','最多 3 分钟','最多 8 分钟','registry.npmjs.org','LICENSE','package-lock.json','dist/index.html','.env'])assert(zh.includes(fact),fact);
  for(const fact of ['64 MiB','256 MiB','32 MiB','5000 files','16 MiB','version 5–7','v2 or v3','up to 4 minutes','up to 3 minutes','up to 8 minutes','registry.npmjs.org','LICENSE','package-lock.json','dist/index.html','.env'])assert(en.includes(fact),fact);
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
