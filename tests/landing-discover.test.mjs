import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/router-fixture.mjs';
import {landingPicks} from '../public/landing/selection.js';
import {reviewedText} from '../public/work-localization.js';
import {galleryFeatures} from '../public/landing/discover.js';

const id='670d7657-72f4-47f4-816b-32e09f821234';
const published={id,category:'game',name:'末班检票',desc:'核对证件，盯住乘客的破绽，别让冒名者登上末班车。',authorName:'Bingo',coverUrl:'/api/public/works/'+id+'/cover'};

test('Discover pairs the curated slot and English copy with current public metadata',async()=>{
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
  assert.match(await reviewedText('desc',item.note),/train/);
});

test('a missing, renamed, uncurated or mismatched work is omitted from Discover',()=>{
  for(const works of [undefined,{},[],[null],[{...published,category:'website'}],[{...published,name:'New title'}],[{...published,id:'someone-else'}],
    [{...published,coverUrl:''}],[{...published,coverUrl:'/api/public/works/another/cover'}],
    [{...published,coverUrl:'https://example.org/cover.jpg'}],[{...published,desc:null}]]){
    assert.deepEqual(galleryFeatures(works),[]);
  }
});

test('the landing shelf only returns eligible picks, independent of newest-page limits',async t=>{
  const f=fixture(t);
  const path='/api/public/discover?shelf=landing';
  for(const [,id,name,en] of landingPicks){
    assert.equal(await reviewedText('name',name),en);
    const {versionId}=f.seed({id,at:'2020-01-01T00:00:00.000Z'});
    f.database.prepare('UPDATE ft_works SET name=? WHERE id=?').run(name,id);
    f.database.prepare('UPDATE ft_work_versions SET cover_key=?,cover_mime=? WHERE id=?').run('sample.png','image/png',versionId);
  }
  for(let n=0;n<50;n++)f.seed({at:'2021-01-01T00:00:00.000Z'});
  const ids=landingPicks.map(([,id])=>id);
  assert.equal(new Set(ids).size,7);
  const read=async()=>{
    const page=await f.api(path);
    assert.equal(page.status,200);
    assert(page.works.every(w=>!('authorId' in w || 'versionId' in w || 'url' in w)));
    return galleryFeatures(page.works).map(w=>w.id);
  };
  assert.deepEqual(await read(),ids);
  await f.discovery(ids[0],'hide');
  f.database.prepare('UPDATE ft_works SET archived_at=? WHERE id=?').run('2022-01-01',ids[1]);
  const op=f.database.prepare("INSERT INTO ft_work_operations(work_id,revision,hidden,excluded,boost,updated_at) VALUES(?,1,?,?,0,'2022-01-01')");
  op.run(ids[2],1,0);
  op.run(ids[3],0,1);
  assert.deepEqual(await read(),ids.slice(4));
  assert.equal((await f.api(path+'&author=anyone')).status,422);
  assert.equal(f.count('ft_events'),0);
});
