import test from 'node:test';
import assert from 'node:assert/strict';
import {phoneGame,phoneQuery} from '../public/phone-hall.js';
import {tagsFor} from '../public/pc-gallery.js';

test('phone hall admits only explicitly supported games, including in global lists',()=>{
  const games=['both','mobile','desktop',null,undefined,'unknown'].map(devices=>({category:'game',devices}));
  assert.deepEqual([...games,null,{category:'website',devices:'both'}].filter(phoneGame),games.slice(0,2));
});

test('phone deep links share the desktop mood order and keep searches global',()=>{
  const read=q=>phoneQuery(new URLSearchParams(q));
  assert.deepEqual(read('category=game&view=all&mood=5&sort=likes'),{mode:'games',q:'',mood:5,order:'likes'});
  assert.equal(read('category=game&mood=7').mood,0);
  assert.equal(read('view=all&mood=-1').mood,0);
  assert.equal(read('view=recent').mode,'recent');
  assert.deepEqual(read('q=%20abc%20&mood=1&category=game&sort=likes'),{mode:'search',q:'abc',mood:0,order:'recommended'});
  assert.equal(read('').mode,'home');
  const legacy=Object.freeze({name:'塔防',category:'game',devices:'both'});
  assert.deepEqual(tagsFor(legacy),[3]);
  assert.deepEqual(tagsFor({...legacy,gameplay:'party'}),[4]);
  assert.deepEqual(tagsFor({...legacy,name:'未标注'}),[]);
});
