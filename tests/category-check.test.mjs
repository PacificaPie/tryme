import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestCategory,categoryMismatch} from '../public/category-check.js';

const page=(body,head='')=>`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>作品</title>${head}</head><body>${body}</body></html>`;
const prose=count=>Array.from({length:count},(_,index)=>`<p>${index+1}. 沿着河走到尽头，有一家只在周三开门的旧书店。老板说地图不是用来找路的，是用来记住迷过的路。</p>`).join('');

const samples={
  snake:page(`<canvas id="c" width="400" height="400"></canvas><div>得分：<b id="s">0</b> 最高分 <b id="h">0</b></div><button id="r">再来一次</button>
    <script>const c=document.getElementById('c').getContext('2d');let snake=[{x:5,y:5}],dir={x:1,y:0},score=0;
    addEventListener('keydown',e=>{if(e.code==='ArrowUp')dir={x:0,y:-1};if(e.code==='ArrowDown')dir={x:0,y:1};});
    function loop(){c.clearRect(0,0,400,400);if(dead){alert('游戏结束');}requestAnimationFrame(loop);}loop();</script>`),
  platformer:page(`<script>const config={type:Phaser.AUTO,width:800,height:600,scene:{preload,create,update}};const game=new Phaser.Game(config);
    function update(){if(cursors.left.isDown)player.setVelocityX(-160);if(lives<=0){this.add.text(300,250,'GAME OVER');}}</script>`),
  quiz:page(`<h1>成语闯关</h1><p>第 1 关 · 得分 <b>0</b></p><div id="options"></div><button>开始游戏</button><p hidden>通关！再玩一次</p>
    <script>let level=1,score=0;document.querySelector('button').onclick=()=>{score+=10;if(level>10)win();};</script>`),
  portfolio:page(`<nav><a href="#works">作品</a><a href="#notes">手记</a><a href="#about">关于我</a></nav><header><h1>把走过的路，折成一张纸。</h1></header>
    <section id="works"><h2>作品集</h2>${prose(6)}</section><section id="notes"><h2>手记</h2>${prose(8)}</section><section id="about"><h2>关于我</h2><p>独立开发者。联系方式：<a href="mailto:a@example.com">邮件</a></p></section><footer>© 2026 版权所有</footer>`),
  landing:page(`<header><nav><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="https://example.com/blog">Blog</a></nav></header><main><section><h1>Ship faster</h1><canvas id="hero"></canvas></section>
    <section id="features"><h2>Features</h2>${prose(5)}</section><section id="pricing"><h2>Pricing</h2>${prose(4)}</section><section><h2>Our team</h2>${prose(4)}</section></main><footer>Contact us · All rights reserved</footer>
    <script>const ctx=document.getElementById('hero').getContext('2d');(function draw(){ctx.fillRect(0,0,1,1);requestAnimationFrame(draw)})();</script>`),
  particles:page(`<canvas id="c"></canvas><p>在窗上划一划</p><script>var c=document.getElementById('c'),x=c.getContext('2d'),drops=[];c.onpointermove=e=>drops.push({x:e.clientX,y:e.clientY});
    (function loop(){x.fillRect(0,0,c.width,c.height);requestAnimationFrame(loop)})();</script>`),
  shaderToy:page(`<canvas id="gl"></canvas><label>速度 <input type="range" id="speed"></label><label>颜色 <input type="color" id="tint"></label>
    <script>const gl=document.getElementById('gl').getContext('webgl');const frag='void main(){gl_FragColor=vec4(1.0);}';function frame(){gl.drawArrays(gl.TRIANGLES,0,3);requestAnimationFrame(frame);}frame();</script>`),
  synth:page(`<h1>小小合成器</h1><input type="range" id="freq"><select id="wave"><option>sine</option></select><button>播放</button>
    <script>const ctx=new AudioContext();document.querySelector('button').onclick=()=>{const o=ctx.createOscillator();o.connect(ctx.destination);o.start();};</script>`),
  calculator:page(`<h1>房贷计算器</h1><input id="a"><input id="b"><button>计算</button><p id="out"></p><script>document.querySelector('button').onclick=()=>{out.textContent=a.value*b.value;};</script>`),
  bare:page('<button>点我</button>'),
};

