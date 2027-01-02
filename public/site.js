import {glyph} from './pc-icons.js';
import {mountQuickSearch} from './pc-search.js';
import {mountHall,pcSurface,galleryUI,library,mountGalleryImages,recordPlay,recordLike} from './pc-gallery.js';
import {browseMode,mountBrowse,savedTools} from './pc-browse.js';
import {profileHeader,profileImages,accountCover} from './pc-profile.js';
import {mountDetail,playTools,restorePoster,linkGameTools,gameDiscussion} from './pc-detail.js';
import {enhancePcAccount,pcNavigation,pcPublish} from './pc-header.js';
import {workPublicationDate,mountPublicationDates,mountPublishChoice,needsUploadChoice,syncPublishProgress,canSkipSourceReview,mountCreatorBack,mountHeaderFade,creatorRoute,mountHtmlDrop} from './pc-creator.js';
import {cropImage} from './cover-crop-dialog.js';
import {mountTargets} from './cover-targets.js';
import {phoneViewport} from './phone-viewport.js';
import {mountPhone} from './phone-ui.js';
import {mountPhoneHall,clearPhoneVisits,phoneGame} from './phone-hall.js';
import {createReturnNavigation} from './return-navigation.js';
import {hasUpload,saveUpload,showWorkInbox} from './work-inbox.js';
import {workText,originalWorkMarkup} from './work-localization.js';
import {saveAccountDraft,readAccountDrafts,removeAccountDraft,confirmDraftDelete} from './account-drafts.js';
import {beginEdit,inbox,withInbox,migrateInbox,inboxMarkup,mountDraftFaces,bindDraftMenus,askToLeave} from './card-inbox.js';
import {normalizeSave} from './game-save-rules.js';
import { confirmPurge } from './archive-purge.js';
import {runtimeUploadMarkup,mountRuntimeUpload,isRuntimeFile} from './runtime-upload.js';
import {cardStatsMarkup,mountCardStats} from './card-stats-refresh.js';
import {FEED_CARDS_ENABLED} from './feed-policy.js';
import {createSaveOutbox} from './game-save-outbox.js';
import { createFavoriteControls, mountFavorites } from './favorites.js';
import { mountCardDiscovery } from './feed-card.js';
import { mountOnboarding, onboardingRoute, createOnboardingInvitation, onboardingInvitationMarkup } from './onboarding.js';
import { isIntroRoute, phoneIntroSeen, markPhoneIntroSeen } from './landing/route.js';
import { renderCardUpdate, updatePreviewWork, editorWorks, switchDraft, changedSinceAppend, confirmRestore, sharedIdentityGate } from './card-update-preview.js';
import { consumeCardView, includedNotice, additionOrigin, additionBack, profileBack, renderCardDraftStart } from './card-draft-flow.js';
import { createPublishedCardPrompt, publishedCardChoiceMarkup, mountPublishedCardChoice, explainFirstCard } from './published-card-prompt.js';
import { createNotificationCenter } from './notifications.js';
import {mountPortrait} from './game-portrait.js';
import {startReach,reach,reachEnabled} from './site-reach.js';
import {mountGameplay} from './gameplay-field.js';
import {isGameplay,suggestGameplay,gameplayLabels} from './gameplay.js';
import {mountDevices} from './game-devices.js';
import { mountPublishWizard, publishProgress, normalizePublishDraft } from './publish-wizard.js';
import { mountPublishDraft, sourceForm } from './publish-draft.js';
import { mountCoverSlot, captureMode, coverShowsWork } from './cover-slot.js';
import { openCaptureWindow } from './capture-window.js';
import { shootInFrame, shootOnServer } from './work-shot.js';
import { transportError,withRequestDeadline,UPLOAD_REQUEST_TIMEOUT_MS } from './request-recovery.js';
import {COVER_UPLOAD_HINT,coverFileError} from './cover-rules.js';
import { nameFromFile, nameFromFolder, nameFromGithub, nextName } from './publish-name.js';
import {WORK_CATEGORIES,workCategoryLabel} from './work-categories.js';
import { createWorkTiles, authorHref, safeCover, playIcon, heartIcon, viewCount } from './work-tiles.js';
import {playWording,opensInline} from './play-wording.js';
import { creationMenuMarkup } from './creation-menu.js';
import { t, getLocale, setLocale, registerMessages } from './i18n.js';
import { createGalleryBridge } from './gallery/embed.js';
import { createSaveSync } from './game-saves.js';
import { publicCardPath, legacyPublicCardPath } from './public-card-links.js';
import {discoveryState,disposePublicationControls,hasPendingPublicationControl,publicationFailureMessage,publicationFailureActions} from './publication-controls.js';
import './site.messages.js';
import { changeArchive, isArchived, archivedWorksPath } from './archive-controls.js';
import { emptyState, pageSkeleton, loadingMark } from './empty-state.js';
import { beginRouteLoading, mountMenus } from './experience.js?v=20261117-creator-actions';
import './experience.messages.js';
import { cardShareText, openShareDialog } from './sharing.js';
import { confirmCardDeletion, hasPendingCardDeletion } from './card-actions.js';
import { avatarMarkup } from './avatars.js';
import { openProfileEditor } from './profile-editor.js';
import { mountCreatorHome, updateCreatorFollow } from './creator-home.js';
import { mountCreatorDirectory } from './creator-directory.js';
import { mountLiveCardFace } from './card-face-preview.js';
import {readHistory,mountHistory} from './card-history.js';
import { renderCardWorkspace } from './card-workspace.js';
import { hasCardDraft } from './card-addition.js';
import { mountWorkList } from './studio-work-list.js';
import { creatorWorkspace, createWorkspaceNavigation, workspaceSection } from './creator-workspace.js';
import { mountStudioSearch } from './studio-search.js';
import { withCardIdentity, cardPreviewFingerprint } from './card-identity.js';
import './creator-social.messages.js';
import { signInState } from './sign-in-state.js';
import { CARD_TEMPLATES, NEW_CARD_STYLE, renderPortfolioCard, mountPortfolioCard } from './card-templates.js';
import { syncNavigation } from './navigation.js';
import { mountDiscussion } from './discussion.js';
import { createPlayClock } from './play-clock.js';
import {createGuestVisits} from './guest-visits.js';
import {openGuestPrompt,closeGuestPrompt} from './guest-prompt.js';
import {guestSession,guestSaves,sessionEventsPath,answerIsFinal,guestDiscussionMarkup,withParam} from './guest-play.js';
import { waitForPendingPlayStart } from './play-start-order.js';
import { mountGameDisplay } from './game-display.js';
import { mountSiteFrame, frameableAddress, embedFeedback } from './site-frame.js';
import { authHeaders, assertAuthAccount, authURL, getAuthConfig } from './auth-client.js';
import { previewReferences, isPinnedPreview, prepareCardPreview, frozenAction } from './versioning-state.js';
import { mountDiscovery, clearDiscovery as clearLists, updateDiscoveryWork } from './discovery.js';
import { HTML_UPLOAD_HINT, htmlFileError, htmlImportSizeNotice, isGithubHTMLURL, importErrorText, repositoryImportBlocked, buildAvailabilityMarkup, createBuildAvailability } from './import-status.js';
import {setUploadCapabilities,uploadSizeHint,HTML_MAX_BYTES} from './import-status.js';
// Keep authoring tools out of the browsing module graph. Load only the route's tools;
// the route-number check below prevents a late import from mounting a departed page.
let folderFieldMarkup, mountFolderUpload, createFolderCheck, publishPromptsMarkup, mountPublishPrompts, PROMPT_SOURCES,
  mountAgentPanel, handoffImages, receiveHandoff, agentNotices, rememberVia, forgetHandoff, draftVia,
  publishAiCoverMarkup, mountPublishAi, fitCoverFile, mountDescSuggestion, SUGGESTED_CLASS, cardFaceStepMarkup, mountCardFaceStep,
  mountAnalytics, renderVersioning, renderWorkEdit;
