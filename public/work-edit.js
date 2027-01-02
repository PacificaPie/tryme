import {mountGameplay} from './gameplay-field.js';
import {gameDevices,mountDevices} from './game-devices.js';
import { categoryField, mountEditDiscovery } from './publication-controls.js';
import {mountTargets} from './cover-targets.js';
import {mountCoverSlot} from './cover-slot.js';
import {cropImage} from './cover-crop-dialog.js';
import {openCaptureWindow} from './capture-window.js';
import {COVER_UPLOAD_HINT,COVER_SIZE_ERROR} from './cover-rules.js';
import {publishAiCoverMarkup,mountPublishAi} from './publish-ai.js';
import { t } from './i18n.js';
import './work-edit.messages.js';
import { isArchived, archiveGuardMarkup, archivedWorkPath } from './archive-controls.js';
import { newWorkEditDraft, editWorkDraft, rebaseWorkEditDraft, workEditChanged, coverFileError, workEditReturnPath } from './work-edit-state.js';

const contexts = new Map();
let active = null;
const uuid = () => crypto.randomUUID();
const read = key => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch {} };
const remove = key => { try { sessionStorage.removeItem(key); } catch {} };
const saveDraft = ctx => write(ctx.key, {...ctx.draft, categoryEdit:ctx.categoryEdit});
const visible = view => active === view && !view.disposed && view.h.isCurrent();
const query = selector => document.querySelector(selector);
function safeCover(value) { try { const url = new URL(value, location.origin); return value && url.origin === location.origin ? url.href : ''; } catch { return ''; } }
function revoke(ctx) {
  for(const key of ['previewURL','phoneURL'])if(ctx?.[key]){URL.revokeObjectURL(ctx[key]);ctx[key]='';}
}
function fileWrite(ctx, action, file, suffix="") {
  ctx.fileWrites = (ctx.fileWrites || Promise.resolve()).then(() => ctx.h.fileStore(action, ctx.fileKey+suffix, file, true));
  return ctx.fileWrites;
}
function errorText(error) {
  if (error.code === 'COVER_UNAVAILABLE') return '原封面无法读取，请稍后重试。';
  if (error.code === 'WORK_ARCHIVED') return '这件作品已归档，请先恢复再继续。';
  if (error.code === 'WORK_CONFLICT') return '作品信息已变化，你的修改已保留。';
  if (error.code === 'IDEMPOTENCY_CONFLICT') return '保存内容与上次提交不一致，请刷新后继续编辑。';
  if (['COVER_TOO_LARGE', 'BODY_TOO_LARGE'].includes(error.code)) return COVER_SIZE_ERROR;
  if (error.code === 'INVALID_COVER') return '封面内容无法识别，请重新导出 PNG、JPG 或 WebP 图片。';
  return error.message;
}
export function hasPendingWorkEdit() { return [...contexts.values()].some(ctx => ctx.pending); }
export function disposeWorkEdit() { if (active) { active.disposed = true; active.life?.abort(); active.capture?.close(); active.ai?.dispose(); revoke(active.ctx); active = null; } }