test('typical works are recognised as games or websites; interactive pieces are scored but never suggested',()=>{
  // 可交互趣味作品 is retired (PM 组会 2026-12-05): toy-like pages still score as `other`, and get no suggestion.
  for(const name of ['particles','shaderToy','synth']){const result=suggestCategory(samples[name]);assert.equal(result.suggestion,null,name);assert(result.scores.other>=3&&result.scores.other>result.scores.game,name+': '+JSON.stringify(result.scores));}
  const expected={snake:'game',platformer:'game',quiz:'game',portfolio:'website',landing:'website'};
  for(const [name,category] of Object.entries(expected)){
    const result=suggestCategory(samples[name]);
    assert.equal(result.suggestion,category,`${name}: ${JSON.stringify(result.scores)}`);
    assert(result.reasons.length>=1&&result.reasons.length<=3,name+' explains itself in at most three reasons');
    for(const reason of result.reasons)assert.match(reason,/[一-鿿]/,'Reasons are plain Chinese message keys');
  }
});

test('too little evidence, or a close call, suggests nothing',()=>{
  for(const name of ['calculator','bare'])assert.equal(suggestCategory(samples[name]).suggestion,null,name+': '+JSON.stringify(suggestCategory(samples[name]).scores));
  for(const value of ['',null,undefined,42,{},[],'<<<>>>','just words, no markup at all'])assert.deepEqual(suggestCategory(value).suggestion,null,String(value));
  assert.deepEqual(suggestCategory('').scores,{website:0,game:0,other:0});
});

test('a decorative animation does not turn a site into a game, and code full of words does not turn a game into a site',()=>{
  assert.equal(suggestCategory(samples.landing).suggestion,'website');
  const wordy=samples.snake.replace('<script>',`<script>const strings=${JSON.stringify(prose(40))};`);
  assert.equal(suggestCategory(wordy).suggestion,'game','Text inside scripts is not prose');
  const withImage=samples.snake.replace('<canvas',`<img src="data:image/png;base64,${'A'.repeat(200000)}"><canvas`);
  assert.equal(suggestCategory(withImage).suggestion,'game','Embedded data is ignored');
});

test('the publish page is told only when the chosen category clearly disagrees with the file',()=>{
  assert.deepEqual(categoryMismatch(samples.snake,'game'),null);assert.deepEqual(categoryMismatch(samples.portfolio,'website'),null);assert.deepEqual(categoryMismatch(samples.particles,'other'),null);
  const gameAsSite=categoryMismatch(samples.snake,'website');assert.equal(gameAsSite.suggestion,'game');assert(gameAsSite.reasons.includes('有键盘操作'));
  assert.equal(categoryMismatch(samples.portfolio,'game').suggestion,'website');
  // The retired category is never suggested, and an old choice of it is never questioned.
  assert.equal(categoryMismatch(samples.platformer,'other'),null);assert.equal(categoryMismatch(samples.shaderToy,'game'),null);assert.equal(categoryMismatch(samples.shaderToy,'website'),null);
  // Nothing to say about unclear files or unknown categories; the creator's choice stands.
  for(const chosen of ['website','game','other'])assert.equal(categoryMismatch(samples.calculator,chosen),null);
  for(const chosen of [undefined,'','html','all'])assert.equal(categoryMismatch(samples.snake,chosen),null);
});

// Each scan takes well under half a second on its own. The bound only has to tell that apart from a
// runaway match, and must hold on a busy shared runner where everything is several times slower.
const BOUND_MS=12000;
test('a large bundle is scanned in bounded time and hostile markup cannot stall it',()=>{
  const bundle=samples.snake.replace('</script>',';const data="'+'x'.repeat(14*1024*1024)+'";</script>');
  let started=performance.now();assert.equal(suggestCategory(bundle).suggestion,'game');assert(performance.now()-started<BOUND_MS,'16 MiB class input');
  const hostile=page('<'.repeat(200000)+'a href="#x'.repeat(50000)+'<script>'.repeat(20000));
  started=performance.now();suggestCategory(hostile);assert(performance.now()-started<BOUND_MS,'Unclosed tags do not cause runaway matching');
});
