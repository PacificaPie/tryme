import test from 'node:test';
import assert from 'node:assert/strict';
import {COVER_MAX_BYTES,PUBLICATION_MAX_BYTES,HTML_MAX_BYTES} from '../lib/funtrack/limits.mjs';
import {COVER_MAX_BYTES as CLIENT_MAX,coverFileError} from '../public/cover-rules.js';
import {COVER_MAX_BYTES as AI_MAX,fitCoverFile} from '../public/publish-ai.js';
import {AVATAR_MAX_BYTES,PORTRAIT_MAX_BYTES} from '../lib/funtrack/avatar-rules.mjs';
import {fixture,html,handleAPI} from './helpers/router-fixture.mjs';
const image=size=>{const bytes=new Uint8Array(size);bytes.set([137,80,78,71,13,10,26,10]);return new File([bytes],'cover.png',{type:'image/png'});};
test('4 MiB is inclusive across browser and AI output; avatar limit stays independent',async()=>{
 assert.equal(COVER_MAX_BYTES,4194304);assert.equal(CLIENT_MAX,COVER_MAX_BYTES);assert.equal(AI_MAX,COVER_MAX_BYTES);assert.equal(AVATAR_MAX_BYTES,4194304);assert.equal(PORTRAIT_MAX_BYTES,2097152);
 for(const size of [2*1024*1024+1,COVER_MAX_BYTES-1,COVER_MAX_BYTES]){const file=image(size);assert.equal(coverFileError(file),'');assert.equal(await fitCoverFile(file,{decode(){assert.fail('already fits');}}),file);}
 assert.match(coverFileError(image(COVER_MAX_BYTES+1)),/4 MiB/);assert(PUBLICATION_MAX_BYTES>HTML_MAX_BYTES+COVER_MAX_BYTES);
});
test('real multipart routes accept 4 MiB covers on drafts, initial publish, versions and work edits',async t=>{
 const f=fixture(t,{prepublish:true,autoCover:true,externalCover:true,autoPreview:true}),bytes=html('cover boundary');
 const draftForm=new FormData();draftForm.set('id',crypto.randomUUID());draftForm.set('source','html');draftForm.set('file',new File([bytes],'game.html',{type:'text/html'}));draftForm.set('cover',image(COVER_MAX_BYTES));
 const draft=await f.api('/api/publish-drafts',{method:'POST',body:draftForm});assert.equal(draft.status,200,JSON.stringify(draft));
 const result=await f.publish({bytes,extra:{draftId:draft.id,coverChoice:'manual',videoChoice:'skip',cover:image(COVER_MAX_BYTES)}});assert.equal(result.status,201,JSON.stringify(result));
 const id=result.work.id,oldObjects=new Map(f.objects);
 const version=new FormData();version.set('file',new File([html('v2')],'v2.html',{type:'text/html'}));version.set('expectedRevision','1');version.set('releaseNotes','updated');version.set('cover',image(COVER_MAX_BYTES));
 assert.equal((await f.api('/api/works/'+id+'/versions',{method:'POST',body:version})).status,201);
 const edit=new FormData();edit.set('name','New title');edit.set('desc','New description');edit.set('expectedRevision','2');edit.set('cover',image(COVER_MAX_BYTES));
 const edited=await f.api('/api/works/'+id,{method:'PATCH',body:edit});assert.equal(edited.status,200,JSON.stringify(edited));
 for(const [key,value] of oldObjects)assert.deepEqual(f.objects.get(key),value,'historical objects preserved');
 for(const table of ['ft_publish_captures','ft_auto_cover_jobs','ft_video_preview_jobs','ft_cover_review_jobs'])assert.equal(f.count(table),0,table);
 edit.set('expectedRevision','3');edit.set('cover',image(COVER_MAX_BYTES+1));const over=await f.api('/api/works/'+id,{method:'PATCH',body:edit});assert.equal(over.status,413);assert.equal(over.error.code,'COVER_TOO_LARGE');assert.match(over.error.message,/4 MiB/);
 version.set('expectedRevision','3');version.set('cover',image(COVER_MAX_BYTES+1));assert.equal((await f.api('/api/works/'+id+'/versions',{method:'POST',body:version})).error.code,'COVER_TOO_LARGE');
 draftForm.set('id',crypto.randomUUID());draftForm.set('cover',image(COVER_MAX_BYTES+1));assert.equal((await f.api('/api/publish-drafts',{method:'POST',body:draftForm})).error.code,'COVER_TOO_LARGE');
 const tooBig=await f.publish({bytes:html('overflow'),extra:{cover:image(COVER_MAX_BYTES+1)}});assert.equal(tooBig.error.code,'COVER_TOO_LARGE');
});
test('the cover hint and size error name the limit in MiB without a byte count, in both languages',async()=>{
 const {COVER_UPLOAD_HINT,COVER_SIZE_ERROR}=await import('../public/cover-rules.js');const {t,setLocale}=await import('../public/i18n.js');
 assert.equal(COVER_UPLOAD_HINT,'PNG、JPG 或 WebP，最大 4 MiB。');
 assert.equal(COVER_SIZE_ERROR,'封面不能超过 4 MiB，请重新选择图片。');
 assert.equal(coverFileError(image(COVER_MAX_BYTES+1)),COVER_SIZE_ERROR);
 setLocale('en');try{assert.equal(t(COVER_UPLOAD_HINT),'PNG, JPG or WebP, up to 4 MiB.');assert.equal(t(COVER_SIZE_ERROR),'The cover exceeds 4 MiB. Choose another image.');}finally{setLocale('zh-CN');}
});