let disposeVersioning=()=>{},hasPendingVersionMutation=()=>false,disposeWorkEdit=()=>{},hasPendingWorkEdit=()=>false;
async function loadRouteTools(path){
  try{
    if(path==='/publish'){
      const modules=await Promise.all([import('./folder-upload.js'),import('./folder-ai-check.js'),import('./publish-prompts.js'),import('./publish-agent.js'),import('./publish-ai.js'),import('./publish-desc.js')]);
      [{folderFieldMarkup,mountFolderUpload},{createFolderCheck},{publishPromptsMarkup,mountPublishPrompts,PROMPT_SOURCES},{mountAgentPanel,handoffImages,receiveHandoff,agentNotices,rememberVia,forgetHandoff,draftVia},{publishAiCoverMarkup,mountPublishAi,fitCoverFile},{mountDescSuggestion,SUGGESTED_CLASS}]=modules;
    }else if(path.startsWith('/cards/me'))({cardFaceStepMarkup,mountCardFaceStep}=await import('./card-face-step.js'));
    else if(path==='/studio/data')({mountAnalytics}=await import('./analytics.js'));
    else if(/^\/studio\/works\/[^/]+\/(edit|discovery)$/.test(path))({renderWorkEdit,disposeWorkEdit,hasPendingWorkEdit}=await import('./work-edit.js'));
    else if(/^\/studio\/works\/[^/]+\/(update|versions)(\/[^/]+)?$/.test(path))({renderVersioning,disposeVersioning,hasPendingVersionMutation}=await import('./versioning.js'));
  }catch(error){throw Object.assign(new Error(t('页面资源未能加载，请重试。')),{reloadDocument:true,cause:error});}
}
let notificationPage=null;
registerMessages({'这个网站不允许在站内打开。':'This site does not allow embedded playback.','暂时无法打开，请稍后重试。':'Unable to open this right now. Try again later.','产品介绍':'Product tour','恢复之前的草稿':'Restore previous draft','页面资源未能加载，请重试。':'Page resources could not load. Please retry.','模板已选好，继续制作你的名片。':'The template is selected. Continue making your card.','这个名片模板不存在。':'This card template does not exist.','网站信息':'Site information','关于':'About','隐私政策':'Privacy','服务条款':'Terms'});
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const main = $('#main');
const workspaceNavigation = createWorkspaceNavigation();
const returns = createReturnNavigation();
const updateStudioSearch = mountStudioSearch($('.site-header'));
const syncHeaderFade = mountHeaderFade($('.site-header'));
const syncCreatorBack = mountCreatorBack($('.site-header'),main);
let intro = null;
let onboardingState=null, onboardingPanel=null;
const onboardingInvitation=createOnboardingInvitation();
const publishedCardPrompt=createPublishedCardPrompt();
mountMenus();
let cardFacePreview = null;
let cardActionMenus = null;
let discussionPanel = null, cardFaceStep = null, cardStatsPanel = null;
let finishRouteLoading = null, publishUploadDraft = null, publishWizard = null;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => crypto.randomUUID();
const read = (key, fallback) => { try { return JSON.parse(sessionStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key,value) => { if(editing&&(key===storage.card||key===storage.preview))return; try { sessionStorage.setItem(key,JSON.stringify(value)); } catch {} };
const storage = {publish:'funtrack.real.publish',card:'funtrack.real.card',preview:'funtrack.real.preview',feedback:'funtrack.real.feedback',views:'funtrack.real.gallery'};
const storageBase={...storage};let draftOwner=null,fileScope='';
let startPending=false, queuedStart=null, analyticsPanel=null, discoveryPanel=null, creatorPanel=null, visitRecorded=false, publishAvailability=null;
let publishFailure=null,publishRelatedWorks=[];
let me=null, authChecked=false, routeNumber=0, currentRoute='', noticeTimer, currentGallery=null, activeSession=null, siteFrame=null;
const scrolls=new Map();
// Two visits to the same route can have different filters and scroll positions.
// Capture before disposing the grid. A scroll listener can see the next entry
// while the outgoing page is collapsing and overwrite its saved position.
const visitScroll=new Map();
let activeVisit,historyTraversal=false;
// Reopening the identical hash creates a new entry without a hashchange.
// Keep the visible page associated with that entry until it is disposed.
globalThis.navigation?.addEventListener?.('currententrychange',({from,navigationType})=>{
  if(navigationType&&navigationType!=='replace')historyTraversal=navigationType==='traverse';
  if(from?.key===activeVisit&&from?.url===location.href)activeVisit=navigation.currentEntry.key;
});
function desktopScroll(raw){
  return activeVisit ? visitScroll.get(activeVisit)??0 : scrolls.get(raw)||0;
}
const galleryViews=new Map(Object.entries(read(storage.views,{})));
const feedbackDrafts=read(storage.feedback,{});
let publishDraft=normalizePublishDraft({name:'',desc:'',source:'html',url:'',key:uid(),...read(storage.publish,{})}),publishFile=null,coverFile=null,phoneFile=null,phonePreview='',coverPreview='',publishPending=false,publishError='',githubPending=false,githubJob=0,buildPollTimer,buildPollRevision=0,buildCancelPending=false,buildPollError='',publishDesc=null;
// A draft is always a new card: whatever was stored, it has the one layout and back made now.
let updateSnapshot=null;
let cardDraft={ids:[],signature:'',...read(storage.card,{}),...NEW_CARD_STYLE},preview=read(storage.preview,null),cardPending=false,cardError='',cardKey=uid();
let sessionQueues=new Set(),actionQueue=new Map();
const retiringGames=new Set(),saveClosures=new Set();
const socialState=new Map(),likePending=new Set(),likeRetry=new Map();
// A signed-out visitor may open and play works (2026-12-23). guestVisits is what their browser keeps for it.
const guestVisits=createGuestVisits();
class ApiError extends Error { constructor(message,status,code){super(message);this.status=status;this.code=code;} }
async function api(path, options={}) {
  if(options.timeoutMs){const {timeoutMs,...rest}=options;return withRequestDeadline(signal=>api(path,{...rest,signal}),{signal:rest.signal,timeoutMs});}
  // Everything under /api/public/ is asked without an account: no session cookie, no token, and no wait for the
  // sign-in service. A visitor's play and view are posted there, under the id their browser keeps (guest-visits.js).
  const publicRead=path.startsWith('/api/public/')&&(!options.method||['GET','POST'].includes(options.method));
  // draftOwner pins this document to the account that loaded its drafts.
  // Switching accounts needs a fresh document, never rebinding old callbacks.
  const expectedUserId=publicRead?null:draftOwner;
  const assertCurrent=()=>{
    if(expectedUserId&&draftOwner!==expectedUserId)throw new ApiError('登录账号已变化，请刷新页面后重试。',409,'AUTH_SESSION_CHANGED');
    if(!publicRead)assertAuthAccount(expectedUserId);
  };
  const auth=publicRead?{}:await authHeaders(expectedUserId);
  const headers={...auth,...(options.headers||{})};
  assertCurrent();
  if(expectedUserId)headers['X-Funtrack-Expected-User']=expectedUserId;
  if(options.method&&options.method!=='GET')headers['X-Funtrack-CSRF']='1';
  if(publicRead&&options.method==='POST')headers['X-Funtrack-Guest']=guestVisits.id();
  if(options.body && !(options.body instanceof FormData) && !(typeof Blob!=='undefined'&&options.body instanceof Blob)) {headers['Content-Type']='application/json';options={...options,body:JSON.stringify(options.body)};}
  // Only explicit pre-dispatch auth refusals can be retried. A transport
  // failure or an unrelated 401 may already have reached the publisher.
  const {download,...request}=options;
  request.headers=headers;
  let response,data;
  for(let attempt=0;attempt<2;attempt++){
    try {response=await fetch(path,{...request,credentials:publicRead?'omit':'same-origin'});} catch(error) {throw transportError(error,options.signal);}
    if(download&&response.ok){
      let file;
      try {file=await response.blob();} catch(error) {throw transportError(error,options.signal);}
      assertCurrent();
      return file;
    }
    try{data=await response.json();}catch(error){if(options.signal?.aborted||error instanceof TypeError)throw transportError(error,options.signal);throw new ApiError("服务暂时不可用，请稍后重试。",response.status,'BAD_RESPONSE');}
    assertCurrent();
    if(attempt || response.status!==401 || !auth.Authorization || headers.Authorization!==auth.Authorization ||
       !['AUTH_SESSION_REFRESH_REQUIRED','AUTH_REQUIRED'].includes(data?.error?.code))break;
    const upload=/^\/api\/(?:publish-drafts|uploads|builds|imports|ai|agent\/handoffs)(?:[/?]|$)/.test(path)
      || (path==='/api/work-inbox' && request.body instanceof FormData)
      || (request.method==='POST' && /^\/api\/works(?:\/[^/]+\/versions)?$/.test(path));
    if(!upload && (options.method||'GET')!=='GET')break;
    options.signal?.throwIfAborted();
    const fresh=await authHeaders(expectedUserId,auth);
    assertCurrent();
    options.signal?.throwIfAborted();
    request.headers={...headers,Authorization:fresh.Authorization};
  }
  if(path==='/api/me'&&response.ok){assertAuthAccount(data.user?.id);if(data.user)data.user.canOperate=Boolean(data.canOperate);}
  if(!response.ok){const error=new ApiError(data.error?.message||"暂时无法完成，请重试。",response.status,data.error?.code);for(const field of ['current','existingWork','existingVersion'])if(data.error?.[field])error[field]=data.error[field];throw error;}
  return data;
}
// 交给 Agent: the work and its cover come back as files, asked for as this account like every other request.
// A refusal is JSON, as from api().
async function agentDownload(path){
  return api(path,{download:true,cache:'no-store'});
}
const notificationCenter=createNotificationCenter({header:$('#notification-entry'),api,esc,notify,onSessionChanged:()=>{me=null;authChecked=false;identity();}});
const favorites=createFavoriteControls({api,notify,owner:()=>draftOwner,signedOut:()=>{void openGuestPrompt('favorite',{signInHref:signInTo(route().raw)});}});
function signinURL(){return authURL('sign-in','/site.html'+(location.hash||'#/'));}
// Where a visitor goes to sign in so that they come back to `path`. It works before, and without, the sign-in service's settings.
function signInTo(path){const back='/site.html#'+path;return getAuthConfig().provider==='unknown'?'/auth/sign-in.html?return_to='+encodeURIComponent(back):authURL('sign-in',back);}
function signinLink(label=t("登录")){return `<a class="button primary" href="${esc(signinURL())}" target="_top">${esc(label)}</a>`;}
const phoneHeader=phoneViewport();
let detachAccount;
function syncDesktopAccount(previousTrigger){
  const root=$('#identity');
  detachAccount?.();
  detachAccount=null;
  if(me&&!phoneHeader.matches){
    const owner=me.id;
    detachAccount=enhancePcAccount(root,me.name,previousTrigger,(art,signal)=>accountCover(art,owner,api,signal));
  }
}
phoneHeader.addEventListener('change',()=>{
  identity();
  if(pcSurface(route().path)&&!activeSession&&!siteFrame&&!startPending){
    void renderRoute({localeOnly:true});return;
  }
  if(!document.documentElement.dataset.creatorRoute)return;
  updateStudioSearch(Boolean(me?.id&&workspaceSection(route()))||!phoneHeader.matches);
});
function identity(){
  notificationCenter.setUser(me);
  const previousTrigger=$('#identity .avatar, .account-trigger');
  const hadFocus=previousTrigger&&previousTrigger===document.activeElement;
  $('#identity').innerHTML=me?`<details class="account-menu">
    <summary class="account-trigger" data-account-id="${esc(me.id)}" aria-label="${esc(t('账号菜单：{name}',{name:me.name}))}">
      ${avatarMarkup(me,{className:'account-avatar'})}<span class="identity-name" aria-hidden="true">${esc(me.name)}</span>
      <svg class="account-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
    </summary>
    <div class="account-options">
      <div class="account-identity">${avatarMarkup(me,{className:'account-avatar'})}<div><span>${t('当前账号')}</span><strong dir="auto">${esc(me.name)}</strong></div></div>
      <div class="account-group" role="group" aria-labelledby="account-personal-label">
        <p class="account-group-label" id="account-personal-label">${t('个人与浏览')}</p>
        <a href="#/author/${encodeURIComponent(me.id)}">${t('个人主页')}</a>
        <a href="#/following">${t('关注列表')}</a>
        <a href="#/favorites">${t('我的收藏')}</a>
      </div>
      <div class="account-group" role="group" aria-labelledby="account-creation-label">
        <p class="account-group-label" id="account-creation-label">${t('创作')}</p>
        <a href="#/studio/works">${t('创作中心')}</a>
        ${me.canOperate?'<a href="/operations.html">运营后台</a>':''}
        ${!onboardingState?.creatorReady?`<a href="#/welcome">${t('创作入门')}</a>`:''}
      </div>
      ${getAuthConfig().smsEnabled&&!getAuthConfig().smsSubject&&!me.canOperate?`<div class="account-session"><a href="/auth/sign-in.html?method=bind&amp;return_to=${encodeURIComponent('/site.html'+location.hash)}" target="_top">${getLocale()==='en'?'Manage phone number':'绑定与管理手机号'}</a></div>`:''}
      <div class="account-session"><a href="${esc(authURL('sign-out','/site.html#/feed'))}" target="_top">${t('退出登录')}</a></div>
    </div>
  </details>`:getAuthConfig().provider==='unknown'?'':`<a class="button quiet" href="${esc(signinURL())}" target="_top">${t('登录')}</a>`;
  // The profile dialog keeps this node as its return-focus target. Keep it
  // connected through same-account profile/locale refreshes, with fresh content.
  if(me&&previousTrigger?.tagName==='SUMMARY'&&previousTrigger.dataset.accountId===me.id){
    const nextTrigger=$('.account-trigger');
    previousTrigger.innerHTML=nextTrigger.innerHTML;
    previousTrigger.setAttribute('aria-label',nextTrigger.getAttribute('aria-label'));
    nextTrigger.replaceWith(previousTrigger);
  }
  if($('#identity')?.querySelector){
    syncDesktopAccount(previousTrigger);
    if(hadFocus)$('#identity .avatar, .account-trigger')?.focus({preventScroll:true});
  }
}
function editProfile(avatarFirst=false){
  if(!me)return;const owner=me.id;
  const profileAPI=(path,options)=>{if(me?.id!==owner||draftOwner!==owner)throw new ApiError(t('请重新登录后重试。'),401,'AUTH_SESSION_CHANGED');return api(path,options);};
  let background;
  const avatarEditor=phoneHeader.matches?null:{};
  const editor=openProfileEditor({user:me,api:profileAPI,notify,avatarEditor,onSaved:user=>{
    if(me?.id!==owner||user?.id!==owner)return;
    background?.save();me={...me,...user};identity();clearDiscovery();syncCardPreview(me);
    const r=route();if(r.path==='/feed'||r.path==='/cards'||r.path==='/following'||r.path.startsWith('/card/')||r.path.startsWith('/cards/')||r.path==='/author/'+encodeURIComponent(me.id)||r.path==='/author/'+me.id)renderRoute();
  }});
  if(editor&&!phoneHeader.matches)background=profileImages(editor,owner,desktopPage?.works||[],notify,avatarFirst===true,avatarEditor);
}
function notify(message,undo){
  const notice=$('#notice'),desktop=notice.closest('.hall');
  const pause=()=>clearTimeout(noticeTimer);
  const hide=()=>{pause();notice.hidden=true;notice.replaceChildren();};
  const resume=()=>{pause();noticeTimer=setTimeout(hide,2300);};
  pause();
  notice.textContent=t(message);
  notice.onfocusin=notice.onmouseenter=desktop?pause:null;
  notice.onfocusout=notice.onmouseleave=desktop?resume:null;
  if(desktop&&typeof undo==='function'){
    const button=document.createElement('button');
    button.type='button';button.textContent=t('撤销');
    button.onclick=()=>{hide();undo();};
    notice.insertAdjacentHTML('afterbegin',message==='已加入收藏'?glyph.BookmarkSimpleFill:glyph.BookmarkSimple);
    notice.append(button);
  }
  notice.hidden=false;
  noticeTimer=setTimeout(hide,desktop?(undo?4400:2100):3500);
}
function urlFor(path){return '#'+path;}
function go(path){if(location.hash==='#'+path)renderRoute();else location.hash=path;}
function canonicalPath(path){if(path==='/'||path==='/discover')return '/feed';if(path==='/creators')return '/cards';if(path==='/studio/review')return '/studio/works';if(path==='/studio/card/templates'||path==='/cards/me/templates')return '/cards/me/template';if(path==='/studio/card'||path.startsWith('/studio/card/'))return '/cards/me'+path.slice('/studio/card'.length);return path;}
function route(){const raw=(location.hash.slice(1)||'/');const index=raw.indexOf('?');return {path:canonicalPath(index<0?raw:raw.slice(0,index)),params:new URLSearchParams(index<0?'':raw.slice(index+1)),raw};}
function safeExternal(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}}
function date(value){if(!value)return '';const d=new Date(typeof value==='number'&&value<1e12?value*1000:value);return Number.isNaN(d.valueOf())?'':d.toLocaleDateString(getLocale(),{month:'short',day:'numeric'});}
function n(value){return typeof value==='number'&&Number.isFinite(value)?value.toLocaleString(getLocale()):'—';}
// The work page's back link says where it goes: the Feed, or the category it was opened from.
function backLabel(from){const [path,search='']=from.split('?');if(path!=='/feed'&&path!=='/')return t('← 返回');const category=new URLSearchParams(search).get('category'),found=WORK_CATEGORIES.find(item=>item.id===category);return found?t('← 返回{category}',{category:t(found.short)}):t('← 返回发现');}
function cover(work, href, label=true){const src=safeCover(work.coverUrl);return `<a class="cover${src?'':' empty-cover'}" href="${esc(href)}" aria-label="${t("查看")} ${esc(work.name)}">${src?`<img src="${esc(src)}" alt="${esc(work.name)}" loading="lazy">`:`<span aria-hidden="true">${esc(work.name)}</span>`}${label?`<span class="tag">${t(workCategoryLabel(work.category))}</span>`:''}</a>`;}
const {workTile,workHero,workHref}=createWorkTiles({route,socialControls});
const gallery=galleryUI({route,likesOf:w=>socialState.get(w.id)?.likesCount??w.likesCount??0,favorite:work=>favorites.button(work),socialControls,workHref,esc});
const restoreSearch=mountQuickSearch($('.site-header'),{api,ui:gallery,currentUser:()=>me?.id,isPhone:()=>phoneHeader.matches,route});
let desktopPage,disposeHall;
function pcGrid(grid){
  grid.classList.add('pc-grid');
  return {refresh(){},dispose(){}};
}
function clearDiscovery(){clearLists();clearPhoneVisits();}
function browseOptions(r){
  return {r,user:me?.id,api,syncSocial,ui:gallery,
    replaceRoute(current){
      current.raw=current.path+(current.params.size?'?'+current.params:'');
      currentRoute=current.raw;
      history.replaceState(history.state,'','#'+currentRoute);
    },
    liked:w=>socialState.get(w.id)?.liked??w.likedByMe,
    restore:()=>{
      const top=activeVisit?visitScroll.get(activeVisit):scrolls.get(r.raw);
      if(top==null)return;
      requestAnimationFrame(()=>{if(route().raw===r.raw)window.scrollTo({top,behavior:'instant'});});
    }};
}
function workImage(work,className=''){const src=safeCover(work.coverUrl);return src?`<img class="${className}" src="${esc(src)}" alt="${esc(work.name)}">`:`<div class="image-placeholder ${className}">${esc(work.name)}</div>`;}
function commentIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-8 8H4l1.7-4.1A8 8 0 1 1 20 11.5Z"/></svg>';}


function empty(title,description,action=''){return emptyState({kind:route().path.startsWith('/cards')?'cards':'works',title,description,action});}
function studio(content){return `<div class="page studio-page"><div class="studio-main">${content}</div></div>`;}
function cardsPage(content,tab='mine'){return `<div class="page cards-page ${tab==='mine'?'card-builder-page':''}">${content}</div>`;}
function cardBuilderTop(saved=null,back=null){return `<div class="card-builder-top"><a class="back" href="${back?esc(back.href):'#/cards'}">← ${t(back?back.label:"返回名片管理")}</a>${saved?`<a class="text-link" href="#/card/${encodeURIComponent(saved.id)}">${t("我的已保存名片")} ↗</a>`:''}${cardDraft.previousDraft?`<button type="button" class="text-link" data-restore-draft>${t("恢复之前的草稿")}</button>`:''}</div>`;}
function cardProfile(card){return {signature:typeof card.signature==='string'?card.signature:'',headline:typeof card.headline==='string'?card.headline:'',website:safeExternal(card.website),backStyle:['ink','ivory','cobalt'].includes(card.backStyle)?card.backStyle:'ink'};}
function pageError(error,r){if(r?.path==='/publish'&&error.code==='AUTH_LOAD_FAILED'&&getAuthConfig().provider==='clerk')return signInState(signinLink(t('登录 / 注册')));if(error.status===401){me=null;identity();const standalone=getAuthConfig().provider==='clerk';return signInState(signinLink(t(standalone?"登录 / 注册":"使用 ChatGPT 登录")));}return `<div class="page narrow">${r?.path==='/cards/me'&&r.params.has('addWork')?`<a class="back" href="#/studio/works">← ${t('返回我的作品')}</a>`:''}<section class="error-state"><h2>${t("暂时没能加载")}</h2><p>${esc(t(error.message))}</p><button class="button" data-action="${error.reloadDocument?'reload-document':'reload'}">${t("重试")}</button></section></div>`;}
function head(title,subtitle='',action=''){return `<div class="page-head"><div><h1>${esc(title)}</h1>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div>${action}</div>`;}
function saveCardDraft(){for(const key of ['name','bio','headline','website','avatarUrl'])delete cardDraft[key];write(storage.card,cardDraft);}
function syncCardPreview(user){
  if(!preview||preview.authorId!==user?.id)return;
  const updated=withCardIdentity(preview,user),fingerprint=cardPreviewFingerprint(updated);
  if(cardPreviewFingerprint(preview)===fingerprint){if(JSON.stringify(preview.stats??null)!==JSON.stringify(updated.stats??null)){preview.stats=updated.stats;write(storage.preview,preview);}return;}
  preview={...updated,fingerprint,saveKey:uid()};write(storage.preview,preview);
}
// A suggested image may occupy an empty draft slot, but must never be published as an accepted cover.
async function saveWithPictures(d,game,cover,phone){
  const copy={...d},suggestions={};
  async function picture(file,slot){
    if(file||!d.upload?.key)return file;
    const key=JSON.stringify([d.upload.key,d.category,...(slot==='portrait'?['portrait']:[])]);
    const record=d.aiCovers?.[key];
    if(record?.status!=='ready')return null;
    const item=await fileStore('get','ai-cover:'+key);
    if(item?.id!==record.id||!(item.file instanceof Blob))return null;
    suggestions[slot]={key,record};
    return item.file;
  }
  const [main,vertical]=await Promise.all([picture(cover,'cover'),picture(phone,'portrait')]);
  if(d!==publishDraft)throw Error(t('草稿未同步，请手动保存'));
  if(Object.keys(suggestions).length)copy.suggestions=suggestions;
  return saveUpload(api,copy,game,main,vertical);
}
let autosaver;
function savePublish(){write(storage.publish,publishDraft);autosaver?.schedule();}
function watchUpload(d,form,owner){
  let timer,running,dirty=false,closed=false,generation=0;
  const current=()=>owner===draftOwner&&me?.id===owner&&d===publishDraft;
  const stamp=()=>JSON.stringify([d.aiCovers,d.name,d.desc,d.category,d.devices,d.source,d.url,d.githubURL,d.step,d.coverOrigin,d.phoneOrigin,d.githubBuild?.id]);
  const snapshot=()=>[stamp(),publishFile,coverFile,phoneFile];
  let last=snapshot();
  const changed=()=>snapshot().some((v,i)=>v!==last[i]);
  const note=document.createElement('small');
  note.className='tiny muted draft-note';note.setAttribute('role','status');
  const save=form.querySelector('[data-save-upload]');
  if(phoneHeader.matches)save.parentElement.before(note);
  else save.before(note);
  function report(state,text){
    note.dataset.state=state;
    note.textContent=t(text);
  }
  async function flush(){
    clearTimeout(timer);
    if(running)return running;
    if(!current()||!dirty||!changed()||publishPending||githubPending)return;
    const source=publishSource();
    if(!hasUpload(d,source.file)&&!coverFile&&!phoneFile)return;
    dirty=false;
    const captured=snapshot(),saving=generation;
    report('saving','正在保存草稿…');
    running=saveWithPictures(d,source.file,coverFile,phoneFile).then(saved=>{
      if(!current()||saving!==generation)return;
      d.inbox={id:saved.id,revision:saved.revision};
      write(storage.publish,d);last=captured;
      report('saved','草稿已保存');
      if(closed&&route().path==='/studio/works'&&route().params.get('inbox')==='1')renderRoute();
    }).catch(()=>{if(current()&&saving===generation){
      report('failed','草稿未同步，请手动保存');
      if(closed)notify(note.textContent);
    }}).finally(()=>{running=null;if(dirty)void flush();});
    return running;
  }
  function schedule(){
    if(closed||!current()||!changed())return;
    dirty=true;clearTimeout(timer);note.textContent='';
    timer=setTimeout(flush,1600);
  }
  function hide(){if(document.hidden)void flush();}
  document.addEventListener('visibilitychange',hide);
  // A new Agent delivery is a separate work. A late save for the previous
  // draft must not attach its inbox id to the work we just received.
  function beginHandoff(){
    generation++;clearTimeout(timer);dirty=false;delete d.inbox;note.textContent='';
  }
  return {schedule,beginHandoff,async settle(){clearTimeout(timer);dirty=false;await running;},
    close(){closed=true;document.removeEventListener('visibilitychange',hide);void flush();}};
}
registerMessages({'正在保存草稿…':'Saving draft…','草稿已保存':'Draft saved','草稿未同步，请手动保存':'Draft not synced. Save manually.'});
// Fill the work's name from what was just chosen, unless the creator has written their own (publish-name.js).
function suggestName(value){
  const input=$('#publish-name');if(!input)return;
  const next=nextName(publishDraft.name,publishDraft.autoName,value);if(next===null)return;
  input.value=next;input.dispatchEvent(new Event('input',{bubbles:true}));publishDraft.autoName=next;savePublish();
}
// The live link being published, when it is one the server may read (https only); '' otherwise.
function chosenLink(){
  const url=publishDraft.url?.trim();if(publishDraft.source!=='url'||!url)return '';
  try{return new URL(url).protocol==='https:'?url:'';}catch{return '';}
}
// The upload field can change before the server has checked the previous URL.
function watchLink(form){
  const input=form.querySelector('#publish-url'), status=form.querySelector('#embed-status');
  let timer,revision=0,requested='';
  const unknown='暂时无法确认能否站内试玩，请检查链接或稍后重试。';
  const refused='该网站不允许在 TryMe 内试玩。建议上传单个 HTML 文件或作品文件夹。';
  async function inspect(){
    clearTimeout(timer);
    const url=chosenLink();
    if(!form.isConnected||!url||requested===url)return;
    requested=url;
    const current=revision;
    status.textContent=t('正在检查能否站内试玩…');
    let result;
    try{result=await api('/api/imports/title',{method:'POST',body:{url,checkEmbed:true}});}catch{}
    if(!form.isConnected||current!==revision||chosenLink()!==url)return;
    if(result?.title)suggestName(result.title);
    const embed=result?.embed;
    const message=embed?.allowed?'未发现站内试玩限制。':embed?.reason==='REFUSED'?refused:unknown;
    status.textContent=t(message);
    if(!embed?.allowed&&!status.getClientRects().length)notify(message);
  }
  function schedule(){
    clearTimeout(timer);
    revision++;requested='';status.textContent='';
    if(publishDraft.source!=='url')return;
    if(chosenLink())timer=setTimeout(inspect,500);
    else if(/^http:\/\//i.test(input.value.trim()))status.textContent=t('站内试玩需要 HTTPS 链接，也可以上传 HTML 文件或文件夹。');
  }
  form.addEventListener('input',event=>{
    if(['source','url'].includes(event.target.name))schedule();
  });
  input.addEventListener('change',inspect);
  schedule();
}
// Files are read here; a whole GitHub project's README is read by the server at the build's pinned commit.
function suggestDesc(file){
  const source=publishDraft.source,githubURL=publishDraft.githubURL;
  void publishDesc?.suggest({file,current:()=>publishFile===file&&publishDraft.source===source&&publishSource().file===file&&(source!=='github'||publishDraft.githubURL===githubURL)});
}
function suggestDescFromLink(){
  const url=chosenLink();if(!url)return;
  void publishDesc?.suggest({url,current:()=>chosenLink()===url});
}
function suggestDescFromBuild(buildId){
  const owner=draftOwner,url=publishDraft.githubURL;
  void publishDesc?.suggest({buildId,current:()=>draftOwner===owner&&publishDraft.source==='github'&&publishDraft.githubURL===url&&matchingBuild()?.id===buildId});
}
function saveFeedback(){write(storage.feedback,feedbackDrafts);}
function contentKey(){return JSON.stringify({ids:cardDraft.ids,template:cardDraft.template,signature:cardDraft.signature,backStyle:cardDraft.backStyle});}
function invalidatePreview(){cardError='';cardKey=uid();saveCardDraft();}
async function readMine(state='active'){
  const works=[];let cursor=null;
  do{const params=new URLSearchParams({mine:'1',state,limit:'48'});if(cursor)params.set('cursor',cursor);const page=await api('/api/works?'+params);works.push(...page.works);cursor=page.nextCursor;}while(cursor);
  return works;
}

async function activateDrafts(user){
  if(draftOwner===user.id){syncCardPreview(user);return;}
  updateSnapshot=null;
  const legacyOwner=read('funtrack.real.owner',null),canMigrate=(!legacyOwner||legacyOwner===user.id)&&!read('funtrack.real.migrated:'+user.id,false);
  if(typeof editing!=='undefined')editing=null;
  draftOwner=user.id;cardPending=false;cardError='';stopBuildPolling();githubJob++;githubPending=false;clearDiscovery();socialState.clear();likePending.clear();likeRetry.clear();fileScope=user.id+':';Object.keys(storage).forEach(key=>storage[key]=storageBase[key]+':'+user.id);
  const stored=(key,fallback)=>read(storage[key],canMigrate?read(storageBase[key],fallback):fallback);
  publishDraft=normalizePublishDraft({name:'',desc:'',source:'html',url:'',key:uid(),...stored('publish',{})});
  cardDraft={ids:[],signature:'',...stored('card',{}),...NEW_CARD_STYLE};
  preview=stored('preview',null);if(preview&&!preview.fingerprint&&typeof preview.signature==='string'){preview.fingerprint=preview.signature;preview.signature='';}Object.keys(feedbackDrafts).forEach(key=>delete feedbackDrafts[key]);Object.assign(feedbackDrafts,stored('feedback',{}));Object.values(feedbackDrafts).forEach(d=>d.pending=false);
  syncCardPreview(user);galleryViews.clear();Object.entries(stored('views',{})).forEach(([key,value])=>galleryViews.set(key,value));
  [publishFile,coverFile,phoneFile]=await Promise.all([fileStore('get','game'),fileStore('get','cover'),fileStore('get','phone-cover')]);
  if(canMigrate){if(!publishFile){publishFile=await fileStore('get','game',null,true);if(publishFile)await fileStore('put','game',publishFile);}if(!coverFile){coverFile=await fileStore('get','cover',null,true);if(coverFile)await fileStore('put','cover',coverFile);}}
  if(publishDraft.category==='game'&&publishDraft.devices==='mobile'&&coverFile&&!phoneFile&&!publishDraft.splitCovers){
    phoneFile=coverFile;coverFile=null;publishDraft.phoneOrigin=publishDraft.coverOrigin;
    await fileStore('put','phone-cover',phoneFile);await fileStore('delete','cover');
  }
  if(publishDraft.category==='game')publishDraft.splitCovers=true;
  refreshCoverPreview();savePublish();saveCardDraft();saveFeedback();write(storage.preview,preview);write(storage.views,Object.fromEntries(galleryViews));if(!legacyOwner)write('funtrack.real.owner',user.id);write('funtrack.real.migrated:'+user.id,true);
}
async function loadMe(){try{const data=await api('/api/me');me=data.user;onboardingState=data.onboarding||null;guestVisits.signedIn(Boolean(me));}catch(e){if(e.status!==401)throw e;me=null;guestVisits.signedIn(false);}finally{identity();}authChecked=true;if(me){
    await activateDrafts(me);
    try{await migrateInbox(me.id);}catch{notify(t('无法读取草稿箱。'));}
  }
}

function applyHTML(html,number){
  if(number!==routeNumber)return false;
  finishRouteLoading?.();finishRouteLoading=null;
  const current=route(),inside=Boolean(me?.id && workspaceSection(current));
  updateStudioSearch(inside||Boolean(document.documentElement.dataset.creatorRoute&&!phoneHeader.matches));
  const origin=inside ? workspaceNavigation.origin(me.id,history) : undefined;
  main.innerHTML=creatorWorkspace(html,{route:current,user:me,origin});
  if(!inside&&['discover','favorites','profile','detail'].includes(document.documentElement.dataset.creatorRoute)&&!phoneHeader.matches)
    window.scrollTo({top:desktopScroll(current.raw),behavior:'instant'});
  returns.decorate(main,current,me);
  syncNavigation();
  // Let the route initialize its search field before restoring a returned visit.
  if(history.state?.pcFinder)queueMicrotask(()=>{if(number===routeNumber)restoreSearch();});
  requestAnimationFrame(()=>{if(number===routeNumber)window.scrollTo(0,main.closest?.('.hall')?desktopScroll(current.raw):scrolls.get(current.raw)||0);});
  return true;
}
// Publication starts a temporary editor. The previous tab draft stays intact
// until its owner explicitly opens it from the workspace.
let editing=null,asking=false;
const editorPage=r=>['/cards/me','/cards/me/template','/cards/me/preview'].includes(r.path)
  && !['addWork','editCard','append','templateFrom','restoreDraft'].some(key=>r.params.has(key));
function openEditor(draft,view=null,id=null,expected,sourceDraft=null){
  if(cardPending||!draftOwner||me?.id!==draftOwner)return false;
  editing=beginEdit(draftOwner,{...draft,...NEW_CARD_STYLE},view,id);
  editing.expected=expected;
  editing.sourceDraft=sourceDraft;
  editing.newId=uid();
  cardDraft=editing.draft;preview=editing.preview;cardError='';cardKey=uid();
  return true;
}
function closeEditor(){
  editing=null;
  cardDraft={ids:[],signature:'',...read(storage.card,{}),...NEW_CARD_STYLE};
  preview=read(storage.preview,null);cardError='';cardKey=uid();
}
function dirtyEditor(){
  return editing&&!editing.saved&&editing.owner===draftOwner&&me?.id===draftOwner&&editing.changed(cardDraft);
}
window.addEventListener('beforeunload',event=>{
  if(dirtyEditor()){event.preventDefault();event.returnValue=true;}
});
function guardEditor(next){
  if(cardPending?.appendRoute===currentRoute){
    history.replaceState(null,'','#'+currentRoute);
    notify(t('请等待名片保存完成。'));
    return true;
  }
  if(!editing)return false;
  if(editing.owner!==draftOwner||draftOwner!==me?.id){closeEditor();return false;}
  if(editing.appendRoute){
    // Opening a work from the preview's index is part of the same edit.
    if(next.raw===editing.appendRoute||
       (next.path.startsWith('/work/')&&next.params.get('from')===editing.appendRoute))return false;
  }else if(editorPage(next))return false;
  if(!cardPending&&!dirtyEditor()){closeEditor();return false;}
  // Preserve the actual form, focus and 3D view while the decision is pending.
  history.replaceState(null,'','#'+currentRoute);
  if(cardPending){notify(t('请等待名片保存完成。'));return true;}
  if(asking)return true;
  const active=editing;
  asking=true;
  askToLeave(async action=>{
    if(active===editing&&me?.id===active.owner&&draftOwner===active.owner&&action!=='stay'){
      if(action==='save'){
        const current=()=>active===editing&&me?.id===active.owner&&draftOwner===active.owner;
        let message;
        try{
          const saved=await saveAccountDraft(api,active.sourceDraft||{id:active.newId,revision:0},cardDraft);
          message=saved.copy?'已另存一份，其他设备的修改已保留。':'已保存到草稿箱';
          if(current()&&active.id)await finishEditor();
        }catch(error){
          if(!current()){asking=false;return true;}
          if(error.status&&error.status<500&&error.status!==408)return false;
          try{
            await withInbox(active.owner,box=>{
              if(current())box.save(active.newId,cardDraft,preview);
            });
          }catch{return false;}
          message='仅保存在本机，请联网后在草稿箱同步。';
        }
        if(!current()){asking=false;return true;}
        notify(t(message));
      }
      closeEditor();go(next.raw);
    }
    asking=false;
    return true;
  });
  return true;
}
async function finishEditor(){
  if(!editing)return;
  editing.saved=true;
  if(editing.id){
    try{
      const active=editing,previous=cardDraft.previousDraft;
      await withInbox(active.owner,box=>box.finish(active.id,previous,active.expected));
      if(active!==editing||me?.id!==active.owner||draftOwner!==active.owner)return;
      if(editing.id==='legacy'){
        sessionStorage.removeItem(storage.preview);
        sessionStorage.removeItem(storage.card);
      }
    }
    catch{notify(t('已保存名片，但未能移除本地草稿。'));}
  }
}
async function renderRoute(options={}){
  // Existing shared hash links should reach the public card before Clerk or
  // private APIs load. In-app navigation keeps the signed-in management view.
  const publicPath=(!authChecked||!me)&&legacyPublicCardPath(location.hash);
  if(publicPath){location.replace(publicPath);return;}
  intro?.dispose();intro=null;
  closeGuestPrompt();
  document.documentElement.classList.remove('intro-route');
  if(!options.localeOnly)visitRecorded=false;
  onboardingPanel?.dispose();onboardingPanel=null;
  notificationPage?.dispose();notificationPage=null;notificationCenter.onRoute();
  cardStatsPanel?.dispose();cardStatsPanel=null;
  cardFaceStep?.dispose();cardFaceStep=null;
  cardFacePreview?.dispose();cardFacePreview=null;
  cardActionMenus?.abort();cardActionMenus=null;
  const previousRoute=currentRoute;
  if(activeVisit){
    visitScroll.set(activeVisit,window.scrollY);
    if(visitScroll.size>100)visitScroll.delete(visitScroll.keys().next().value);
  }
  activeVisit=globalThis.navigation?.currentEntry?.key;
  const r=route(),number=++routeNumber;siteFrame?.dispose();siteFrame=null;
  if(r.path==='/feed'&&['website','other'].includes(r.params.get('category'))){
    r.params.set('category','game');r.params.set('view','all');
    for(const key of ['cursor','page','mood'])r.params.delete(key);
    r.raw='/feed?'+r.params;
    history.replaceState(history.state,'','#'+r.raw);
  }
  if(me?.id)workspaceNavigation.beforeRoute(currentRoute,r,me.id,main);
  discussionPanel?.dispose();discussionPanel=null;publishWizard?.dispose();publishWizard=null;publishDesc?.dispose();publishDesc=null;publishUploadDraft?.dispose();publishUploadDraft=null;stopBuildPolling();publishAvailability?.dispose();publishAvailability=null;disposeVersioning();disposeWorkEdit();disposePublicationControls();analyticsPanel?.dispose();analyticsPanel=null;discoveryPanel?.dispose();discoveryPanel=null;creatorPanel?.dispose();creatorPanel=null;
  desktopPage?.dispose();desktopPage=null;
  const hall=main.closest?.('#site-shell.hall');
  if(hall){
    const has=name=>hall.classList.contains(name);
    const title=document.title.replace(/ · TryMe$/,'');
    hall.dataset.previousTitle=hall.dataset.viaSearch||has('results')?t('搜索结果'):
      has('home')?t('发现'):has('games')?t('游戏库'):has('recent')?t('最近玩过'):has('saved')?t('收藏'):
      has('me')?t('我的主页'):has('artist')?t('{name} 的主页',{name:title}):title;
    delete hall.dataset.viaSearch;
  }
  const fromHall=hall&&!historyTraversal?(hall.classList.contains('home')?'home':hall.classList.contains('games')?'games':''):'';
  const surface=creatorRoute(r.path,workspaceSection(r))||pcSurface(r.path);
  finishRouteLoading?.();
  const leave=disposeHall;
  disposeHall=null;
  const galleryRoute=['discover','favorites','profile','detail'].includes(surface);
  const hold=leave&&galleryRoute&&!phoneHeader.matches;
  let release;
  // Remove the outgoing page's theme only when its markup is replaced.
  function enter(){
    release=undefined;
    leave?.();
    if(surface){document.documentElement.dataset.creatorRoute=surface;syncHeaderFade();syncCreatorBack(surface);}
    else delete document.documentElement.dataset.creatorRoute;
  }
  if(!hold)enter();
  publishedCardPrompt.onRoute(r.path);
  if(currentRoute&&currentRoute!==r.raw)scrolls.set(currentRoute,window.scrollY);
  endSession('exit');currentGallery?.dispose?.();currentGallery=null;currentRoute=r.raw;
  const activeNav=r.path.startsWith('/cards')||r.path.startsWith('/card/')?'cards':r.path.startsWith('/studio')||r.path==='/publish'?'studio':r.path.startsWith('/author/')||r.path==='/following'?null:'feed';
  $$('.site-header nav a').forEach(a=>a.classList.toggle('active',a.dataset.nav===activeNav));
  const tab=r.path==='/favorites'?3:r.path!=='/feed'?-1:r.params.get('view')==='recent'?2:r.params.get('category')==='game'?1:0;
  $$('.pc-nav a').forEach((a,i)=>a.classList.toggle('active',i===tab));
  syncNavigation();
  const initial=galleryRoute&&main.querySelector?.(':scope > .loading .hall-boot')&&!phoneHeader.matches;
  const delay=hold||initial?1200:160;
  if(hold)release=setTimeout(enter,delay);
  const finish=beginRouteLoading(main,{delay,html:pageSkeleton(t("正在加载…"),r.path),slowText:t('还在加载，请稍候或重试。'),retryText:t('重试')});
  finishRouteLoading=()=>{
    if(release!==undefined){clearTimeout(release);enter();}
    finish();
  };
  try{
    // The Feed and the intro only read, so they survive the sign-in service being unreachable for anyone. A work's
    // page does too, for a browser that was not last seen signed in: an account must not be played as a visitor.
    if(!authChecked){try{await loadMe();}catch(error){if((r.path!=='/feed'&&r.path!=='/intro'&&!(r.path.startsWith('/work/')&&!guestVisits.wasSignedIn()))||r.params.get('following')==='1')throw error;me=null;}}
    if(number!==routeNumber)return;
    if(me?.id)returns.beforeRoute(previousRoute,r,me.id,main,history);
    identity();
    const phoneIntro=(r.raw==='/'||r.raw==='/intro') && document.documentElement.hasAttribute('data-phone');
    if(phoneIntro && !options.localeOnly && phoneIntroSeen()){
      location.replace('#/feed');
      return;
    }
    if(isIntroRoute(r.raw, Boolean(me))){
      let tour;
      try{
        tour=await import('./landing/index.js');
        if(number!==routeNumber)return;
        await tour.loadLandingStyles();
      }catch(cause){
        if(number!==routeNumber)return;
        // Optional introduction assets must not take down the public entry point.
        // A direct tour request keeps its own retry instead of silently redirecting.
        if(r.raw==='/'){location.replace('#/feed');return;}
        throw Object.assign(new Error(t('页面资源未能加载，请重试。')),{reloadDocument:true,cause});
      }
      if(number!==routeNumber)return;
      document.documentElement.classList.add('intro-route');
      // A work opens without an account; everything else the intro links to still starts with signing in.
      const link = path => me||path.startsWith('/work/')?'#'+path:getAuthConfig().provider==='unknown'
        ? '/auth/sign-in.html?return_to='+encodeURIComponent('/site.html#'+path)
        : authURL('sign-in','/site.html#'+path);
      // The public intro can still play if Clerk or /api/me is unavailable.
      // Keep authChecked unchanged so protected routes must retry authentication.
      intro=tour.mountLanding(main,{render:html=>applyHTML(html,number),link,signedIn:Boolean(me),
        search:searchFeed});
      if(phoneIntro)markPhoneIntroSeen();
      document.documentElement.classList.remove('home-pending');
      return;
    }
    document.documentElement.classList.remove('home-pending');
    const welcome=me&&onboardingRoute(onboardingState,r.path);
    if(welcome){location.replace('#'+welcome);return;}
    if(!me&&!r.path.startsWith('/work/')&&(r.path!=='/feed'||r.params.get('following')==='1')){applyHTML(pageError(new ApiError('',401),r),number);return;}
    await loadRouteTools(r.path);
    if(number!==routeNumber)return;
    if(r.path==='/welcome')onboardingPanel=mountOnboarding(main,{route:r,user:me,state:onboardingState,api,render:html=>applyHTML(html,number),esc,current:()=>number===routeNumber&&me?.id===draftOwner,onSaved:result=>{me=result.user;onboardingState=result.onboarding;identity();syncCardPreview(me);},onBrowse:()=>onboardingInvitation.dismiss(me),go});
    else if(r.path==='/feed')await renderDiscover(r,number,fromHall);
    else if(r.path.startsWith('/author/'))await renderCreator(r,number);
    else if(r.path==='/cards'&&r.params.get('following')==='1')location.replace('#/following');
    else if(r.path==='/following'||r.path==='/favorites'){
      if(r.path==='/following')await renderFollowing(r,number);
      else renderFavorites(number);
      if(number===routeNumber)returns.decorate(main,r,me);
    }
    else if(r.path==='/cards')await renderCards(number);
    else if(r.path.startsWith('/work/'))await renderWork(r,number,!visitRecorded,options.localeOnly!==true);
    else if(r.path==='/publish')renderPublish(number,r);
    else if(r.path.startsWith('/published/'))await renderPublished(r,number);
    else if(/^\/studio\/works\/[^/]+\/(edit|discovery)$/.test(r.path))await renderWorkEdit(r,{...publicationHelpers(number),fileStore,signinURL,go});
    else if(/^\/studio\/works\/[^/]+\/(update|versions)(\/[^/]+)?$/.test(r.path))await renderVersioning(r,{api,esc,owner:me.id,fileStore,signinURL,notify,go,workImage,startGame,isPlaying:()=>Boolean(activeSession),isCurrent:()=>number===routeNumber,render:html=>applyHTML(html,number),onChanged:()=>clearDiscovery()});
    else if(r.path==='/studio'||r.path==='/studio/works')await renderMyWorks(r,number);
    else if(r.path==='/studio/data')await renderData(r,number);
    else if(r.path==='/notifications'){
      const origin=r.params.get('from');
      const back=origin==='archive'?archivedWorksPath:origin==='works'?'/studio/works':'/feed';
      const label=origin==='archive'?'已归档作品':origin==='works'?'我的作品':'返回发现';
      if(applyHTML(`<div class="page notifications-page"><a class="back" href="#${back}">${back==='/feed'?'':'← '}${t(label)}</a><section id="notification-page" aria-label="${t('互动消息')}"></section></div>`,number))notificationPage=notificationCenter.mountPage($('#notification-page'),{filter:r.params.get('filter')||'all',work:r.params.get('work')||'',returnTo:r.raw});
      const id=r.params.get('work'),view=notificationPage,account=me?.id;
      if(id&&view&&account){
        const lookup=origin==='archive'
          ? readMine('archived').then(works=>works.find(work=>work.id===id))
          : api('/api/works/'+encodeURIComponent(id)).then(result=>result.work);
        lookup.then(work=>{
          if(number===routeNumber&&account===me?.id&&work?.id===id&&work.authorId===account)view.setWorkName(work.name);
        }).catch(()=>{}); // Keep activity usable if the optional title is unavailable.
      }
    }
    else if(r.path==='/studio/feedback'){
      // The 互动反馈 section is gone. Its old links, with or without a tab, land on the comments in 互动消息 and keep the work they were about.
      const params=new URLSearchParams({filter:'comment'});if(r.params.get('work'))params.set('work',r.params.get('work'));location.replace('#/notifications?'+params);
    }
    else if(r.path.startsWith('/cards/covers/'))location.replace('#/cards/me?editCard='+encodeURIComponent(decodeURIComponent(r.path.split('/')[3]||'')));
    else if(r.path.startsWith('/cards/templates/'))renderTemplateExperience(r,number);
    else if(['/cards/me','/cards/me/template','/cards/me/preview'].includes(r.path)){
      if(editorPage(r)&&!editing){
        if(r.path!=='/cards/me'){location.replace(r.params.has('sourceWork')?'#/studio/works':'#/cards');return;}
        openEditor({ids:[],signature:'',...NEW_CARD_STYLE});
      }
      await renderBuilder(r,number);
    }
    // The private chooser must survive reload. Legacy #/card/ links still open public shares.
    else if(r.path.startsWith('/card/') || (r.path.startsWith('/cards/') && publicCardPath(r.path.slice(7))))await renderCard(r,number,!visitRecorded,options.clickedCard);
    else applyHTML(`<div class="page narrow">${empty(t("页面不存在"),t("可以回到发现页继续看看。"),`<a class="button" href="#/">${t("发现游戏")}</a>`)}</div>`,number);
  }catch(error){if(number===routeNumber){document.documentElement.classList.remove('home-pending','intro-route');applyHTML(pageError(error,r),number);}}
}
async function renderDiscover(r,number,fromHall){
  const authorId='',authorCard=null;
  const owner=me?.id,showInvitation=onboardingInvitation.visible(me,onboardingState);
  if(!applyHTML(`<div class="page discovery-page">${showInvitation?onboardingInvitationMarkup():''}<div class="discovery-content"></div></div>`,number))return;
  $('[data-onboarding-browse]')?.addEventListener('click',()=>{
    if(number!==routeNumber||me?.id!==owner)return;
    onboardingInvitation.dismiss(me);
    $('.onboarding-invitation')?.remove();
    if(phoneHeader.matches&&!document.documentElement.classList.contains('finding'))$('#phone-find')?.click();
    else $('#work-search')?.focus();
  });
  if(phoneHeader.matches){
    const root=$('.discovery-content');
    const invite=$('.onboarding-invitation');if(invite)root.after(invite);
    discoveryPanel=mountPhoneHall(root,{...browseOptions(r),search:$('#work-search'),
      restore:()=>requestAnimationFrame(()=>{if(number===routeNumber)window.scrollTo(0,scrolls.get(r.raw)||0);})});
    return;
  }
  const mode=browseMode(r.params);
  if(mode){
    const root=$('.discovery-content');
    root.parentElement.classList.add('pc-page');
    if(mode==='home'){
      root.parentElement.classList.add('pc-home');
      const invite=$('.onboarding-invitation');if(invite)root.after(invite);
    }
    $('#work-search').value='';
    disposeHall=mountHall(mode,fromHall);
    discoveryPanel=mountBrowse(root,{...browseOptions(r),mode});
    return;
  }
  const content=$('.discovery-content'),pc=!phoneHeader.matches;
  if(pc)disposeHall=mountHall('results');
  if(pc){
    content.parentElement.classList.add('pc-search-page','pc-page');
    desktopPage={dispose:mountGalleryImages(content)};
  }
  const panel=await mountDiscovery(content,{api,esc,workTile:pc?gallery.tile:workTile,workHero,syncSocial,
    ...(pc?{layout:pcGrid,dots:()=>()=>{}}:{}),mixed:!authorId,userId:me?.id||null,authorId,authorCard,onSignIn:()=>go('/following'),search:authorId?null:$('#work-search'),shelves:!authorId,initial:{type:r.params.get('type'),q:r.params.get('q'),category:r.params.get('category'),sort:r.params.get('sort'),following:r.params.get('following'),view:r.params.get('view'),page:r.params.get('page')},onQuery:query=>{
    if(number!==routeNumber)return;
    const params=new URLSearchParams();if(FEED_CARDS_ENABLED&&query.type==='cards')params.set('type','cards');if(query.q)params.set('q',query.q);if(query.category!=='all')params.set('category',query.category);if(query.sort!==(authorId?'newest':'recommended'))params.set('sort',query.sort);if(query.following==='1')params.set('following','1');if(query.view==='all'&&!query.q){params.set('view','all');if(query.page)params.set('page',query.page);}
    const next=r.path+(params.size?'?'+params:'');
    if(pc&&browseMode(params)&&next!==route().raw){go(next);return;}
    history.replaceState(null,'','#'+next);currentRoute=next;identity();
  },restoreScroll:()=>window.scrollTo(0,scrolls.get(route().raw)||0)});
  if(number!==routeNumber){panel?.dispose();return;}
  discoveryPanel=panel;
  if(pc){
    const back=content.querySelector('[data-feed-home]');
    if(back){
      const a=document.createElement('a');a.href='#/feed';a.className='back';a.textContent=t('返回');back.replaceWith(a);
    }
  }
  returns.decorate(main,r,me);
  requestAnimationFrame(()=>{
    if(number===routeNumber)workspaceNavigation.restoreShelves(main,r.raw,me?.id);
  });
}

async function renderCards(number){
  const owner=me.id;let card=null;
  try{card=(await api('/api/cards/me')).card;}catch(error){if(error.status!==404)throw error;}
  if(number!==routeNumber||me?.id!==owner)return;
  if(route().params?.get('history')==='1'){
    const before=route().params.get('before');
    const page=await readHistory(api,before);
    const current=()=>number===routeNumber&&draftOwner===owner&&me?.id===owner;
    if(!current())return;
    cardFacePreview=mountHistory({page,before,owner,stats:card?.stats,apply:html=>applyHTML(html,number),
      esc,safeCover,link:value=>location.origin+publicCardPath(value.id),shareText:value=>cardShareText(value,true),
      api,current,edit:draft=>{if(openEditor(draft))go('/cards/me');},go,notify});
    return;
  }
  let items=[];
  try{items=inbox(localStorage,owner).list();}catch{notify(t('无法读取草稿箱。'));}
  const storedIds=new Set(items.map(item=>item.id));
  // Legacy local edits remain available without implicitly using them as a starting point.
  if(hasCardDraft(cardDraft,preview,card)&&!items.some(item=>item.id==='legacy')){
    items.push({id:'legacy',draft:cardDraft,preview});
  }
  const showingInbox=route().params?.get('inbox')==='1';
  let unavailable=false;
  if(showingInbox){
    try{items=[...await readAccountDrafts(api),...items];}
    catch{unavailable=true;}
    if(number!==routeNumber||me?.id!==owner||draftOwner!==owner)return;
  }
  const works=showingInbox&&items.length?await readMine().catch(()=>[]):[];
  if(number!==routeNumber||me?.id!==owner||draftOwner!==owner)return;
  const content=showingInbox?inboxMarkup(items,works,esc,{...card,...me},unavailable):renderCardWorkspace({
    card,user:me,esc,safeCover,inboxLink:true,
    shareURL:card?location.origin+publicCardPath(card.id):'',shareText:card?cardShareText(card,true):''
  });
  applyHTML(`<div class="page card-workspace-page">${content}</div>`,number);
  $$('[data-open-edit]').forEach(button=>button.onclick=async()=>{
    if(number!==routeNumber||me?.id!==owner||draftOwner!==owner)return;
    const item=items[Number(button.dataset.openEdit)];
    if(!item)return;
    let draft=item.draft;
    if(draft.fromHistory){
      try{
        const {head}=await readHistory(api);
        if(number!==routeNumber||me?.id!==owner||draftOwner!==owner)return;
        draft={...draft,historyHead:head};
      }catch{if(number===routeNumber)notify(t('无法打开历史版本，请刷新重试。'));return;}
    }
    const source=item.revision?{id:item.id,revision:item.revision}:null;
    if(openEditor(draft,item.preview,source?null:item.id,!source&&storedIds.has(item.id)?JSON.stringify(item):undefined,source))go('/cards/me');
  });
  if(showingInbox){
    const current=()=>number===routeNumber&&draftOwner===owner&&me?.id===owner;
    $$('[data-local-remove]').forEach(button=>button.onclick=async()=>{
      const item=items[Number(button.dataset.localRemove)];
      if(!item||item.revision||!current()||!await confirmDraftDelete()||!current())return;
      try{
        if(storedIds.has(item.id))await withInbox(owner,box=>box.finish(item.id,item.draft.previousDraft,JSON.stringify(item)));
        else if(item.id==='legacy'){
          sessionStorage.removeItem(storage.preview);sessionStorage.removeItem(storage.card);
          closeEditor();
        }
        if(current())go('/cards?inbox=1');
      }catch{if(current())notify(t('未能完成操作，请刷新草稿箱重试。'));}
    });
    $$('[data-draft-action]').forEach(button=>button.onclick=async()=>{
      const item=items[Number(button.dataset.draftAction)];
      if(!current()||!item||button.disabled)return;
      button.disabled=true;
      try{
        if(item.revision){
          if(!await confirmDraftDelete()||!current())return;
          await removeAccountDraft(api,item);
        }else{
          const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(item)));
          if(!current())return;
          const id=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
          await saveAccountDraft(api,{id,revision:0},item.draft);
          if(!current())return;
          if(storedIds.has(item.id))await withInbox(owner,box=>box.finish(item.id,item.draft.previousDraft,JSON.stringify(item)));
          if(current()&&item.id==='legacy'){
            sessionStorage.removeItem(storage.preview);sessionStorage.removeItem(storage.card);
            closeEditor();
          }
          if(current())notify(t('已同步到账号'));
        }
        if(current())go('/cards?inbox=1');
      }catch{if(current())notify(t('未能完成操作，请刷新草稿箱重试。'));}
      finally{button.disabled=false;}
    });
    cardFacePreview=mountDraftFaces($$('[data-open-edit]'),items,{...card,...me});
    return;
  }
  // The numbers on the face are live totals: read again when this page comes back into view, and hourly while it stays open.
  cardActionMenus=bindDraftMenus(main.querySelector('.card-tools'));
  cardFacePreview=mountLiveCardFace(main,card,{read:async()=>number===routeNumber&&me?.id===owner?(await api('/api/cards/me',{cache:'no-store'})).card:null});
}
function renderTemplateExperience(r,number){
  const id=r.path.split('/')[3];
  if(!CARD_TEMPLATES.some(item=>item.id===id)||r.path!=='/cards/templates/'+id)throw new ApiError(t('这个名片模板不存在。'),404,'TEMPLATE_NOT_FOUND');
  if(number!==routeNumber||!me||me.id!==draftOwner)return;
  location.replace('#/cards');
}

