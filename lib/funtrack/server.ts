import {workInbox,consumeInbox,inboxRef,cleanInbox} from './work-inbox.mjs';
import {handleCardHistory,headSQL,historyToken} from './card-history.mjs';
import {draftRef,handleCardDrafts} from './card-drafts.mjs';
import {createHomepageService,selectShelf,deviceCondition} from './homepage-service.mjs';
import { purgeWork, drainPurge } from './archive-purge.mjs';
import {publicReach} from './site-reach.mjs';
import {createOperationsService,OPERATIONS_RECOMMENDABLE} from './operations-service.mjs';
import {runtimeConfig,approveRuntime,runtimeManifest,parseRuntimeHeader,RUNTIME_HEADER_BYTES} from './game-runtime-policy.mjs';
import {createStorageBudget} from './storage-budget.mjs';
import { createFavoriteService } from './favorite-service.mjs';
import { createAiService } from './ai-service.mjs';
import { createLargeUploadService } from './large-upload-service.mjs';
import { createCardFeedService } from './card-feed-service.mjs';
import { createMixedFeedService } from './mixed-feed-service.mjs';
import { createOnboardingService } from './onboarding-service.mjs';
import { createPublishDraftService, publicationChoices } from './publish-draft-service.mjs';
import { createAgentHandoffService } from './agent-handoff-service.mjs';
import { captureVideoPreview } from './video-preview-capture.mjs';
import { createNotificationService } from './notification-service.mjs';
import { env } from 'cloudflare:workers';
import { PUBLICATION_MAX_BYTES, HTML_MAX_BYTES, NAME_MAX, DESC_MAX } from './limits.mjs';
import { createCoverDraftService } from './cover-draft-service.mjs';
import { captureExternalCover } from './external-cover-capture.mjs';
import { createEmbedCheck } from './external-embed.mjs';
import { createPageTitle } from './page-title.mjs';
import { createCoverReviewService } from './cover-review-service.mjs';
import { createAutoCoverService } from './auto-cover-service.mjs';
import { captureHostedHTML } from './auto-cover-capture.mjs';
import { createVideoPreviewService } from './video-preview-service.mjs';
import { handleBuildAPI, handleBuildWorker, getBuildArtifact } from './build-service';
import { resolveGithubHTML } from './github-import.mjs';
import { publicationArtifact } from './publication-artifact.mjs';
import { createVersionService } from './version-service.mjs';
import { createWorkEditService } from './work-edit-service.mjs';
import { createDuplicateService } from './duplicate-service.mjs';
import { createArchiveService, requireActiveWork, archiveConstraint, mineWorkState } from './archive-service.mjs';
import { createDiscoveryService,discoveryJSON,gameDevices,gamePlayChoice,GAME_DISCOVERY,initialDiscovery,DISCOVERY_COLUMNS,DISCOVERY_JOIN,DISCOVERY_ELIGIBLE } from './discovery-service.mjs';
import { createRecommendationService,hotSelection,RECOMMENDATION_VERSION } from './recommendation-service.mjs';
import { metadataId } from './work-metadata.mjs';
import { createPublicSharingService } from './public-sharing.mjs';
import { publicFeedReadRoute } from './public-feed-routes.mjs';
import { guestPlayRoute, guestGameRoute, guestActor } from './guest-play-routes.mjs';
import { createCreatorService } from './creator-service.mjs';
import { safeAvatarURL } from './avatar-rules.mjs';
import { cardIdentity,cardRowIdentities } from './card-identity.mjs';
import { createCardCoverService } from './card-cover-service.mjs';
import { createSaveService } from './save-service.mjs';
import { gameDocumentStream } from './game-stream.mjs';
import { cardWorkRefs } from './version-rules.mjs';
import { analyticsResponse } from './analytics';
import { ApiError, fail, authenticate, verifyWrite, verifyExpectedUser, requiredText, eventId, safeURL, coverType, htmlSource, sessionEvents, GAME_CSP, likedState, cardDetails, cardTemplate, commentInput, validateCommentParent, commentPageLimit, encodeCommentCursor, decodeCommentCursor, discoverQuery, encodeDiscoverCursor, decodeDiscoverCursor, workCategory } from './rules.mjs';

