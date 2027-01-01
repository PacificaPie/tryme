import test from 'node:test';
import assert from 'node:assert/strict';
import {browseMode,pickSlides} from '../public/pc-browse.js';
import {tagsFor,pcSurface,recent,recordPlay,likesOrder,recordLike} from '../public/pc-gallery.js';
import {artwork,arrangeArt} from '../public/pc-art.js';
import {cropLayout} from '../public/pc-profile.js';

test('desktop only takes over supported browse routes, leaving advanced filters and deep links intact',()=>{
  const mode=q=>browseMode(new URLSearchParams(q));
  assert.equal(mode(''),'home');
  assert.equal(mode('category=game&view=all'),'games');
  assert.equal(mode('view=recent'),'recent');
  for(const query of ['q=hello','category=website','category=game&page=2','sort=newest','type=cards','following=1','view=all']){
    assert.equal(mode(query),'',query);
  }
  for(const path of ['/feed','/work/id','/author/id','/favorites','/card/id','/cards/ff1335b0-be23-44bc-89c3-063cc963dba4'])assert.ok(pcSurface(path));
  for(const path of ['/cards/me','/publish','/studio/works'])assert.equal(pcSurface(path),'');
});

test('featured slots honor the server selection and never inject absent works',()=>{
  const list=Array.from({length:10},(_,i)=>({id:String(i)}));
  assert.deepEqual(pickSlides([],[]),[]);
  assert.deepEqual(pickSlides([list[9],list[1]],list).map(w=>w.id),['9','1','0','2','3','4','5']);
  assert.deepEqual(tagsFor({name:'双人塔防'}),[3,4]);
  assert.deepEqual(tagsFor({name:'Untitled'}),[]);
});

test('editorial order does not displace server pins, new titles or page boundaries',()=>{
  const works=Array.from(artwork.keys(),id=>({id}));
  const fresh={id:'fresh'};
  const batch=[works[4],fresh,works[6],works[20]];
  assert.deepEqual(arrangeArt(batch,'games',[works[6]]),[works[20],fresh,works[6],works[4]]);
  assert.deepEqual(arrangeArt(batch,'games',batch),batch);
  assert.deepEqual(arrangeArt([works[26],fresh,works[36]],'home'),[works[36],fresh,works[26]]);
  assert.deepEqual(batch,[works[4],fresh,works[6],works[20]]);
});

test('recent plays keep only game IDs, deduplicate, limit and isolate accounts',t=>{
  const store=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)
  }});
  t.after(()=>delete globalThis.localStorage);
  for(let i=0;i<61;i++)recordPlay('owner',{id:String(i),category:'game'});
  recordPlay('owner',{id:'30',category:'game'});
  recordPlay('owner',{id:'web',category:'website'});
  assert.equal(recent('owner').length,60);
  assert.deepEqual(recent('owner').slice(0,2),['30','60']);
  assert.equal(recent('owner').includes('0'),false);
  assert.deepEqual(recent('guest'),[]);
  recordLike('owner','1',true);
  recordLike('owner','3',true);
  recordLike('owner','1',true);
  assert.deepEqual(likesOrder('owner'),['1','3']);
  assert.deepEqual(likesOrder('guest'),[]);
  recordLike('owner','1',false);
  assert.deepEqual(likesOrder('owner'),['3']);
  for(const key of store.keys())store.set(key,'unreadable');
  assert.deepEqual(recent('owner'),[]);
});

test('wide, portrait and low resolution covers keep their aspect ratio and remain visible',()=>{
  for(const aspect of [.16,.65,1,1.5,2.6,6])for(const fit of [true,false])for(const pan of [-1,0,1]){
    const box=cropLayout({aspect,fx:.55,fy:.46,small:false},null,{panX:pan,panY:pan,magnify:1,fit});
    assert.ok(Math.abs(box.width/box.height-aspect)<1e-8);
    assert.ok(box.left<1&&box.top<1&&box.left+box.width>0&&box.top+box.height>0);
    if(fit)assert.ok(box.height<=1&&box.width<=1);
  }
  assert.equal(cropLayout({aspect:1,small:true},null,{magnify:1,panX:0,panY:0}).contain,true);
});
