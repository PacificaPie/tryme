// Seed retained jobs for legacy-media compatibility tests. Publishing no longer
// enqueues these jobs; these suites exercise jobs that existed before that change.
import {fixture as routerFixture,OWNER} from './router-fixture.mjs';
import {createAutoCoverService} from '../../lib/funtrack/auto-cover-service.mjs';
import {createCoverReviewService} from '../../lib/funtrack/cover-review-service.mjs';
import {createVideoPreviewService} from '../../lib/funtrack/video-preview-service.mjs';
export {OWNER,OTHER,html,handleAPI} from './router-fixture.mjs';
export function fixture(t,options={}){
 const f=routerFixture(t,options),deps={db:()=>f.db,bucket:()=>f.bucket,configured:()=>true};
 const services=[options.autoCover&&!options.externalCover&&createAutoCoverService(deps),options.externalCover&&createCoverReviewService(deps),options.autoPreview&&createVideoPreviewService(deps)].filter(Boolean);
 for(const method of ['publish','version']){
  const original=f[method];f[method]=async(...args)=>{const result=await original(...args),work=result.work||(method==='version'&&result.status===201?(await f.get(args[0])).work:null);if(work){for(const s of services)try{await s.enqueue(work.id,work.versionId,work.authorId||OWNER);}catch{/* legacy schema fixtures deliberately omit queue tables */}}return result;};
 }
 return f;
}