async function renderFollowing(r,number){
  if(!applyHTML('<div class="page creator-directory-page"></div>',number))return;
  creatorPanel=mountCreatorDirectory($('.creator-directory-page'),{api,esc,me,
    changeFollow:async(id,following)=>{
      const result=await updateCreatorFollow(api,id,following);
      clearDiscovery();
      return result;
    },
  });
}
function renderFavorites(number){
  if(!applyHTML('<div class="page favorites-page"></div>',number))return;
  if(!phoneHeader.matches){
    const root=$('.favorites-page');root.classList.add('pc-saved');
    disposeHall=mountHall('saved');
    desktopPage=savedTools(root,gallery,me.id);
    discoveryPanel=mountFavorites(root,{api,workTile:gallery.tile,syncSocial,userId:me.id,layout:pcGrid,onList:desktopPage.update});
    return;
  }
  discoveryPanel=mountFavorites($('.favorites-page'),{api,workTile,syncSocial,userId:me.id});
}
async function renderCreator(r,number){
  const id=decodeURIComponent(r.path.split('/')[2]);
  const {creator,card}=await api('/api/creators/'+encodeURIComponent(id));
  if(!applyHTML('<div class="page creator-home-page"></div>',number))return;
  const home=mountCreatorHome($('.creator-home-page'),{creator,card,me,fullFace:!phoneHeader.matches,api,esc,notify,backHref:r.params.get('from')==='/following'?'#/following':'#/feed',onEditProfile:editProfile,onFollowChange:()=>clearDiscovery()});
  creatorPanel=home;
  returns.decorate(main,r,me);
  if(!phoneHeader.matches){
    disposeHall=mountHall(creator.id===me?.id?'me':'artist');
    desktopPage=profileHeader($('.creator-home-page'),{creator,me,card,api,likesOf:gallery.likesOf});
    discoveryPanel=mountBrowse(home.worksRoot,{...browseOptions(r),mode:'profile',creator,onWorks:desktopPage.setWorks});
    return;
  }
  const panel=await mountDiscovery(home.worksRoot,{api,esc,workTile:(work,options)=>workTile(work,{...options,creator:false,from:r.raw}),syncSocial,userId:me.id,authorId:id,authorCard:card,worksOnly:true,initial:{sort:'newest'},onQuery(){},restoreScroll:()=>window.scrollTo(0,scrolls.get(r.raw)||0)});
  if(number===routeNumber)discoveryPanel=panel;else {panel.dispose();home.dispose();}
}