async function context(view, work) {
  const { h } = view, key = `funtrack.work-info:${h.owner}:${work.id}`;
  let ctx = contexts.get(key);
  if (!ctx) {
    const stored = read(key);
    const valid = stored && Number.isInteger(stored.expectedRevision) && typeof stored.key === 'string' && typeof stored.name === 'string' && typeof stored.desc === 'string' && typeof stored.base?.name === 'string' && typeof stored.base?.desc === 'string';
    ctx = { key, categoryEdit:valid ? stored.categoryEdit : null, fileKey: `work-info:${h.owner}:${work.id}:cover`, id: work.id, h, work, draft: valid ? stored : newWorkEditDraft(work, uuid()), cover: null, pending: false, error: '', fileError: '', conflict: false, previewURL: '' };
    contexts.set(key, ctx);
    ctx.loading = (async () => {
      if(ctx.draft.replacePortrait)ctx.portrait=await h.fileStore('get',ctx.fileKey+':portrait',null,true);
      if (ctx.draft.replaceCover) ctx.cover = await h.fileStore('get', ctx.fileKey, null, true);
    })();
  }
  await ctx.loading;
  if (work.category==='game' && ctx.categoryEdit?.value!=='game') ctx.categoryEdit=null;
  if (ctx.categoryEdit?.value === 'game') {
    const edit = ctx.categoryEdit;
    edit.gameplay??=work.gameplay||'';
    if (gameDevices(edit.devices) !== edit.devices) edit.devices = gameDevices(work.devices);
  }
  if (ctx.categoryEdit?.value === work.category && (work.category !== 'game' || (ctx.categoryEdit.devices === gameDevices(work.devices) && ctx.categoryEdit.gameplay === (work.gameplay||'')))) ctx.categoryEdit = null;
  ctx.h = h; ctx.work = work; ctx.archived = isArchived(work);
  if (!workEditChanged(ctx.draft) && !ctx.draft.attempted && !ctx.pending) { ctx.draft = {...newWorkEditDraft(work, uuid()),aiCovers:ctx.draft.aiCovers}; ctx.conflict = false; }
  if (ctx.draft.expectedRevision !== work.revision && !ctx.draft.attempted) ctx.conflict = true;
  saveDraft(ctx); return ctx;
}
function refresh(view) {
  if (!visible(view) && active?.ctx === view.ctx) view = active;
  if (!visible(view)) return;
  const { ctx } = view, form = query('#work-edit-form'); if (!form) return;
  const d = ctx.draft, busy = ctx.pending || ctx.rebasing, changed = workEditChanged(d) || !!ctx.categoryEdit;
  query('.edit-display').inert = Boolean(busy);
  if(view.gameplay)view.gameplay.select.disabled=Boolean(busy||view.aiBusy||view.cropping);
  if(view.devices)view.devices.box.disabled=Boolean(busy||view.aiBusy||view.cropping);
  query('#work-category').disabled=Boolean(busy||view.aiBusy||view.cropping);
  form.querySelectorAll('input,textarea,button').forEach(el => {
    if (!el.closest('#publish-ai-cover,.publish-cover-slot')) el.disabled = busy;
  });
  query('#publish-ai-cover').inert = Boolean(busy);
  query('#work-edit-submit').disabled = busy || ctx.archived || ctx.conflict || Boolean(ctx.fileError || d.replacePortrait&&!ctx.portrait || d.replaceCover&&!ctx.cover || view.aiBusy || view.cropping) || !changed && !d.attempted;
  query('#work-edit-submit').textContent = t(ctx.pending ? '正在保存…' : d.attempted ? ctx.error ? '重试保存' : '确认保存结果' : '保存修改');
  const status = query('#work-edit-status');
  status.dataset.changed = String(Boolean(changed || d.attempted));
  status.textContent = t(changed || d.attempted ? '未保存' : '没有修改');
  query('#work-edit-error').textContent = (ctx.categorySaved && ctx.error ? t('作品类型已保存，其他修改尚未确认。') + ' ' : '') + t(ctx.conflict && ctx.error === '作品信息已变化，你的修改已保留。' ? '' : ctx.error || '');
  if (ctx.unauthorized) query('#work-edit-error').innerHTML = view.h.esc(t(ctx.error)) + ` <a class="text-link" target="_top" href="${view.h.esc(view.h.signinURL())}">${t('重新登录')}</a>`;
  if (ctx.archived) query('#work-edit-error').innerHTML = view.h.esc(t('这件作品已归档，请先恢复再继续。')) + ` <a class="text-link" href="#${archivedWorkPath(ctx.id)}">${t('前往归档恢复')}</a>`;
  query('#work-edit-cover-error').textContent = t(ctx.fileError || (d.replaceCover&&!ctx.cover||d.replacePortrait&&!ctx.portrait?'封面草稿无法恢复，请重新选择图片。':ctx.storageWarning||''));
  query('#work-edit-conflict').hidden = !ctx.conflict;
  view.refreshPictures?.();

}
async function rebase(view) {
  const { ctx } = view; if (ctx.pending || ctx.rebasing) return;
  ctx.rebasing = true; ctx.error = ''; refresh(view);
  try {
    const { work } = await view.h.api('/api/works/' + encodeURIComponent(ctx.id)+'?includePortrait=1');
    if (!visible(view)) return;
    if (isArchived(work)) { ctx.archived = true; ctx.error = '这件作品已归档，请先恢复再继续。'; return; }
    ctx.archived = false; ctx.work = work;
    if (ctx.categoryEdit) ctx.categoryEdit.revision = work.discovery.revision;
    wireDisplay(view);
    query('#work-category').value = ctx.categoryEdit?.value || work.category; view.devices?.update(ctx.categoryEdit?.devices??work.devices); view.gameplay?.update(ctx.categoryEdit?.gameplay??work.gameplay); ctx.draft = rebaseWorkEditDraft(ctx.draft, work, uuid()); ctx.conflict = false; ctx.unauthorized = false; saveDraft(ctx);
    query('#work-edit-name').value = ctx.draft.name; query('#work-edit-desc').value = ctx.draft.desc;
    view.ai?.refresh();
    view.h.notify(t('已载入最新信息，请检查后保存。'));
  } catch (error) { ctx.error = errorText(error); ctx.unauthorized = error.status === 401; }
  finally { ctx.rebasing = false; refresh(view); }
}
async function submit(view) {
  const { ctx, h } = view, d = ctx.draft;
  if (ctx.pending || ctx.rebasing || ctx.archived || ctx.conflict || ctx.fileError || view.aiBusy || view.cropping || !workEditChanged(d) && !d.attempted && !ctx.categoryEdit) return;
  if(ctx.categoryEdit?.value==='game'&&!ctx.categoryEdit.devices){ctx.error='请选择至少一种支持设备。';refresh(view);view.devices.box.querySelector('button').focus();return;}
  if (!d.name.trim() || !d.desc.trim()) { ctx.error = '作品名称和介绍不能为空。'; refresh(view); return; }
  if (d.replacePortrait && coverFileError(ctx.portrait)) { ctx.fileError=coverFileError(ctx.portrait); refresh(view); return; }
  if (d.replaceCover && coverFileError(ctx.cover)) { ctx.fileError = coverFileError(ctx.cover); refresh(view); return; }
  // A phone-only publication may store its vertical art in the primary slot.
  // Preserve that original when adding a desktop image for the first time.
  let originalPhone;
  if(d.replaceCover&&!d.replacePortrait&&d.base.devices==='mobile'&&!d.base.portraitUrl&&d.base.coverUrl){
    ctx.pending=true; refresh(view);
    try{
      const url=safeCover(d.base.coverUrl);
      if(!url)throw Error();
      const response=await fetch(url,{credentials:'same-origin'});
      if(!response.ok)throw Error();
      originalPhone=await response.blob();
      if(coverFileError(originalPhone))throw Error();
    }catch{
      ctx.error='原封面无法读取，请稍后重试。';return;
    }finally{ctx.pending=false;refresh(view);}
    if(!visible(view))return;
  }
  // The discovery and metadata endpoints have independent revision checks.
  // Record a successful category change before trying metadata, so retry never replays it.
  // Only persist the legacy desktop default when the author actually saves an edit.
  if (!ctx.categoryEdit && ctx.work.category === 'game' && !ctx.work.devices)
    ctx.categoryEdit = {value:'game', devices:view.devices.value, revision:ctx.work.discovery.revision};
  if (ctx.categoryEdit) {
    ctx.pending = true; ctx.error = ''; refresh(view);
    try {
      const {work} = await h.api('/api/works/' + encodeURIComponent(ctx.id) + '/discovery', {
        method:'PATCH', body:{action:'categorize',category:ctx.categoryEdit.value,devices:ctx.categoryEdit.devices||undefined,gameplay:ctx.categoryEdit.value==='game'?ctx.categoryEdit.gameplay:undefined,expectedRevision:ctx.categoryEdit.revision}
      });
      ctx.work.category = work.category;ctx.work.devices=work.devices;ctx.work.gameplay=work.gameplay;
      ctx.work.discovery = work.discovery;
      ctx.categoryEdit = null;
      ctx.categorySaved = true;
      if (visible(view)) wireDisplay(view);
      saveDraft(ctx); h.onChanged();
      if (!workEditChanged(d) && !d.attempted) {
        remove(ctx.key); await clearCandidates(ctx); contexts.delete(ctx.key);
        h.notify(t('作品类型已保存'));
        if (visible(view)) h.go(view.returnPath);
        return;
      }
      if (!visible(view)) return;
    } catch (error) {
      ctx.error = errorText(error);
      ctx.unauthorized = error.status === 401;
      if (error.code === 'WORK_ARCHIVED') ctx.archived = true;
      ctx.conflict = error.code === 'DISCOVERY_CONFLICT';
      return;
    } finally {
      ctx.pending = false; refresh(view);
    }
  }
  const body = new FormData(); body.set('name', d.name.trim()); body.set('desc', d.desc.trim()); body.set('expectedRevision', String(d.expectedRevision)); if (d.replaceCover) body.set('cover', ctx.cover);
  // Like publish, a phone-only game without a separate variant uses its primary image.
  if(originalPhone)body.set('portrait',originalPhone,'phone');
  if(d.replacePortrait){
    const primary=!d.replaceCover&&ctx.work.devices==='mobile'&&d.base.devices==='mobile'&&!d.base.portraitUrl;
    body.set(primary?'cover':'portrait',ctx.portrait);
  }
  ctx.pending = true; ctx.error = ''; ctx.unauthorized = false; d.attempted = true; saveDraft(ctx); refresh(view);
  try {
    await ctx.fileWrites;
    const result = await h.api('/api/works/' + encodeURIComponent(ctx.id), { method: 'PATCH', headers: { 'Idempotency-Key': d.key }, body });
    if (result.work?.id !== ctx.id || result.operation?.action !== 'edit' || !Number.isInteger(result.current?.revision)) throw new Error('保存结果尚未确认，请使用同一份草稿重试。');
    remove(ctx.key); await fileWrite(ctx, 'delete'); await fileWrite(ctx,'delete',null,':portrait'); await clearCandidates(ctx); contexts.delete(ctx.key); ctx.pending = false; h.onChanged();
    const later = result.current.revision !== result.operation.revision;
    h.notify(t(later ? '作品信息已保存；线上后来又有更新' : '作品信息已保存'));
    if (visible(view) || active?.ctx === ctx && visible(active)) h.go(active?.ctx === ctx ? active.returnPath : view.returnPath);
  } catch (error) {
    ctx.pending = false; ctx.error = errorText(error); ctx.unauthorized = error.status === 401;
    if (error.code === 'WORK_ARCHIVED') ctx.archived = true;
    if (['WORK_CONFLICT', 'IDEMPOTENCY_CONFLICT'].includes(error.code)) { ctx.conflict = true; d.attempted = false; saveDraft(ctx); }
    refresh(view);
  }
}
function wireDisplay(view) {
  const {ctx,h}=view;
  mountEditDiscovery(query('.edit-display'),ctx.work,{...h,onVisibilityChange:revision=>{
    if (ctx.categoryEdit) {ctx.categoryEdit.revision=revision;saveDraft(ctx);}
  }});
}
export async function renderWorkEdit(route, h) {
  const match = /^\/studio\/works\/([^/]+)\/(edit|discovery)$/.exec(route.path); if (!match) return false;
  const id = decodeURIComponent(match[1]), view = { h, disposed: false, returnPath: workEditReturnPath(route.params.get('from'), id) }; active = view;
  const { work } = await h.api('/api/works/' + encodeURIComponent(id)+'?includePortrait=1'); if (!visible(view)) return true;
  if (work.authorId !== h.owner) throw new Error(t('只能编辑自己的作品信息。'));
  if (isArchived(work)) { h.render(archiveGuardMarkup(work, h)); return true; }
  view.ctx = await context(view, work); if (!visible(view)) return true;
  const ctx = view.ctx, d = ctx.draft, e = h.esc;
  const mobileGame=work.category==='game'&&document.documentElement.hasAttribute('data-phone');
  if (!h.render(`<div class="page narrow work-edit-page"><a class="back" href="#${e(view.returnPath)}">${t(view.returnPath === '/studio/works' ? '← 我的作品' : '← 返回作品')}</a><div class="page-head"><h1>${t(mobileGame?'编辑游戏信息':'编辑作品信息')}</h1></div><form id="work-edit-form" class="form"><div class="work-edit-pair"><div class="field"><label for="work-edit-name">${t(mobileGame?'游戏名称':'作品名称')}</label><input id="work-edit-name" name="name" maxlength="80" required value="${e(d.name)}"></div>${categoryField(work,ctx.categoryEdit?.value || work.category)}</div><div class="field"><label for="work-edit-desc">${t('一句介绍')}</label><textarea id="work-edit-desc" name="desc" maxlength="500" required>${e(d.desc)}</textarea></div><section class="publish-cover-slot"><h3>${t('封面')}</h3><input id="work-edit-cover" type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="${t('选择封面')}"><div class="publish-cover-slot-body"></div><button class="button quiet small" id="work-edit-cover-reset" type="button" hidden>${t('沿用当前封面')}</button><p id="work-edit-cover-error" class="error" role="alert"></p>${publishAiCoverMarkup()}</section><div class="edit-display"></div><section id="work-edit-conflict" class="version-conflict" hidden><p>${t('作品信息已变化，你的修改已保留。')}</p><button id="work-edit-rebase" type="button" class="button small">${t('刷新后继续编辑')}</button></section><p id="work-edit-error" class="error" role="alert"></p><div class="form-footer"><button id="work-edit-submit" class="button primary" type="submit">${t('保存修改')}</button><span id="work-edit-status" class="tiny muted" role="status"></span></div></form></div>`)) return true;
  wireDisplay(view);
  const category=query('#work-category');
  view.devices=mountDevices(category,ctx.categoryEdit?.devices??work.devices,()=>category.onchange());
  view.gameplay=mountGameplay(category,ctx.categoryEdit?.gameplay??work.gameplay,()=>category.onchange());
  category.onchange=()=>{
    const gameplay=view.gameplay.select.value;
    const devices=category.value==='game'?view.devices.value:'';
    ctx.categoryEdit=category.value===ctx.work.category&&(category.value!=='game'||(devices===gameDevices(ctx.work.devices)&&gameplay===(ctx.work.gameplay||'')))?null:{value:category.value,devices,gameplay,revision:ctx.work.discovery.revision};
    ctx.error=''; saveDraft(ctx); refresh(view); view.ai?.refresh();
  };
  if(match[2]==='discovery')requestAnimationFrame(()=>{if(visible(view))category.focus();});
  const form = query('#work-edit-form');
  form.addEventListener('input', event => {
    const field = event.target.name; if (!['name', 'desc'].includes(field) || ctx.pending) return;
    ctx.draft = editWorkDraft(ctx.draft, { [field]: event.target.value }, uuid()); ctx.error = ''; ctx.unauthorized = false; saveDraft(ctx); refresh(view);
  });
  mountPictures(view,form,category);
  query('#work-edit-rebase').addEventListener('click', () => rebase(view));
  form.addEventListener('submit', event => {
    event.preventDefault();
    submit(view);
  });
  refresh(view); return true;
}

