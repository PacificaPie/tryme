import test from 'node:test';
import assert from 'node:assert/strict';
import {galleryFeatures} from '../public/landing/discover.js';

const id='670d7657-72f4-47f4-816b-32e09f821234';
const published={id,name:'末班检票',desc:'核对证件，登上末班车。',authorName:'Bingo',coverUrl:'/api/public/works/'+id+'/cover'};

test('Discover pairs the curated slot and English copy with current public metadata',()=>{
  const list=galleryFeatures([published,published]);
  assert.equal(list.length,1);
  const [item]=list;
  assert.equal(item.slot,'slipway');
  assert.equal(item.id,id);
  assert.equal(item.zh,published.name);
  assert.equal(item.note,published.desc);
  assert.equal(item.author,published.authorName);
  assert.equal(item.cover,published.coverUrl);
  assert.equal(item.en,'Last Train Check');
  assert.match(item.summary,/train/);
});

test('a missing, renamed, uncurated or mismatched work keeps the bundled example',()=>{
  for(const works of [undefined,{},[],[null],[{...published,name:'New title'}],[{...published,id:'someone-else'}],
    [{...published,coverUrl:''}],[{...published,coverUrl:'/api/public/works/another/cover'}],
    [{...published,coverUrl:'https://example.org/cover.jpg'}],[{...published,desc:null}]]){
    assert.deepEqual(galleryFeatures(works),[]);
  }
});