async function renderWork(r,number,countView=true,autoPlay=true){
  const id=decodeURIComponent(r.path.split('/')[2]);let work;
  // A signed-out visitor gets the work the public way: its current version, whatever card or preview the address names.
  if(!me)work=(await api('/api/public/works/'+encodeURIComponent(id))).work;
  else if(r.params.get('card')){const {card}=await api('/api/cards/'+encodeURIComponent(r.params.get('card')));work=card.works.find(w=>w.id===id);if(!work)throw new ApiError("这件作品不在该名片中。",404,'SNAPSHOT_WORK_NOT_FOUND');}
  else if(canonicalPath((r.params.get('from')||'').split('?')[0])==='/cards/me/preview'){
    const origin=r.params.get('from');
    work=new URLSearchParams(origin.split('?')[1]).has('append')
      ? await updatePreviewWork(origin,id,{snapshot:updateSnapshot,owner:me?.id,api,readMine})
      : preview?.works.find(w=>w.id===id);
    if(!work)throw new ApiError("预览已失效，请返回名片重新生成。",404,'PREVIEW_EXPIRED');
  }
  else work=(await api('/api/works/'+encodeURIComponent(id))).work;
  const from=r.params.get('from')||'/feed',href=work.source==='url'?safeExternal(work.url):'';
  if(!me)syncSocial({...work,likedByMe:false});
  else if(typeof work.likedByMe!=='boolean'){try{const live=(await api('/api/works/'+encodeURIComponent(id))).work;syncSocial(live);}catch{}}else syncSocial(work);
  const action=work.source==='url'?`<a class="button primary play-launch" href="${esc(href)}" target="_blank" rel="noopener noreferrer" data-outbound="${esc(id)}" data-version="${esc(work.versionId)}">${t(work.category==="game"?"打开游戏 ↗":"打开作品 ↗")}</a>`:`<button class="button primary play-launch" data-action="start-game" data-work="${esc(id)}">${playIcon()}${t(playWording(work.category).start)}</button>`;
  // A hosted website opens by itself in the frame; its start control stays out of sight unless opening fails.
  const inline=opensInline(work);
  const pinned=!me?'':r.params.get('card')?t('名片中的版本'):canonicalPath(from.split('?')[0])==='/cards/me/preview'?t('名片预览版本'):'';
  const ownerActions=me&&work.authorId===me.id&&!pinned?`<div class="owner-work-actions"><a href="#/studio/works/${encodeURIComponent(work.id)}/edit?from=${encodeURIComponent(r.raw)}">${t(phoneHeader.matches&&work.category==='game'?'编辑游戏信息':'编辑作品信息')}</a><a href="#/studio/data?work=${encodeURIComponent(work.id)}&amp;via=detail">${t("数据")}</a></div>`:'';
  if(!applyHTML(`<div class="page work-page">
    <a class="back" href="#${esc(from)}">${esc(backLabel(from))}</a>
    <div class="work-detail">
      <div id="play-area" data-devices="${esc(work.devices||'')}" class="work-media" data-built-project="${Boolean(work.build)}" data-work-category="${esc(work.category||'other')}"><div class="detail-cover">${workImage(work)}</div></div>
      <aside class="work-summary">
        ${pinned?`<p class="work-pinned">${esc(pinned)}</p>`:''}
        <h1>${workText('name',work.name,esc)}</h1>
        ${work.authorId?`<a class="detail-author" href="${authorHref(work.authorId,r.raw)}">`:'<span class="detail-author">'}${avatarMarkup({name:work.authorName,avatarUrl:work.authorAvatarUrl})}${esc(work.authorName||t('创作者'))}${work.authorId?'</a>':'</span>'}
        <div class="work-launch"${inline?' hidden':''}>${action}</div>
        ${work.source==='url'?`<div class="embed-feedback" hidden role="status"><span class="embed-message"></span><button type="button" class="embed-retry" hidden>${t('重新检测')}</button></div>`:''}
        ${work.desc?`<p class="work-description">${workText('desc',work.desc,esc)}</p>`:''}
        ${originalWorkMarkup(work,esc)}
        <div class="detail-social">${socialControls(work)}<button class="discussion-jump" data-action="discussion" aria-label="${t("查看讨论")}">${commentIcon()}<span>${t("讨论")}</span></button></div>
        <details class="work-metadata"><summary>${t('作品信息')}</summary>
          <dl class="work-facts"><div><dt>${t('作品类型')}</dt><dd>${t(workCategoryLabel(work.category))}${work.category==='game'&&work.gameplay&&isGameplay(work.gameplay)?' · '+t(gameplayLabels[work.gameplay]):''}</dd></div><div><dt>${t("版本")}</dt><dd>${esc(work.version)}</dd></div>${work.createdAt?`<div><dt>${t("发布日期")}</dt><dd>${date(work.createdAt)}</dd></div>`:''}</dl>
          ${work.build?`<p class="work-origin">${t("来源")} <a href="${esc(safeExternal(work.build.sourceUrl||'https://github.com/'+work.build.repository+'/tree/'+work.build.commitSha))}" target="_blank" rel="noopener noreferrer">${esc(work.build.repository)}</a><span>${esc((work.build.commitSha||'').slice(0,7))}</span></p>`:''}
          ${ownerActions}
        </details>
      </aside>
    </div>
    <div class="work-lower"><section id="discussion" class="discussion" aria-label="${t("作品讨论")}"></section><aside id="related-works" class="related-works"></aside></div>
    <div class="work-browse-back"><a class="button quiet" href="#${esc(from)}">← ${t('继续浏览')}</a></div>
  </div>`,number))return;
  reach('detail',work);
  if(countView){postAction('work_view',{workId:id,versionId:work.versionId});visitRecorded=true;}
  // The fifth work a visitor opens suggests signing in once more (guest-visits.js). Whatever opens by itself waits for their answer.
  const suggestion=!me&&countView&&guestVisits.opened()?openGuestPrompt('fifth',{signInHref:signInTo(r.raw)}):null;
  $$('[data-action="start-game"]').forEach(b=>b.addEventListener('click',()=>startGame(work,{auto:inline})));
  $('[data-action="discussion"]').addEventListener('click',()=>{if(!$('.pc-detail'))$('#discussion').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});$('#comment-input')?.focus({preventScroll:true});});
  // Reading and joining the discussion, and the author's other works, belong to an account.
  if(!me)$('#discussion').innerHTML=guestDiscussionMarkup({count:work.commentsCount,signInHref:signInTo(withParam(r.raw,'discussion','1')),esc,n});
  else{const discussionOwner=me.id;
  discussionPanel=mountDiscussion($('#discussion'),{work,user:me,api,esc,notify,compact:!phoneHeader.matches&&work.category==='game'?gameDiscussion:null,beforeRootSubmit:async()=>{await waitForPendingPlayStart(sessionQueues,{workId:work.id,ownerId:discussionOwner,flush:flushSession});if(draftOwner!==discussionOwner)throw new ApiError(t('请重新登录后重试。'),401,'AUTH_SESSION_CHANGED');},focusId:r.params.get('comment')||'',onCount:count=>{updateDiscoveryWork(work.id,{commentsCount:count});const label=$('.discussion-jump span');if(label)label.textContent=count?t("讨论 ")+n(count):t("讨论");}});}
  if(me)api('/api/discover?author='+encodeURIComponent(work.authorId)+'&limit=4').then(({works})=>{if(number!==routeNumber)return;const others=works.filter(w=>w.category==='game'&&(!phoneHeader.matches||phoneGame(w))&&w.authorId===work.authorId&&w.id!==id).slice(0,3);if(others.length)$('#related-works').innerHTML=`<h2>${t("作者的其他游戏")}</h2>${others.map(w=>`<a class="related-work" href="${esc(workHref(w,from))}">${workImage(w)}<div><strong>${workText('name',w.name,esc)}</strong><p>${workText('desc',w.desc,esc)}</p></div></a>`).join('')}`;}).catch(()=>{});
  if(!phoneHeader.matches)disposeHall=mountHall(work.category==='game'?'player':'website');
  if(!phoneHeader.matches)desktopPage=mountDetail($('.work-page'),{...browseOptions(r),work,inline});
  if(phoneHeader.matches&&work.category==='game'&&!phoneGame(work))autoPlay=false;
  const open=()=>{if(number!==routeNumber)return;
  if(inline)startGame(work,{auto:true});
  else if(autoPlay&&r.params.get('play')==='1'&&work.source==='html')startGame(work);};
  if(suggestion)suggestion.then(open);else open();
  // Desktop games start from the poster, websites on entry. Neither frames a link
  // without the same address policy and an explicit approval from the server.
  if(work.source==='url'){
    const outside=frameableAddress(href,location.origin);
    const owner=me?.id,phone=globalThis.document?.documentElement?.hasAttribute?.('data-phone');
    const launch=$('.work-launch .play-launch');
    const gamePoster=!phone&&work.category==='game'&&launch?.closest?.('.console');
    const poster=gamePoster?[...gamePoster.childNodes]:null;
    let outbound=false;
    let busy=false;
    const check=async()=>{
      if(busy)return;
      busy=true;
      const retry=$('.embed-retry');
      if(retry)retry.disabled=true;
      if(phone||gamePoster)launch.setAttribute('aria-busy','true');
      let embed;
      try{
        embed=outside
          ? (await api((me?'/api/works/':'/api/public/works/')+encodeURIComponent(id)+'/embed')).embed
          : {allowed:false,reason:'ADDRESS'};
      }catch{embed={allowed:false,reason:'UNREACHABLE'};}
      finally{
        busy=false;
        if(retry)retry.disabled=false;
        if(phone||gamePoster)launch.removeAttribute('aria-busy');
      }
      const area=$('#play-area');
      if(number!==routeNumber||me?.id!==owner||!area)return;
      const status=$('.embed-feedback');
      if(!embed?.allowed){
        const feedback=embedFeedback(embed?.reason);
        if(gamePoster){
          outbound=true;
          launch.dataset.outbound=id;
          launch.textContent=t(work.category==="game"?"打开游戏 ↗":"打开作品 ↗");
        }
        if(phone)notify(feedback.message);
        else if(status){
          $('.embed-message').textContent=feedback.message;
          retry.hidden=!feedback.retry;
          status.hidden=false;
        }
        return;
      }
      if(status)status.hidden=true;
      const showSite=()=>{
        siteFrame?.dispose();
        siteFrame=mountSiteFrame(area,{work,url:outside,esc,loading:t(playWording(work.category).loading),
          labels:{enter:t('全屏'),exitNative:t('退出全屏'),exitExpanded:t('退出大屏')},embeddedOnly:!!phone});
        if(gamePoster)linkGameTools(area,poster,()=>{siteFrame?.dispose();siteFrame=null;},showSite);
      };
      if(gamePoster){
        outbound=false;
        launch.removeAttribute('data-outbound');
        if(r.params.has('play')){
          r.params.delete('play');
          currentRoute=r.path+(r.params.size?'?'+r.params:'');
          history.replaceState(history.state,'','#'+currentRoute);
        }
      }
      showSite();
      if(!phone&&work.category==='game')recordPlay(owner||'guest',work);
      $$('.work-launch').forEach(node=>{node.hidden=true;});
      if(phone){
        if(work.category==='game')$('.work-page').scrollIntoView({block:'start'});
        else area.scrollIntoView({block:'center'});
      }
    };
    if(phone){
      if(launch){
        launch.removeAttribute('target');launch.removeAttribute('data-outbound');
        launch.href='#'+r.raw;
        launch.addEventListener('click',event=>{
          event.preventDefault();event.stopPropagation();void check();
        });
      }
      return;
    }
    $('.embed-retry')?.addEventListener('click',check);
    if(gamePoster){
      launch.removeAttribute('data-outbound');
      launch.addEventListener('click',event=>{
        if(outbound){recordPlay(owner||'guest',work);return;}
        event.preventDefault();
        void check();
      });
      if(autoPlay&&r.params.get('play')==='1'){
        if(suggestion)suggestion.then(()=>{if(number===routeNumber)void check();});
        else void check();
      }
      return;
    }
    if(work.category==='game')launch?.addEventListener('click',()=>recordPlay(owner||'guest',work));
    void check();
  }
  if(r.params.get('discussion')==='1')requestAnimationFrame(()=>{if(number===routeNumber)$('#discussion')?.scrollIntoView({block:'start'});});
}