type Row = Record<string, any>;
type User = { id: string; name: string; email: string | null };
// Whoever a play or a view is recorded for: an account, or a signed-out visitor (guest-play-routes.mjs).
type Actor = { id: string; guest?: boolean };
const iso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const bindings = () => env as unknown as { DB?: D1Database; BUCKET?: R2Bucket; BROWSER?: Fetcher; FUNTRACK_AUTO_COVER_ENABLED?: string; FUNTRACK_VIDEO_PREVIEW_ENABLED?: string; FUNTRACK_COVER_REVIEW_ENABLED?: string; FUNTRACK_PREPUBLISH_MEDIA_REQUIRED?: string; FUNTRACK_AGENT_PUBLISH_ENABLED?: string; APP_ORIGIN?: string };
function db(): D1Database { const d=bindings().DB; if(!d)throw new ApiError(503,'STORAGE_UNAVAILABLE','数据库暂不可用'); return d; }
function bucket(): R2Bucket { const b=bindings().BUCKET; if(!b)throw new ApiError(503,'STORAGE_UNAVAILABLE','文件存储暂不可用'); return b; }
const sql=(query:string,...values:any[])=>db().prepare(query).bind(...values);
const storageBudget=createStorageBudget({db,bucket,env:()=>env});
const cardCovers=createCardCoverService({db,bodyJSON,json,hash});
const autoCovers=createAutoCoverService({db,bucket,putObject:storageBudget.put,configured:()=>bindings().FUNTRACK_COVER_REVIEW_ENABLED!=='1'&&bindings().FUNTRACK_AUTO_COVER_ENABLED==='1'&&typeof bindings().BROWSER?.fetch==='function',capture:(html:string)=>captureHostedHTML(bindings().BROWSER,html)});
const autoPreviews=createVideoPreviewService({db,bucket,putObject:storageBudget.put,configured:()=>bindings().FUNTRACK_VIDEO_PREVIEW_ENABLED==='1'&&typeof bindings().BROWSER?.fetch==='function',capture:async()=>{throw new Error('Video capture runs only in the scheduled worker');}});
const coverReviews=createCoverReviewService({db,bucket,putObject:storageBudget.put,configured:()=>bindings().FUNTRACK_COVER_REVIEW_ENABLED==='1'&&typeof bindings().BROWSER?.fetch==='function',capture:async()=>{throw new Error('External capture runs only in the scheduled worker');}});
const coverDrafts=createCoverDraftService({db,bucket,putObject:storageBudget.put,bodyJSON,configured:()=>bindings().FUNTRACK_COVER_REVIEW_ENABLED==='1'&&typeof bindings().BROWSER?.fetch==='function',capture:(url:string,options:{waitMs:number})=>captureExternalCover(bindings().BROWSER,url,options)});
const first=(query:string,...values:any[])=>sql(query,...values).first<Row>();
async function rows(query:string,...values:any[]):Promise<Row[]> { return (await sql(query,...values).all<Row>()).results; }
export function json(value:unknown,status=200) { return Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'}}); }
function errorResponse(error:unknown) { if(error instanceof ApiError){const details=error as ApiError&{current?:unknown;existingWork?:unknown;existingVersion?:unknown};return json({error:{code:error.code,message:error.message,...(details.current?{current:details.current}:{}),...(details.existingWork?{existingWork:details.existingWork}:{}),...(details.existingVersion?{existingVersion:details.existingVersion}:{})}},error.status);} return json({error:{code:'INTERNAL_ERROR',message:'服务暂不可用，请保留内容后重试'}},500); }
async function hash(value:string|Uint8Array) {const bytes=typeof value==='string'?new TextEncoder().encode(value):value;const result=await crypto.subtle.digest('SHA-256',bytes as BufferSource);return Array.from(new Uint8Array(result),n=>n.toString(16).padStart(2,'0')).join('');}
async function limitedBody(request:Request,max:number) {
  const declared=Number(request.headers.get('content-length')||0);if(declared>max)fail(413,'BODY_TOO_LARGE','请求内容过大');
  const reader=request.body?.getReader();if(!reader)return new Uint8Array();const chunks:Uint8Array[]=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){await reader.cancel();fail(413,'BODY_TOO_LARGE','请求内容过大');}chunks.push(value);}
  const out=new Uint8Array(length);let at=0;for(const chunk of chunks){out.set(chunk,at);at+=chunk.byteLength;}return out;
}
async function bodyJSON(request:Request,maxBytes=65536):Promise<Row> {
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ApiError(415,'JSON_REQUIRED','请使用 JSON 请求');
  try {const body=JSON.parse(new TextDecoder().decode(await limitedBody(request,maxBytes)));if(!body||typeof body!=='object'||Array.isArray(body))throw new Error();return body;}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,'INVALID_JSON','JSON 格式无效');}
}
const notificationAPI=createNotificationService({db,bodyJSON,json});
const homepage=createHomepageService({db,bodyJSON,json,hash,renderShelves});
const operations=createOperationsService({homepage,db,bodyJSON,json,hash,env:()=>env,bucket,putObject:storageBudget.put,readForm:readPublicationForm,administrators:()=>String((env as unknown as Record<string,unknown>).FUNTRACK_ADMIN_IDS||'')});
const WORK_QUERY=`SELECT w.*,v.version,v.game_key,CASE WHEN m.id IS NOT NULL THEN m.cover_key ELSE v.cover_key END cover_key,CASE WHEN m.id IS NOT NULL THEN m.cover_mime ELSE v.cover_mime END cover_mime,v.provenance_json,${DISCOVERY_COLUMNS} FROM ft_works w JOIN ft_work_versions v ON v.id=w.current_version_id LEFT JOIN ft_work_metadata m ON m.id=w.current_metadata_id AND m.work_id=w.id${DISCOVERY_JOIN}`;
function workJSON(w:Row) { return {id:w.id,authorId:w.author_id,authorName:w.author_name,authorAvatarUrl:w.author_avatar_url||'',name:w.name,desc:w.description,source:w.source,...(w.devices?{devices:w.devices}:{}),category:w.work_category||'other',...(w.work_category==='game'&&w.gameplay?{gameplay:w.gameplay}:{}),versionId:w.current_version_id,version:w.version,metadataId:w.current_metadata_id||null,coverUrl:w.cover_key?`/media/${w.current_metadata_id||w.current_version_id}`:'',...(w.url?{url:w.url}:{}),...(w.provenance_json?{build:JSON.parse(w.provenance_json)}:{}),createdAt:w.created_at,revision:w.revision,updatedAt:w.updated_at||w.created_at,archivedAt:w.archived_at||null,discovery:discoveryJSON(w)}; }
async function getWork(id:unknown,withProfile=true):Promise<Row> { if(typeof id!=='string'||id.length>128)throw new ApiError(404,'WORK_NOT_FOUND','作品不存在');const w=await first(WORK_QUERY+' WHERE w.id=?',id);if(!w)throw new ApiError(404,'WORK_NOT_FOUND','作品不存在');if(!withProfile)return w;const profile=await first('SELECT * FROM ft_profiles WHERE id=?',w.author_id);return {...w,author_name:profile?.name||w.author_name,author_avatar_url:profile?.avatar_url||''}; }
// Whether an external-link work may be shown inside its page: the other site decides (external-embed.mjs).
const embedCheck=createEmbedCheck();
// A work published from a link starts with its page's title as the name (page-title.mjs). Signed-in only.
const pageTitle=createPageTitle();
async function importTitle(request:Request,user:User|null) {if(!user)fail(401,'AUTH_REQUIRED','请先登录后继续。');const {url,checkEmbed}=await bodyJSON(request);
  if(typeof url!=='string'||url.length>2048)return json({title:''});
  if(checkEmbed!==true)return json({title:await pageTitle(url)});
  const [title,embed]=await Promise.all([pageTitle(url),embedCheck(url,new URL(request.url).origin)]);
  return json({title,embed});
}
async function workEmbed(request:Request,w:Row) {
  const embed=w.source==='url'&&typeof w.url==='string'
    ? await embedCheck(w.url,new URL(request.url).origin)
    : {allowed:false};
  return json({embed});
}
async function ownWork(id:unknown,user:User) {const w=await getWork(id);if(w.author_id!==user.id)throw new ApiError(403,'NOT_OWNER','只能访问自己的作品数据');return w;}
async function userProfile(user:User) {return creators.me(user);}
async function withWorkStats(works:Row[],user:User|null) {
  if(!works.length)return [];
  // Keep each statement below D1's bound-parameter limit, including a full
  // 200-work discovery response. Counts are live data, not card snapshot data.
  const batches:Row[][]=[];for(let at=0;at<works.length;at+=80)batches.push(works.slice(at,at+80));
  // favoritedByMe is the viewer's own private bookmark. It is read only for a
  // signed-in viewer, so anonymous DTOs never carry the field at all.
  // viewsCount counts work_view events (a visit to the work page, by an account or
  // by a signed-out visitor) from anyone but the author (the partial work_view index
  // skips other events). It is a public aggregate like likes.
  // Preview metadata depends on the selected versions, not on the live counts.
  // Start it alongside those reads to avoid another serial D1 round trip.
  const [counts,commentCounts,viewCounts,profiles,favorited,previewed]=await Promise.all([
    Promise.all(batches.map(batch=>rows(`SELECT work_id,COUNT(*) n,MAX(CASE WHEN actor_id=? THEN 1 ELSE 0 END) liked FROM ft_work_likes WHERE work_id IN (${batch.map(()=>'?').join(',')}) GROUP BY work_id`,user?.id||'',...batch.map(w=>w.id)))).then(groups=>groups.flat()),
    Promise.all(batches.map(batch=>rows(`SELECT work_id,COUNT(*) n FROM ft_comments WHERE work_id IN (${batch.map(()=>'?').join(',')}) GROUP BY work_id`,...batch.map(w=>w.id)))).then(groups=>groups.flat()),
    Promise.all(batches.map(batch=>rows(`SELECT e.work_id,COUNT(*) n FROM ft_events e JOIN ft_works w ON w.id=e.work_id WHERE e.event_type='work_view' AND e.work_id IN (${batch.map(()=>'?').join(',')}) AND e.actor_id<>w.author_id GROUP BY e.work_id`,...batch.map(w=>w.id)))).then(groups=>groups.flat()),
    Promise.all(batches.map(batch=>rows(`SELECT * FROM ft_profiles WHERE id IN (${batch.map(()=>'?').join(',')})`,...batch.map(w=>w.authorId)))).then(groups=>groups.flat()),
    user?favorites.marks(user.id,works.map(w=>w.id)):null,
    autoPreviews.decorate(works,user?.id),
  ]);
  const byId=new Map(counts.map(row=>[row.work_id,row]));
  const commentsById=new Map(commentCounts.map(row=>[row.work_id,row.n]));
  const viewsById=new Map(viewCounts.map(row=>[row.work_id,row.n]));
  const profilesById=new Map(profiles.map(row=>[row.id,row]));
  return previewed.map((work:Row)=>({...work,authorName:profilesById.get(work.authorId)?.name||work.authorName,authorAvatarUrl:profilesById.get(work.authorId)?.avatar_url||'',likesCount:Number(byId.get(work.id)?.n||0),likedByMe:Boolean(byId.get(work.id)?.liked),commentsCount:Number(commentsById.get(work.id)||0),viewsCount:Number(viewsById.get(work.id)||0),...(favorited?{favoritedByMe:favorited.has(work.id)}:{})}));
}
function likeJSON(workId:string,row:Row) {return {workId,liked:Boolean(row.liked),likesCount:Number(row.n||0)};}
// Signed-in Feed DTOs for known IDs, in the caller's order; missing rows are skipped.
async function worksByIds(ids:string[],user:User) {
  if(!ids.length)return [];
  const byId=new Map((await rows(WORK_QUERY+` WHERE w.id IN (${ids.map(()=>'?').join(',')})`,...ids)).map(w=>[w.id,w]));
  return withWorkStats(ids.flatMap(id=>byId.has(id)?[workJSON(byId.get(id)!)]:[]),user);
}
function publicWorks(works:Row[]){
  // Explicit DTO: no identity IDs, external play URLs, version/artifact paths,
  // provenance, moderation state or viewer-specific data cross this boundary.
  return works.map((w:Row)=>({id:w.id,name:w.name,desc:w.desc,source:w.source,category:w.category,...(w.category==='game'&&w.devices?{devices:w.devices}:{}),...(w.gameplay?{gameplay:w.gameplay}:{}),authorName:w.authorName,authorAvatarUrl:safeAvatarURL(w.authorAvatarUrl),coverUrl:w.coverUrl?`/api/public/works/${encodeURIComponent(w.id)}/cover`:'',...(w.preview?{preview:w.preview}:{}),likesCount:w.likesCount,commentsCount:w.commentsCount,viewsCount:w.viewsCount}));
}
// Preview and both public/signed-in shelves use identical selection. Decorate
// the unique works once even when a banner work also appears in its category.
async function renderShelves(config:Row,areas:string[],at:string,user:User|null,device:string|null=null){
  const lists=await Promise.all(areas.map(area=>selectShelf(db,WORK_QUERY,area,config[area],at,device)));
  const unique=new Map<string,Row>();
  for(const list of lists)for(const row of list)if(row)unique.set(row.id,row);
  const works=await withWorkStats([...unique.values()].map(workJSON),user);
  const byId=new Map((user?works:publicWorks(works)).map((w:Row)=>[w.id,w]));
  return Object.fromEntries(areas.map((area,i)=>[area,lists[i].map((row:Row|null)=>row?byId.get(row.id):null)]));
}
async function discover(url:URL,user:User|null,mine=false,traversal:any=null):Promise<any> {
  if(mine&&!user)fail(401,'AUTH_REQUIRED','请先登录后继续。');
  const params=new URLSearchParams(url.searchParams);if(mine)params.set('author',user!.id);
  if(!mine&&!traversal&&params.has('shelf'))return homepage.read(params,user);
  const requestedDevice=params.get('device');params.delete('device');
  if(!user)for(const key of params.keys())if(!['q','source','category','sort','limit','cursor','page'].includes(key))fail(422,'INVALID_QUERY','公开发现页不支持此筛选。');
  const state=mine?mineWorkState(params.get('state')):'active';
  const query=discoverQuery(params),cursor=decodeDiscoverCursor(params.get('cursor'),query),device=!mine&&!query.q&&!query.author&&!query.following&&query.sort==='recommended'?requestedDevice:null,
    scope=(!user?'public-feed':mine?'mine:'+user.id+':'+state:query.following?'following:'+user.id:'public')+(device?':'+device:''),asOf=cursor?.asOf||traversal?.asOf||iso();
  if(cursor&&(cursor.scope||'public')!==scope)fail(400,'INVALID_CURSOR','分页游标与当前列表不符，请重新加载');
  // Capture all high-water marks in one SQLite read snapshot. A write that
  // started before asOf but commits after this read cannot reshape page two.
  const snapshot=traversal?.snapshot||(query.sort==='recommended'?(cursor?.snapshot||await first(`SELECT
    (SELECT COALESCE(MAX(rowid),0) FROM ft_works) works,
    (SELECT COALESCE(MAX(rowid),0) FROM ft_events) events,
    (SELECT COALESCE(MAX(rowid),0) FROM ft_feed_impressions) impressions,
    (SELECT COALESCE(MAX(rowid),0) FROM ft_contribution_credits) credits,
    (SELECT COALESCE(MAX(seq),0) FROM ft_operation_actions) operations`)):null);
  const conditions=['w.created_at<=?',...mine?(state==='all'?[]:[state==='archived'?'w.archived_at IS NOT NULL':'w.archived_at IS NULL']):[GAME_DISCOVERY]],values:any[]=[asOf];
  if(snapshot){conditions.push('w.rowid<=?');values.push(snapshot.works);}
  if(query.source!=='all'){conditions.push('w.source=?');values.push(query.source);}
  if(device!==null)conditions.push(deviceCondition(device));
  if(query.category){conditions.push('d.category=?');values.push(query.category);}
  if(query.author){conditions.push('w.author_id=?');values.push(query.author);}
  if(query.following){conditions.push('EXISTS(SELECT 1 FROM ft_creator_follows f WHERE f.follower_id=? AND f.creator_id=w.author_id AND f.created_at<=?)');values.push(user!.id,asOf);}
  // instr treats '%' and '_' literally instead of expanding them as SQL LIKE wildcards.
  if(query.q){conditions.push("instr(lower(w.name||char(10)||w.description||char(10)||w.author_name),lower(?))>0");values.push(query.q);}
  if(!mine&&query.sort==='recommended')conditions.push(OPERATIONS_RECOMMENDABLE);
  const where=conditions.join(' AND ');
  const recommended=query.sort==='recommended'?hotSelection(WORK_QUERY,where,asOf,snapshot):null;
  const rank=query.sort==='likes'?`(SELECT COUNT(*) FROM ft_work_likes l WHERE l.work_id=w.id AND l.created_at<=?)`:query.sort==='comments'?`(SELECT COUNT(*) FROM ft_comments c WHERE c.work_id=w.id AND c.created_at<=?)`:'0';
  const rankValues=recommended?.values||(query.sort==='newest'?[]:[asOf]);
  const selection=recommended?.sql||'WITH ranked AS ('+WORK_QUERY.replace('SELECT ','SELECT '+rank+' AS feed_rank,')+' WHERE '+where+') SELECT * FROM ranked';
  const after=cursor?' WHERE (feed_rank<? OR (feed_rank=? AND (created_at<? OR (created_at=? AND id<?))))':'';
  const afterValues=cursor?[cursor.last.rank,cursor.last.rank,cursor.last.createdAt,cursor.last.createdAt,cursor.last.id]:[];
  const results=await db().batch<Row>([
    sql(selection+after+' ORDER BY feed_rank DESC,created_at DESC,id DESC LIMIT ? OFFSET ?',...rankValues,...values,...afterValues,query.limit+1,query.page?(query.page-1)*query.limit:0),
    sql('SELECT COUNT(*) n FROM ft_works w'+DISCOVERY_JOIN+' WHERE '+where,...values),
  ]);
  const page=results[0].results.slice(0,query.limit),last=page[page.length-1];
  const position=(last:Row)=>encodeDiscoverCursor({v:1,scope,filters:{q:query.q,source:query.source,sort:query.sort,author:query.author,...query.category?{category:query.category}:{},...query.following?{following:true}:{}},asOf,...(snapshot?{snapshot}:{}),last:{rank:Number(last.feed_rank),createdAt:last.created_at,id:last.id}});
  const nextCursor=results[0].results.length>query.limit?position(last):null;
  // Presentation counts and the viewer's liked state stay live. Ranking uses
  // asOf to prevent new works/comments/likes from changing this traversal.
  // Recommended reads append-only impressions, starts and credits below the
  // snapshot high-water marks. Scores remain fixed; visibility remains live.
  // Unlike removes historical rows, so likes ordering is not a strict snapshot.
  const works=await withWorkStats(page.map(workJSON),user);
  const result={works:user?works:publicWorks(works),nextCursor,total:Number(results[1].results[0]?.n||0),sort:query.sort,asOf,...(query.page?{page:query.page}:{}),...(recommended?{rankingVersion:RECOMMENDATION_VERSION}:{})};
  return traversal?{...result,positions:page.map(position)}:json(result);
}
async function readCoverObject(request:Request,row:Row){
  if(new URL(request.url).searchParams.get('aspect')==='portrait'){
    const alt=await first('SELECT object_key,mime FROM ft_game_portraits WHERE source_key=?',row.cover_key);
    if(alt){
      const item=await bucket().get(alt.object_key);
      if(item){row.cover_mime=alt.mime;return item;}
    }
  }
  return bucket().get(row.cover_key);
}
async function publicFeedAPI(request:Request) {
  const route=publicFeedReadRoute(request);if(!route)return null;
  if(route.kind==='discover'){
    const response=await discoverFeed(new URL(request.url),null);
    return request.method==='HEAD'?new Response(null,{status:response.status,headers:response.headers}):response;
  }
  if(route.kind==='cardCover')return cardFeed.cover(request,route.cardId,route.workId);
  if(route.kind==='preview')return autoPreviews.media(request,route.workId,route.previewId);
  // Recheck visibility on every read, including old bookmarked cover URLs.
  const w=await first(WORK_QUERY+' WHERE w.id=? AND '+DISCOVERY_ELIGIBLE,route.workId);
  if(!w?.cover_key||!['image/png','image/jpeg','image/webp'].includes(w.cover_mime))throw new ApiError(404,'MEDIA_NOT_FOUND','封面不存在');
  const object=await readCoverObject(request,w);if(!object)throw new ApiError(404,'MEDIA_NOT_FOUND','封面不存在');
  return new Response(request.method==='HEAD'?null:object.body as unknown as BodyInit,{headers:{'Content-Type':w.cover_mime,'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
}
async function workLike(request:Request,user:User,workId:string) {
  await getWork(workId);
  const countQuery=sql('SELECT COUNT(*) n,MAX(CASE WHEN actor_id=? THEN 1 ELSE 0 END) liked FROM ft_work_likes WHERE work_id=?',user.id,workId);
  if(request.method==='GET'){const count=await countQuery.first<Row>();return json(likeJSON(workId,count!));}
  const liked=likedState((await bodyJSON(request)).liked);
  const mutation=liked?sql('INSERT OR IGNORE INTO ft_work_likes (work_id,actor_id,created_at) VALUES (?,?,?)',workId,user.id,iso()):sql('DELETE FROM ft_work_likes WHERE work_id=? AND actor_id=?',workId,user.id);
  const results=await db().batch<Row>([mutation,...liked?[recommendations.creditStatement(user.id,workId,'like')]:[],countQuery]);
  return json(likeJSON(workId,results[results.length-1].results[0]));
}
async function rateLimit(user:Actor,table:'ft_events'|'ft_play_sessions'|'ft_feedback'|'ft_comments',column:'received_at'|'created_at',limit:number) {
  const actor=table==='ft_feedback'||table==='ft_comments'?'author_id':'actor_id';const result=await first(`SELECT COUNT(*) AS n FROM ${table} WHERE ${actor}=? AND ${column}>=?`,user.id,new Date(Date.now()-60000).toISOString());
  if(Number(result?.n)>=limit)throw new ApiError(429,'RATE_LIMITED','提交太频繁，请稍后重试');
}
function receipt(row:Row) { return {id:row.id,clientEventId:row.client_event_id,type:row.event_type,...(row.work_id?{workId:row.work_id}:{}),...(row.version_id?{versionId:row.version_id}:{}),...(row.card_id?{cardId:row.card_id}:{}),receivedAt:row.received_at}; }

async function readPublicationForm(request:Request,max=PUBLICATION_MAX_BYTES){
  const ct=request.headers.get('content-type')||'';if(!ct.startsWith('multipart/form-data;'))throw new ApiError(415,'FORM_REQUIRED','请使用文件上传表单');
  try{return await new Response(await limitedBody(request,max),{headers:{'Content-Type':ct}}).formData();}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,'INVALID_FORM','上传表单无效');}
}
const uploads=createLargeUploadService({db,bucket,env:()=>env,bodyJSON});
const runtimeEnv=()=>env as unknown as Record<string,any>;
function connectedConfig(){
  try{return runtimeConfig(runtimeEnv());}
  catch{throw new ApiError(503,'GAME_RUNTIME_UNAVAILABLE','联网作品配置暂不可用');}
}
function validateConnected(manifest:any){
  if(!manifest)return;
  const c=connectedConfig();
  if(!c||typeof runtimeEnv().FUNTRACK_GAME_RUNTIME?.launch!=='function')fail(503,'GAME_RUNTIME_DISABLED','联网作品尚未开放');
  try{approveRuntime(manifest,c);}
  catch{fail(422,'GAME_NETWORK_NOT_APPROVED','作品声明了尚未开放的外部服务，请调整连接清单');}
}
const readArtifact=async(form:FormData,source:string,owner:string)=>{
  const artifact=await publicationArtifact(form,source,owner,getBuildArtifact,uploads.artifact);
  try{
    const bytes=typeof artifact.gameBytes==='string'?new TextEncoder().encode(artifact.gameBytes):artifact.gameBytes;
    const manifest=bytes?parseRuntimeHeader(bytes.subarray(0,RUNTIME_HEADER_BYTES),bytes.length):artifact.gameKey?await runtimeManifest(bucket(),artifact.gameKey):null;
    validateConnected(manifest);
  }catch(e){
    if(e instanceof ApiError)throw e;
    fail(422,'INVALID_RUNTIME_PACKAGE','联网作品文件无效，请重新选择完整构建文件夹');
  }
  return artifact;
};
async function launchConnected(key:string,workId:string,versionId:string,parentOrigin:string,actorId:string){
  let manifest;
  try{manifest=await runtimeManifest(bucket(),key);}
  catch{fail(422,'INVALID_RUNTIME_PACKAGE','作品文件不可读取');}
  if(!manifest)return null;
  validateConnected(manifest);
  try{
    const launched=await runtimeEnv().FUNTRACK_GAME_RUNTIME.launch({key,workId,versionId,parentOrigin,actorId}),c=connectedConfig();
    if(launched.origin!==c!.shell||new URL(launched.gameUrl).origin!==c!.shell)throw Error();
    return launched;
  }catch{fail(503,'GAME_RUNTIME_UNAVAILABLE','联网作品暂时无法打开，请稍后重试');}
}
const publishDrafts=createPublishDraftService({db,bucket,canCapture:async(draft:any)=>!draft.game_key||!await runtimeManifest(bucket(),draft.game_key),putObject:storageBudget.put,readForm:readPublicationForm,readArtifact,bodyJSON,hash,
 configured:(kind:string='')=>typeof bindings().BROWSER?.fetch==='function'&&(kind==='cover'?bindings().FUNTRACK_COVER_REVIEW_ENABLED:bindings().FUNTRACK_VIDEO_PREVIEW_ENABLED)==='1',
 captureCover:(content:string,options:{source:string;waitMs:number})=>options.source==='html'?captureHostedHTML(bindings().BROWSER,content,{settleMs:options.waitMs}):captureExternalCover(bindings().BROWSER,content,options),
 captureVideo:(content:string)=>captureVideoPreview(bindings().BROWSER,content)});
const agentHandoffs=createAgentHandoffService({db,bucket,putObject:storageBudget.put,openObject:storageBudget.open,readForm:readPublicationForm,hash,
 // The largest HTML the publish page may upload right now: an Agent may send as much, and no more.
 maxHtmlBytes:async()=>{const allowed=await uploads.capabilities();return allowed.enabled?allowed.maxBytes:HTML_MAX_BYTES;},
 enabled:()=>bindings().FUNTRACK_AGENT_PUBLISH_ENABLED==='1',
 origin:(request:Request)=>bindings().APP_ORIGIN||new URL(request.url).origin});
const duplicates=createDuplicateService({db});
const recommendations=createRecommendationService({db,bodyJSON});
const handleDiscoveryAPI=createDiscoveryService({db,ownWork,getWork,workJSON,bodyJSON});
const handleArchiveAPI=createArchiveService({db,ownWork,workJSON,bodyJSON});
const saves=createSaveService({db,getWork,bodyJSON});
const publicSharing=createPublicSharingService({db,bucket,origin:()=>(env as unknown as {APP_ORIGIN?:string}).APP_ORIGIN||''});
const cardFeed=createCardFeedService({db,bodyJSON,json,sharing:publicSharing});
const discoverFeed=createMixedFeedService({db,readWorks:discover,cardFeed,json});
const creators=createCreatorService({db,bucket,putObject:storageBudget.put,bodyJSON,readForm:readPublicationForm,json});
const favorites=createFavoriteService({db,bodyJSON,json,getWork,readWorks:worksByIds});
const ai=createAiService({db,env:()=>env,bodyJSON,readForm:readPublicationForm,json});
const onboarding=createOnboardingService({db,creators,bodyJSON,json});
const handleWorkEditAPI=createWorkEditService({db,bucket,putObject:storageBudget.put,ownWork,workJSON,hash,readForm:readPublicationForm});
const handleVersionAPI=createVersionService({db,bucket,putObject:storageBudget.put,ownWork,workJSON,hash,readForm:readPublicationForm,readArtifact,bodyJSON,uploadStatements:uploads.publicationStatements});

async function publish(request:Request,user:User) {
  const key=eventId(request.headers.get('idempotency-key'));
  const form=await readPublicationForm(request,PUBLICATION_MAX_BYTES+4*1024*1024);
  const name=requiredText(form.get('name'),'作品名',NAME_MAX),description=requiredText(form.get('desc'),'作品简介',DESC_MAX);
  const source=form.get('source');if(source!=='html'&&source!=='url')throw new ApiError(422,'INVALID_SOURCE','选择 HTML 上传或外部链接');
  const category=form.has('category')?workCategory(form.get('category')):'game';
  const devices=gameDevices(category,form.get('devices')),gameplay=gamePlayChoice(category,form.get('gameplay'));
  const url=source==='url'?safeURL(form.get('url')):null;
  let {gameBytes,coverBytes,coverMime,provenanceJSON,buildId,...uploaded}=await readArtifact(form,source,user.id);
  const inbox=form.has('inboxId')?inboxRef(form.get('inboxId'),Number(form.get('inboxRevision'))):null;
  const portrait=form.get('portrait');
  if(portrait!==null&&((category!=='website'&&devices!=='both')||!coverBytes||typeof portrait==='string'||!portrait.size||portrait.size>4*1024*1024))
    throw new ApiError(422,'INVALID_PORTRAIT','请为双端游戏同时提供主封面和有效的手机封面');
  const portraitBytes=portrait instanceof File?new Uint8Array(await portrait.arrayBuffer()):null;
  const portraitMime=portraitBytes&&portrait instanceof File?coverType(portraitBytes,portrait.type):null;
  const mediaChoices=publicationChoices(form);
  const fingerprint=uploaded.contentHash||(gameBytes?await hash(gameBytes):url!);
  const requestHash=await hash(JSON.stringify({name,description,source,...(inbox?{inbox}:{}),url,...(form.has('category')?{category}:{}),...(devices?{devices}:{}),...(gameplay?{gameplay}:{}),...(buildId?{buildId}:{}),game:source==='html'?fingerprint:null,cover:coverBytes?await hash(coverBytes):null,coverMime,...(portraitBytes?{portrait:await hash(portraitBytes)}:{}),...(mediaChoices.draftId?{mediaChoices}:{})}));
  const initialQuery=`SELECT w.*,v.id initial_version_id,v.version,v.game_key,v.cover_key,v.cover_mime,v.provenance_json,i.name initial_name,i.description initial_description,${DISCOVERY_COLUMNS} FROM ft_works w JOIN ft_work_versions v ON v.work_id=w.id AND v.ordinal=1 LEFT JOIN ft_work_metadata i ON i.id=w.initial_metadata_id AND i.work_id=w.id${DISCOVERY_JOIN}`;
  async function initialResponse(found:Row,status=200){if(found.request_hash!==requestHash)throw new ApiError(409,'IDEMPOTENCY_CONFLICT','同一次提交的内容已变化，请创建新的提交标识');return json({work:workJSON({...found,name:found.initial_name??found.name,description:found.initial_description??found.description,current_metadata_id:found.initial_metadata_id,current_version_id:found.initial_version_id,revision:1,updated_at:found.created_at}),current:{versionId:found.current_version_id,revision:found.revision}},status);}
  async function replay(){const found=await first(initialQuery+' WHERE w.author_id=? AND w.idempotency_key=?',user.id,key);return found?initialResponse(found):null;}
  const prior=await replay();if(prior)return prior;
  // Honor exact pre-cutover replays without ever publishing a legacy draft as a game.
  if(category!=='game')fail(422,'GAME_ONLY','现在仅支持发布游戏，请保留原稿并刷新。');
  await duplicates.assertNew(user.id,source,fingerprint);
  if(!mediaChoices.draftId&&bindings().FUNTRACK_PREPUBLISH_MEDIA_REQUIRED==='1')fail(422,'MEDIA_REVIEW_REQUIRED','请刷新上传页面，在发布前确认封面和预览');
  const prepared=mediaChoices.draftId?await publishDrafts.prepare(form,user,{source,gameBytes,url,coverBytes,coverMime,contentHash:uploaded.contentHash}):null;
  if(prepared){coverBytes=prepared.coverBytes;coverMime=prepared.coverMime;}
  const previewId=prepared?.video?uuid():null,previewKey=previewId?`previews/${previewId}/prepared.mp4`:null;
  const id=uuid(),versionId=uuid(),initialMetadataId=metadataId(),createdAt=iso();const gameKey=uploaded.gameKey||(gameBytes?`games/${versionId}.html`:null),coverKey=coverBytes?`covers/${versionId}`:null;const written:string[]=[];
  try {
    if(gameKey&&gameBytes){await storageBudget.put(user.id,gameKey,gameBytes,{httpMetadata:{contentType:'text/html'}});written.push(gameKey);}
    if(coverKey&&coverBytes){await storageBudget.put(user.id,coverKey,coverBytes,{httpMetadata:{contentType:coverMime!}});written.push(coverKey);}
    const portraitKey='covers/'+versionId+'-portrait';
    if(portraitBytes&&portraitMime){
      await storageBudget.put(user.id,portraitKey,portraitBytes,{httpMetadata:{contentType:portraitMime}});
      written.push(portraitKey);
    }
    if(previewKey&&prepared?.video){await storageBudget.put(user.id,previewKey,prepared.video.bytes,{httpMetadata:{contentType:'video/mp4'}});written.push(previewKey);}
    await db().batch([
      ...(inbox?consumeInbox(sql,user.id,inbox):[]),
      sql('INSERT INTO ft_works (id,author_id,author_name,name,description,source,current_version_id,url,created_at,idempotency_key,request_hash,revision,updated_at,current_metadata_id,initial_metadata_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)',id,user.id,(await userProfile(user)).name,name,description,source,versionId,url,createdAt,key,requestHash,createdAt,initialMetadataId,initialMetadataId),
      sql('INSERT INTO ft_work_versions (id,work_id,version,game_key,cover_key,cover_mime,created_at,provenance_json,ordinal,content_hash,created_by) VALUES (?,?,?,?,?,?,?,?,1,?,?)',versionId,id,'v1',gameKey,coverKey,coverMime,createdAt,provenanceJSON,source==='html'?fingerprint:null,user.id),
      ...(portraitBytes?[sql('INSERT INTO ft_game_portraits(work_id,source_key,object_key,mime) VALUES(?,?,?,?)',id,coverKey,portraitKey,portraitMime)]:[]),
      sql('INSERT INTO ft_work_metadata(id,work_id,name,description,cover_key,cover_mime,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)',initialMetadataId,id,name,description,coverKey,coverMime,createdAt,user.id),
      duplicates.claim(user.id,source,fingerprint,id,versionId,createdAt),
      initialDiscovery(sql,id,createdAt,category),
      ...(devices||gameplay?[sql('UPDATE ft_works SET devices=?,gameplay=? WHERE id=?',devices,gameplay,id)]:[]),
      ...(uploaded.uploadId?await uploads.publicationStatements(uploaded.uploadId,user.id,versionId):[]),
      ...(previewId?[sql("INSERT INTO ft_video_preview_jobs(id,work_id,version_id,owner_id,content_hash,status,attempts,object_key,byte_size,duration_ms,created_at,updated_at) VALUES(?,?,?,?,?,'ready',1,?,?,?,?,?)",previewId,id,versionId,user.id,fingerprint,previewKey,prepared!.video.bytes.length,prepared!.video.duration_ms,createdAt,createdAt)]:[]),
    ]);
  } catch(e) {
    // A database commit can succeed even if its response is lost. Confirm the
    // published row before deleting this attempt's objects; a failed read leaves
    // harmless orphans rather than risking deletion of a published game.
    const committed=await first(initialQuery+' WHERE w.author_id=? AND w.idempotency_key=?',user.id,key);
    if(committed?.id===id)return initialResponse(committed,201);
    if(written.length)try{await bucket().delete(written);}catch{/* unreachable objects can be cleaned later; never delete another attempt */}
    if(committed)return initialResponse(committed);
    if(inbox&&String(e).includes('ft_work_inbox_cleanup.prefix'))fail(409,'DRAFT_CHANGED','草稿已更新、发布或删除，请重新打开草稿箱。');
    await duplicates.assertNew(user.id,source,fingerprint);throw e;
  }
  if(inbox)await cleanInbox(user.id,{rows,sql,bucket});
  return initialResponse((await first(initialQuery+' WHERE w.id=?',id))!,201);
}

// ---- Signed-out visitors (2026-12-23, at the product owner's request) ----
// Playing a game and browsing a website no longer need an account; saves, likes, comments and
// publishing still do. A visitor may open what the Feed shows them, in its current version, and
// nothing else: an unlisted, hidden or archived work, an older version and an id that is no work all
// get the one answer that sends them to sign in, where everything is as it was.
// It is on only where a deployment says so: FUNTRACK_GUEST_PLAY_ENABLED=1 in its wrangler config, like the
// other feature switches. Anything else, or nothing, leaves play behind sign-in.
const guestPlayEnabled=()=>(bindings() as Row).FUNTRACK_GUEST_PLAY_ENABLED==='1';
const guestSignIn=():never=>fail(401,'AUTH_REQUIRED','请先登录后继续。');
async function guestWork(id:unknown):Promise<Row> {
  const w=guestPlayEnabled()&&typeof id==='string'&&id.length<=128?await first(WORK_QUERY+' WHERE w.id=? AND '+DISCOVERY_ELIGIBLE,id):null;
  return w||guestSignIn();
}
// A work that connects to the network runs in the runtime, which is started for an account.
async function guestVersion(w:Row,version:Row) {
  let connected;
  try{connected=await runtimeManifest(bucket(),version.game_key);}
  catch{fail(422,'INVALID_RUNTIME_PACKAGE','作品文件不可读取');}
  if(version.id!==w.current_version_id||connected)guestSignIn();
}
// Anyone can make up a new guest id, so the limit per actor bounds nothing for guests. All of them
// together may write this much in one minute (drizzle/0041_guest_play_budget.sql): what one account
// may post as events, so that everyone without an account cannot write more than one account could.
// Past it a play still opens and is not recorded. Called last, when the write is otherwise going to happen.
const GUEST_WRITES_PER_MINUTE=240;
async function guestSpend() {
  const raw=(bindings() as Row).FUNTRACK_GUEST_WRITES_PER_MINUTE,cap=/^\d{1,6}$/.test(String(raw??''))?Number(raw):GUEST_WRITES_PER_MINUTE;
  const spent=cap>0&&(await sql(`INSERT INTO ft_guest_budget(id,minute,writes) VALUES(1,?,1)
    ON CONFLICT(id) DO UPDATE SET writes=CASE WHEN minute=excluded.minute THEN writes+1 ELSE 1 END,minute=excluded.minute
    WHERE minute<>excluded.minute OR writes<?`,iso().slice(0,16),cap).run()).meta.changes>0;
  if(!spent)fail(429,'GUEST_BUSY','现在来的人比较多，这次没有记录。');
}
async function guestAPI(request:Request) {
  const route=guestPlayRoute(request);if(!route)return null;
  if(!guestPlayEnabled())guestSignIn();
  if(route.kind==='work'||route.kind==='embed'){
    const w=await guestWork(route.workId);let response;
    if(route.kind==='embed')response=await workEmbed(request,w);
    else{
      // The Feed's public fields, plus the two things that open this one work: its current version and, for a linked work, its address.
      const [work]=await withWorkStats([workJSON(w)],null),[shown]=publicWorks([work]);
      response=json({work:{...shown,versionId:work.versionId,version:work.version,createdAt:work.createdAt,...(work.source==='url'&&work.url?{url:work.url}:{})}});
    }
    return request.method==='HEAD'?new Response(null,{status:response.status,headers:response.headers}):response;
  }
  verifyWrite(request);
  const actor=guestActor(request.headers);if(!actor)fail(422,'INVALID_GUEST','访客标识无效，请刷新页面后重试。');
  if(route.kind==='session')return createSession(request,actor!);
  if(route.kind==='sessionEvents')return ingestSession(request,actor!,route.sessionId!);
  return ingestEvent(request,actor!);
}

async function createSession(request:Request,user:Actor) {
  const input=await bodyJSON(request),w=user.guest?await guestWork(input.workId):await getWork(input.workId);
  const version=await first('SELECT * FROM ft_work_versions WHERE id=? AND work_id=?',String(input.versionId||''),w.id);
  if(!version||!version.game_key||w.source!=='html')throw new ApiError(422,'NOT_HOSTED_GAME','该版本没有平台托管的游戏');
  if(user.guest)await guestVersion(w,version);
  await rateLimit(user,'ft_play_sessions','created_at',30);
  if(user.guest)await guestSpend();
  const id=uuid(),token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join(''),createdAt=iso(),expiresAt=new Date(Date.now()+3600000).toISOString();
  const runtime=user.guest?null:await launchConnected(version.game_key,w.id,version.id,new URL(request.url).origin,user.id);
  await sql('INSERT INTO ft_play_sessions (id,actor_id,work_id,version_id,token_hash,created_at,expires_at) VALUES (?,?,?,?,?,?,?)',id,user.id,w.id,version.id,await hash(token),createdAt,expiresAt).run();
  // A visitor's page asks for the document by name; see guestGameRoute.
  return json({id,token,gameUrl:runtime?.gameUrl||`/game/${version.id}${user.guest?'?guest=1':''}`,expiresAt,...runtime?{runtime:{mode:runtime.mode,origin:runtime.origin,network:runtime.network}}:{}},201);
}

async function ingestSession(request:Request,user:Actor,id:string) {
  const input=await bodyJSON(request),session=await first('SELECT * FROM ft_play_sessions WHERE id=? AND actor_id=?',id,user.id);
  if(!session)throw new ApiError(404,'SESSION_NOT_FOUND','会话不存在');
  if(typeof input.token!=='string'||input.token.length!==64||await hash(input.token)!==session.token_hash)throw new ApiError(403,'INVALID_SESSION_TOKEN','会话凭据无效');
  if(session.expires_at<=iso())throw new ApiError(410,'SESSION_EXPIRED','会话已过期');
  const events=sessionEvents(input.events),existing=await rows('SELECT * FROM ft_events WHERE session_id=? ORDER BY seq',id);
  const pending:Row[]=[],duplicates:string[]=[];let maxSeq=Math.max(0,...existing.map(e=>e.seq));let started=existing.some(e=>e.event_type==='play_start'),ended=existing.some(e=>e.event_type==='session_end');
  const types=new Set(existing.map(e=>e.event_type));
  for(const event of events){
    const previous=await first('SELECT * FROM ft_events WHERE actor_id=? AND client_event_id=?',user.id,event.id);
    if(previous){if(previous.session_id!==id||previous.event_type!==event.type||previous.seq!==event.seq||previous.elapsed_ms!==event.elapsedMs||previous.result_json!==(event.result?JSON.stringify(event.result):null))throw new ApiError(409,'EVENT_CONFLICT','事件标识已用于不同内容');duplicates.push(event.id);continue;}
    if(types.has(event.type)){duplicates.push(event.id);continue;}
    if(ended||event.seq<=maxSeq||(event.type==='game_complete'&&!started))throw new ApiError(409,'EVENT_ORDER','事件顺序无效或会话已经结束');
    maxSeq=event.seq;types.add(event.type);if(event.type==='play_start')started=true;if(event.type==='session_end')ended=true;
    pending.push({...event,recordId:uuid(),receivedAt:iso()});
  }
  if(pending.length){
    await rateLimit(user,'ft_events','received_at',240);
    if(user.guest)await guestSpend();
    await db().batch(pending.map(event=>sql(`INSERT OR IGNORE INTO ft_events (id,client_event_id,actor_id,work_id,version_id,session_id,event_type,seq,elapsed_ms,result_json,received_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM ft_play_sessions WHERE id=? AND actor_id=? AND expires_at>?)
      AND NOT EXISTS (SELECT 1 FROM ft_events WHERE session_id=? AND (event_type='session_end' OR seq>=?))
      AND (?<>'game_complete' OR EXISTS (SELECT 1 FROM ft_events WHERE session_id=? AND event_type='play_start'))`,
      event.recordId,event.id,user.id,session.work_id,session.version_id,id,event.type,event.seq,event.elapsedMs,event.result?JSON.stringify(event.result):null,event.receivedAt,
      id,user.id,event.receivedAt,id,event.seq,event.type,id)));
  }
  const accepted:Row[]=[];
  for(const event of pending){const row=await first('SELECT * FROM ft_events WHERE id=?',event.recordId);if(row)accepted.push(receipt(row));else{const duplicate=await first('SELECT * FROM ft_events WHERE session_id=? AND event_type=?',id,event.type);if(duplicate)duplicates.push(event.id);else throw new ApiError(409,'EVENT_ORDER','会话状态已变化，请检查事件顺序');}}
  return json({accepted,duplicates});
}

async function ingestEvent(request:Request,user:Actor) {
  const input=await bodyJSON(request),clientId=eventId(input.eventId),type=input.type;let workId:null|string=null,cardId:null|string=null,versionId:null|string=null;
  const prior=await first('SELECT * FROM ft_events WHERE actor_id=? AND client_event_id=?',user.id,clientId);
  if(type==='work_view'||type==='outbound_click'){const w=user.guest?await guestWork(input.workId):await getWork(input.workId);if(type==='outbound_click'&&w.source!=='url')throw new ApiError(422,'INVALID_EVENT','该作品没有外链');workId=w.id;versionId=input.versionId===undefined&&prior&&prior.work_id===w.id?prior.version_id:await targetVersion(input.versionId,w);}
  else if(type==='card_view'&&!user.guest){const card=await first('SELECT id FROM ft_cards WHERE id=? AND deleted_at IS NULL',String(input.cardId||''));if(!card)throw new ApiError(404,'CARD_NOT_FOUND','名片不存在');cardId=card.id;}
  else throw new ApiError(422,'INVALID_EVENT','事件类型无效');
  function response(row:Row,duplicate:boolean){if(row.event_type!==type||row.work_id!==workId||row.card_id!==cardId||(input.versionId!==undefined&&row.version_id!==versionId))throw new ApiError(409,'EVENT_CONFLICT','事件标识已用于不同内容');return json({receipt:receipt(row),duplicate});}
  if(prior)return response(prior,true);await rateLimit(user,'ft_events','received_at',240);if(user.guest)await guestSpend();
  const id=uuid();await sql('INSERT OR IGNORE INTO ft_events (id,client_event_id,actor_id,work_id,version_id,card_id,event_type,received_at) VALUES (?,?,?,?,?,?,?,?)',id,clientId,user.id,workId,versionId,cardId,type,iso()).run();
  const row=await first('SELECT * FROM ft_events WHERE actor_id=? AND client_event_id=?',user.id,clientId);if(!row)throw new Error('Event insertion failed');return response(row,row.id!==id);
}

function feedbackJSON(f:Row) {return {id:f.id,workId:f.work_id,workName:f.work_name,versionId:f.version_id,text:f.text,type:f.type,authorId:f.author_id,authorName:f.author_name,createdAt:f.created_at};}
async function targetVersion(input:unknown,work:Row):Promise<string> {
  if(input===undefined)return work.current_version_id;
  if(typeof input!=='string'||!await first('SELECT id FROM ft_work_versions WHERE id=? AND work_id=?',input,work.id))throw new ApiError(422,'INVALID_VERSION','版本不属于该作品');
  return input;
}
async function addFeedback(request:Request,user:User) {
  const input=await bodyJSON(request),w=await getWork(input.workId),text=requiredText(input.text,'反馈',1000);
  if(!['喜欢','建议','问题'].includes(input.type))throw new ApiError(422,'INVALID_FEEDBACK_TYPE','请选择反馈类型');
  const clientId=input.eventId===undefined?uuid():eventId(input.eventId);
  const prior=await first('SELECT * FROM ft_feedback WHERE author_id=? AND client_event_id=?',user.id,clientId);
  const versionId=input.versionId===undefined&&prior&&prior.work_id===w.id?prior.version_id:await targetVersion(input.versionId,w);
  function response(f:Row,status:number){if(f.work_id!==w.id||(input.versionId!==undefined&&f.version_id!==versionId)||f.text!==text||f.type!==input.type)throw new ApiError(409,'EVENT_CONFLICT','反馈标识已用于不同内容');return json({feedback:feedbackJSON({...f,work_name:w.name}),receipt:{id:f.id,clientEventId:f.client_event_id,type:'feedback',workId:f.work_id,versionId:f.version_id,receivedAt:f.created_at}},status);}
  if(prior)return response(prior,200);
  await rateLimit(user,'ft_feedback','created_at',30);
  const id=uuid();await db().batch([
    sql('INSERT OR IGNORE INTO ft_feedback (id,client_event_id,work_id,version_id,author_id,author_name,text,type,created_at) VALUES (?,?,?,?,?,?,?,?,?)',id,clientId,w.id,versionId,user.id,(await userProfile(user)).name,text,input.type,iso()),
    recommendations.creditStatement(user.id,w.id,'feedback',id),
  ]);
  const f=await first('SELECT * FROM ft_feedback WHERE author_id=? AND client_event_id=?',user.id,clientId);if(!f)throw new Error('Feedback insertion failed');return response(f,f.id===id?201:200);
}

// These queries deliberately never read ft_feedback. Legacy private messages
// retain their owner-only inbox and are not part of the work's public discussion.
const COMMENT_COLUMNS=`c.*,w.name AS work_name,w.author_id AS creator_id,v.version AS comment_version,
  (SELECT name FROM ft_profiles WHERE id=c.author_id) live_author_name,
  (SELECT avatar_url FROM ft_profiles WHERE id=c.author_id) author_avatar_url,
  (SELECT COUNT(*) FROM ft_comment_likes l WHERE l.comment_id=c.id) AS likes_count,
  EXISTS(SELECT 1 FROM ft_comment_likes l WHERE l.comment_id=c.id AND l.actor_id=?) AS liked_by_me,
  (SELECT COUNT(*) FROM ft_comments r WHERE r.parent_id=c.id) AS reply_count`;
const COMMENT_JOINS=` JOIN ft_works w ON w.id=c.work_id LEFT JOIN ft_work_versions v ON v.id=c.version_id AND v.work_id=c.work_id`;
const COMMENT_QUERY=`SELECT ${COMMENT_COLUMNS} FROM ft_comments c${COMMENT_JOINS}`;
function commentJSON(c:Row) {return {id:c.id,workId:c.work_id,workName:c.work_name,versionId:c.version_id??null,version:c.comment_version??null,authorId:c.author_id,authorName:c.live_author_name||c.author_name,authorAvatarUrl:c.author_avatar_url||'',isCreator:c.author_id===c.creator_id,body:c.body,parentId:c.parent_id,replyToId:c.reply_to_id??null,replyToAuthorId:c.reply_to_author_id??null,createdAt:c.created_at,likesCount:Number(c.likes_count||0),likedByMe:Boolean(c.liked_by_me),replyCount:Number(c.reply_count||0)};}
async function getComment(id:unknown,user:User) {
  if(typeof id!=='string'||id.length>128)throw new ApiError(404,'COMMENT_NOT_FOUND','评论不存在');
  const comment=await first(COMMENT_QUERY+' WHERE c.id=?',user.id,id);
  if(!comment)throw new ApiError(404,'COMMENT_NOT_FOUND','评论不存在');return comment;
}
async function commentContext(user:User,id:string) {
  const target=await getComment(id,user),root=target.parent_id===null?target:await getComment(target.parent_id,user);
  if(root.work_id!==target.work_id||root.parent_id!==null)throw new ApiError(404,'COMMENT_NOT_FOUND','评论不存在');
  // This bounded slice is separate from normal pagination. Its replies are
  // only the requested target, never a claim to be a contiguous thread prefix.
  return json({workId:target.work_id,targetId:target.id,contextOnly:true,thread:{...commentJSON(root),replies:target.parent_id===null?[]:[commentJSON(target)],repliesNextCursor:null}});
}
async function workComments(url:URL,user:User,workId:string) {
  await getWork(workId);
  const scope=`work:${workId}:roots`,limit=commentPageLimit(url.searchParams.get('limit')),cursor=decodeCommentCursor(url.searchParams.get('cursor'),scope);
  const query=sql(COMMENT_QUERY+` WHERE c.work_id=? AND c.parent_id IS NULL${cursor?' AND c.seq<?':''} ORDER BY c.seq DESC LIMIT ?`,user.id,workId,...cursor?[cursor,limit+1]:[limit+1]);
  const result=await db().batch<Row>([query,sql('SELECT COUNT(*) n FROM ft_comments WHERE work_id=?',workId)]);
  const rootRows=result[0].results.slice(0,limit);
  const comments=rootRows.map(c=>({...commentJSON(c),replies:[] as Row[],repliesNextCursor:null as string|null}));
  if(rootRows.length){
    // One bounded query for the first three replies per root, plus one sentinel.
    // Window ranks preserve old-to-new replies without fetching whole threads.
    const replies=await rows(`SELECT ${COMMENT_COLUMNS},c.thread_count FROM (
      SELECT r.*,ROW_NUMBER() OVER (PARTITION BY r.parent_id ORDER BY r.seq ASC) AS thread_rank,
        COUNT(*) OVER (PARTITION BY r.parent_id) AS thread_count
      FROM ft_comments r WHERE r.parent_id IN (${rootRows.map(()=>'?').join(',')})
    ) c${COMMENT_JOINS} WHERE c.thread_rank<=4 ORDER BY c.parent_id,c.seq ASC`,user.id,...rootRows.map(c=>c.id));
    const grouped=new Map<string,Row[]>();for(const reply of replies){const list=grouped.get(reply.parent_id)||[];list.push(reply);grouped.set(reply.parent_id,list);}
    for(const root of comments){const list=grouped.get(root.id)||[];root.replies=list.slice(0,3).map(commentJSON);root.replyCount=Number(list[0]?.thread_count||0);root.repliesNextCursor=list.length>3?encodeCommentCursor(list[2].seq,`comment:${root.id}:replies`):null;}
  }
  return json({comments,commentsCount:Number(result[1].results[0]?.n||0),nextCursor:result[0].results.length>limit?encodeCommentCursor(rootRows[rootRows.length-1].seq,scope):null});
}
async function commentReplies(url:URL,user:User,id:string) {
  const parent=await getComment(id,user);if(parent.parent_id!==null)throw new ApiError(422,'INVALID_COMMENT_PARENT','只有根评论有回复列表');
  const scope=`comment:${id}:replies`,limit=commentPageLimit(url.searchParams.get('limit')),cursor=decodeCommentCursor(url.searchParams.get('cursor'),scope);
  const result=await db().batch<Row>([
    sql(COMMENT_QUERY+` WHERE c.parent_id=?${cursor?' AND c.seq>?':''} ORDER BY c.seq ASC LIMIT ?`,user.id,id,...cursor?[cursor,limit+1]:[limit+1]),
    sql('SELECT COUNT(*) n FROM ft_comments WHERE parent_id=?',id),
  ]);
  const page=result[0].results.slice(0,limit);
  return json({replies:page.map(commentJSON),replyCount:Number(result[1].results[0]?.n||0),nextCursor:result[0].results.length>limit?encodeCommentCursor(page[page.length-1].seq,scope):null});
}
async function commentInbox(url:URL,user:User) {
  if(url.searchParams.get('mine')!=='1')throw new ApiError(422,'MINE_REQUIRED','请指定 mine=1 查看自己的作品评论');
  const workId=url.searchParams.get('work');if(workId)await ownWork(workId,user);
  const scope=`mine:${user.id}:comments${workId?`:work:${workId}`:''}`,limit=commentPageLimit(url.searchParams.get('limit'),50,100),cursor=decodeCommentCursor(url.searchParams.get('cursor'),scope);
  const filter=workId?' AND w.id=?':'',filterArgs=workId?[workId]:[];
  const result=await db().batch<Row>([
    sql(COMMENT_QUERY+` WHERE w.author_id=?${filter}${cursor?' AND c.seq<?':''} ORDER BY c.seq DESC LIMIT ?`,user.id,user.id,...filterArgs,...cursor?[cursor,limit+1]:[limit+1]),
    sql('SELECT COUNT(*) n FROM ft_comments c JOIN ft_works w ON w.id=c.work_id WHERE w.author_id=?'+filter,user.id,...filterArgs),
  ]);
  const page=result[0].results.slice(0,limit);
  return json({comments:page.map(commentJSON),commentsCount:Number(result[1].results[0]?.n||0),nextCursor:result[0].results.length>limit?encodeCommentCursor(page[page.length-1].seq,scope):null});
}
async function addComment(request:Request,user:User,workId:string) {
  const body=await bodyJSON(request),expectedAuthorId=body.expectedAuthorId;
  // This is a stale-page guard, never an alternate source of identity. Check
  // before receipt lookup so switching accounts cannot adopt an old draft/key.
  if(expectedAuthorId!==undefined&&(typeof expectedAuthorId!=='string'||!expectedAuthorId.trim()||expectedAuthorId.length>256||expectedAuthorId!==user.id))throw new ApiError(409,'AUTH_SESSION_CHANGED','登录账号已变化，请回到原账号后重试。');
  const w=await getWork(workId),input=commentInput(body),key=eventId(request.headers.get('idempotency-key'));
  // Omit a null target from the hash to preserve all pre-target receipts.
  // A concrete target is content: the same key cannot silently notify someone else.
  const content={workId,body:input.body,parentId:input.parentId,...input.replyToId?{replyToId:input.replyToId}:{}};
  const requestHash=await hash(JSON.stringify({...content,versionId:input.versionId}));
  // An old client can safely retry a pre-migration receipt only without adding
  // a version. Never attach today's version to a historical unknown comment.
  const legacyHash=input.versionId===null?await hash(JSON.stringify(content)):null;
  async function response(comment:Row,duplicate:boolean){
    if(comment.request_hash!==requestHash&&!(input.versionId===null&&comment.version_id===null&&comment.request_hash===legacyHash))throw new ApiError(409,'IDEMPOTENCY_CONFLICT','评论提交内容已变化，请使用新的提交标识');
    const count=await first('SELECT COUNT(*) n FROM ft_comments WHERE work_id=?',workId);
    return json({comment:commentJSON(comment),commentsCount:Number(count?.n||0),duplicate},duplicate?200:201);
  }
  const prior=await first(COMMENT_QUERY+' WHERE c.author_id=? AND c.idempotency_key=?',user.id,user.id,key);if(prior)return response(prior,true);
  if(input.versionId!==null&&!await first('SELECT id FROM ft_work_versions WHERE id=? AND work_id=?',input.versionId,workId))throw new ApiError(422,'INVALID_COMMENT_VERSION','评论版本不属于当前作品，请刷新作品后重试');
  if(input.parentId){const parent=await first('SELECT id,work_id,parent_id FROM ft_comments WHERE id=?',input.parentId);validateCommentParent(parent,workId);}
  let replyToAuthorId=null;
  if(input.replyToId){
    const target=await first('SELECT id,work_id,parent_id,author_id FROM ft_comments WHERE id=?',input.replyToId);
    if(!target)throw new ApiError(404,'COMMENT_NOT_FOUND','被回复的评论不存在，请刷新后重试');
    if(!input.parentId||target.work_id!==workId||(target.id!==input.parentId&&target.parent_id!==input.parentId))throw new ApiError(422,'INVALID_COMMENT_REPLY_TARGET','被回复的评论不属于当前评论串');
    // Target authors are resolved from the stored comment, never from the client.
    replyToAuthorId=target.author_id;
  }
  const id=uuid(),createdAt=iso(),recent=new Date(Date.parse(createdAt)-60000).toISOString();
  try{await db().batch([
    sql(`INSERT INTO ft_comments (id,work_id,version_id,author_id,author_name,body,parent_id,reply_to_id,reply_to_author_id,created_at,idempotency_key,request_hash)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?
      WHERE (SELECT COUNT(*) FROM ft_comments WHERE author_id=? AND created_at>=?)<30
      ON CONFLICT(author_id,idempotency_key) DO NOTHING`,id,w.id,input.versionId,user.id,(await userProfile(user)).name,input.body,input.parentId,input.replyToId,replyToAuthorId,createdAt,key,requestHash,user.id,recent),
    ...input.parentId?[]:[recommendations.creditStatement(user.id,w.id,'comment',id)],
  ]);}catch(error){
    // The trigger rechecks inside the write transaction in case the target was
    // deleted or moved after validation. Nothing, including notifications, commits.
    if(String((error as Error)?.message).includes('INVALID_COMMENT_REPLY_TARGET'))throw new ApiError(409,'COMMENT_TARGET_UNAVAILABLE','被回复的评论已变化或不可用，请刷新后重试');
    throw error;
  }
  const comment=await first(COMMENT_QUERY+' WHERE c.author_id=? AND c.idempotency_key=?',user.id,user.id,key);if(!comment)throw new ApiError(429,'RATE_LIMITED','提交太频繁，请稍后重试');
  return response(comment,comment.id!==id);
}
async function commentLike(request:Request,user:User,id:string) {
  await getComment(id,user);
  const query=sql('SELECT COUNT(*) n,MAX(CASE WHEN actor_id=? THEN 1 ELSE 0 END) liked FROM ft_comment_likes WHERE comment_id=?',user.id,id);
  function response(row:Row){return json({commentId:id,liked:Boolean(row.liked),likesCount:Number(row.n||0)});}
  if(request.method==='GET')return response((await query.first<Row>())!);
  const liked=likedState((await bodyJSON(request)).liked);
  const mutation=liked?sql('INSERT OR IGNORE INTO ft_comment_likes (comment_id,actor_id,created_at) VALUES (?,?,?)',id,user.id,iso()):sql('DELETE FROM ft_comment_likes WHERE comment_id=? AND actor_id=?',id,user.id);
  const result=await db().batch<Row>([mutation,query]);return response(result[1].results[0]);
}

// Append to the current saved card only. The browser supplies no profile,
// selection, or draft data. Old links keep their exact versions and covers.
async function addWorkToCard(request:Request,user:User) {
  const input=await bodyJSON(request),workId=eventId(input.workId);
  const key=eventId(request.headers.get('Idempotency-Key'));
  const requestHash=await hash(JSON.stringify({operation:'add-card-work',workId}));
  async function replay(){
    const row=await first('SELECT id,request_hash,deleted_at FROM ft_cards WHERE author_id=? AND idempotency_key=?',user.id,key);
    if(!row)return null;
    if(row.request_hash!==requestHash)throw new ApiError(409,'IDEMPOTENCY_CONFLICT','名片提交内容已变化，请使用新的提交标识');
    if(row.deleted_at)throw new ApiError(409,'CARD_DELETED','这张名片已删除。');
    return json({cardId:row.id});
  }
  const prior=await replay();if(prior)return prior;
  const work=await ownWork(workId,user);requireActiveWork(work);
  // A tombstone hides all previous editions, just like GET /api/cards/me.
  async function latest():Promise<Row|null>{
    const row=await first('SELECT id,snapshot_json,deleted_at FROM ft_cards WHERE author_id=? ORDER BY rowid DESC LIMIT 1',user.id);
    if(!row||row.deleted_at)return null;
    const saved=JSON.parse(row.snapshot_json);
    if(!Array.isArray(saved?.works))throw new ApiError(409,'INVALID_CARD','请先检查当前名片。');
    return {...saved,id:row.id};
  }
  const saved=await latest();
  const selected:Row[]=saved?saved.works:[];
  if(saved&&selected.some(item=>item.id===workId))return json({cardId:saved.id});
  if(selected.length>=30)throw new ApiError(409,'CARD_FULL','名片已有 30 件作品，请先移除一件。');
  const {name,bio,headline,website,avatarUrl}=await userProfile(user);
  const works=[...selected,workJSON(work)];
  const card={
    template:'city',backStyle:'ink',signature:'',...saved,
    id:uuid(),createdAt:iso(),authorId:user.id,name,bio,headline,website,avatarUrl,
    workIds:works.map(item=>item.id),works,
  };
  // Check the base in the same statement as the insert. A save or deletion
  // in another tab must never be overwritten by a delayed click.
  try{
    const [insert]=await db().batch([
      sql(`INSERT INTO ft_cards (id,author_id,snapshot_json,created_at,idempotency_key,request_hash)
        SELECT ?,?,?,?,?,? WHERE
        (SELECT CASE WHEN deleted_at IS NULL THEN id END FROM ft_cards WHERE author_id=? ORDER BY rowid DESC LIMIT 1) IS ?`,
        card.id,user.id,JSON.stringify(card),card.createdAt,key,requestHash,user.id,saved?.id??null),
      sql(`INSERT INTO ft_profiles (id,name,bio) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM ft_cards WHERE id=?)
        ON CONFLICT(id) DO NOTHING`,user.id,name,bio,card.id),
    ]);
    if(insert.meta.changes)return json({cardId:card.id},201);
  }catch(error){
    const committed=await replay();if(committed)return committed;
    if(archiveConstraint(error))throw new ApiError(409,'WORK_ARCHIVED','所选作品中有已归档的作品。');
    throw error;
  }
  const current=await latest();
  if(current?.works.some((item:Row)=>item.id===workId))return json({cardId:current.id});
  throw new ApiError(409,'CARD_CHANGED','当前名片已变化，请重试。');
}

async function createCard(request:Request,user:User) {
  const input=await bodyJSON(request),name=requiredText(input.name,'名片名称',80),bio=requiredText(input.bio??'','简介',500,0);
  const details=cardDetails(input);
  cardTemplate(input.template);
  const pinnedAvatar=Object.hasOwn(input,'avatarUrl');let avatarUrl='';
  if(pinnedAvatar){
    if(typeof input.avatarUrl!=='string')fail(422,'INVALID_CARD_AVATAR','名片头像无效，请重新生成预览');
    avatarUrl=safeAvatarURL(input.avatarUrl);
    if(input.avatarUrl&&!avatarUrl)fail(422,'INVALID_CARD_AVATAR','名片头像无效，请重新生成预览');
    if(avatarUrl.startsWith('/api/public/avatars/')&&!await first('SELECT id FROM ft_profile_avatars WHERE id=? AND owner_id=?',avatarUrl.split('/').at(-1),user.id))fail(422,'INVALID_CARD_AVATAR','名片头像不属于当前账号，请重新生成预览');
  }
  if(!Array.isArray(input.workIds)||input.workIds.length<1||input.workIds.length>30||input.workIds.some((id:unknown)=>typeof id!=='string')||new Set(input.workIds).size!==input.workIds.length)throw new ApiError(422,'INVALID_WORK_SELECTION','请选择 1–30 个不同的作品');
  const workRefs=cardWorkRefs(input.workIds,input.workRefs);
  const sourceDraft=Object.hasOwn(input,'sourceDraft')?draftRef(input.sourceDraft):null;
  const expectedCardId=Object.hasOwn(input,'expectedCardId')?eventId(input.expectedCardId):null;
  const historyHead=Object.hasOwn(input,'historyHead')?historyToken(input.historyHead):null;
  if(historyHead&&!expectedCardId)fail(422,'INVALID_HISTORY','缺少历史名片');
  const guard=historyHead||expectedCardId;
  if(expectedCardId&&!workRefs)fail(422,'INVALID_WORK_SELECTION','请提供名片预览中的作品版本。');
  const keyHeader=request.headers.get('idempotency-key'),key=keyHeader?eventId(keyHeader):null;
  const requestHash=await hash(JSON.stringify({name,bio,template:input.template,workIds:input.workIds,...(workRefs?{workRefs}:{}),...(expectedCardId?{expectedCardId}:{}),...(historyHead?{historyHead}:{}),...(sourceDraft?{sourceDraft}:{}),...details,...pinnedAvatar?{avatarUrl}:{}}));
  // A pre-upgrade request without the new details can still replay its original
  // immutable snapshot. New detail values must never reuse that old request key.
  const legacyHash=!sourceDraft&&!pinnedAvatar&&!workRefs&&!details.signature&&!details.headline&&!details.website&&details.backStyle==='ink'?await hash(JSON.stringify({name,bio,template:input.template,workIds:input.workIds})):null;
  async function replay(){if(!key)return null;const row=await first('SELECT * FROM ft_cards WHERE author_id=? AND idempotency_key=?',user.id,key);if(!row)return null;if(row.deleted_at)throw new ApiError(409,'CARD_DELETED','这张名片已删除，请重新生成预览后保存。');if(row.request_hash!==requestHash&&row.request_hash!==legacyHash)throw new ApiError(409,'IDEMPOTENCY_CONFLICT','名片提交内容已变化，请使用新的提交标识');return json({card:await cardIdentity(db(),{...JSON.parse(row.snapshot_json),id:row.id},row.author_id)});}
  const prior=await replay();if(prior)return prior;
  // Keep the whole saved entry, including a separately refreshed cover.
  // Never trust a version supplied by the browser for a retained work.
  const originals=new Map<string,Row>();
  if(expectedCardId){
    const base=await first('SELECT snapshot_json FROM ft_cards WHERE id=? AND author_id=? AND deleted_at IS NULL',expectedCardId,user.id);
    if(!base)throw new ApiError(409,'CARD_CHANGED','当前名片已变化，未保存此次更新。请检查最新名片后重新选择。');
    for(const entry of JSON.parse(base.snapshot_json).works)originals.set(entry.id,entry);
  }
  const works=[];for(let i=0;i<input.workIds.length;i++){
    const w=await ownWork(input.workIds[i],user);requireActiveWork(w);
    const original=originals.get(w.id);
    if(original){
      const ref=workRefs[i];
      if(original.versionId!==ref.versionId||(original.metadataId||null)!==(ref.metadataId||null))
        fail(409,'WORK_CONFLICT','名片预览信息已变化，请重新生成预览');
      works.push(original);continue;
    }
    if(workRefs&&!workRefs[i].metadataId&&workRefs[i].expectedRevision!==undefined&&workRefs[i].expectedRevision!==w.revision){const error=new ApiError(409,'WORK_CONFLICT','名片预览信息已变化，请重新生成预览');(error as ApiError&{current:unknown}).current={versionId:w.current_version_id,revision:w.revision,metadataId:w.current_metadata_id||null};throw error;}
    if(workRefs){const v=await first('SELECT * FROM ft_work_versions WHERE id=? AND work_id=?',workRefs[i].versionId,w.id);if(!v)throw new ApiError(422,'INVALID_VERSION','名片预览版本不属于该作品');Object.assign(w,{current_version_id:v.id,current_metadata_id:null,version:v.version,game_key:v.game_key,cover_key:v.cover_key,cover_mime:v.cover_mime,provenance_json:v.provenance_json});
      if(workRefs[i].metadataId){const m=await first('SELECT * FROM ft_work_metadata WHERE id=? AND work_id=?',workRefs[i].metadataId,w.id);if(!m)throw new ApiError(422,'INVALID_METADATA','名片预览信息不属于该作品');Object.assign(w,{current_metadata_id:m.id,name:m.name,description:m.description,cover_key:m.cover_key,cover_mime:m.cover_mime});}}
    works.push({...workJSON(w),authorName:name});
  }
  const card={id:uuid(),authorId:user.id,name,bio,...details,avatarUrl:pinnedAvatar?avatarUrl:(await userProfile(user)).avatarUrl,template:input.template,workIds:input.workIds,works,createdAt:iso()};
  try{
    if(sourceDraft){
      // Guard both writes in the same D1 batch. A failed insert consumes nothing.
      const {id,revision}=sourceDraft;
      const insert=sql(`INSERT INTO ft_cards(id,author_id,snapshot_json,created_at,idempotency_key,request_hash)
        SELECT ?,?,?,?,?,? FROM ft_card_drafts
        WHERE owner_id=? AND id=? AND revision=? AND content_json IS NOT NULL
        AND (? IS NULL OR ?=(${headSQL})
          AND EXISTS(SELECT 1 FROM ft_cards WHERE author_id=? AND id=? AND deleted_at IS NULL))`,
        card.id,user.id,JSON.stringify(card),card.createdAt,key,requestHash,user.id,id,revision,
        guard,guard,user.id,user.id,expectedCardId);
      const consume=sql(`UPDATE ft_card_drafts SET content_json=NULL,revision=revision+1,updated_at=?
        WHERE owner_id=? AND id=? AND revision=? AND EXISTS(SELECT 1 FROM ft_cards WHERE id=? AND author_id=?)`,
        iso(),user.id,id,revision,card.id,user.id);
      const [created]=await db().batch([insert,consume]);
      if(!created.meta.changes)fail(409,'DRAFT_CHANGED','草稿或当前名片已变化，请返回草稿箱重新打开。');
    }else if(expectedCardId){
      // An update is a new snapshot only. Never write account data from a
      // preview. Test the live head and insert atomically, as for card covers.
      const result=await sql(`INSERT INTO ft_cards(id,author_id,snapshot_json,created_at,idempotency_key,request_hash)
        SELECT ?,?,?,?,?,? FROM ft_cards WHERE id=? AND author_id=? AND deleted_at IS NULL
        AND ?=(${headSQL})`,
        card.id,user.id,JSON.stringify(card),card.createdAt,key,requestHash,expectedCardId,user.id,guard,user.id).run();
      if(!result.meta?.changes){
        const duplicate=await replay();if(duplicate)return duplicate;
        fail(409,'CARD_CHANGED','当前名片已变化，未保存此次更新。请检查最新名片后重新选择。');
      }
    }else await db().batch([
    sql('INSERT INTO ft_cards (id,author_id,snapshot_json,created_at,idempotency_key,request_hash) VALUES (?,?,?,?,?,?)',card.id,user.id,JSON.stringify(card),card.createdAt,key,requestHash),
    sql('INSERT INTO ft_profiles (id,name,bio,signature,headline,website,back_style) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',user.id,name,bio,details.signature,details.headline,details.website,details.backStyle),
    sql('UPDATE ft_works SET author_name=(SELECT name FROM ft_profiles WHERE id=?) WHERE author_id=?',user.id,user.id),
  ]);}catch(e){const found=await replay();if(found)return found;if(archiveConstraint(e))fail(409,'WORK_ARCHIVED','选中的作品已归档，请返回重新选择作品。');throw e;}
  return json({card:await cardIdentity(db(),card,user.id)},201);
}

async function analytics(url:URL,user:User) {
  return analyticsResponse(url,user,db());
}

export async function handleAPI(request:Request) {
  try {
    // The independent Worker intercepts this path with its Clerk configuration.
    // Sites keeps its platform-owned sign-in; no secret is exposed here.
    if(request.method==='GET'&&new URL(request.url).pathname==='/api/auth/config')return json({provider:'sites',configured:true,signInPath:'/signin-with-chatgpt',signOutPath:'/signout-with-chatgpt'});
    const reachResponse=await publicReach(request,{env,db,bodyJSON,json});if(reachResponse)return reachResponse;
    const workerResponse=await handleBuildWorker(request);if(workerResponse)return workerResponse;
    // The one-time code is its own credential, like the build worker's secret: no login or same-site check.
    const agentUploadResponse=await agentHandoffs.upload(request);if(agentUploadResponse)return agentUploadResponse;
    const publicResponse=await publicSharing.api(request);if(publicResponse)return publicResponse;
    const feedResponse=await publicFeedAPI(request);if(feedResponse)return feedResponse;
    const guestResponse=await guestAPI(request);if(guestResponse)return guestResponse;
    const avatarResponse=await creators.publicAvatar(request);if(avatarResponse)return avatarResponse;
    const user=authenticate(request.headers),url=new URL(request.url),parts=url.pathname.replace(/^\/api\/?/,'').split('/').filter(Boolean);
    if(['POST','PATCH'].includes(request.method))verifyWrite(request);
    verifyExpectedUser(request.headers,user);
    if(url.pathname==='/api/card-history')return await handleCardHistory(request,user,{first,rows,sql,bodyJSON,json,iso,uuid,identities:(page:Row[])=>cardRowIdentities(db(),page)});
    if(url.pathname==='/api/work-inbox')return await workInbox(request,user,{first,rows,sql,db,bodyJSON,readPublicationForm,json,uuid,iso,bucket,put:storageBudget.put});
    if(url.pathname==='/api/card-drafts')return await handleCardDrafts(request,user,{sql,rows,first,bodyJSON,json,iso,workJSON});
    const agentHandoffResponse=await agentHandoffs.handle(request,user);if(agentHandoffResponse)return agentHandoffResponse;
    if(url.pathname==='/api/game-runtime/capabilities'&&request.method==='GET'){
      const c=connectedConfig(),enabled=Boolean(c&&typeof runtimeEnv().FUNTRACK_GAME_RUNTIME?.launch==='function');
      return json({enabled,network:enabled?c!.approved:{}});
    }
    if(url.pathname==='/api/game-runtime/preview'&&request.method==='POST'){
      const input=await bodyJSON(request),draft=await first('SELECT * FROM ft_publish_drafts WHERE id=? AND owner_id=? AND expires_at>?',eventId(input.draftId),user.id,iso());
      if(!draft?.game_key)throw new ApiError(404,'DRAFT_EXPIRED','上传草稿已失效，请重新准备');
      const runtime=await launchConnected(draft.game_key,'p-'+draft.id,draft.id,new URL(request.url).origin,user.id);
      if(!runtime)fail(422,'NOT_CONNECTED_WORK','请选择联网作品包');
      return json({gameUrl:runtime.gameUrl,runtime:{mode:runtime.mode,origin:runtime.origin,network:runtime.network}});
    }
    const operationsResponse=await operations.handle(request,user);if(operationsResponse)return operationsResponse;
    const cardFeedResponse=await cardFeed.handle(request,user);if(cardFeedResponse)return cardFeedResponse;
    const cardCoverResponse=await cardCovers.handle(request,user);if(cardCoverResponse)return cardCoverResponse;
    const notificationResponse=await notificationAPI(request,user);if(notificationResponse)return notificationResponse;
    const onboardingResponse=await onboarding.handle(request,user);if(onboardingResponse)return onboardingResponse;
    const creatorResponse=await creators.handle(request,user);if(creatorResponse)return creatorResponse;
    const favoriteResponse=await favorites.handle(request,user);if(favoriteResponse)return favoriteResponse;
    const aiResponse=await ai.handle(request,user);if(aiResponse)return aiResponse;
    const uploadResponse=await uploads.handle(request,user);if(uploadResponse)return uploadResponse;
    const publishDraftResponse=await publishDrafts.handle(request,user);if(publishDraftResponse)return publishDraftResponse;
    const draftCoverResponse=await coverDrafts.handle(request,user);if(draftCoverResponse)return draftCoverResponse;
    const externalCoverResponse=await coverReviews.handle(request,user);if(externalCoverResponse)return externalCoverResponse;
    const autoCoverResponse=await autoCovers.handle(request,user);if(autoCoverResponse)return autoCoverResponse;
    const autoPreviewResponse=await autoPreviews.handle(request,user);if(autoPreviewResponse)return autoPreviewResponse;
    const previewMatch=/^\/api\/works\/([A-Za-z0-9_-]{8,128})\/preview\/([A-Za-z0-9_-]{8,128})$/.exec(url.pathname);
    if(previewMatch&&['GET','HEAD'].includes(request.method))return await autoPreviews.media(request,previewMatch[1],previewMatch[2],user);
    if(parts.length===3&&parts[0]==='works'&&parts[2]==='purge')
      return await purgeWork(request,user,parts[1],{first,rows,bodyJSON,json,db,sql,iso,bucket});
    if(request.method==='GET'&&url.pathname==='/api/works'&&url.searchParams.get('state')==='archived'&&url.searchParams.get('mine')==='1')
      await drainPurge(user.id,{rows,first,bucket,sql});
    const archiveResponse=await handleArchiveAPI(request,user);if(archiveResponse)return archiveResponse;
    const saveResponse=await saves.handle(request,user);if(saveResponse)return saveResponse;
    const discoveryResponse=await handleDiscoveryAPI(request,user);if(discoveryResponse)return discoveryResponse;
    const editResponse=await handleWorkEditAPI(request,user);if(editResponse)return editResponse;
    const buildResponse=await handleBuildAPI(request,user);if(buildResponse)return buildResponse;
    const versionResponse=await handleVersionAPI(request,user);if(versionResponse)return versionResponse;
    if(request.method==='GET') {
      if(parts[0]==='me'&&parts.length===1)return json({user:await userProfile(user),canOperate:operations.permitted(user),canReview:false,onboarding:await onboarding.status(user,request.headers.get('oai-authenticated-user-created-at'))});
      if(parts[0]==='discover'&&parts.length===1)return await discoverFeed(url,user);
      if(parts[0]==='works'&&parts.length===1){if(url.searchParams.get('mine')==='1')return await discover(url,user,true);return json({works:await withWorkStats((await rows(WORK_QUERY+' WHERE '+GAME_DISCOVERY+' ORDER BY w.created_at DESC LIMIT 200')).map(workJSON),user)});}
      // withWorkStats reads the current profile; avoid fetching it twice here.
      if(parts[0]==='works'&&parts.length===2){
        const row=await getWork(parts[1],false);
        const work=(await withWorkStats([workJSON(row)],user))[0];
        const portrait=url.searchParams.get('includePortrait')==='1'&&user.id===row.author_id&&row.cover_key&&await first('SELECT 1 FROM ft_game_portraits WHERE work_id=? AND source_key=?',row.id,row.cover_key);
        return json({work:portrait?{...work,portraitUrl:work.coverUrl+'?aspect=portrait'}:work});
      }
      if(parts[0]==='works'&&parts.length===3&&parts[2]==='embed')return await workEmbed(request,await getWork(parts[1]));
      if(parts[0]==='works'&&parts.length===3&&parts[2]==='like')return await workLike(request,user,parts[1]);
      if(parts[0]==='works'&&parts.length===3&&parts[2]==='comments')return await workComments(url,user,parts[1]);
      if(parts[0]==='comments'&&parts.length===1)return await commentInbox(url,user);
      if(parts[0]==='comments'&&parts.length===3&&parts[2]==='context')return await commentContext(user,parts[1]);
      if(parts[0]==='comments'&&parts.length===3&&parts[2]==='replies')return await commentReplies(url,user,parts[1]);
      if(parts[0]==='comments'&&parts.length===3&&parts[2]==='like')return await commentLike(request,user,parts[1]);
      if(parts[0]==='analytics'&&parts.length===1)return await analytics(url,user);
      if(parts[0]==='feedback'&&parts.length===1){const workId=url.searchParams.get('work');if(workId)await ownWork(workId,user);return json({feedback:(await rows(`SELECT f.*,w.name work_name FROM ft_feedback f JOIN ft_works w ON w.id=f.work_id WHERE w.author_id=?${workId?' AND w.id=?':''} ORDER BY f.created_at DESC LIMIT 200`,...workId?[user.id,workId]:[user.id])).map(feedbackJSON)});}
      if(parts[0]==='cards'&&parts.length===1)return json({cards:await cardRowIdentities(db(),await rows('SELECT c.id,c.author_id,c.snapshot_json FROM ft_cards c WHERE c.deleted_at IS NULL AND c.id=(SELECT d.id FROM ft_cards d WHERE d.author_id=c.author_id ORDER BY d.rowid DESC LIMIT 1) ORDER BY c.created_at DESC LIMIT 200'))});
      if(parts[0]==='cards'&&parts.length===2){const c=parts[1]==='me'?await first('SELECT id,author_id,snapshot_json,deleted_at FROM ft_cards WHERE author_id=? ORDER BY rowid DESC LIMIT 1',user.id):await first('SELECT id,author_id,snapshot_json,deleted_at FROM ft_cards WHERE id=?',parts[1]);if(!c||c.deleted_at)throw new ApiError(404,'CARD_NOT_FOUND','还没有已保存的名片');return json({card:await cardIdentity(db(),{...JSON.parse(c.snapshot_json),id:c.id},c.author_id)});}
      if(parts[0]==='media'&&parts.length===2)return mediaResponse(request,parts[1]);
    }
    if(request.method==='POST') {
      if(parts[0]==='feed'&&parts.length===2&&parts[1]==='impressions')return await recommendations.impressions(request,user);
      if(parts[0]==='imports'&&parts.length===2&&parts[1]==='title')return await importTitle(request,user);
      if(parts[0]==='imports'&&parts.length===2&&parts[1]==='github')return json(await resolveGithubHTML((await bodyJSON(request)).url));
      if(parts[0]==='works'&&parts.length===1)return await publish(request,user);
      if(parts[0]==='works'&&parts.length===3&&parts[2]==='like')return await workLike(request,user,parts[1]);
      if(parts[0]==='works'&&parts.length===3&&parts[2]==='comments')return await addComment(request,user,parts[1]);
      if(parts[0]==='comments'&&parts.length===3&&parts[2]==='like')return await commentLike(request,user,parts[1]);
      if(parts[0]==='sessions'&&parts.length===1)return await createSession(request,user);
      if(parts[0]==='sessions'&&parts.length===3&&parts[2]==='events')return await ingestSession(request,user,parts[1]);
      if(parts[0]==='events'&&parts.length===1)return await ingestEvent(request,user);
      if(parts[0]==='feedback'&&parts.length===1)return await addFeedback(request,user);
      if(parts[0]==='cards'&&parts.length===1)return await createCard(request,user);
      if(url.pathname==='/api/cards/me/works')return await addWorkToCard(request,user);
      if(parts[0]==='cards'&&parts.length===3&&parts[2]==='delete'){
        const card=await first('SELECT id FROM ft_cards WHERE id=? AND author_id=?',parts[1],user.id);
        if(!card)throw new ApiError(404,'CARD_NOT_FOUND','名片不存在');
        // Erase the snapshot. The marker keeps event FKs and prevents an older card becoming current.
        // Repeated requests are safe, including after a lost response.
        await sql("UPDATE ft_cards SET snapshot_json='{}',deleted_at=COALESCE(deleted_at,?) WHERE id=? AND author_id=?",iso(),card.id,user.id).run();
        return json({cardId:card.id,deleted:true});
      }
    }
    return json({error:{code:'NOT_FOUND',message:'接口不存在'}},404);
  }catch(e){return errorResponse(e);}
}

export async function publicCardPageResponse(request:Request,id:string) {
  try{return await publicSharing.page(request,id);}catch(e){return errorResponse(e);}
}
// /u/<public code>: the address inside every account's QR.
export async function publicProfileResponse(request:Request,code:string) {
  try{return await publicSharing.profile(request,code);}catch(e){return errorResponse(e);}
}
export async function mediaResponse(request:Request,id:string) {
  try{authenticate(request.headers);const v=await first('SELECT cover_key,cover_mime FROM ft_work_versions WHERE id=? UNION ALL SELECT cover_key,cover_mime FROM ft_work_metadata WHERE id=? LIMIT 1',id,id);if(!v?.cover_key)throw new ApiError(404,'MEDIA_NOT_FOUND','封面不存在');const object=await readCoverObject(request,v);if(!object)throw new ApiError(404,'MEDIA_NOT_FOUND','封面文件不存在');return new Response(object.body as unknown as BodyInit,{headers:{'Content-Type':v.cover_mime,'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});}catch(e){return errorResponse(e);}
}
export async function gameResponse(request:Request,id:string) {
  try{
    // A visitor's page asks with ?guest=1 (guest-play-routes.mjs) and gets the current version of a work
    // the Feed shows, with no save, whoever is asking. Without the mark this is the account's route it always was.
    const visitor=Boolean(guestGameRoute(request)),user=visitor?null:authenticate(request.headers);
    const v=await first('SELECT game_key,work_id FROM ft_work_versions WHERE id=?',id);
    if(visitor){if(!v?.game_key)guestSignIn();await guestVersion(await guestWork(v!.work_id),{id,game_key:v!.game_key});}
    if(!v?.game_key)throw new ApiError(404,'GAME_NOT_FOUND','游戏不存在');const object=await bucket().get(v.game_key);if(!object)throw new ApiError(404,'GAME_NOT_FOUND','游戏文件不存在');
    // The player's own save for this work travels inside the document, so the game can read it as it starts.
    return new Response(gameDocumentStream(object.body,new URL(request.url).origin,user?await saves.forVersion(user.id,id):null),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':GAME_CSP,'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});}catch(e){return errorResponse(e);}
}
