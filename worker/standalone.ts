import { expireReach } from '../lib/funtrack/site-reach.mjs';
import { cleanupSms } from '../lib/funtrack/sms-auth.mjs';
import {createStorageBudget} from '../lib/funtrack/storage-budget.mjs';
import { createPublishDraftService } from '../lib/funtrack/publish-draft-service.mjs';
import { createLargeUploadService } from '../lib/funtrack/large-upload-service.mjs';
import handler from 'vinext/server/fetch-handler';
import { createClerkClient } from '@clerk/backend';
import { createStandaloneHandler } from '../lib/funtrack/standalone-auth.mjs';
import { createCoverDraftService } from '../lib/funtrack/cover-draft-service.mjs';
import { createCoverReviewService } from '../lib/funtrack/cover-review-service.mjs';
import { captureExternalCover } from '../lib/funtrack/external-cover-capture.mjs';
import { createAutoCoverService } from '../lib/funtrack/auto-cover-service.mjs';
import { captureHostedHTML } from '../lib/funtrack/auto-cover-capture.mjs';
import { createVideoPreviewService } from '../lib/funtrack/video-preview-service.mjs';
import { captureVideoPreview } from '../lib/funtrack/video-preview-capture.mjs';
import { createAgentHandoffService } from '../lib/funtrack/agent-handoff-service.mjs';
import { retainPublishCapture, retainAgentUpload } from '../lib/funtrack/publish-capture-lifetime.mjs';

// This entry is selected only by the standalone build. The Sites Worker remains
// unchanged and retains its platform-owned authentication and resource bindings.
export default {
  async scheduled(_controller: ScheduledController, env: Cloudflare.Env) {
    const bindings=env as unknown as { DB: D1Database; BUCKET: R2Bucket; BROWSER?: Fetcher; FUNTRACK_AUTO_COVER_ENABLED?: string; FUNTRACK_VIDEO_PREVIEW_ENABLED?: string; FUNTRACK_COVER_REVIEW_ENABLED?: string };
    if(new Date().getUTCMinutes()===0)try{await cleanupSms(bindings.DB);}catch{console.warn('Expired SMS session cleanup deferred.');}
    if(new Date().getUTCMinutes()%5===0)try{await expireReach(bindings.DB);}catch{console.warn('Site statistics cleanup deferred.');}
    const storageBudget=createStorageBudget({db:()=>bindings.DB,bucket:()=>bindings.BUCKET,env:()=>env});
    try { await storageBudget.cleanup(); } catch { console.warn('Storage accounting cleanup deferred.'); }
    if(storageBudget.enabled()&&new Date().getUTCMinutes()%15===0)try{const u=await storageBudget.usage();const ratio=Math.max(u.storage/Math.max(1,u.storageLimit),u.daily/Math.max(1,u.dailyLimit));if(ratio>=0.7)console.warn('Upload capacity threshold',JSON.stringify({...u,threshold:ratio>=1?100:ratio>=0.85?85:70}));}catch{console.warn('Upload capacity read unavailable.');}
    const uploads=createLargeUploadService({db:()=>bindings.DB,bucket:()=>bindings.BUCKET,env:()=>env} as any);
    try { await uploads.cleanup(); } catch { console.warn('Upload cleanup deferred; reservations retained.'); }
    const drafts=createCoverDraftService({db:()=>bindings.DB,bucket:()=>bindings.BUCKET,putObject:storageBudget.put,configured:()=>false,capture:async()=>{},bodyJSON:async()=>({})});
    try { await drafts.cleanup(); } catch { console.warn('Draft cover cleanup deferred.'); }
    const mediaDrafts=createPublishDraftService({db:()=>bindings.DB,bucket:()=>bindings.BUCKET} as any);
    try { await mediaDrafts.cleanup(); } catch { console.warn('Private media cleanup deferred.'); }
    const agentHandoffs=createAgentHandoffService({db:()=>bindings.DB,bucket:()=>bindings.BUCKET,enabled:()=>true} as any);
    try { await agentHandoffs.cleanup(); } catch { console.warn('Agent handoff cleanup deferred.'); }
    const covers=createAutoCoverService({db:()=>bindings.DB,bucket:()=>bindings.BUCKET,putObject:storageBudget.put,configured:()=>bindings.FUNTRACK_COVER_REVIEW_ENABLED!=='1'&&bindings.FUNTRACK_AUTO_COVER_ENABLED==='1'&&typeof bindings.BROWSER?.fetch==='function',capture:(html:string)=>captureHostedHTML(bindings.BROWSER,html)});
    try { await covers.processPending(); } catch { console.warn('Automatic cover job unavailable; publication remains available.'); }
    const external=createCoverReviewService({db:()=>bindings.DB,bucket:()=>bindings.BUCKET,putObject:storageBudget.put,configured:()=>bindings.FUNTRACK_COVER_REVIEW_ENABLED==='1'&&typeof bindings.BROWSER?.fetch==='function',capture:(content:string,options:{source:string;waitMs:number})=>options.source==='html'?captureHostedHTML(bindings.BROWSER,content,{settleMs:options.waitMs}):captureExternalCover(bindings.BROWSER,content,options)});
    try { await external.processPending(); } catch { console.warn('External cover job unavailable; publication remains available.'); }
    const previews=createVideoPreviewService({db:()=>bindings.DB,bucket:()=>bindings.BUCKET,putObject:storageBudget.put,configured:()=>bindings.FUNTRACK_VIDEO_PREVIEW_ENABLED==='1'&&typeof bindings.BROWSER?.fetch==='function',capture:(html:string)=>captureVideoPreview(bindings.BROWSER,html)});
    try { await previews.processPending(); } catch { console.warn('Automatic preview job unavailable; publication remains available.'); }
  },
  fetch: createStandaloneHandler({
    fetch: (request: Request, env: Cloudflare.Env, ctx: ExecutionContext) => retainAgentUpload(request, ctx, retainPublishCapture(request, ctx, handler.fetch(request, env, ctx))),
    createClerkClient,
  }),
};