function publicationHelpers(number){return {api,esc,owner:me.id,notify,isCurrent:()=>number===routeNumber,render:html=>applyHTML(html,number),onChanged:()=>clearDiscovery(),reload:()=>renderRoute()};}
async function replaceUpload(next,game=null,cover=null,portrait=null){
  const old=publishDraft;
  stopBuildPolling();githubJob++;
  publishDraft=normalizePublishDraft({name:'',desc:'',source:'html',url:'',key:uid(),...next});
  const candidates=[];
  for(const [slot,file] of [['cover',cover],['portrait',portrait]]){
    const pending=next?.suggestions?.[slot];
    if(!file||!pending||typeof pending.key!=='string'||pending.record?.status!=='ready')continue;
    (publishDraft.aiCovers??={})[pending.key]=pending.record;
    candidates.push([pending.key,{id:pending.record.id,file}]);
    if(slot==='cover')cover=null;else portrait=null;
  }
  delete publishDraft.suggestions;
  publishFile=game;phoneFile=portrait;coverFile=cover;
  // Old phone-only drafts stored their one image as the main cover.
  if(next?.category==='game'&&next.devices==='mobile'&&!portrait&&!next.splitCovers){
    phoneFile=cover;coverFile=null;publishDraft.phoneOrigin=next.coverOrigin;
  }publishError='';publishFailure=null;
  refreshCoverPreview();savePublish();
  await Promise.all([fileStore(phoneFile?'put':'delete','phone-cover',phoneFile),fileStore(game?'put':'delete','game',game),fileStore(coverFile?'put':'delete','cover',coverFile),
    ...Object.keys(old.aiCovers||{}).map(key=>fileStore('delete','ai-cover:'+key))]);
  await Promise.all(candidates.map(([key,value])=>fileStore('put','ai-cover:'+key,value)));
}
async function renderMyWorks(r,number){
  if(r.params.get('inbox')==='1'){
    const owner=draftOwner;
    return showWorkInbox({api,download:agentDownload,esc,go,notify,date,replace:replaceUpload,
      current:()=>number===routeNumber&&draftOwner===owner&&me?.id===owner&&!publishPending,
      local:hasUpload(publishDraft,publishFile)||coverFile||phoneFile?publishDraft:null,
      render:html=>applyHTML(studio(html,'works'),number)});
  }
  const archived=r.params.get('state')==='archived',works=await readMine(archived?'archived':'active');
  const phone=!!main.closest?.('html[data-phone]');
  const gamesOnly=phone&&works.every(w=>w.category==='game');
  const actions=archived?'':`<div class="works-page-actions">
    ${works.length?`<a class="button primary" href="#/publish">${t("＋ 发布游戏")}</a>`:''}
    <div class="works-collections">
      <a class="draft-nav" href="#/studio/works?inbox=1">
        <svg class="draft-tray" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g><rect x="5" y="3" width="14" height="11" rx="2"/><path d="M8 7h5M8 10h8"/></g><path fill="var(--surface)" d="M3 12h5l2 3h4l2-3h5v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
        <span>${t(phone?'草稿箱':'作品草稿箱')}</span>
      </a>
      <a href="#${archivedWorksPath}">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="5" rx="1.5"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9M10 13h4"/></svg>
        <span>${t('已归档作品')}</span>
      </a>
    </div>
  </div>`;
  function publicationTime(value){
    const stamp=workPublicationDate(value);
    if(!stamp)return '';
    return `<span class="pc-work-date">
      <button type="button" aria-label="${esc(stamp.label)}" aria-expanded="false">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        <time datetime="${stamp.iso}">${esc(stamp.short)}</time>
        <span class="pc-date-detail" aria-hidden="true">${esc(stamp.time)}</span>
      </button>
    </span>`;
  }
  const renderRow=w=>{
    const d=discoveryState(w),id=encodeURIComponent(w.id),archivedWork=isArchived(w);
    const origin=archived?'archive':'works';
    const editHref=`#/studio/works/${id}/edit`,dataHref=`#/studio/data?work=${id}&amp;via=${origin}`;
    const shortcuts=archivedWork?'':`<div class="pc-work-shortcuts">
      <a href="${editHref}">${t('编辑信息')}</a>
      <a href="${dataHref}">${t('数据')}</a>
    </div>`;
    const menu=`<details class="work-row-more" data-action-menu>
      <summary aria-label="${esc(t('管理 {name}',{name:w.name}))}"><span aria-hidden="true">···</span></summary>
      <div class="action-menu-panel">
        <div class="pc-work-meta">${esc(t(w.source==='url'?'外部链接':'HTML 文件'))}${w.version?' · '+esc(t('版本 {version}',{version:String(w.version).replace(/^v/i,'')})):''}${d.listed?' · '+esc(t(d.label)):''}</div>
        ${archivedWork?'':`<a class="work-quick-action" href="${editHref}">${t(phone&&w.category==='game'?'编辑游戏信息':'编辑作品信息')}</a>`}
        ${!archivedWork&&w.source==='html'?`<a href="#/studio/works/${id}/update">${t('上传新版本')}</a>`:''}
        ${w.source==='html'?`<a href="#/studio/works/${id}/versions">${t('版本历史')}</a>`:''}
        <a class="work-quick-action" href="${dataHref}">${t('数据')}</a>
        <a href="#/notifications?work=${id}&amp;from=${origin}">${t('互动')}</a>
        ${archivedWork?`<button type="button" class="danger-text" data-purge-work="${id}">${t('永久删除')}</button>`:`
          <a href="#/cards/me?addWork=${id}&amp;from=works">${t('加入名片')}</a>
          <span class="archive-menu-separator" role="separator"></span>
          <button type="button" data-work-archive="archive" data-work-id="${esc(w.id)}">${t('归档作品')}</button>`}
      </div>
    </details>`;
    return `<article class="work-row" data-work-row-id="${esc(w.id)}" data-archived="${archivedWork}">
      ${cover(w,workHref(w),false)}
      <div>
        <a href="${esc(workHref(w))}"${archivedWork?' tabindex="-1"':''}><h3>${esc(w.name)}</h3></a>
        <p>${esc(w.desc)}</p>
        <span class="tiny muted work-source-meta">${esc(w.version)} · ${w.source==='url'?t("外链"):'HTML'} · ${date(w.createdAt)}</span>${publicationTime(w.createdAt)}<span class="discovery-status work-discovery-status" data-listed="${d.listed}">${esc(t(phone&&d.label==='已进入 Feed'?'已公开':d.label))}</span>
      </div>
      <div class="row-actions">
        ${shortcuts}
        ${archivedWork?`<button type="button" class="button small" data-work-archive="restore" data-work-id="${esc(w.id)}">${t('恢复作品')}</button>`:''}
        ${menu}
      </div>
    </article>`;
  };
  const rows=archived?works.map(renderRow).join(''):works.length?'<div class="works-list"></div>':'';
  const none=archived?empty(t('还没有归档作品'),t('归档的作品会保留在这里，可以随时恢复。'),`<a class="button primary" href="#/studio/works">${t('返回我的作品')}</a>`):empty(t("发布你的第一款游戏"),t("上传一个 HTML 文件或整个文件夹，导入 GitHub 项目，或放入已经上线的游戏链接。"),`<a class="button primary" href="#/publish">${t("发布游戏")}</a><a class="button quiet" href="#/cards">${t("制作名片")}</a>`);
  if(!applyHTML(studio(`${archived?`<a class="back" href="#/studio/works">${t('← 我的作品')}</a>`:''}${head(t(archived?'已归档作品':gamesOnly?'我的游戏':'我的作品'),works.length?`${works.length} ${t(archived?'件已归档作品':phone&&!gamesOnly?'件已发布作品':'款已发布游戏')}`:'',actions)}${archived&&works.length?`<p class="archive-note">${t('归档后仍可查看历史和数据；编辑或更新前请先恢复。')}</p>`:''}${rows||none}`,'works'),number))return;
  if(works.length)mountPublicationDates($('.studio-main'));
  const list=$('.works-list');
  if(list)mountWorkList(list,{
    owner:me.id,works,focusId:r.params.get('work'),renderRow,
    releaseTarget(){
      // A publication target must not override a later search on return.
      if(number!==routeNumber||!r.params.has('work'))return;
      r.params.delete('work');
      currentRoute=r.path+(r.params.size?'?'+r.params:'');
      history.replaceState(history.state,'','#'+currentRoute);
    }
  });
  if(works.length)$('.studio-main').addEventListener('click',event=>{
    const button=event.target.closest('[data-work-archive]');
    if(!button)return;
    const work=works.find(w=>w.id===button.dataset.workId);
    if(work)changeArchive(work,button.dataset.workArchive,publicationHelpers(number));
  });
  $$('[data-purge-work]').forEach(button=>button.onclick=()=>confirmPurge(works.find(w=>w.id===button.dataset.purgeWork),publicationHelpers(number)));
  const focusId=r.params.get('work'),focused=focusId&&$('[data-work-row-id="'+CSS.escape(focusId)+'"]');
  if(focused){focused.classList.add('archive-highlight');requestAnimationFrame(()=>{if(number===routeNumber)focused.scrollIntoView({block:'center'});});}
  else returns.restoreRow(main);
}
async function renderData(r,number){
  const works=await readMine('all');
  if(!applyHTML(studio('<div id="analytics-panel"></div>','data'),number))return;
  const back=returns.analytics(works,go,history);
  const panel=await mountAnalytics($('#analytics-panel'),{api,esc,works,back,initial:Object.fromEntries(r.params),onQuery:query=>{
    if(number!==routeNumber)return;
    const params=new URLSearchParams();for(const [key,value] of Object.entries(query))if(value!==undefined&&value!==null&&value!=='')params.set(key,String(value));
    back.sync(params);
    const next='/studio/data'+(params.size?'?'+params:'');history.replaceState(history.state,'','#'+next);currentRoute=next;
  }});
  if(number===routeNumber)analyticsPanel=panel;else panel?.dispose();
}
function openDraftDB(){return new Promise((resolve,reject)=>{if(!window.indexedDB){reject(new Error('unavailable'));return;}const req=indexedDB.open('funtrack-real-drafts',1);req.onupgradeneeded=()=>req.result.createObjectStore('files');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function fileStore(action,key,value,unscoped=false){key=(unscoped?'':fileScope)+key;let db;try{db=await openDraftDB();return await new Promise((resolve,reject)=>{const tx=db.transaction('files',action==='get'?'readonly':'readwrite'),store=tx.objectStore('files');const req=action==='get'?store.get(key):action==='delete'?store.delete(key):store.put(value,key);tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error||req.error);tx.onerror=()=>reject(tx.error||req.error);});}catch{return null;}finally{db?.close();}}
function refreshCoverPreview(){
  if(phonePreview)URL.revokeObjectURL(phonePreview);
  phonePreview=phoneFile?URL.createObjectURL(phoneFile):'';
  if(coverPreview)URL.revokeObjectURL(coverPreview);coverPreview=coverFile?URL.createObjectURL(coverFile):'';}
// Called where the work itself changes, not on render: the restored file is a new object after every reload.
// The caller saves the draft and refreshes the page.
function dropWorkCover(){
  if(phoneFile&&coverShowsWork(publishDraft.phoneOrigin)){
    phoneFile=null;delete publishDraft.phoneOrigin;refreshCoverPreview();void fileStore('delete','phone-cover');
  }
  if(!coverFile||!coverShowsWork(publishDraft.coverOrigin))return;coverFile=null;delete publishDraft.coverOrigin;refreshCoverPreview();const input=$('#cover-file');if(input)input.value='';void fileStore('delete','cover');}
const buildSteps=['queued','fetching','installing','building','packaging'];
const buildLabels={queued:"等待构建",fetching:"导入源码",installing:"安装依赖",building:"构建项目",packaging:"整理运行包",ready:"构建完成",failed:"构建失败",cancelled:"已取消"};
function matchingBuild(){const build=publishDraft.githubBuild;return build?.id&&build.inputURL===publishDraft.githubURL?.trim()?build:null;}
function activeBuild(build=matchingBuild()){return Boolean(build&&buildSteps.includes(build.status));}
const githubFileLink=isGithubHTMLURL;
function githubReady(){return matchingBuild()?.status==='ready'||Boolean(publishFile&&publishDraft.githubImport?.url&&publishDraft.githubImport?.commitSha&&publishDraft.githubImport.url===publishDraft.githubURL?.trim());}
function stopBuildPolling(){clearTimeout(buildPollTimer);buildPollRevision++;}
// A packed folder is a local HTML file from here on. A link sends only its address.
function publishSource(){const d=publishDraft,github=d.source==='github';if(d.source==='url')return {source:'url',url:d.url||'',buildId:null,file:null};return {source:github?'github':'html',manualMediaOnly:d.source==='runtime'||publishUploadDraft?.state?.manualMediaOnly===true,buildId:github&&matchingBuild()?.status==='ready'?matchingBuild().id:null,file:!github?publishFile:githubReady()&&!matchingBuild()?publishFile:null};}
function refreshPublishState(){
  const form=$('#publish-form');if(!form)return;
  const d=publishDraft,build=matchingBuild(),building=activeBuild(build),ready=githubReady(),isFile=githubFileLink(d.githubURL),availability=publishAvailability?.state||{status:'checking'},blocked=repositoryImportBlocked(availability,d.githubURL);
  for(const source of ['html','folder','github','url','runtime'])$('#'+source+'-field').hidden=d.source!==source;
  $$('input,textarea,select',form).forEach(input=>input.disabled=publishPending);
  const devices=$('.game-devices',form);if(devices)devices.disabled=publishPending;
  $('#github-url').disabled=publishPending||d.source!=='github'||building;
  $('#publish-url').disabled=publishPending||d.source!=='url';
  const readButton=$('#github-read');readButton.disabled=publishPending||githubPending||building||!d.githubURL?.trim()||blocked;readButton.textContent=githubPending?t("正在导入…"):building?t("构建中…"):isFile?t("读取文件"):build?.status==='failed'||build?.status==='cancelled'?t("重新构建"):t("导入并构建");
  readButton.classList.toggle('primary',d.source==='github'&&!ready&&!blocked);
  const availabilityNode=$('#publish-import-availability');availabilityNode.hidden=d.source!=='github';
  availabilityNode.innerHTML=buildAvailabilityMarkup(availability,{selected:d.source==='github',directFile:isFile,ready,disabled:publishPending||githubPending});
  $('#github-status').textContent=githubPending?t("正在读取 GitHub…"):build?`${t(buildLabels[build.status]||build.status)}${build.status==='ready'?' · '+Math.ceil(build.artifactBytes/1024)+' KB':''}`:ready?`${publishFile.name} ${t("· 已读取")} ${d.githubImport.commitSha.slice(0,7)}`:'';
  $('#github-build-panel').hidden=!build;
  if(build){
    const progress=$('#build-progress');progress.hidden=!building;progress.value=Math.max(0,buildSteps.indexOf(build.status))+1;
    const preview=$('#build-preview');preview.hidden=build.status!=='ready';preview.href='/api/builds/'+encodeURIComponent(build.id)+'/preview';
    const cancel=$('#build-cancel');cancel.hidden=!building;cancel.disabled=buildCancelPending;cancel.textContent=buildCancelPending?t("正在取消…"):t("取消构建");
    $('#build-source').textContent=build.repository+' · '+(build.commitSha||'').slice(0,7);
    const nextLogs=build.logs||'';if($('#build-logs').textContent!==nextLogs)$('#build-logs').textContent=nextLogs;
    $('#build-poll-error').textContent=t(buildPollError);
  }
  $('#game-file-name').textContent=publishFile?.name||'';
  const sizeNotice=$('#publish-size-notice');sizeNotice.textContent=htmlImportSizeNotice({source:d.source,file:publishFile,build,ready,pending:githubPending});sizeNotice.hidden=!sizeNotice.textContent;
  $('#game-file-remove').hidden=!publishFile;$('#game-file-remove').disabled=publishPending||githubPending;
  $('#cover-upload-hint').textContent=t(COVER_UPLOAD_HINT);
  const draftRoot=$('#publish-upload-status');draftRoot.hidden=false;draftRoot.inert=publishPending;
  publishUploadDraft?.sync(publishSource());
  const submit=$('[type="submit"]',form);submit.disabled=!publishUploadDraft?.canPublish||publishPending||githubPending||(d.source==='github'&&!ready);submit.classList.toggle('primary',d.source!=='github'||ready);submit.textContent=publishPending?t("正在发布…"):t("发布游戏");
  $('#publish-error').textContent=t(publishError||(d.source==='github'&&build?.status==='failed'?importErrorText(build):''));
  const related=$('#publish-related');if(related){let repository='';try{const u=new URL(d.githubURL);if(u.hostname==='github.com')repository=u.pathname.replace(/^\/|\/$/g,'').replace(/\.git$/i,'').toLowerCase();}catch{}const matches=d.source==='github'&&repository?publishRelatedWorks.filter(w=>w.source==='html'&&w.build?.repository?.toLowerCase()===repository):[];related.hidden=!matches.length;related.innerHTML=matches.length?`<summary>${t('已有同源作品')}</summary><div>${matches.slice(0,5).map(w=>`<a class="text-link" href="#/studio/works/${encodeURIComponent(w.id)}/update">${esc(t('更新 {name}',{name:w.name}))}</a>`).join('')}</div>`:'';}
  const actions=$('#publish-recovery');if(actions){actions.innerHTML=publishFailure&&publishError===publicationFailureMessage(publishFailure)?publicationFailureActions(publishFailure,{esc}):'';actions.hidden=!actions.innerHTML;}
  // Last, so 交给 Agent (renderPublish) can stand in for the source blocks set above.
  publishWizard?.refresh();
}
async function pollGithubBuild(){
  clearTimeout(buildPollTimer);const build=matchingBuild();if(route().path!=='/publish'||publishDraft.source!=='github'||!activeBuild(build))return;
  const owner=draftOwner,id=build.id,inputURL=build.inputURL,revision=++buildPollRevision;
  try{
    const result=await api('/api/builds/'+encodeURIComponent(id));
    if(revision!==buildPollRevision||owner!==draftOwner||matchingBuild()?.id!==id)return;
    publishDraft.githubBuild={...result.build,inputURL};buildPollError='';savePublish();refreshPublishState();
  }catch(error){if(revision!==buildPollRevision||owner!==draftOwner||matchingBuild()?.id!==id)return;buildPollError=error.message;refreshPublishState();}
  if(revision===buildPollRevision&&activeBuild()&&route().path==='/publish')buildPollTimer=setTimeout(pollGithubBuild,buildPollError?5000:1500);
}
async function cancelGithubBuild(){
  const build=matchingBuild();if(!activeBuild(build)||buildCancelPending)return;
  const owner=draftOwner,id=build.id,inputURL=build.inputURL;buildCancelPending=true;refreshPublishState();
  try{const result=await api('/api/builds/'+encodeURIComponent(id)+'/cancel',{method:'POST',body:{}});if(owner===draftOwner&&matchingBuild()?.id===id){stopBuildPolling();publishDraft.githubBuild={...result.build,inputURL};savePublish();}}
  catch(error){if(owner===draftOwner)publishError=error.message;}
  finally{buildCancelPending=false;refreshPublishState();}
}
function renderPublish(number,r){
  const d=publishDraft;
  const fresh=needsUploadChoice(d,publishFile||coverFile||phoneFile,r?.params);
  d.category='game';
  const fromInbox=r?.params.get('from')==='inbox';
  if(d.media&&!d.upload)d.key=uid(); // Media choices changed; keep the upload ID, renew the publication request.
  // Retire source-bound automatic cover files from old drafts; keep manually chosen files.
  if(d.coverSourceURL){coverFile=null;delete d.coverSourceURL;refreshCoverPreview();void fileStore('delete','cover');savePublish();}
  if(!applyHTML(`<div class="page narrow"><a class="back" href="#/studio/works${fromInbox?'?inbox=1':''}">← ${t(fromInbox?'作品草稿箱':'我的作品')}</a>${head(t("发布游戏"))}
    <form id="publish-form" class="form">
      <div id="agent-ready" class="publish-agent-ready" hidden><p role="status">${t('Agent 已经填好了，检查一下，没问题就点确认并发布。')}</p><button type="button" class="button small" data-agent-play>${t('先玩一下')}</button></div>
      <div class="field"><label for="publish-name">${t("游戏名称")}</label><input id="publish-name" name="name" value="${esc(d.name)}" maxlength="80" required></div>
      <div class="field"><label for="publish-desc">${t("一句介绍")}</label><textarea id="publish-desc" name="desc" maxlength="500" required${d.autoDesc&&d.desc===d.autoDesc?` class="${SUGGESTED_CLASS}"`:''}>${esc(d.desc)}</textarea><p id="publish-desc-status" class="publish-desc-status" role="status" aria-live="polite"></p></div>
      <div class="field" ${d.confirmGame?'':'hidden'}><input type="hidden" id="publish-category" name="category" value="game"><label><input type="checkbox" id="confirm-game"> ${t('这份旧草稿确实是游戏，按游戏发布。')}</label></div>
      <div id="agent-pending" hidden></div>
      <fieldset id="publish-via" class="field publish-via" hidden><legend>${t('上传方式')}</legend><div class="segmented">${[['self',t('自己上传')],['agent',t('交给 Agent')]].map(([value,label])=>`<label><input type="radio" name="via" value="${value}">${label}</label>`).join('')}</div></fieldset>
      <section id="agent-panel" tabindex="-1" hidden></section>
      <fieldset class="field source-picker"><legend>${t("游戏来源")}</legend><div class="segmented">${[['html',t("单个 HTML 文件")],['folder',t("文件夹")],['github',t("GitHub 项目")],['url',t("游戏链接")],['runtime',t('联网作品')]].map(([value,label])=>`<label${value==='runtime'?' data-runtime-option hidden':''}><input type="radio" name="source" value="${value}" ${d.source===value?'checked':''}>${label}${value==='html'||value==='folder'?`<span class="source-recommended">${t('推荐')}</span>`:''}</label>`).join('')}</div><p class="tiny muted">${t('单个 HTML 和文件夹由 TryMe 托管，玩家无需跳转到外部网站。')}</p></fieldset>
      <div id="publish-import-availability" class="import-availability" aria-live="polite"></div>
      <div class="field" id="html-field"><label for="game-file">${t("文件")}</label><input id="game-file" type="file" accept=".html,.htm,text/html"><small data-upload-size-hint>${uploadSizeHint()}</small><div class="publish-file-selection"><span id="game-file-name" class="file-selected"></span><button id="game-file-remove" type="button" class="button quiet small" aria-label="${t("移除文件")}" hidden>${t("移除")}</button></div></div>
      ${folderFieldMarkup()}${runtimeUploadMarkup()}
      <div class="field" id="github-field"><label for="github-url">${t("GitHub 链接")}</label><div class="github-input"><input id="github-url" name="githubURL" type="url" placeholder="${t("https://github.com/作者/仓库")}" value="${esc(d.githubURL||'')}"><button id="github-read" class="button" type="button">${t("导入并构建")}</button></div><p id="github-status" class="file-selected" role="status"></p><section id="github-build-panel" class="build-panel" hidden><progress id="build-progress" max="5" aria-label="${t("构建进度")}"></progress><div class="build-actions"><a id="build-preview" class="button small" target="_blank" rel="noopener">${t("预览试玩 ↗")}</a><button id="build-cancel" class="button quiet small" type="button">${t("取消构建")}</button></div><details class="build-details"><summary>${t("构建记录")}</summary><p id="build-source"></p><pre id="build-logs"></pre></details><p id="build-poll-error" class="error" role="status"></p></section></div>
      <div class="field" id="url-field"><label for="publish-url">${t("游戏链接")}</label><input id="publish-url" name="url" type="url" placeholder="https://" value="${esc(d.url||'')}"><small id="embed-status" role="status" aria-live="polite"></small></div>
      <section id="publish-upload-status" class="publish-upload-status" hidden></section>
      <p id="publish-size-notice" class="tiny muted" role="status" hidden></p>
      ${publishPromptsMarkup(d.source)}
      <div id="publish-cover-extras"><input id="cover-file" type="file" accept="image/png,image/jpeg,image/webp" hidden><small id="cover-upload-hint" class="cover-upload-hint">${t(COVER_UPLOAD_HINT)}</small>${publishAiCoverMarkup()}</div>
      <p id="publish-error" class="error" role="alert"></p><div id="publish-recovery" class="publication-recovery" hidden></div><details id="publish-related" class="sample-links" hidden></details><div class="form-footer"><button class="button primary" type="submit">${t("发布游戏")}</button><button type="button" style="margin-left:auto" class="button quiet" data-save-upload>${t("存为草稿")}</button></div>
    </form></div>`,number))return;
  publishRelatedWorks=[];readMine().then(works=>{if(number===routeNumber){publishRelatedWorks=works;refreshPublishState();}}).catch(()=>{});
  const form=$('#publish-form');
  if(phoneHeader.matches)form.querySelector('label[for="game-file"]').innerHTML=glyph.UploadSimple+t('选择 HTML 文件');

  const saveButton=form.querySelector('[data-save-upload]');
  autosaver=form.autosaver=watchUpload(d,form,draftOwner);
  saveButton.onclick=async()=>{
    if(publishPending||githubPending||d!==publishDraft||number!==routeNumber)return;
    const owner=draftOwner;
    publishPending=true;saveButton.disabled=true;refreshPublishState();
    try{
      if(form?.autosaver)await form.autosaver.settle();
      if(owner!==draftOwner||d!==publishDraft)return;
      const saved=await saveWithPictures(d,publishSource().file,coverFile,phoneFile);
      if(owner!==draftOwner||d!==publishDraft)return;
      d.inbox={id:saved.id,revision:saved.revision};
      if(number!==routeNumber){savePublish();if(route().path==='/studio/works')renderRoute();return;}
      publishUploadDraft?.dispose();publishUploadDraft=null;
      await replaceUpload(null);
      if(number===routeNumber&&owner===draftOwner)go('/studio/works?inbox=1');
    }catch(error){if(number===routeNumber)notify(error.message);}
    finally{publishPending=false;saveButton.disabled=false;if(number===routeNumber&&d===publishDraft)refreshPublishState();}
  };
  // 交给 Agent appears once the server says it is on. Until then, and whenever it is off, the page is the form it always was.
  publishDraft.via=draftVia(publishDraft);
  let agentEnabled=false,agentPanel=null,agentPending=null,agentLoading=false,agentNotice=false,pendingShown='';
  publishUploadDraft=mountPublishDraft($('#publish-upload-status'),{api,signinURL,saved:publishDraft.upload||publishDraft.media,onPersist:value=>{publishDraft.upload=value;delete publishDraft.media;savePublish();},onChange:()=>refreshPublishState()});
  // A local HTML file and a packed folder are stored and published the same way;
  // `pack` is the folder summary shown beside the file it describes.
  const selectGameFile=async(file,pack=null)=>{publishDesc?.invalidate();githubJob++;githubPending=false;publishFile=file;dropWorkCover();publishDraft.githubImport=null;publishDraft.folderPack=pack;delete publishDraft.fromAgent;publishDraft.key=uid();publishError='';savePublish();refreshPublishState();await fileStore('put','game',file);};
  const runtimeUpload=mountRuntimeUpload($('#runtime-field'),{api,getFile:()=>publishFile,getDraftId:()=>publishUploadDraft?.canPublish?publishUploadDraft.state.id:null,canPreview:()=>publishUploadDraft?.canPublish,isBusy:()=>publishPending,onPrepared:selectGameFile,onInvalidate:()=>{if(publishDraft.source==='runtime')void selectGameFile(null);},onAvailable:enabled=>{$('[data-runtime-option]').hidden=!enabled;}});
  // Preserve the native validations, suggestions and autosave for both local sources.
  const acceptLocalFile=async(file,pack=null)=>{
    const source=pack?'folder':'html';
    if(d!==publishDraft||number!==routeNumber||d.source!==source)return;
    await selectGameFile(file,pack);
    if(number!==routeNumber||d!==publishDraft||publishFile!==file||d.source!==source)return;
    suggestName(pack?nameFromFolder(pack.folder):nameFromFile(file.name));
    suggestDesc(file);
    if(entry && !form.dataset.entry && (!agentEnabled||d.via!=='agent') && !publishPending && !githubPending &&
      !publishError && canSkipSourceReview(d,source))wizard.goTo(1);
  };
  const folder=mountFolderUpload($('#folder-field'),{getState:()=>({file:publishFile,pack:publishDraft.folderPack,busy:publishPending||githubPending}),onPacked:acceptLocalFile,onRemove:()=>$('#game-file-remove').click(),check:createFolderCheck({api})});
  const prompts=mountPublishPrompts($('#publish-prompts'),{form});

  const deviceField=mountDevices($('#publish-category',form),d.devices,value=>{
    d.splitCovers=true;d.devices=value;d.key=uid();publishError='';savePublish();refreshPublishState();
  });
  const gameplayField=mountGameplay($('#publish-category',form),d.gameplay,value=>{
    d.gameplay=value;d.gameplayManual=true;d.gameplayAI=false;d.key=uid();savePublish();
  },d.gameplayAI);
  // Preselecting the game category bypasses the category input event.
  // Persist the device that the native control actually shows on first load.

  d.devices=deviceField.value;
  deviceField.box.querySelector('button').id='publish-devices';
  publishAvailability=createBuildAvailability(api,refreshPublishState);refreshPublishState();publishAvailability.refresh();
  api('/api/uploads/capabilities').then(({uploads})=>{setUploadCapabilities(uploads);agentPanel?.refresh();if($('#publish-form')===form){$('[data-upload-size-hint]',form).textContent=uploadSizeHint();folder.refresh();prompts.refresh();refreshPublishState();}}).catch(()=>{});
  form.addEventListener('input',event=>{
    if(!['name','desc','url','source','githubURL','category'].includes(event.target.name))return;
    if(['source','url','githubURL'].includes(event.target.name))publishDesc?.invalidate();
    if(['source','githubURL'].includes(event.target.name)){githubJob++;githubPending=false;stopBuildPolling();buildPollError='';}
    if(event.target.name==='url'&&publishDraft.coverSourceURL){coverFile=null;delete publishDraft.coverSourceURL;refreshCoverPreview();void fileStore('delete','cover');}
    if(['source','url','githubURL'].includes(event.target.name))dropWorkCover();
    if(event.target.name==='source'){runtimeUpload.invalidatePending();delete publishDraft.fromAgent;}
    if(event.target.name==='source'&&event.target.value==='runtime'&&publishDraft.source!=='runtime')void selectGameFile(null);
    if(event.target.name==='category'&&event.target.value==='game')publishDraft.devices=deviceField.value;
    publishDraft[event.target.name]=event.target.value;publishDraft.key=uid();publishError='';savePublish();refreshPublishState();if(event.target.name==='source'){pollGithubBuild();if(event.target.value==='github')publishAvailability?.refresh();}
  });
  $('#game-file').addEventListener('change',async event=>{
    const file=event.target.files[0];if(!file)return;
    const error=htmlFileError(file);if(error){publishError=error;event.target.value='';refreshPublishState();return;}
    await acceptLocalFile(file);
  });
  mountHtmlDrop($('#html-field'),message=>{publishError=message;refreshPublishState();});
  watchLink(form);
  $('#publish-url').addEventListener('change',suggestDescFromLink);
  $('#game-file-remove').addEventListener('click',async()=>{
    if(publishPending||githubPending)return;publishDesc?.invalidate();githubJob++;publishFile=null;dropWorkCover();publishDraft.githubImport=null;delete publishDraft.folderPack;delete publishDraft.html;delete publishDraft.htmlName;delete publishDraft.fromAgent;publishDraft.key=uid();publishError='';publishFailure=null;$('#game-file').value='';savePublish();refreshPublishState();await fileStore('delete','game');$('#game-file')?.focus();
  });
  // The cover slot's 「换一张」 clears the cover.
  const removeCover=async()=>{
    if(publishPending)return;
    if(target.phone()){
      phoneFile=null;delete d.phoneOrigin;d.key=uid();publishError='';$('#cover-file',form).value='';
      refreshCoverPreview();savePublish();refreshPublishState();await fileStore('delete','phone-cover');return;
    }
    if(publishPending)return;coverFile=null;delete publishDraft.coverSourceURL;delete publishDraft.coverOrigin;publishDraft.key=uid();publishError='';$('#cover-file',form).value='';refreshCoverPreview();savePublish();refreshPublishState();await fileStore('delete','cover');
  };
  $('#github-read').addEventListener('click',importGithub);$('#build-cancel').addEventListener('click',cancelGithubBuild);pollGithubBuild();
  $('#publish-import-availability').addEventListener('click',event=>{
    if(event.target.closest('[data-import-check]'))publishAvailability?.refresh();
    if(event.target.closest('[data-import-local]')&&!publishPending&&!githubPending){const input=$('input[name="source"][value="html"]',form);input.checked=true;input.dispatchEvent(new Event('input',{bubbles:true}));$('#game-file').focus();}
  });
  // One path for a cover the creator picked and for one they accepted from the AI helper.
  // `origin` names where the picture came from for the slot's label: upload, capture, server or ai.
  const cropLife=new AbortController();
  const useCoverFile=async(file,input=null,origin='upload')=>{
    const error=coverFileError(file);if(error){publishError=error;if(input)input.value='';refreshPublishState();return;}
    if(d.category==='game'&&d.devices&&origin!=='ai'){
      const phone=target.phone(),key=d.key;
      if(input)input.value='';
      try{file=await cropImage(file,phone,cropLife.signal);}
      catch{notify(t('图片无法读取，请换一张。'));return;}
      if(!file||cropLife.signal.aborted||key!==d.key||phone!==target.phone()||publishPending)return;
    }
    if(target.phone()){
      phoneFile=file;d.phoneOrigin=origin;d.key=uid();publishError='';savePublish();refreshCoverPreview();refreshPublishState();
      await fileStore('put','phone-cover',file);return;
    }
    coverFile=file;delete publishDraft.coverSourceURL;publishDraft.coverOrigin=origin;publishDraft.key=uid();publishError='';savePublish();refreshCoverPreview();refreshPublishState();await fileStore('put','cover',file);
  };
  $('#cover-file').addEventListener('change',event=>{const file=event.target.files[0];if(!file)return;const done=useCoverFile(file,event.target);focusCoverSlot();return done;});
  // AI suggestions have their own durable attempt marker; screenshots are reference material, not consent.
  // On this page a cover is drawn only when asked, and the drawing is shown in the cover slot.
  let aiCover=null,refreshCoverSlot=()=>{};
  let target;
  const sourceKey=()=>{const s=publishSource();return JSON.stringify([s.source,s.url,s.buildId,captureMode(s)==='frame'&&target?.phone()]);};
  const fetchImage=url=>fetch(url,{credentials:'same-origin',cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('MEDIA_MISSING');return r.blob();});
  // The screenshot of the work used by the AI cover and, for a work that says too little to be read, by the one-line
  // description: taken out of sight when one of them uses it, kept for this work only, never shown.
  let workShot={file:null,key:'',blob:null},shooting=null;
  const shootWork=async()=>{
    const source=publishSource(),key=sourceKey(),mode=captureMode(source),file=publishFile;
    if(source.manualMediaOnly||file&&await isRuntimeFile(file))return null;
    // A server shot counts against the work's daily captures, so one that failed is not asked for again for this work.
    if(workShot.file===publishFile&&workShot.key===key&&(workShot.blob||mode==='server'))return workShot.blob;
    // The description and the AI cover may both ask while a shot is being taken: they share it.
    if(shooting&&shooting.file===file&&shooting.key===key)return shooting.promise;
    const promise=mode==='frame'?shootInFrame(source.file,{phone:target?.phone()}):mode==='server'?shootOnServer({api,draft:()=>publishUploadDraft?.state,fetchImage}):Promise.resolve(null);
    shooting={file,key,promise};const blob=await promise.finally(()=>{if(shooting?.promise===promise)shooting=null;});
    if(publishFile!==file||sourceKey()!==key)return null;
    if(blob||mode==='server')workShot={file,key,blob};
    return blob;
  };
  // The description's copy is made small enough for the server (4 MiB) when a file's PNG is larger; it never changes the cover's.
  const describeShot=async()=>{const blob=await shootWork();if(!blob)return null;try{return await fitCoverFile(blob);}catch{return null;}};
  publishDesc=mountDescSuggestion($('#publish-desc'),$('#publish-desc-status'),{api,lang:()=>getLocale()==='en'?'en':'zh',getDraft:()=>publishDraft,
    remember:value=>{publishDraft.autoDesc=value;savePublish();},isCurrent:()=>$('#publish-form')===form,getShot:describeShot,
    onGameplay:key=>{
      if(d!==publishDraft||publishPending||!suggestGameplay(d,key))return;
      gameplayField.update(d.gameplay,d.gameplayAI);d.key=uid();savePublish();
    }});
  const publishAi=mountPublishAi(form,{api,phoneOnly:()=>target?.phone(),onCover:view=>{aiCover=view;refreshCoverSlot();},isCurrent:()=>$('#publish-form')===form,getFile:()=>publishSource().file,getLink:()=>publishDraft.source==='url'?String(publishDraft.url||'').trim():'',applyCover:file=>{if(!publishPending)void useCoverFile(file,null,'ai');},
    getCoverContext:()=>{const upload=publishUploadDraft?.state||{};return {key:upload.key||'',draftId:upload.id,active:publishDraft.step===1&&upload.status==='ready',pending:publishPending||githubPending,choice:(target?.phone()?phoneFile:coverFile)?'manual':'',reference:'',manualOnly:true};},
    savedCovers:d.aiCovers||{},
    persistCovers:async(value,candidate)=>{if(d!==publishDraft)return;d.aiCovers=value;savePublish();if(candidate){const key=Object.keys(value).find(key=>value[key].id===candidate.id);if(key)await fileStore('put','ai-cover:'+key,candidate);}},
    restoreCover:async id=>{const key=Object.keys(d.aiCovers||{}).find(key=>d.aiCovers[key].id===id);if(!key)return null;const candidate=await fileStore('get','ai-cover:'+key);return candidate?.id===id?candidate.file:null;},
    getCoverSource:shootWork});
  const wizard=mountPublishWizard(form,{initialStep:d.step,getState:()=>({...publishDraft,devices:publishDraft.devices||'',via:agentEnabled?publishDraft.via:'self',file:publishFile,ready:githubReady(),pending:publishPending||githubPending}),onStep:step=>{
    publishDraft.step=step;savePublish();publishAi.refresh();
    syncPublishProgress(form,['html','folder'].includes(d.source)?publishFile?.name:null);
  },onBack:()=>entry?.restore(d,publishFile),onError:message=>{publishError=message;refreshPublishState();}});
  const entry=mountPublishChoice(form,fresh,source=>{
    if(d===publishDraft && d.source===source && !githubPending && !publishPending)wizard.goTo(1);
  });
  // The details step ends with the cover slot. Upload goes through the cover input; capture opens the window over the work.
  const slotRoot=$('.publish-cover-slot-body',form);
  target=mountTargets(slotRoot,d,()=>{publishAi.refresh();refreshCoverSlot();});
  const coverSlotState=()=>({phone:target.phone(),game:d.category==='game',cover:(target.phone()?phonePreview:coverPreview)||null,origin:target.phone()?d.phoneOrigin||'upload':coverFile?publishDraft.coverOrigin||'upload':null,mode:captureMode(publishSource()),manualMediaOnly:publishSource().manualMediaOnly,pending:publishPending||githubPending,ai:aiCover});
  // The slot re-renders, so focus goes to its current primary control: 「换一张」 once a cover is set,
  // 「用这张」 while a drawing waits.
  const focusCoverSlot=(fallback='upload')=>['[data-cover-reset]','[data-ai-use]','[data-cover-'+fallback+']','[data-cover-upload]'].map(selector=>$(selector,slotRoot)).find(button=>button&&!button.disabled)?.focus({preventScroll:true});
  // A drawing takes about half a minute; focus only returns to the slot if the creator has not moved on.
  const focusIfStill=fallback=>{const active=document.activeElement;if(!active||active===document.body||slotRoot.contains(active))focusCoverSlot(fallback);};
  let captureWindow=null;
  // The cover slot's capture and 「先玩一下」 open the same window over the work.
  // A shot is only used for the work the window was opened for, and never while publishing.
  const openCapture=({mode,file,link,title})=>{
    const opened=sourceKey(),work=publishFile;
    captureWindow=openCaptureWindow({mode,file,link,title,server:{api,draft:()=>publishUploadDraft?.state,fetchImage},phone:target.phone(),
      returnFocus:{get isConnected(){return slotRoot.isConnected;},focus:()=>focusCoverSlot('capture')},
      onUse:(file,origin)=>{if(publishPending||sourceKey()!==opened||publishFile!==work||$('#publish-form')!==form)return;void useCoverFile(file,null,origin);}});
  };
  const coverSlot=mountCoverSlot(slotRoot,{getState:coverSlotState,
    onUpload:()=>$('#cover-file').click(),
    onDropFile:file=>{void useCoverFile(file);focusCoverSlot();},
    onReset:()=>{void removeCover();focusCoverSlot();},
    onAiDraw:()=>{if(publishPending||githubPending)return;const drawing=publishAi.cover?.draw();focusCoverSlot('ai');void drawing?.finally(()=>focusIfStill('ai'));},
    onAiUse:()=>{publishAi.cover?.use();focusCoverSlot();},
    onAiDiscard:()=>{publishAi.cover?.discard();focusCoverSlot('ai');},
    onCapture:()=>{
      const source=publishSource(),mode=captureMode(source);if(!mode||publishPending||githubPending)return;
      // A work at an address is opened and shared by the creator (or pasted); the server's first screen is there on request.
      openCapture({mode:source.source==='url'?'site':mode,file:source.file,link:source.url});
    }});
  const portrait=mountPortrait(slotRoot,api,()=>({category:d.category==='game'?'':d.category,devices:d.devices,name:d.name,desc:d.desc,
    file:coverFile,preview:coverPreview,pending:publishPending,offer:aiCover?.offer,available:aiCover?.canDraw}));
  form.portrait=portrait;
  let coverSlotShown=JSON.stringify(coverSlotState());
  refreshCoverSlot=()=>{
    portrait.refresh();
    slotRoot.classList.toggle('phone-only',target.phone());
    target.refresh(coverPreview,phonePreview,Boolean(publishPending||aiCover?.busy));
    const shown=JSON.stringify(coverSlotState());if(shown!==coverSlotShown){coverSlotShown=shown;coverSlot.refresh();}};
  // 交给 Agent (publish-agent.js). What the Agent uploaded is downloaded and claimed before anything here changes, then takes
  // the paths a chosen file, typed text and an uploaded cover take. Its words are the creator's own, so nothing suggests over them.
  let pendingRequest=0;
  const checkPending=async()=>{
    const request=++pendingRequest;
    try{
      const {pending}=await api('/api/agent/handoffs');
      if(request!==pendingRequest||$('#publish-form')!==form||agentLoading)return;
      agentPending=pending||null;refreshPublishState();
    }catch{ /* A notice is optional. */ }
  };
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&agentEnabled&&!agentLoading)void checkPending();
  },{signal:cropLife.signal});
  // panel: the waiting panel handed it over and already says it is loading; otherwise the page says so.
  const loadAgentWork=async(id,{panel=false}={})=>{
    if(agentLoading||publishPending)return;
    const owner=draftOwner;agentLoading=true;agentNotice=!panel;refreshPublishState();
    // Only this page and account. One the creator has left (another route, a newer publish page, another
    // account) claims nothing, and never writes the shared draft or shows its error on the page now open.
    const here=()=>$('#publish-form')===form&&owner===draftOwner;
    try{
      // A work above 16 MiB needs this page to know it may upload that much. Its first question may have gone unanswered, so it asks
      // again here, before anything is downloaded or claimed: once claimed, nothing comes between the claim and the file being kept.
      await api('/api/uploads/capabilities').then(({uploads})=>setUploadCapabilities(uploads),()=>{});
      if(!here())return;
      // null: the creator left before the claim. Otherwise claimed, so its code is used up: 交给 Agent must not bring it back in this tab.
      const received=await receiveHandoff({api,download:agentDownload,id,still:here});
      if(!received)return;
      const {handoff,file}=received;
      forgetHandoff(owner,id);
      if(!here())return;
      ++pendingRequest;agentPending=null;
      form.autosaver.beginHandoff();
      const images=handoffImages(received);
      const html=$('input[name="source"][value="html"]',form);html.checked=true;html.dispatchEvent(new Event('input',{bubbles:true}));
      d.confirmGame=Boolean(handoff.category&&handoff.category!=='game');
      const confirmGame=$('#confirm-game',form);confirmGame.checked=false;confirmGame.closest('.field').hidden=!d.confirmGame;
      delete d.gameplay;delete d.gameplayAI;delete d.gameplayManual;
      gameplayField.update('',false);
      await selectGameFile(file);if(!here())return;
      deviceField.update(images.devices);
      if(images.devices){d.devices=images.devices;d.splitCovers=true;}
      else {delete d.devices;delete d.splitCovers;}
      for(const [field,value] of [['publish-name',handoff.name],['publish-desc',handoff.desc],['publish-category','game']]){const input=$('#'+field,form);input.value=value||'';input.dispatchEvent(new Event('input',{bubbles:true}));}
      delete publishDraft.autoName;delete publishDraft.autoDesc;
      // Replace both slots together, including empty ones. No manual crop prompt for prepared files.
      coverFile=images.desktop;phoneFile=images.mobile;
      delete d.coverSourceURL;delete d.coverOrigin;delete d.phoneOrigin;
      if(coverFile)d.coverOrigin='upload';
      if(phoneFile)d.phoneOrigin='upload';
      $('#cover-file',form).value='';d.key=uid();refreshCoverPreview();savePublish();
      await Promise.all([fileStore(coverFile?'put':'delete','cover',coverFile),
        fileStore(phoneFile?'put':'delete','phone-cover',phoneFile)]);
      if(!here())return;
      publishDraft.via='self';publishDraft.fromAgent={id};savePublish();refreshPublishState();wizard.goTo(1);
    }catch(error){
      if(!here())return;
      if(['HANDOFF_CLAIMED','HANDOFF_EXPIRED','HANDOFF_NOT_FOUND','HANDOFF_PUBLISHED'].includes(error.code)){
        ++pendingRequest;agentPending=null;forgetHandoff(owner,id);
      }
      // This page loaded it already; a second try only finds it claimed.
      if(error.code==='HANDOFF_CLAIMED'&&publishDraft.fromAgent?.id===id)return;
      publishError=error.message;refreshPublishState();if(agentEnabled)void checkPending();
    }finally{agentLoading=false;agentNotice=false;refreshPublishState();}
  };
  // The panel stands in for everything that picks a source; leaving 交给 Agent gives them back.
  const syncAgent=()=>{
    entry?.refresh(publishPending||githubPending,agentPending||agentLoading);
    const agent=agentEnabled&&!form.dataset.entry&&publishDraft.via==='agent',panelRoot=$('#agent-panel',form),pendingRoot=$('#agent-pending',form);
    $('#publish-via',form).hidden=!agentEnabled;
    for(const input of $$('input[name="via"]',form))input.checked=input.value===(agent?'agent':'self');
    if(agent)for(const selector of ['.source-picker','#publish-import-availability','#html-field','#folder-field','#runtime-field','#github-field','#url-field','#publish-size-notice','#publish-prompts','#publish-related'])$(selector,form).hidden=true;
    else{$('.source-picker',form).hidden=false;$('#publish-prompts',form).hidden=!PROMPT_SOURCES.includes(publishDraft.source);}
    panelRoot.hidden=!agent;
    if(agent&&!agentPanel&&!agentLoading)agentPanel=mountAgentPanel(panelRoot,{api,owner:draftOwner,origin:location.origin,signinURL,onUploaded:handoff=>void loadAgentWork(handoff.id,{panel:true})});
    else if(!agent&&agentPanel){agentPanel.dispose();agentPanel=null;}
    // Step 0: a load the page started, or an upload still waiting. Step 1: that load, or the Agent's work in the form.
    const notices=agentNotices({loading:agentLoading,notice:agentNotice,enabled:agentEnabled,pending:agentPending,loadedId:publishDraft.fromAgent?.id,filled:Boolean(publishDraft.fromAgent&&publishFile)},esc),markup=notices.step0;
    if(markup!==pendingShown){pendingShown=markup;pendingRoot.innerHTML=markup;}
    pendingRoot.hidden=!markup;
    const ready=$('#agent-ready',form),play=$('[data-agent-play]',ready);
    ready.hidden=!notices.ready;
    $('p',ready).textContent=t(notices.ready==='loading'?'正在载入 Agent 传来的作品…':'Agent 已经填好了，检查一下，没问题就点确认并发布。');
    // Above 16 MiB a work is not run in the page's own frame (the cover slot does not capture from one either): no 先玩一下 then.
    play.hidden=notices.ready==='loading'||publishFile?.size>HTML_MAX_BYTES;play.disabled=publishPending||githubPending;
  };
  $('#publish-via',form).addEventListener('change',event=>{runtimeUpload.invalidatePending();const value=event.target.value==='agent'?'agent':'self';publishDraft.via=value;rememberVia(value);publishError='';savePublish();refreshPublishState();});
  $('#agent-pending',form).addEventListener('click',event=>{if(event.target.closest('[data-agent-confirm]')&&agentPending)void loadAgentWork(agentPending.id);});
  $('#agent-ready',form).addEventListener('click',event=>{if(!event.target.closest('[data-agent-play]')||!publishFile||publishPending||githubPending)return;openCapture({mode:'frame',file:publishFile,title:'先玩一下'});});
  // The source step also holds the folder, prompt and Agent blocks, so one handle
  // refreshes and disposes them with the wizard.
  returns.decorate(form,r,me);
  publishWizard={refresh(){runtimeUpload.refresh();syncAgent();folder.refresh();wizard.refresh();refreshCoverSlot();publishAi.refresh();},dispose(){autosaver?.close();autosaver=null;cropLife.abort();portrait.dispose();agentPanel?.dispose();agentPanel=null;wizard.dispose();folder.dispose();runtimeUpload.dispose();prompts.dispose();publishAi.dispose();if(captureWindow&&!captureWindow.closed)captureWindow.close();}};
  publishAi.refresh();
  api('/api/agent/capabilities').then(({enabled})=>{if($('#publish-form')!==form)return;agentEnabled=enabled===true;entry?.available(agentEnabled);refreshPublishState();if(agentEnabled)void checkPending();}).catch(()=>entry?.available(false));
  // The link the Agent was given (confirmUrl) opens this page with its handoff.
  const agentId=r?.params.get('agent');
  if(agentId){void loadAgentWork(agentId);history.replaceState(null,'','#/publish');currentRoute='/publish';}
  form.addEventListener('submit',event=>{event.preventDefault();submitPublish(form);});
}
async function importGithub(){
  if(githubPending||publishPending||publishDraft.source!=='github'||activeBuild())return;
  const url=publishDraft.githubURL?.trim();if(!url)return;
  if(repositoryImportBlocked(publishAvailability?.state,url)){refreshPublishState();return;}
  publishDesc?.invalidate();suggestName(nameFromGithub(url));
  const owner=draftOwner,job=++githubJob,isFile=githubFileLink(url);githubPending=true;publishError='';buildPollError='';
  if(!isFile){
    if(publishDraft.githubRequest?.url!==url||['ready','failed','cancelled'].includes(matchingBuild()?.status))publishDraft.githubRequest={url,key:uid()};
    publishDraft.githubImport=null;publishDraft.githubBuild=null;dropWorkCover();savePublish();
  }
  const requestKey=publishDraft.githubRequest?.key;refreshPublishState();
  try{
    if(isFile){
      const data=await api('/api/imports/github',{method:'POST',body:{url}});
      if(owner!==draftOwner||job!==githubJob||publishDraft.source!=='github'||publishDraft.githubURL?.trim()!==url)return;
      publishFile=new File([data.html],data.filename,{type:'text/html'});dropWorkCover();publishDraft.githubBuild=null;publishDraft.githubImport={url,sourceUrl:data.sourceUrl,repository:data.repository,commitSha:data.commitSha,path:data.path};publishDraft.key=uid();savePublish();await fileStore('put','game',publishFile);suggestDesc(publishFile);
    }else{
      const {build}=await api('/api/builds',{method:'POST',headers:{'Idempotency-Key':requestKey},body:{url}});
      if(owner!==draftOwner||publishDraft.githubRequest?.key!==requestKey||publishDraft.githubURL?.trim()!==url)return;
      publishDraft.githubBuild={...build,inputURL:url};if(job===githubJob&&publishDraft.source==='github'&&!publishPending)publishDraft.key=uid();savePublish();pollGithubBuild();
      if(job===githubJob&&publishDraft.source==='github')suggestDescFromBuild(build.id);
    }
  }catch(error){if(owner===draftOwner&&job===githubJob&&publishDraft.githubURL?.trim()===url){publishError=importErrorText(error);if(['BUILD_RUNNER_OFFLINE','BUILD_RUNNER_UNCONFIGURED'].includes(error.code))publishAvailability?.markUnavailable(error.code);}}
  finally{if(job===githubJob){githubPending=false;refreshPublishState();}}
}
async function submitPublish(form){
  if(publishPending||githubPending)return;
  const d=publishDraft,owner=draftOwner;publishError='';publishFailure=null;
  if(d.confirmGame&&!$('#confirm-game',form).checked){publishError=t('请先确认旧草稿确实是游戏，或将它保留在草稿箱。');refreshPublishState();$('#confirm-game',form).focus();return;}
  if(d.category==='game'&&!['desktop','mobile','both'].includes(d.devices)){publishError='请选择至少一种支持设备。';refreshPublishState();return;}
  // A link publishes its address, a GitHub import its build, every other source the selected file.
  const local=d.source!=='github'&&d.source!=='url';
  if(local&&!publishFile){publishError=d.source==='folder'?"请先选择游戏文件夹。":"请先选择 HTML 文件。";refreshPublishState();return;}
  if(local&&htmlFileError(publishFile)){publishError=htmlFileError(publishFile);refreshPublishState();return;}
  if(d.source==='github'&&!githubReady()){publishError="请先完成当前 GitHub 项目的导入。";refreshPublishState();return;}
  if(d.source==='url'&&!safeExternal(d.url)){publishError="请输入完整的 http:// 或 https:// 链接。";refreshPublishState();return;}
  if(d.source==='url'&&new URL(d.url).hostname==='github.com'){publishError="这是 GitHub 仓库页面，请选择 GitHub 导入，或填写部署后的 GitHub Pages 地址。";refreshPublishState();return;}
  if(!publishUploadDraft?.canPublish){publishError='正在准备上传…';refreshPublishState();return;}
  if(form?.autosaver)await form.autosaver.settle();
  if(publishPending||d!==publishDraft||owner!==draftOwner||form?.isConnected===false)return;
  const body=sourceForm({...publishSource(),uploadId:publishUploadDraft?.state?.uploadId});body.set('category','game');if(d.category==='game'&&d.gameplay&&isGameplay(d.gameplay))body.set('gameplay',d.gameplay);if(d.category==='game'&&d.devices)body.set('devices',d.devices);body.set('name',d.name.trim());body.set('desc',d.desc.trim());
  if(d.inbox){body.set('inboxId',d.inbox.id);body.set('inboxRevision',String(d.inbox.revision));}
  const mobile=d.category==='game'&&d.devices==='mobile',both=d.category==='game'&&d.devices==='both';
  let primary=mobile?phoneFile:coverFile;
  // Publication needs a main image alongside the portrait. Never drop a phone-first selection.
  if(both&&phoneFile&&!primary){
    const key=d.key;
    try{primary=await cropImage(phoneFile,false,null,true);}
    catch{notify(t('图片无法读取，请换一张。'));return;}
    if(d!==publishDraft||key!==d.key||publishPending||!form.isConnected)return;
  }
  if(primary){const error=coverFileError(primary);if(error){publishError=error;refreshPublishState();return;}body.set('cover',primary);}
  if(both&&phoneFile&&primary)body.set('portrait',phoneFile);
  if(form?.portrait?.busy){publishError=t('请等待手机封面生成，或取消生成。');refreshPublishState();return;}
  if(form?.portrait?.file)body.set('portrait',form.portrait.file);
  for(const [key,value] of Object.entries(publishUploadDraft.choices(Boolean(primary))))body.set(key,value);
  publishPending=true;refreshPublishState();
  try{
    const {work}=await api('/api/works',{method:'POST',headers:{'Idempotency-Key':d.key},body,timeoutMs:UPLOAD_REQUEST_TIMEOUT_MS});stopBuildPolling();publishDraft={name:'',desc:'',source:'html',url:'',key:uid()};publishFile=null;coverFile=null;phoneFile=null;refreshCoverPreview();savePublish();await Promise.all([fileStore('delete','game'),fileStore('delete','phone-cover'),fileStore('delete','cover'),...Object.keys(d.aiCovers||{}).map(key=>fileStore('delete','ai-cover:'+key))]);publishPending=false;clearDiscovery();if(route().path==='/publish'&&owner===draftOwner&&me?.id===owner){publishedCardPrompt.published(owner,work);go('/published/'+encodeURIComponent(work.id));}else notify(t("作品已发布。"));
  }catch(error){publishPending=false;publishFailure=error;publishError=['DUPLICATE_WORK','VERSION_UNCHANGED','VERSION_ALREADY_EXISTS'].includes(error.code)?publicationFailureMessage(error):importErrorText(error);refreshPublishState();if(route().path==='/publish'&&error.status===401)$('#publish-error').innerHTML=esc(t(error.message))+` <a class="text-link" target="_top" href="${esc(signinURL())}">${t("重新登录")}</a>`;}
}
async function renderPublished(r,number){
  const owner=draftOwner;
  const {work}=await api('/api/works/'+encodeURIComponent(r.path.split('/')[2]));
  if(number!==routeNumber||owner!==draftOwner||me?.id!==owner)return;
  if(!applyHTML(`<div class="page narrow published-result"><a class="back" href="#/studio/works?work=${encodeURIComponent(work.id)}">← ${t("我的作品")}</a>${publishProgress(2)}<header class="result-heading"><h1>${esc(work.name)}</h1><span role="status"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="8"/><path d="M6 10l3 3 5-6"/></svg>${t(phoneHeader.matches&&work.category==='game'?'游戏已发布':'作品已发布')}</span></header><div id="published-work-tile" class="work-grid">${workTile(work,{published:true,publishedActions:publishedCardChoiceMarkup(owner,work,publishedCardPrompt.shouldOffer(owner,work))})}</div></div>`,number))return;
  if(phoneHeader.matches)$('#published-work-tile .empty-cover')?.setAttribute('data-title',work.name);
  syncPublishProgress($('.published-result'));
  const root=$('#published-card-choice'),current=()=>number===routeNumber&&owner===draftOwner&&me?.id===owner;
  mountPublishedCardChoice(root,{prompt:publishedCardPrompt,owner,work,current,go});
  void explainFirstCard(root,{api,current,work,go});
}
const steps = current => `<nav class="steps" aria-label="${t("制作步骤")}">${[t("选作品"),t("资料与形象"),t("预览保存")].map((name,index)=>index<current?`<a href="${index===0?'#/cards/me':'#/cards/me/template'}"><b>${index+1}</b>${name}</a>`:`<span class="${index===current?'active':''}" ${index===current?'aria-current="step"':''}><b>${index+1}</b>${name}</span>`).join('')}</nav>`;
function restorePreviousDraft(trigger){
  const owner=draftOwner,number=routeNumber,active=cardDraft,previous=active.previousDraft;
  const current=()=>previous&&trigger.isConnected&&owner&&me?.id===owner&&draftOwner===owner&&
    number===routeNumber&&cardDraft===active&&active.previousDraft===previous&&!cardPending;
  if(!current())return;
  // The portrait candidate lives in the editor, outside session storage.
  if(cardFaceStep&&!cardFaceStep.canSubmit()){
    notify(t('请先保存或取消形象调整，处理完成后再恢复草稿。'));return;
  }
  const restore=()=>{
    if(!current())return;
    if(!switchDraft(sessionStorage,storage,previous.draft,previous.preview)){
      notify(t('无法安全恢复，请检查浏览器存储空间。'));return;
    }
    cardDraft=previous.draft;preview=previous.preview;cardError='';cardKey=uid();
    syncCardPreview(me);
    go('/cards/me');
  };
  if(changedSinceAppend(active,preview))confirmRestore(trigger,restore);
  else restore();
}
async function renderBuilder(r,number){
  if(r.path==='/cards/me/preview'&&r.params.has('append')){
    const owner=draftOwner;
    const current=()=>number===routeNumber&&draftOwner===owner&&me?.id===owner;
    const operation={appendRoute:r.raw};
    return renderCardUpdate(r,{api,readMine,owner,current,esc,profile:cardProfile,
      resume:editing?.appendRoute===r.raw?cardDraft:null,
      render:html=>applyHTML(cardsPage(html,'mine'),number),
      markup:card=>cardMarkup(card,r.raw)+`<details class="update-stats">
        <summary><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 19v-6m7 6V4m7 15V9"/></svg>
        ${t('账号统计')}</summary>${cardStatsMarkup()}</details>`,
      mount:(card,view)=>{
        const previous=editing?.appendRoute===r.raw?galleryViews.get(r.raw):null;
        updateSnapshot={from:r.raw,card};
        mountCard(card,r.raw,previous||view);
        mountLiveCardStats(card,number);
      },
      applySelection:(initial,ids,pins)=>{
        if(!current()||cardPending)return false;
        // Only an applied change starts an edit. Keep the original tab draft
        // intact and reuse the leave/save-draft guard for this route.
        if(!editing){
          if(!openEditor(initial))return false;
          editing.appendRoute=r.raw;
        }
        if(editing.appendRoute!==r.raw)return false;
        cardDraft.ids=[...ids];
        cardDraft.update.works=pins;
        return true;
      },
      refresh:(card,view)=>{
        if(currentGallery?.card!==card)return;
        currentGallery.view=normalizeGalleryView(card,view);
        currentGallery.addedWorkId=null;
        currentGallery.refresh();
      },
      pending:value=>{
        if(value)cardPending=operation;
        else if(cardPending===operation)cardPending=false;
      },
      saved:card=>{
        if(editing?.appendRoute===r.raw)closeEditor();
        go('/card/'+encodeURIComponent(card.id)+'?saved=1');
      }});
  }
  if(r.params.has('addWork')||r.params.has('editCard')){
    const owner=draftOwner;
    return renderCardDraftStart(r,{api,readMine,owner,current:()=>number===routeNumber&&draftOwner===owner&&me?.id===owner,getDraft:()=>r.params.has('editCard')?null:cardDraft,getPreview:()=>r.params.has('editCard')?null:preview,
      previewCurrent:(id,workId)=>go('/cards/me/preview?baseCard='+encodeURIComponent(id)+'&append='+encodeURIComponent(workId)+'&from='+additionOrigin(r.params)),
      commit:draft=>openEditor(draft),
      render:html=>applyHTML(html,number),esc,notify,go,replace:path=>location.replace('#'+path)});
  }
  if(r.params.has('templateFrom'))return renderCardRemix(r,number);
  const owner=draftOwner,current=()=>number===routeNumber&&draftOwner===owner&&me?.id===owner;
  const activeWorks=await readMine();if(!current())return;
  const works=cardDraft.update?editorWorks(cardDraft,activeWorks,owner):activeWorks;
  if(!works||(typeof editing!=='undefined'&&editing?.sourceDraft&&cardDraft.ids.some(id=>!works.some(w=>w.id===id)))){
    applyHTML(cardsPage(cardBuilderTop()+head(t('有作品不可用或版本信息不完整。请先检查当前名片，原内容已保留。'))),number);return;
  }
  // New cards have one layout and one back; a draft kept from before is moved to them here.
  const ids=new Set(works.map(w=>w.id));cardDraft.ids=[...new Set(cardDraft.ids)].filter(id=>ids.has(id)).slice(0,30);Object.assign(cardDraft,NEW_CARD_STYLE);saveCardDraft();
  const step=r.path.endsWith('/preview')?2:r.path.endsWith('/template')?1:0;
  let published=null;if(step===0||!works.length){try{published=(await api('/api/cards/me')).card;}catch(e){if(e.status!==404)throw e;}}
  if(!current())return;
  if(!works.length){
    const archived=(await api('/api/works?mine=1&state=archived&limit=1')).total>0;
    if(!current())return;
    const primary=published?`<a class="button primary" href="#/card/${encodeURIComponent(published.id)}">${t('我的已保存名片')}</a>`:archived?`<a class="button primary" href="#${archivedWorksPath}">${t('前往归档恢复')}</a>`:`<a class="button primary" href="#/publish">${t('发布游戏')}</a>`;
    const more=published||archived?`<details class="version-secondary"><summary>${t('更多')}</summary>${published&&archived?`<a class="text-link" href="#${archivedWorksPath}">${t('前往归档恢复')}</a>`:''}<a class="text-link" href="#/publish">${t('发布游戏')}</a></details>`:'';
    applyHTML(cardsPage(`${cardBuilderTop()}${head(t('你的名片'))}${empty(t(published||archived?'没有可选作品':'先放进一款游戏'),'',primary+more)}`,'mine'),number);return;
  }
  if(step>0&&!cardDraft.ids.length){go('/cards/me');return;}
  // A preview generated with an earlier layout or back is made again, never shown for saving.
  if(preview&&(preview.template!==NEW_CARD_STYLE.template||preview.backStyle!==NEW_CARD_STYLE.backStyle)){preview=null;write(storage.preview,null);}
  if(step===2&&(!preview||preview.expectedCardId!==cardDraft.update?.baseId)){go('/cards/me/template');return;}
  // The portrait face prints this account's live numbers; the maker shows them before anything is saved.
  if(step>0){try{const {face}=await api('/api/me/card-face');if(!current())return;if(face&&me)me={...me,latinName:face.latin||'',portraitUrl:face.portraitUrl||'',profileUrl:face.profileUrl||'',serial:face.serial??null,since:face.since||'',stats:face.stats||null};}catch(e){if(e.status===401)throw e;}}
  if(step===2)syncCardPreview(me);
  if(step===0){
    if(!applyHTML(cardsPage(`${cardBuilderTop(published)}${steps(0)}${head(t("选作品"),cardDraft.update?t('原名片作品保留原版本。移除后重新选中也不会升级。'):'')}<div class="select-grid">${works.map(w=>`<label class="select-work ${cardDraft.ids.includes(w.id)?'selected':''}"><input type="checkbox" value="${esc(w.id)}" ${cardDraft.ids.includes(w.id)?'checked':''}><div class="cover ${safeCover(w.coverUrl)?'':'empty-cover'}">${safeCover(w.coverUrl)?`<img src="${esc(safeCover(w.coverUrl))}" alt="" loading="lazy">`:`<span>${esc(w.name)}</span>`}</div><div class="select-copy">${esc(w.name)}<small>${esc(w.version)}</small></div></label>`).join('')}</div><div id="selection-order" class="selection-order"></div><div class="card-builder-footer"><span id="selection-count" class="selection-count" role="status"></span><button class="button primary" id="to-template" ${cardDraft.ids.length?'':'disabled'}>${t("下一步 →")}</button></div>`,'mine'),number))return;
    const refresh=()=>{const selected=cardDraft.ids.map(id=>works.find(w=>w.id===id)),order=$('#selection-order'),wasOpen=Boolean(order.querySelector('details')?.open);$('#selection-count').textContent=t("已选 {count} 件",{count:selected.length})+' / 30';$('#to-template').disabled=!selected.length;order.innerHTML=selected.length>1?`<details ${wasOpen?'open':''}><summary>${t("调整作品顺序")}</summary><div class="order-chips">${selected.map((w,i)=>`<span class="order-chip">${i+1}. ${esc(w.name)}<button data-reorder="${esc(w.id)}" data-direction="-1" ${i===0?'disabled':''} aria-label="${t("前移")} ${esc(w.name)}">←</button><button data-reorder="${esc(w.id)}" data-direction="1" ${i===selected.length-1?'disabled':''} aria-label="${t("后移")} ${esc(w.name)}">→</button></span>`).join('')}</div></details>`:'';$$('.select-work input').forEach(input=>{input.disabled=!input.checked&&selected.length>=30;input.closest('label').classList.toggle('selected',input.checked);});};refresh();
    $$('.select-work input').forEach(input=>input.addEventListener('change',()=>{if(input.checked)cardDraft.ids.push(input.value);else cardDraft.ids=cardDraft.ids.filter(id=>id!==input.value);invalidatePreview();refresh();}));
    $('#selection-order').addEventListener('click',event=>{const button=event.target.closest('[data-reorder]');if(!button)return;const from=cardDraft.ids.indexOf(button.dataset.reorder),to=from+Number(button.dataset.direction);if(to<0||to>=cardDraft.ids.length)return;[cardDraft.ids[from],cardDraft.ids[to]]=[cardDraft.ids[to],cardDraft.ids[from]];invalidatePreview();refresh();});$('#to-template').addEventListener('click',()=>go('/cards/me/template'));return;
  }
  if(step===1){
    const back=profileBack(editing,cardDraft.ids,r.params);
    if(!applyHTML(cardsPage(`${cardBuilderTop(null,back)}${steps(1)}${head(t("资料与形象"))}<form id="card-profile">${cardDraft.update?`<label class="card-face-consent shared-identity"><input type="checkbox" autocomplete="off" data-share-changes><span>${t('允许编辑共享资料和形象。保存资料、保存或移除形象会立即影响所有名片，退出本次编辑也不会撤销。')}</span></label>`:''}${cardFaceStepMarkup({signature:cardDraft.signature||'',person:`<section class="card-profile-source"><div class="card-profile-person">${avatarMarkup(me,{className:'card-profile-avatar'})}<div><strong>${esc(me.name)}</strong>${me.headline?`<p>${esc(me.headline)}</p>`:''}${me.bio?`<p>${esc(me.bio)}</p>`:''}</div></div><button class="button small quiet" type="button" data-edit-profile>${t('编辑个人资料')}</button></section>`})}<div class="card-builder-footer"><a class="button quiet" href="#/cards/me" data-return-step="works">${t("← 返回选作品")}</a><button class="button primary" type="submit">${t("预览名片 →")}</button></div></form>${cardStatsMarkup()}`,'mine'),number))return;
    const form=$('#card-profile'),owner=me.id;
    if(cardDraft.update)sharedIdentityGate(form);
    const faceStep=cardFaceStep=mountCardFaceStep({root:form,user:me,english:getLocale()==='en',isCurrent:current,notify,
      api:(path,options)=>{if(me?.id!==owner||draftOwner!==owner)throw new ApiError(t('请重新登录后重试。'),401,'AUTH_SESSION_CHANGED');return api(path,options);},
      onUser:user=>{if(me?.id!==owner||user?.id!==owner)return;me={...me,...user};identity();syncCardPreview(me);}});
    cardStatsPanel=mountCardStats($('[data-card-stats]'),{initialStats:me.stats,isCurrent:current,read:async signal=>(await api('/api/me/card-face',{signal,cache:'no-store'})).face.stats,onStats:stats=>{me={...me,stats};faceStep.update({stats});syncCardPreview(me);}});
    const captureProfile=()=>{cardDraft.signature=form.elements.signature.value;invalidatePreview();};
    form.addEventListener('input',captureProfile);
    form.addEventListener('submit',event=>{
      event.preventDefault();if(!faceStep.canSubmit())return;captureProfile();cardDraft.signature=cardDraft.signature.trim();saveCardDraft();
      const selected=cardDraft.ids.map(id=>works.find(w=>w.id===id));
      const next=withCardIdentity({id:'preview',...(cardDraft.update?{expectedCardId:cardDraft.update.baseId}:{}),authorId:me.id,signature:cardDraft.signature,backStyle:cardDraft.backStyle,template:cardDraft.template,workIds:[...cardDraft.ids],works:structuredClone(selected)},me);
      preview=prepareCardPreview(preview?.expectedCardId===next.expectedCardId?preview:null,{...next,fingerprint:cardPreviewFingerprint(next)},uid());write(storage.preview,preview);go('/cards/me/preview');
    });return;
  }
  if(!applyHTML(cardsPage(`${cardBuilderTop()}${steps(2)}<h1 class="card-preview-title">${t("名片预览")}</h1><p class="card-save-note">${t("保存后生成新链接，旧链接仍可访问。")}</p><div class="card-actions"><a class="button quiet" href="#/cards/me/template" data-return-step="user">${t("← 返回资料与形象")}</a><button class="button primary" id="save-card" ${cardPending?'disabled':''}>${cardPending?t("正在保存…"):!isPinnedPreview(preview)?t("重新生成预览"):cardError?t("重试保存"):t("保存名片")}</button></div><p id="card-error" class="error" role="alert">${esc(t(cardError)||(!isPinnedPreview(preview)?t("请重新预览后保存。"):''))}</p>${cardMarkup(preview,'/cards/me/preview')}${cardStatsMarkup()}`,'mine'),number))return;
  mountCard(preview,'/cards/me/preview');mountLiveCardStats(preview,number);$('#save-card').addEventListener('click',saveCard);
}
async function renderCardRemix(r,number){
  if(number!==routeNumber||!me||me.id!==draftOwner)return;
  // There is one design. Old reuse links lead to the owner's cards without
  // loading another creator's card or replacing an unfinished draft.
  location.replace('#/cards');
}