const candidateKey=key=>':suggestion:'+key;
async function clearCandidates(ctx){
  for(const key of Object.keys(ctx.draft.aiCovers||{}))await fileWrite(ctx,'delete',null,candidateKey(key));
}

function mountPictures(view,form,category){
  const {ctx,h}=view,root=form.querySelector('.publish-cover-slot-body');
  const input=query('#work-edit-cover'),reset=query('#work-edit-cover-reset');
  const life=view.life=new AbortController();
  const settings={
    get category(){return category.value;},
    get devices(){return view.devices.value;}
  };
  const editing=new Set();
  const target=mountTargets(root,settings,()=>{
    view.ai.refresh();
    refresh(view);
  });
  const side=()=>target.phone()?'portrait':'cover';
  const locked=()=>Boolean(ctx.pending||ctx.rebasing||view.cropping);
  let ai=null,last='',state={};
  const fileURL=(file,key)=>file?(ctx[key]||=URL.createObjectURL(file)):'';
  const focus=()=>root.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  const busy=()=>locked()||view.aiBusy||!visible(view);
  view.refreshPictures=()=>{
    const d=ctx.draft,phone=target.phone(),key=side();
    const singlePhone=d.base.devices==='mobile'&&!d.base.portraitUrl;
    const desktop=fileURL(ctx.cover,'previewURL')||(!singlePhone||settings.category!=='game'?safeCover(d.base.coverUrl):'');
    const mobile=fileURL(ctx.portrait,'phoneURL')||safeCover(d.base.portraitUrl||(singlePhone?d.base.coverUrl:''));
    const url=phone?mobile:desktop;
    const changing=editing.has(key)||ai?.file||ai?.busy;
    target.refresh(desktop,mobile,Boolean(locked()||view.aiBusy));
    root.classList.toggle('phone-only',phone);
    reset.hidden=Boolean(ai?.file)||!(changing||ctx[key]||ctx.fileError||(phone?d.replacePortrait:d.replaceCover));
    reset.disabled=Boolean(locked()||view.aiBusy);
    reset.textContent=t(changing?'取消':'沿用当前封面');
    state={phone,game:category.value==='game',cover:changing?null:url,
      origin:ctx[key]?d[key+'Origin']||'upload':'existing',ai,pending:locked()||Boolean(view.aiBusy),
      mode:ctx.work.source==='url'?'site':'frame',
      editHint:!url&&phone&&desktop?t('尚未设置手机封面，暂用电脑封面。'):t(COVER_UPLOAD_HINT)};
    const stamp=JSON.stringify(state);
    if(stamp!==last){last=stamp;slot.refresh();}
  };
  async function use(file,origin='upload'){
    if(!file||locked()||!visible(view))return;
    const key=side(),phone=target.phone();
    const error=coverFileError(file);
    if(error){h.notify(t(error));return;}
    if(settings.category==='game'&&settings.devices&&origin!=='ai'){
      view.cropping=true;refresh(view);
      try{file=await cropImage(file,phone,life.signal);}
      catch{if(visible(view))h.notify(t('图片无法读取，请换一张。'));return;}
      finally{view.cropping=false;refresh(view);}
    }
    if(!file||!visible(view)||key!==side()||locked())return;
    revoke(ctx);ctx[key]=file;
    ctx.draft={...ctx.draft,[phone?'replacePortrait':'replaceCover']:true,[key+'Origin']:origin,key:uuid(),attempted:false};
    editing.delete(key);ctx.fileError='';ctx.storageWarning='';ctx.error='';
    saveDraft(ctx);refresh(view);focus();
    const saved=await fileWrite(ctx,'put',file,phone?':portrait':'');
    if(!saved&&ctx[key]===file){ctx.storageWarning='封面尚未保存在本地，刷新页面后需要重新选择。';refresh(view);}
  }
  input.onchange=()=>{const file=input.files[0];input.value='';void use(file);};
  reset.onclick=()=>{
    if(busy())return;
    const key=side();
    if(editing.has(key)){
      editing.delete(key);
    }else{
      revoke(ctx);ctx[key]=null;ctx.fileError='';ctx.storageWarning='';
      ctx.draft=editWorkDraft(ctx.draft,{[target.phone()?'replacePortrait':'replaceCover']:false},uuid());
      saveDraft(ctx);void fileWrite(ctx,'delete',null,target.phone()?':portrait':'');
    }
    refresh(view);focus();
  };
  async function capture(){
    if(busy())return;
    const key=side(),site=ctx.work.source==='url';
    let file;
    if(!site){
      try{
        const response=await fetch('/game/'+encodeURIComponent(ctx.work.versionId),{signal:life.signal});
        if(!response.ok||!response.headers.get('Content-Type')?.includes('text/html'))throw Error();
        file=await response.blob();
      }catch{if(visible(view))h.notify(t('暂时无法打开作品，请上传图片。'));return;}
    }
    if(busy()||key!==side()||view.capture&&!view.capture.closed)return;
    view.capture=openCaptureWindow({mode:site?'site':'frame',file,link:ctx.work.url,phone:target.phone(),
      returnFocus:{get isConnected(){return root.isConnected;},focus},
      onUse:(picture,origin)=>{if(key===side())void use(picture,origin);}});
  }
  const slot=mountCoverSlot(root,{getState:()=>state,
    onUpload:()=>{if(!busy())input.click();},onDropFile:file=>{if(!busy())void use(file);},onCapture:capture,
    onReset:()=>{editing.add(side());refresh(view);focus();},
    onAiDraw:()=>void view.ai.cover.draw(),onAiUse:()=>void view.ai.cover.use(),
    onAiDiscard:()=>{view.ai.cover.discard();focus();}});
  view.ai=mountPublishAi(form,{api:h.api,getCategory:()=>category.value,phoneOnly:target.phone,
    isCurrent:()=>visible(view),getLink:()=>ctx.work.url||'',
    getCoverContext:()=>({key:ctx.key,active:true,pending:locked(),manualOnly:true}),
    savedCovers:ctx.draft.aiCovers||{},
    persistCovers:async(records,candidate)=>{
      if(!visible(view))return;
      ctx.draft.aiCovers=records;saveDraft(ctx);
      if(candidate){
        const key=Object.keys(records).find(k=>records[k].id===candidate.id);
        if(key)await fileWrite(ctx,'put',candidate,candidateKey(key));
      }
    },
    restoreCover:async id=>{
      const records=ctx.draft.aiCovers||{},key=Object.keys(records).find(k=>records[k].id===id);
      if(!key)return null;
      const saved=await h.fileStore('get',ctx.fileKey+candidateKey(key),null,true);
      return saved?.id===id?saved.file:null;
    },
    onCover:result=>{ai=result;view.aiBusy=result.busy;refresh(view);},
    applyCover:file=>void use(file,'ai'),
    getCoverSource:async()=>{
      if(category.value==='game')return null;
      if(ctx.cover)return ctx.cover;
      const url=safeCover(ctx.draft.base.coverUrl);if(!url)return null;
      const response=await fetch(url,{credentials:'same-origin',cache:'no-store'});
      return response.ok?response.blob():null;
    }});
}
