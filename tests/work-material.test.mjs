import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {workMaterial,materialIsEmpty,MATERIAL_MAX} from '../public/work-material.js';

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
    assert(!materialIsEmpty(workMaterial(readFileSync(new URL(file,dir),'utf8'))),file);
  }
});