function cardMarkup(card,from,cardId=''){
  if(['fold','collection','city'].includes(card.template))return `<div class="card-preview"><iframe id="gallery-frame" class="gallery-frame" src="/${card.template==='city'?'lit-city':card.template==='collection'?'collection':'gallery'}/?lang=${getLocale()}" title="${card.template==='city'?t("名片"):card.template==='collection'?t("点亮收藏"):t("卡中展厅")}" loading="eager"></iframe></div>`;
  const profile=cardProfile(card);
  if(['editorial','filmstrip'].includes(card.template))return renderPortfolioCard(card,{profile,safeCover,workHref,from,cardId});
  return `<div class="card-preview"><article class="white-card"><header>${card.avatarUrl?avatarMarkup(card,{className:"card-profile-avatar"}):""}<h2>${esc(card.name)}</h2>${profile.headline?`<p class="card-headline">${esc(profile.headline)}</p>`:''}${card.bio?`<p class="bio">${esc(card.bio)}</p>`:''}${profile.website?`<a class="profile-website" href="${esc(profile.website)}" target="_blank" rel="noopener noreferrer">${esc(new URL(profile.website).hostname)} ↗</a>`:''}</header><div class="work-grid">${card.works.map(w=>workTile(w,{from,creator:false,cardId})).join('')}</div>${profile.signature?`<footer class="card-signature">${esc(profile.signature)}</footer>`:''}</article></div>`;
}

