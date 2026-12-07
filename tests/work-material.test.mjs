import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {workMaterial,materialIsEmpty,materialIsThin,MATERIAL_MAX} from '../public/work-material.js';
import {packFolderFiles} from '../public/folder-pack.files.js';

test('a page gives its title, description, visible words and the words inside its code',()=>{
  const html=`<!doctype html><html><head><title>星空 &amp; 连线</title><meta name="description" content="把星星连成星座"><style>.a{color:red}</style></head>
<body><h1>星空连线</h1><!-- 隐藏的注释 --><button>开始</button><canvas id="c"></canvas>
<script>
/* 点击两颗星星把它们连起来 */
const ctx=document.getElementById('c').getContext('2d'); // 画布
const tip="连出完整的星座就过关"; const color='#ff0000'; const url='https://cdn.example.test/a.js';
const key='canvas'; showMessage(\`Game over, try again\`);
</script></body></html>`;
  const m=workMaterial(html);
  assert.equal(m.title,'星空 & 连线');assert.equal(m.description,'把星星连成星座');
  assert.equal(m.text,'星空连线 开始','No script, style, comment or title in the visible words');
  for(const said of ['点击两颗星星把它们连起来','画布','连出完整的星座就过关','Game over, try again'])assert(m.code.includes(said),said);
  for(const code of ['#ff0000','https://cdn.example.test','canvas','2d'])assert(!m.code.split('\n').includes(code),code);
});

test('material is cut to its limits, and an empty page is empty',()=>{
  const m=workMaterial(`<title>${'题'.repeat(500)}</title><p>${'字'.repeat(9000)}</p>`);
  assert.equal(Array.from(m.title).length,MATERIAL_MAX.title);assert.equal(Array.from(m.text).length,MATERIAL_MAX.text);
  assert(materialIsEmpty(workMaterial('')));assert(materialIsEmpty(workMaterial('<div></div><script>let a=1</script>')));
  assert(!materialIsEmpty(workMaterial('<p>你好</p>')));
});

test('the bundled examples all give something to read',()=>{
  const dir=new URL('../public/examples/',import.meta.url);
  for(const file of readdirSync(dir).filter(name=>name.endsWith('.html'))){
    const material=workMaterial(readFileSync(new URL(file,dir),'utf8'));
    assert(!materialIsEmpty(material),file);assert(!materialIsThin(material),file);
  }
});

// The one-line description is not written from a page that says nothing but its own name: the model can only repeat
// what it sees, and "a web page that shows Loading" is worse than an empty field the creator fills in.
test('a page that only shows its title and a loading line is too thin to describe',()=>{
  // luanru.vercel.app as the server reads it (2026-12-06): the whole game is drawn by an outside script.
  const shell='<!doctype html><html><head><title>乱入 GATECRASH</title><script type="module" crossorigin src="/assets/index-D0Yn17Sf.js"></script></head><body><div id="fbanner"><b>乱</b></div><div id="fscr"><p>载入中</p></div></body></html>';
  assert(materialIsThin(workMaterial(shell)));
  for(const material of [{},{title:'My Game',text:'Loading... 0%'},{title:'星空连线',text:'星空连线',description:'星空连线'},{title:'Space Run',text:'Space Run — loading, please wait…'},{title:'小游戏',text:'加载中 50%'}])
    assert(materialIsThin(material),JSON.stringify(material));
  for(const material of [{title:'星空连线',text:'把星星连成星座'},{title:'方块小跑',code:'用方向键躲开方块'},{title:'x',description:'A tiny puzzle'},{title:'Dodge',text:'Use arrow keys'}])
    assert(!materialIsThin(material),JSON.stringify(material));
});

test('a packed folder exposes text from its local script without sending image bytes',async()=>{
  const entries=[['garden/index.html','<title>雨声花园</title><p>选择雨声</p><script src="app.js"></script>'],['garden/app.js','const instruction="点击按钮播放或暂停雨声";']].map(([path,text])=>({path,file:new File([text],path)}));
  const packed=await packFolderFiles(entries,{maxBytes:1000000});assert(packed.file);
  const material=workMaterial(await packed.file.text());assert.equal(material.title,'雨声花园');assert(material.code.includes('点击按钮播放或暂停雨声'));
  assert(!JSON.stringify(material).includes('<script'));
});
