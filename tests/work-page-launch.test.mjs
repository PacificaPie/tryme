import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {playWording,opensInline} from '../public/play-wording.js';
import {WORK_CATEGORIES} from '../public/work-categories.js';
import {t,setLocale} from '../public/i18n.js';
import '../public/site.messages.js';

const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');

test('only a platform-hosted website opens by itself; external links and other categories do not',()=>{
  assert.equal(opensInline({source:'html',category:'website'}),true);
  for(const work of [{source:'url',category:'website'},{source:'html',category:'game'},{source:'html',category:'other'},{source:'html'},{category:'website'},null,undefined])
    assert.equal(opensInline(work),false,JSON.stringify(work));
});

test('every category has its own complete wording, and a missing or unknown category reads as an interactive piece',()=>{
  const keys=['start','loading','exit','failed','ended','again'];
  for(const {id} of WORK_CATEGORIES){
    const wording=playWording(id);assert.deepEqual(Object.keys(wording).sort(),[...keys].sort(),id);
    for(const key of keys)assert.equal(typeof wording[key],'string',`${id}.${key}`);
  }
  assert.equal(playWording('game').start,'开始试玩');assert.equal(playWording('other').start,'开始体验');
  assert.notEqual(playWording('game').start,playWording('other').start);assert.notEqual(playWording('game').exit,playWording('other').exit);
  assert.equal(playWording('website').exit,'','A website has no cover to go back to');
  for(const unknown of [undefined,null,'','html','toString','constructor'])assert.equal(playWording(unknown),playWording('other'),String(unknown));
});

test('every wording string is translated',t0=>{
  setLocale('en');t0.after(()=>setLocale('zh-CN'));
  for(const {id} of WORK_CATEGORIES)for(const [key,source] of Object.entries(playWording(id))){
    if(!source)continue;
    assert.notEqual(t(source),source,`${id}.${key} "${source}" has no English text`);
  }
});

test('the work page opens a hosted website straight into the frame and keeps the explicit start for everything else',()=>{
  const page=site.slice(site.indexOf('async function renderWork('),site.indexOf('function publicationHelpers('));
  assert.match(page,/const inline=opensInline\(work\);/);
  assert.match(page,/if\(inline\)startGame\(work,\{auto:true\}\);\n\s*else if\(autoPlay&&r\.params\.get\('play'\)==='1'&&work\.source==='html'\)startGame\(work\);/);
  assert.match(page,/<div class="work-launch"\$\{inline\?' hidden':''\}>/,'The start control of a website stays hidden unless opening fails');
  assert.match(page,/t\(playWording\(work\.category\)\.start\)/);
  assert.match(page,/work\.source==='url'\?`<a class="button primary play-launch"[^`]*target="_blank"/,'An external-link work keeps its outbound link');
  assert.match(page,/data-work-category="\$\{esc\(work\.category\|\|'other'\)\}"/);
  assert.doesNotMatch(page,/work-pinned">[^<]*work\.version/,'The pinned notice no longer prints a version number');
});

test('the frame toolbar shows the title only; a website has no exit control and is not scrolled into view',()=>{
  const start=site.slice(site.indexOf('async function startGame('),site.indexOf('function restoreGameCover('));
  assert.match(start,/async function startGame\(work,\{auto=false\}=\{\}\)/);
  assert.match(start,/<span class="game-title">\$\{workText\('name',work\.name,esc\)\}<\/span>/);assert.doesNotMatch(start,/game-title">[^<]*work\.version/);
  assert.match(start,/\$\{auto\?'':`<button class="button quiet small" id="exit-game" type="button">\$\{t\(wording\.exit\)\}<\/button>`\}/);
  assert.match(start,/id="expand-game"[^>]*hidden>\$\{t\("全屏"\)\}<\/button>/,'Full screen stays for every kind of work');
  assert.match(start,/if\(auto\)\$\$\('\.work-launch'\)\.forEach\(launch=>\{launch\.hidden=true;\}\);\n\s*else area\.scrollIntoView\(/);
  assert.match(start,/catch\(error\)\{if\(originRoute===routeNumber\)\{[^\n]*notify\(error\.message\);[^\n]*b\.hidden=false;[^\n]*\$\$\('\.work-launch'\)\.forEach\(launch=>\{launch\.hidden=false;\}\);/,'A failed automatic opening brings the start control out');
  assert.match(start,/sandbox="allow-scripts allow-pointer-lock"/,'The sandbox of the frame is unchanged');
});

test('a website that arrives while another start is settling is opened afterwards, if its page is still showing',()=>{
  const start=site.slice(site.indexOf('async function startGame('),site.indexOf('function restoreGameCover('));
  assert.match(start,/if\(startPending\)\{\s*if\(auto\|\|\(!phoneHeader\.matches&&startPending\.route!==routeNumber\)\)queuedStart=\{work,route:routeNumber,auto\};\s*return;\s*\}/,'Repeated clicks in the same game are ignored while another desktop visit can queue its own start');
  assert.match(start,/finally\{startPending=false;const next=queuedStart;queuedStart=null;if\(next&&next\.route===routeNumber\)void startGame\(next\.work,\{auto:next\.auto\}\);\}/);
  assert.match(start,/queuedStart=null;const previousCover=/,'Starting anything clears an older queued start');
});