function normalizeGalleryView(card,view={}){
  view=view&&typeof view==='object'?view:{};
  const pageSize=card.template==='city'?9:window.FuntrackGallery.pageSize,pages=Math.max(1,Math.ceil(card.works.length/pageSize)),focusIndex=typeof view.focusWorkId==='string'?card.works.findIndex(work=>work.id===view.focusWorkId):-1,inside=view.inside===true;
  const sourcePageSize=Number.isInteger(view.pageSize)&&view.pageSize>0?view.pageSize:9,sourcePages=Math.max(1,Math.ceil(card.works.length/sourcePageSize));
  const sourcePage=Number.isInteger(view.page)?Math.max(0,Math.min(sourcePages-1,view.page)):0,mappedPage=Math.floor(sourcePage*sourcePageSize/pageSize);
  // A city card opens on its portrait side ('back'). A stored view from before that default existed only ever said 'front'.
  const portraitFirst=card.template==='city'&&!['ivory','cobalt'].includes(card.backStyle);
  const face=portraitFirst?(view.v===2&&view.face==='front'?'front':'back'):view.face==='back'?'back':'front';
  return {v:2,open:view.open===true,face,inside,focusWorkId:focusIndex>=0?card.works[focusIndex].id:null,page:focusIndex>=0?Math.floor(focusIndex/pageSize):Math.min(pages-1,mappedPage),pageSize,yaw:Number.isFinite(view.yaw)?Math.max(inside?-1.3:-.65,Math.min(inside?1.3:.85,view.yaw)):0};
}

registerMessages({
  '没有可选作品':'No games available to select',
  '已保存的名片仍可访问。':'Your saved card is still available.',
  '本卡收录 {count} 件 · 正面作品数为账号公开游戏总数':'{count} on this card · The front counts all public games on your account',
  '账号统计':'Account totals',
  '正在加载 3D 名片…':'Loading 3D card…',
  '3D 名片加载超时，请重试。':'The 3D card took too long to load. Try again.',
  '当前浏览器暂未显示 3D，作品列表仍可查看。':'3D is unavailable in this browser. Your works are still available below.',
  '重新加载 3D':'Reload 3D',
});
function mountCard(card,key,initialView){
  currentGallery?.dispose?.();
  if(!['fold','collection','city'].includes(card.template)){currentGallery=null;mountPortfolioCard(main,key+':'+(card.saveKey||card.id));return;}
  const frame=$('#gallery-frame');if(!frame)return;
  const status=document.createElement('div');status.className='gallery-load-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');frame.before(status);
  const gallery={frame,card,key,addedWorkId:initialView?.addedWorkId,restoreScroll:scrolls.get(key)||0,restoreTimer:null,view:normalizeGalleryView(card,initialView||galleryViews.get(key))};currentGallery=gallery;
  const bridge=createGalleryBridge({frame,...(card.template==='city'?{timeout:30000,recoveryDelay:10000}:{}),isCurrent:()=>gallery===currentGallery,payload:()=>initializeGallery(gallery),onStatus:state=>{
    const busy=state==='loading';frame.setAttribute('aria-busy',String(busy));frame.style.visibility=(busy&&card.template!=='city')||state==='timeout'?'hidden':'';
    status.hidden=state==='rendered'||state==='empty';status.dataset.state=state;
    if(!status.hidden){status.innerHTML=busy?`${loadingMark()}<span>${t('正在加载 3D 名片…')}</span>`:`<span>${t(state==='fallback'?'当前浏览器暂未显示 3D，作品列表仍可查看。':'3D 名片加载超时，请重试。')}</span><button type="button" class="button small">${t('重新加载 3D')}</button>`;status.querySelector('button')?.addEventListener('click',()=>bridge.retry());}
  }});
  if(initialView?.addedWorkId){
    requestAnimationFrame(()=>{
      if(currentGallery!==gallery)return;
      // Keep the return link above the tools clear of the sticky header, including on iframe resize.
      const back=main.querySelector('.update-panel .back');
      if(back){
        const inset=($('.site-header')?.getBoundingClientRect().bottom||0)+12;
        const top=back.getBoundingClientRect().top;
        if(top>=inset&&frame.getBoundingClientRect().top+frame.clientWidth*.64<=innerHeight)return;
        gallery.restoreScroll=Math.max(0,window.scrollY+top-inset);
        window.scrollTo(0,gallery.restoreScroll);
      }
    });
  }
  gallery.refresh=()=>bridge.refresh();
  gallery.dispose=()=>{bridge.dispose();clearTimeout(gallery.restoreTimer);};
}
function initializeGallery(gallery){
  gallery.view=normalizeGalleryView(gallery.card,gallery.view);
  const card=gallery.card;
  return {locale:getLocale(),addedWorkId:gallery.addedWorkId,revealWorkId:galleryViews.get(gallery.key)?.revealWorkId,author:{id:card.authorId,name:card.name,bio:card.bio,avatarUrl:card.avatarUrl||"",...cardProfile(card),
    latin:card.latin||'',serial:card.serial??null,since:card.since||'',portraitUrl:card.portraitUrl||'',profileUrl:card.profileUrl||'',stats:card.stats||null},works:gallery.card.works.map(w=>({id:w.id,name:w.name,desc:w.desc,cover:safeCover(w.coverUrl),kind:w.source==='url'?"外链作品":"网页游戏",version:w.version})),...gallery.view};
}
function mountLiveCardStats(card,number){
  const owner=me?.id,current=()=>number===routeNumber&&me?.id===owner;
  cardStatsPanel=mountCardStats($('[data-card-stats]'),{initialStats:card.stats,isCurrent:current,
    read:async signal=>card.id==='preview'?(await api('/api/me/card-face',{signal,cache:'no-store'})).face.stats:(await api('/api/cards/'+encodeURIComponent(card.id),{signal,cache:'no-store'})).card.stats,
    onStats:stats=>{card.stats=stats;if(card===preview&&card.authorId===me?.id){me={...me,stats};syncCardPreview(me);}if(currentGallery?.card===card)currentGallery.refresh();},
  });
}
function markCardSaved(){if(onboardingState)onboardingState={...onboardingState,hasCard:true,creatorReady:true,needsCreatorProfile:false,required:false};}
async function saveCard(){
  if(cardPending||!preview)return;syncCardPreview(me);if(!isPinnedPreview(preview)){go('/cards/me/template');return;}
  const saving=preview,owner=draftOwner,saveKey=saving.saveKey,operation={owner,saveKey};
  const current=()=>draftOwner===owner&&me?.id===owner&&preview===saving&&preview.saveKey===saveKey;
  cardPending=operation;cardError='';const button=$('#save-card');button.disabled=true;button.textContent=t("正在保存…");
  try{
    const {card}=await api('/api/cards',{method:'POST',headers:{'Idempotency-Key':saveKey},body:{...(typeof editing!=='undefined'&&editing?.sourceDraft?{sourceDraft:editing.sourceDraft}:{}),...(saving.expectedCardId?{expectedCardId:saving.expectedCardId}:{}),...(typeof cardDraft!=='undefined'&&cardDraft?.fromHistory?{historyHead:cardDraft.historyHead}:{}),workIds:saving.workIds,workRefs:previewReferences(saving),template:saving.template,name:saving.name,bio:saving.bio,...cardProfile(saving),avatarUrl:saving.avatarUrl||''}});
    if(!current())return;
    if(typeof editing!=='undefined'&&editing){await finishEditor();if(!current())return;}
    markCardSaved();
    if(route().path==='/cards/me/preview'&&!route().params.has('append'))go('/card/'+encodeURIComponent(card.id)+'?saved=1');else notify(t("名片已保存。"));
  }catch(error){
    if(!current())return;
    if(error.code==='CARD_DELETED'){preview=null;write(storage.preview,null);cardError='';notify(error.message);if(route().path==='/cards/me/preview'&&!route().params.has('append'))go('/cards/me/template');return;}
    cardError=error.message;if($('#save-card')){$('#save-card').disabled=false;$('#save-card').textContent=t("重试保存");$('#card-error').textContent=t(error.message);}
  }finally{
    if(cardPending===operation){
      cardPending=false;
      // A newer preview may have been opened while this save was in flight.
      const activeButton=$('#save-card');if(activeButton){activeButton.disabled=false;activeButton.textContent=t(!isPinnedPreview(preview)?'重新生成预览':cardError?'重试保存':'保存名片');}
    }
  }
}
async function renderCard(r,number,countView=true,clickedCard=false){
  const {card}=await api('/api/cards/'+encodeURIComponent(decodeURIComponent(r.path.split('/')[2]))),own=card.authorId===me.id,shared=location.origin+publicCardPath(card.id);
  const historyView=own&&r.params.get('history')==='1';
  const versionLabel=historyView&&date(card.createdAt)
    ? t('历史版本')+' · '+new Date(card.createdAt).toLocaleString(getLocale(),{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
    : t('历史版本');
  const historyBack='#/cards?history=1'+(r.params.get('before')?'&amp;before='+encodeURIComponent(r.params.get('before')):'');
  const choice=own&&!historyView&&r.params.has('sourceWork')?additionBack(r.params.get('sourceWork'),r.params,true):null;
  if(!applyHTML(`<div class="page card-view"><div class="card-view-top"><a class="back" href="${choice?esc(choice.href):historyView?historyBack:'#/cards'}">← ${t(choice?choice.label:historyView?'返回历史版本':own?"返回名片管理":"名片")}</a>${own?`<a class="text-link card-return-works rt-secondary" href="#/cards">${t("管理名片")}</a>`:''}${r.params.has('saved')?`<span class="saved-label" role="status">${t("已保存")}</span>`:''}${historyView?`<span class="history-version-label">${esc(versionLabel)}</span>`:''}<button class="button small" data-share-url="${esc(shared)}" data-share-title="${esc(card.name)}" data-share-text="${esc(cardShareText(card,own))}">${t("分享名片")}</button></div>${own&&!historyView&&FEED_CARDS_ENABLED?'<section class="card-feed-settings" data-card-feed-settings></section>':''}${own&&card.template==='city'&&card.stats?`<p class="tiny muted card-count-scope">${t('本卡收录 {count} 件 · 正面作品数为账号公开游戏总数',{count:card.works.length})}</p>`:''}${cardMarkup(card,r.raw,card.id)}${card.template==='city'?(own?`<section class="account-counts"><h2 class="tiny muted">${t('账号统计')}</h2>${cardStatsMarkup()}</section>`:cardStatsMarkup()):''}<div class="card-management"><a class="text-link" href="#/author/${encodeURIComponent(card.authorId)}">${t('查看作者主页')}</a>${own&&!historyView?`<a class="text-link" href="#/cards/me?editCard=${encodeURIComponent(card.id)}">${t("更新名片")}</a>`:''}<button class="button quiet small" data-copy-url="${esc(shared)}">${t("复制名片链接")}</button>${own?`<button type="button" class="button quiet small danger-text" ${historyView?'data-history-delete':''} data-delete-card="${esc(card.id)}" data-card-name="${esc(historyView?card.name+' · '+versionLabel:card.name)}">${t('删除名片')}</button>`:''}<p class="tiny muted">${t("朋友无需登录即可查看名片，公开游戏可以直接试玩。")}</p></div></div>`,number))return;
  if(own&&!historyView&&FEED_CARDS_ENABLED)discoveryPanel=mountCardDiscovery($('[data-card-feed-settings]'),{api,cardId:card.id,onChange:clearDiscovery});
  // A link from the add-work chooser opens the saved snapshot without entering the editor.
  const focus = own && r.params.get('focusWork');
  const selected = focus && card.works.find(work=>work.id===focus);
  if(selected)galleryViews.set(r.raw,{v:2,face:'front',open:true,inside:card.template==='fold',focusWorkId:selected.id,revealWorkId:selected.id});
  mountCard(card,r.raw);
  if(clickedCard && selected && choice) $('.card-view').insertAdjacentHTML('beforeend',includedNotice());
  if(selected && !['city','fold','collection'].includes(card.template)){
    const target=Array.from(document.querySelectorAll('.card-preview [data-card-work],.card-preview [data-work-id]'))
      .find(node=>(node.dataset.cardWork||node.dataset.workId)===selected.id);
    // Run after the page scroll reset and the filmstrip's initial position.
    if(target)requestAnimationFrame(()=>{
      if(number!==routeNumber || !target.isConnected)return;
      target.setAttribute('data-located-work','');
      target.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
    });
  }
  if(card.template==='city')mountLiveCardStats(card,number);
  if(countView&&!selected){postAction('card_view',{cardId:card.id});visitRecorded=true;}
}

function syncSocial(work,requestedAt=performance.now()){
  favorites.sync(work,requestedAt);
  if(likePending.has(work.id)||(socialState.get(work.id)?.confirmedAt||0)>requestedAt)return;
  if(typeof work.likesCount==='number'&&typeof work.likedByMe==='boolean'){socialState.set(work.id,{liked:work.likedByMe,likesCount:work.likesCount});likeRetry.delete(work.id);}
}
function shareIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8"/></svg>';}
function socialControls(work,{share=true,comments=false,favorite=share,views=false,likeOnly=false}={}){const state=socialState.get(work.id),liked=state?.liked===true,pending=likePending.has(work.id),retry=likeRetry.has(work.id);const like=`<button class="${liked?'liked':''}" data-like="${esc(work.id)}" data-work-name="${esc(work.name)}" aria-pressed="${liked}" aria-label="${retry?t("重试"):liked?t("取消点赞"):t("点赞")} ${esc(work.name)}" ${pending?'disabled':''}>${heartIcon()}<span class="${retry?'retry':''}">${pending?'…':retry?t("重试"):state?n(state.likesCount):''}</span></button>`;
  if(likeOnly)return like;
  return `<div class="work-actions">${like}${views?viewCount(work):''}${comments?`<a class="work-comment-count" href="${esc(workHref(work))}&discussion=1" aria-label="${esc(t("查看 {name} 的讨论",{name:work.name}))}">${commentIcon()}<span>${n(work.commentsCount||0)}</span></a>`:''}${favorite?favorites.button(work):''}${share?`<button data-share-url="${esc(location.origin+'/site.html#/work/'+encodeURIComponent(work.id))}" data-share-title="${esc(work.name)}" aria-label="${t("分享")} ${esc(work.name)}">${shareIcon()}</button>`:''}</div>`;}
function refreshSocial(id){const state=socialState.get(id),liked=state?.liked===true,pending=likePending.has(id),retry=likeRetry.has(id);$$('[data-like]').filter(button=>button.dataset.like===id).forEach(button=>{button.disabled=pending;button.classList.toggle('liked',liked);button.setAttribute('aria-pressed',String(liked));button.setAttribute('aria-label',(retry?t("重试"):liked?t("取消点赞"):t("点赞"))+' '+button.dataset.workName);const count=$('span',button);count.textContent=pending?'…':retry?t("重试"):state?n(state.likesCount):'';count.className=retry?'retry':count.textContent==='0'?'zero':'';});}
function acceptLike(id,response){if(response.workId!==id||typeof response.liked!=='boolean'||!Number.isInteger(response.likesCount)||response.likesCount<0)throw new Error(t("暂时没有收到点赞结果。"));socialState.set(id,{liked:response.liked,likesCount:response.likesCount,confirmedAt:performance.now()});}
async function toggleLike(id){
  if(!me){void openGuestPrompt('like',{signInHref:signInTo(route().raw)});return;}
  if(likePending.has(id))return;
  const account=draftOwner,desired=likeRetry.has(id)?likeRetry.get(id):!socialState.get(id)?.liked;likePending.add(id);refreshSocial(id);
  try{if(desired)await waitForPendingPlayStart(sessionQueues,{workId:id,ownerId:account,flush:flushSession});if(account!==draftOwner)return;const response=await api('/api/works/'+encodeURIComponent(id)+'/like',{method:'POST',body:{liked:desired}});if(account!==draftOwner)return;acceptLike(id,response);likeRetry.delete(id);if(!phoneHeader.matches)recordLike(account,id,response.liked);}
  catch(error){
    if(account!==draftOwner)return;let confirmed=false;
    try{const actual=await api('/api/works/'+encodeURIComponent(id)+'/like');if(account!==draftOwner)return;acceptLike(id,actual);confirmed=actual.liked===desired;}catch{}
    if(confirmed){likeRetry.delete(id);if(!phoneHeader.matches)recordLike(account,id,desired);}else{likeRetry.set(id,desired);notify(error.status===401?t("请重新登录后重试。"):t("暂时没能保存点赞，点击重试。"));}
  }finally{if(account===draftOwner){
    likePending.delete(id);refreshSocial(id);
    desktopPage?.refreshLikes?.();
    if(route().params.get('tab')==='likes')discoveryPanel?.refresh?.();
  }}
}
function manualShare(url,title='',text=''){return openShareDialog({url,title,text});}
async function copyLink(url){try{await navigator.clipboard.writeText(url);notify(t("链接已复制。"));return true;}catch{manualShare(url);return false;}}
function shareLink(title,url,text=''){return manualShare(url,title,text);}

function postAction(type,fields){const item=frozenAction(uid(),type,fields);actionQueue.set(item.eventId,{body:item,attempts:0,timer:null});flushAction(item.eventId);}
async function flushAction(id){const item=actionQueue.get(id);if(!item||item.sending)return;item.sending=true;const guest=!me;try{const result=await api(guest?'/api/public/events':'/api/events',{method:'POST',body:item.body,keepalive:true});if(result.receipt?.clientEventId===id||result.duplicate)actionQueue.delete(id);else throw new Error('Missing receipt');}catch(error){if(answerIsFinal(error,guest)){actionQueue.delete(id);return;}item.attempts++;clearTimeout(item.timer);item.timer=setTimeout(()=>flushAction(id),Math.min(30000,700*2**Math.min(item.attempts,6)));}finally{item.sending=false;}}

function makeQueue(session,workId,ownerId,guest=false){const queue={id:session.id,token:session.token,workId,ownerId,guest,pending:[],sending:false,inFlight:null,timer:null,seq:0,attempts:0,startedAt:performance.now(),expiresAt:Date.parse(session.expiresAt)||Date.now()+3600000};sessionQueues.add(queue);return queue;}
function enqueueSession(queue,type,result){const event={id:uid(),type,seq:++queue.seq,elapsedMs:Math.min(3600000,Math.max(0,Math.round(performance.now()-queue.startedAt)))};if(result)event.result=result;queue.pending.push(event);flushSession(queue);return event.id;}
function flushSession(queue){
  // A visitor's play that could not be counted has no session to post to (guest-play.js).
  if(!queue.id){clearTimeout(queue.timer);queue.pending=[];sessionQueues.delete(queue);return Promise.resolve();}
  if(queue.inFlight)return queue.inFlight;if(!queue.pending.length)return Promise.resolve();if(Date.now()>queue.expiresAt){clearTimeout(queue.timer);sessionQueues.delete(queue);return Promise.resolve();}
  queue.sending=true;clearTimeout(queue.timer);const batch=queue.pending.slice(0,20);
  queue.inFlight=(async()=>{
    try{const response=await api(sessionEventsPath(queue),{method:'POST',body:{token:queue.token,events:batch},keepalive:true});const acknowledged=new Set([...(response.accepted||[]).map(e=>e.clientEventId),...(response.duplicates||[])]);queue.pending=queue.pending.filter(e=>!acknowledged.has(e.id));if(!acknowledged.size)throw new Error('Missing acknowledgment');queue.attempts=0;}
    catch(error){if(answerIsFinal(error,queue.guest,[410])){queue.pending=[];sessionQueues.delete(queue);}else queue.attempts++;}
    finally{queue.sending=false;queue.inFlight=null;if(queue.pending.length)queue.timer=setTimeout(()=>flushSession(queue),queue.attempts?Math.min(30000,500*2**Math.min(queue.attempts,6)):0);else if(queue.closed)sessionQueues.delete(queue);}
  })();return queue.inFlight;
}
function endSession(reason='exit'){
  const session=activeSession;if(!session)return;activeSession=null;
  clearGameLoad(session);
  session.display?.dispose();
  if(session.saves){session.messageSource=session.frame.contentWindow;retiringGames.add(session);
  const closing=(async()=>{await new Promise(resolve=>setTimeout(resolve,30));retiringGames.delete(session);await session.saves?.close();})();
  saveClosures.add(closing);void closing.finally(()=>saveClosures.delete(closing));}
  if(!session.ended){session.ended=true;enqueueSession(session.queue,'session_end',session.clock.finish());}session.queue.closed=true;if(!session.queue.pending.length&&!session.queue.sending)sessionQueues.delete(session.queue);
}
function clearGameLoad(session){
  clearTimeout(session.loadTimer);session.loadTimer=null;
  if(session.loadError)session.frame.removeEventListener('error',session.loadError);
  session.loadError=null;
}
function watchGameLoad(session){
  session.loadError=()=>failGameLoad(session);
  session.frame.addEventListener('error',session.loadError,{once:true});
  session.loadTimer=setTimeout(()=>failGameLoad(session),30000);
}
function failGameLoad(session){
  if(activeSession!==session||session.ready)return;
  endSession('load_error');
  session.frame.removeAttribute('src');
  session.shell.dataset.gameStatus='failed';session.shell.setAttribute('aria-busy','false');
  session.loadState.innerHTML=`<p>${t(playWording(session.work.category).failed)}</p><button class="button primary" type="button" data-game-retry>${t("重试打开")}</button>`;
  $('[data-game-retry]',session.loadState).addEventListener('click',()=>{restoreGameCover(session.work,session.coverHTML);void startGame(session.work,{auto:session.auto});},{once:true});
}
function gameLoadReady(session){
  if(activeSession!==session||session.ready)return;
  session.ready=true;clearGameLoad(session);reach('ready',session);
  session.shell.dataset.gameStatus='ready';session.shell.setAttribute('aria-busy','false');session.loadState.hidden=true;
  session.frame.removeAttribute('aria-hidden');session.frame.removeAttribute('tabindex');
  const button=$('#expand-game',session.shell);button.hidden=false;
  if((phoneHeader.matches&&session.work.category==='game')||session.shell.closest?.('.pc-detail')){
    // Play is an entry action. A later Back or refresh must not silently relaunch.
    const here=route();
    if(here.params.get('play')==='1'){
      here.params.delete('play');
      currentRoute=here.path+(here.params.size?'?'+here.params:'');
      history.replaceState(history.state,'','#'+currentRoute);
    }
    recordPlay(me?.id||'guest',session.work);
    if(!phoneHeader.matches)playTools(session.shell,()=>startGame(session.work,{auto:session.auto}));
  }
  session.display=mountGameDisplay(session.shell,{button,labels:{enter:t("全屏"),exitNative:t("退出全屏"),exitExpanded:t("退出大屏")}});
}
// A visitor's play was answered "sign in" although the page offered it. Either the work changed after the page was
// built (a new version, or it left the Feed), and reading it again shows the page as it is now, sign-in page included;
// or it is a work only an account can start, and the visitor is told so.
async function guestRefused(work){
  const asked=routeNumber;let fresh=null;
  try{fresh=(await api('/api/public/works/'+encodeURIComponent(work.id))).work;}catch{}
  if(asked!==routeNumber)return;
  if(!fresh||fresh.versionId!==work.versionId){void renderRoute({localeOnly:true});return;}
  void openGuestPrompt('open',{signInHref:signInTo(withParam(route().raw,'play','1'))});
}
// auto: the page opened the work by itself (a hosted website). Nothing is scrolled, there is no way back to the
// cover, and a failure brings out the start control instead of leaving an empty frame.
async function startGame(work,{auto=false}={}){
  // One session request at a time. Ignore double clicks, but retain a new
  // desktop game's play request if the previous page hasn't finished starting.
  if(startPending){
    if(auto||(!phoneHeader.matches&&startPending.route!==routeNumber))queuedStart={work,route:routeNumber,auto};
    return;
  }
  // A visitor's first game: suggest signing in before it starts, saying there is no save without it. Declining goes straight on.
  if(!me&&!auto&&work.source==='html'&&guestVisits.beforePlay()){
    const asked=routeNumber;
    await openGuestPrompt('play',{signInHref:signInTo(withParam(route().raw,'play','1')),category:work.category});
    if(asked!==routeNumber||startPending)return;
  }
  queuedStart=null;const previousCover=activeSession?.coverHTML;endSession('exit');startPending={route:routeNumber};const originRoute=routeNumber,ownerId=draftOwner,wording=playWording(work.category);
  const buttons=$$('[data-action="start-game"]');buttons.forEach(b=>{b.disabled=true;b.textContent=t("正在打开…");});
  try{
    await Promise.all([...saveClosures]);
    if(originRoute!==routeNumber||ownerId!==draftOwner)return;
    const session=me?await api('/api/sessions',{method:'POST',body:{workId:work.id,versionId:work.versionId}}):await guestSession(api,work),queue=makeQueue(session,work.id,ownerId,!me);
    if(originRoute!==routeNumber){queue.closed=true;enqueueSession(queue,'session_end',{label:'exit'});return;}
    const gameUrl=new URL(session.gameUrl,location.origin),isolated=session.runtime?.mode==='isolated'&&session.runtime.origin===gameUrl.origin&&gameUrl.protocol==='https:'&&gameUrl.origin!==location.origin&&gameUrl.pathname.startsWith('/launch/');if(gameUrl.origin!==location.origin&&!isolated)throw new Error(t("作品地址不正确，请重试。"));
    const bridge=uid();gameUrl.hash='bridge='+encodeURIComponent(bridge)+(reachEnabled()&&work.category==='game'?'&reach=1':'');
    const area=$('#play-area'),coverHTML=previousCover||area.innerHTML;
    area.innerHTML=`<section class="game-shell" data-game-status="loading" aria-busy="true"><div class="game-tools"><span class="game-title">${workText('name',work.name,esc)}</span><div class="game-tool-actions">${auto?'':`<span class="game-save-state" role="status" aria-live="polite" hidden></span><button class="button quiet small" id="reset-save" type="button" hidden>${t("重置进度")}</button>`}<button class="button quiet small" id="expand-game" type="button" aria-controls="game-frame" aria-pressed="false" hidden>${t("全屏")}</button>${auto?'':`<button class="button quiet small" id="exit-game" type="button">${t(wording.exit)}</button>`}</div></div><div class="game-load-state" role="status" aria-live="polite">${loadingMark()}<p>${t(wording.loading)}</p></div><iframe id="game-frame" class="game-frame" sandbox="allow-scripts allow-pointer-lock" referrerpolicy="no-referrer" title="${esc(work.name)}" aria-hidden="true" tabindex="-1"></iframe><div id="game-result" class="game-result" hidden></div></section>`;
    const frame=$('#game-frame');if(isolated)frame.setAttribute('sandbox','allow-scripts allow-pointer-lock allow-same-origin');activeSession={...session,queue,bridge,frame,work,auto,ready:false,started:false,completed:false,ended:false,coverHTML,shell:$('.game-shell',area),loadState:$('.game-load-state',area),clock:createPlayClock(()=>performance.now(),!document.hidden)};
    const openingSession=activeSession;openingSession.saves=await mountSaveSync(openingSession);
    if(activeSession!==openingSession||originRoute!==routeNumber){await openingSession.saves.close();return;}
    watchGameLoad(activeSession);frame.src=gameUrl.href;
    $('#exit-game')?.addEventListener('click',()=>restoreGameCover(work,coverHTML));
    buttons.filter(b=>b.isConnected).forEach(b=>{b.hidden=true;});
    if(auto)$$('.work-launch').forEach(launch=>{launch.hidden=true;});
    else area.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  }catch(error){if(originRoute===routeNumber){if(activeSession?.work.id===work.id)restoreGameCover(work,activeSession.coverHTML);if(!me&&error.status===401)void guestRefused(work);else notify(error.message);buttons.filter(b=>b.isConnected).forEach(b=>{b.disabled=false;b.hidden=false;b.textContent=t("重试打开");});$$('.work-launch').forEach(launch=>{launch.hidden=false;});}}
  finally{startPending=false;const next=queuedStart;queuedStart=null;if(next&&next.route===routeNumber)void startGame(next.work,{auto:next.auto});}
}
function restoreGameCover(work,html){endSession('exit');const area=$('#play-area');if(!area)return;area.innerHTML=html;$$('[data-action="start-game"]').forEach(b=>{b.hidden=false;b.disabled=false;b.innerHTML=playIcon()+t(area.closest?.('.pc-detail')&&work.category==='game'?'立即玩':playWording(work.category).start);});$$('[data-action="start-game"]',area).forEach(b=>b.addEventListener('click',()=>startGame(work)));restorePoster(area);}
// What the work keeps in its localStorage follows the player's account (see game-saves.js). The toolbar speaks
// only when there is something to say, and offers a way to start over once a save exists.
async function mountSaveSync(session){
  // A visitor has no account to keep progress in: no save is read or written, and the toolbar says so when the game first saves.
  if(!me)return guestSaves($('.game-save-state',session.shell));
  const note=$('.game-save-state',session.shell),reset=$('#reset-save',session.shell),path='/api/works/'+encodeURIComponent(session.work.id)+'/save';
  const paint=state=>{
    if(!note||!session.shell.isConnected)return;
    note.textContent=state==='too-large'?t("存档过大，进度不会保存到账号"):state==='conflict'?t("另一处的进度已更新，请退出后重新打开"):state==='failed'?t("进度暂时没能保存"):state==='saved'?t("进度已保存"):'';
    note.hidden=!note.textContent;note.dataset.saveState=state;if(state==='saved')reset.hidden=false;
  };
  const owner=session.queue.ownerId;
  const saveAPI=(path,options)=>{if(owner!==draftOwner||me?.id!==owner)throw new ApiError(t('请重新登录后重试。'),401,'AUTH_SESSION_CHANGED');return api(path,options);};
  let outbox=null;try{outbox=createSaveOutbox(owner,session.work.id);}catch{}
  let saves=createSaveSync({api:saveAPI,workId:session.work.id,onState:paint,outbox});
  if(saves.hasPending&&!await saves.flush()){
    if(saves.state==='conflict'&&window.confirm(t('其他窗口已有更新的进度。是否放弃本机未同步的进度，使用账号里的进度继续？'))){saves.discardPending();saves=createSaveSync({api:saveAPI,workId:session.work.id,onState:paint,outbox});}
    else {saves.suspend();throw new ApiError(t(saves.state==='conflict'?'另一处的进度已更新，请退出后重新打开':'上次的进度尚未同步，请联网后重试。'),0,'SAVE_PENDING');}
  }
  // Learn what is already stored: it tells whether "重置进度" has anything to reset, and avoids rewriting identical data.
  const {save}=await saveAPI(path);session.initialSave=save?.data||null;saves.prime(save?.data||null);if(save&&reset&&activeSession===session)reset.hidden=false;
  let armed=null;
  reset?.addEventListener('click',async()=>{
    // Two clicks, a few seconds apart at most: progress cannot be brought back.
    if(armed===null){reset.textContent=t("确认重置？");armed=setTimeout(()=>{armed=null;if(reset.isConnected)reset.textContent=t("重置进度");},4000);return;}
    clearTimeout(armed);armed=null;reset.disabled=true;
    try{await saves.reset();}catch(error){notify(error.message);if(reset.isConnected){reset.disabled=false;reset.textContent=t("重置进度");}return;}
    if(activeSession!==session)return;
    restoreGameCover(session.work,session.coverHTML);void startGame(session.work,{auto:session.auto});
  });
  return saves;
}
function receiveGame(event){
  const message=event.data,session=[activeSession,...retiringGames].find(item=>item&&event.source===(item.messageSource||item.frame.contentWindow));if(!session||event.source!==(session.messageSource||session.frame.contentWindow)||event.origin!==(session.runtime?.origin||'null')||!message||message.channel!=='funtrack-game'||message.version!==1||message.bridge!==session.bridge)return;
  if(message.type==='runtime-init'&&session.runtime?.mode==='isolated'&&session===activeSession){session.frame.contentWindow.postMessage({channel:'funtrack-game',version:1,bridge:session.bridge,type:'runtime-init-data',save:session.initialSave||null},session.runtime.origin);return;}
  if(message.type==='save'){if(session.runtime?.mode==='isolated'){const save=normalizeSave(message.save?.data);if(save.ok)session.initialSave=save.data;}session.saves?.receive(message.save);return;}
  if(session!==activeSession)return;
  if(message.type==='ready')gameLoadReady(session);
  else if(message.type==='input'&&session.ready&&!session.started&&!session.ended){session.started=true;session.clock.start();enqueueSession(session.queue,'play_start');reach('input',session);}
  else if(message.type==='engaged'&&session.started&&!session.ended)reach('engage',session);
  else if(message.type==='complete'&&session.started&&!session.completed&&!session.ended){
    session.completed=true;const result={};if(message.result&&typeof message.result==='object'){if(typeof message.result.score==='number'&&Number.isFinite(message.result.score))result.score=message.result.score;if(typeof message.result.label==='string')result.label=message.result.label.slice(0,120);}
    const timing=session.clock.finish();enqueueSession(session.queue,'game_complete',result);session.ended=true;enqueueSession(session.queue,'session_end',timing);session.queue.closed=true;
    const area=$('#game-result');if(area){area.hidden=false;const wording=playWording(session.work.category);area.innerHTML=`<p>${t(wording.ended)}${typeof result.score==='number'?` · ${esc(t("{score} 分",{score:result.score}))}`:''}</p><button class="button small" id="replay-game">${t(wording.again)}</button><button class="button quiet small" id="to-feedback">${t("参与讨论")}</button>`;$('#replay-game').addEventListener('click',()=>startGame(session.work,{auto:session.auto}));$('#to-feedback').addEventListener('click',async()=>{await session.display?.exit({restoreFocus:false,restoreScroll:false});$('#comment-input')?.focus();$('#discussion')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});});}
  }
}
function receiveGallery(event){
  const gallery=currentGallery,message=event.data;if(!gallery||event.origin!==location.origin||event.source!==gallery.frame.contentWindow||!message||typeof message!=='object')return;
  if(message.type==='funtrack:gallery:state'){
    gallery.view=normalizeGalleryView(gallery.card,{...message,v:2});galleryViews.set(gallery.key,gallery.view);write(storage.views,Object.fromEntries(galleryViews));
  }else if(message.type==='funtrack:gallery:resize'&&Number.isFinite(message.height)){gallery.frame.style.height=Math.max(400,Math.min(1600,Math.ceil(message.height)))+'px';if(gallery.restoreScroll!==null){requestAnimationFrame(()=>{if(gallery===currentGallery&&gallery.restoreScroll!==null)window.scrollTo(0,gallery.restoreScroll);});clearTimeout(gallery.restoreTimer);gallery.restoreTimer=setTimeout(()=>gallery.restoreScroll=null,700);}}
  else if(message.type==='funtrack:gallery:open-work'){
    const work=gallery.card.works.find(w=>w.id===message.workId);if(!work)return;scrolls.set(gallery.key,window.scrollY);const id=gallery.card.id==='preview'?'':gallery.card.id;go(workHref(work,gallery.key,id).slice(1)+(message.play===true&&work.source==='html'?'&play=1':''));
  }
}
window.addEventListener('message',event=>{receiveGame(event);receiveGallery(event);});
document.addEventListener('visibilitychange',()=>{activeSession?.clock.setVisible(!document.hidden);if(document.hidden)void activeSession?.saves?.flush();});
// The header search belongs to the Feed; leaving it empties the box, and Enter elsewhere goes to the Feed.
window.addEventListener('hashchange',()=>{if(guardEditor(route()))return;if(route().path!=='/feed')$('#work-search').value='';renderRoute({clickedCard:consumeCardView(location.hash)});});
for(const type of ['wheel','touchstart'])window.addEventListener(type,()=>{if(currentGallery)currentGallery.restoreScroll=null;},{passive:true});
window.addEventListener('online',()=>{void activeSession?.saves?.flush();actionQueue.forEach((_,id)=>flushAction(id));sessionQueues.forEach(flushSession);});
// Leaving the page: what is still waiting is posted once more, to the route that matches who was playing. A visitor's play that could not be counted has nowhere to post.
function leavePage(){void activeSession?.saves?.flush();endSession('exit');actionQueue.forEach((_,id)=>flushAction(id));sessionQueues.forEach(queue=>{if(queue.id&&queue.pending.length)api(sessionEventsPath(queue),{method:'POST',body:{token:queue.token,events:queue.pending.slice(0,20)},keepalive:true}).catch(()=>{});});}
window.addEventListener('pagehide',leavePage);
document.addEventListener('click',async event=>{
  const restore=event.target.closest('[data-restore-draft]');
  if(restore){restorePreviousDraft(restore);return;}
  const creation=$('.creation-menu');if(creation&&(!creation.contains(event.target)||event.target.closest('a')))creation.open=false;
  const edit=event.target.closest('[data-edit-profile]');if(edit&&!edit.closest('.creator-home-page'))editProfile();
  const outbound=event.target.closest('[data-outbound]');if(outbound)postAction('outbound_click',{workId:outbound.dataset.outbound,versionId:outbound.dataset.version});
  if(event.target.closest('[data-action="reload-document"]')){location.reload();return;}
  const button=event.target.closest('[data-action="reload"]');if(button){authChecked=false;clearDiscovery();renderRoute();}
  const like=event.target.closest('[data-like]');if(like)toggleLike(like.dataset.like);
  const share=event.target.closest('[data-share-url]');if(share){
    if(share.matches('.pc-profile .creator-home-actions > [data-share-url]')){
      openShareDialog({url:share.dataset.shareUrl,title:share.dataset.shareTitle,text:share.dataset.shareText,returnFocus:share,anchor:share});
    }else if(share.closest('.pc-detail.room')&&desktopPage?.share){
      desktopPage.share(share,notify);
    }else shareLink(share.dataset.shareTitle,share.dataset.shareUrl,share.dataset.shareText);
  }
  const remove=event.target.closest('[data-delete-card]');if(remove){const originRoute=routeNumber;confirmCardDeletion({id:remove.dataset.deleteCard,name:remove.dataset.cardName},{api,notify,onDeleted:()=>{if(preview){preview={...preview,saveKey:uid()};write(storage.preview,preview);}cardError='';if(originRoute===routeNumber){if(remove.hasAttribute('data-history-delete'))go('/cards?history=1');else if(route().path.startsWith('/author/'))renderRoute();else go('/cards');}}});}
  const copy=event.target.closest('[data-copy-url]');if(copy)copyLink(copy.dataset.copyUrl);
});
function renderChrome(){
  document.documentElement.lang=getLocale();
  $('.skip').textContent=t('跳至内容');
  $('.brand').setAttribute('aria-label',t('TryMe 首页'));
  $('#creation-menu').innerHTML=creationMenuMarkup();
  const nav=$('.site-header .pc-nav')||document.createElement('nav');
  if(!nav.isConnected)$('.brand').after(nav);
  if(!nav.hasAttribute('data-host-nav'))pcNavigation(nav,[
    {href:'#/feed',label:t('发现')},
    {href:'#'+library,label:t('游戏库')},
    {href:'#/feed?view=recent',label:t('最近玩过')},
    {href:'#/favorites',label:t('收藏')}
  ]);
  const publish=document.createElement('a');
  pcPublish(publish,'#/publish?category=game',t('发布游戏'));
  $('#creation-menu').append(publish);
  const button=$('#locale-toggle');button.textContent=getLocale()==='en'?'中':'EN';
  button.setAttribute('aria-label',getLocale()==='en'?'切换为中文':'Switch to English');
  button.title=getLocale()==='en'?'中文':'English';
  const headerSearch=$('#work-search');headerSearch.placeholder=t('搜索游戏或创作者');headerSearch.setAttribute('aria-label',t('搜索游戏或创作者'));
  $('.header-search').setAttribute('aria-label',t('搜索游戏或创作者'));
  $('.site-information nav').setAttribute('aria-label',t('网站信息'));
  $$('[data-footer-label]').forEach(link=>{link.textContent=t(link.dataset.footerLabel);});
  identity();
}
function searchFeed(value){
  const q=value.trim();go('/feed'+(q?'?q='+encodeURIComponent(q):''));
}
$('.header-search').addEventListener('submit',event=>{
  if(event.defaultPrevented)return;
  event.preventDefault();
  if(route().path==='/feed'&&(phoneHeader.matches||$('.pc-search-page')))return;
  searchFeed($('#work-search').value);
});
$('#locale-toggle').addEventListener('click',()=>{
  if(activeSession&&!activeSession.ended){notify(t('结束试玩后可切换语言'));return;}
  if(onboardingPanel?.pending||publishPending||cardPending||startPending||hasPendingCardDeletion()||hasPendingVersionMutation()||hasPendingWorkEdit()||hasPendingPublicationControl()){notify(t('正在提交，请稍后切换语言'));return;}
  setLocale(getLocale()==='en'?'zh-CN':'en');
});
window.addEventListener('funtrack:localechange',()=>{
  scrolls.set(currentRoute,window.scrollY);renderChrome();
  $('#share-link-dialog')?.close();renderRoute({localeOnly:true});
});
for(const draft of Object.values(feedbackDrafts))draft.pending=false;
void startReach();
renderChrome();
mountPhone({
  mountSaved:root=>mountFavorites(root,{api,workTile,syncSocial,userId:me.id}),
  refreshReadOnly:()=>renderRoute({localeOnly:true})
});
renderRoute();

document.addEventListener('keydown',event=>{if(event.key==='Escape'){const menu=$('.creation-menu[open]');if(menu){menu.open=false;menu.querySelector('summary')?.focus();}}});
