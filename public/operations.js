import {mountGA4} from './ga4-summary.js';
import {mountReach} from './operations-reach.js';
import {mountRecommendations} from './operations-recommendations.js';
import {mountConfigManager} from './operations-config.js';
import {ensureAuth,authHeaders,assertAuthAccount,authURL} from './auth-client.js';
const $=selector=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let actor=null,categories=[],works=[],selected=null,next=null,pages=[null],listEpoch=0,detailEpoch=0,busy=false,pending=null,historyNext=null;
let recommendationManager;
let previewURL='',configManager=null,loadingList=false;
const filterNames=['q','state','category','source','sort','limit'];
const actionLabels={cover:'更换首页封面',hide:'从公开发现下架',restore:'解除运营下架',categorize:'修改作品分类',recommend:'调整推荐'};
const categoryLabel=id=>categories.find(c=>c.id===id)?.label||id;
const stateLabel=w=>w.archivedAt?'作者已归档':w.operations.hidden?'运营已下架':w.authorVisibility!=='listed'?'作者已隐藏':'公开展示中';
const recommendationLabel=w=>w.operations.excluded?'排除推荐':w.operations.boost?`推荐加权 +${w.operations.boost}（已停用）`:'默认推荐';
function notice(message,error=false){$('#status').textContent=message;$('#status').classList.toggle('error',error);}
async function api(path,body,key){
  const headers=await authHeaders(actor);assertAuthAccount(actor);
  if(actor)headers['X-Funtrack-Expected-User']=actor;
  if(body)Object.assign(headers,{...(body instanceof FormData?{}:{'Content-Type':'application/json'}),'X-Funtrack-CSRF':'1','Idempotency-Key':key});
  const response=await fetch(path,{method:body?'POST':'GET',headers,credentials:'same-origin',cache:'no-store',...(body?{body:body instanceof FormData?body:JSON.stringify(body)}:{})});
  const data=await response.json();assertAuthAccount(actor);
  if(!response.ok)throw Object.assign(new Error(data.error?.message||'请求失败，请重试。'),{status:response.status,code:data.error?.code});
  return data;
}
function recommendButton(w){
  return w.category==='game'&&w.eligible&&!w.operations.excluded?`<button type="button" class="recommend-work" data-recommend="${esc(w.id)}">推荐到首页</button>`:'';
}
function listMarkup(){
  $('#works').innerHTML=works.map(w=>`<tr class="ops-row ${w.id===selected?.id?'is-selected':''}"><td><button type="button" class="work" data-id="${esc(w.id)}" aria-current="${w.id===selected?.id}">${w.coverUrl?`<img class="work-thumb" src="${esc(w.coverUrl)}" alt="" loading="lazy">`:'<span class="work-thumb work-placeholder" aria-hidden="true">↗</span>'}<span class="work-copy"><span class="work-title">${esc(w.name)}</span><span class="work-id" title="${esc(w.id)}">${esc(w.authorName)} · ${esc(w.id.slice(0,8))}</span></span></button></td><td class="author-column">${esc(w.authorName)}</td><td class="category-column">${esc(categoryLabel(w.category))}<span class="cell-secondary">${w.source==='url'?'外部链接':'托管作品'}</span></td><td><span class="state-badge ${w.eligible?'live':w.operations.hidden?'hidden-state':''}">${stateLabel(w)}</span></td><td class="recommend-column"><span class="recommendation ${w.operations.boost?'boosted':''}">${recommendationLabel(w)}</span>${recommendButton(w)}</td><td class="date-column"><span class="cell-secondary">${esc(w.createdAt?new Date(w.createdAt).toLocaleDateString('zh-CN'):'—')}</span></td><td><button class="row-open" type="button" data-id="${esc(w.id)}" aria-label="管理 ${esc(w.name)}">›</button></td></tr>`).join('');
  $('#empty-results').hidden=works.length>0;
  $('#list-count').textContent=`第 ${pages.length} 页 · 本页 ${works.length} 件`;
  $('#page-description').textContent=next?'还有更多作品，下一页继续查看。':'已到当前筛选结果末页。';
  $('#previous').disabled=busy||loadingList||pages.length<2;$('#next').disabled=busy||loadingList||!next;
  document.querySelectorAll('[data-state]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.state===$('#filters').elements.state.value)));
}
function queryFilters(){return new URLSearchParams(filterNames.map(name=>[name,$('#filters').elements[name].value]));}
async function list(){
  const epoch=++listEpoch,params=queryFilters();if(pages.at(-1))params.set('before',pages.at(-1));
  loadingList=true;$('#previous').disabled=true;$('#next').disabled=true;$('#works').setAttribute('aria-busy','true');notice('正在加载作品…');
  const url=new URL(location.href);for(const name of filterNames)url.searchParams.set(name,$('#filters').elements[name].value);history.replaceState(null,'',url);
  try{const data=await api('/api/operations/works?'+params);if(epoch!==listEpoch)return;works=data.works;next=data.next;loadingList=false;listMarkup();notice('已加载作品。每次修改都需要填写原因。');}
  catch(e){if(epoch===listEpoch){loadingList=false;notice(e.message,true);}}
  finally{if(epoch===listEpoch){$('#works').removeAttribute('aria-busy');$('#previous').disabled=busy||pages.length<2;$('#next').disabled=busy||!next;}}
}
function historyMarkup(history){return history.map(h=>`<article><strong>#${h.revision} ${esc(actionLabels[h.action])}</strong><p>${esc(h.reason)}</p><p class="muted">${esc(h.actorId)} · ${esc(new Date(h.createdAt).toLocaleString())}</p><details><summary>查看前后状态与版本</summary><pre>${esc(JSON.stringify({before:h.before,after:h.after},null,2))}</pre></details></article>`).join('');}
function detailMarkup(data){
  if(previewURL){URL.revokeObjectURL(previewURL);previewURL='';}
  selected=data.work;pending=null;historyNext=data.next;const w=selected;
  $('#detail').innerHTML=`<div class="detail-title"><h2 id="detail-heading">${esc(w.name)}</h2><button id="refresh" type="button">刷新详情</button></div>
    <p class="help">${esc(w.description)}</p><p class="help"><a href="/site.html#/work/${encodeURIComponent(w.id)}" target="_blank" rel="noopener">打开作品核对 ↗</a></p>
    <dl class="facts"><dt>作者</dt><dd>${esc(w.authorName)}<small>${esc(w.authorId)}</small></dd><dt>作品 ID</dt><dd><code>${esc(w.id)}</code></dd><dt>分类</dt><dd>${esc(categoryLabel(w.category))}</dd><dt>公开发现</dt><dd>${stateLabel(w)}<small>作者：${w.archivedAt?'已归档 / ':''}${w.authorVisibility==='listed'?'允许展示':'已隐藏'} · 运营：${w.operations.hidden?'已下架':'允许展示'}</small></dd><dt>推荐</dt><dd>${recommendationLabel(w)}${recommendButton(w)}</dd><dt>内容版本</dt><dd><code>${esc(w.versionId)}</code></dd></dl>
    <div class="cover-current"><p class="help">当前首页封面</p>${w.coverUrl?`<img src="${esc(w.coverUrl)}" alt="当前作品封面">`:'<p class="muted">尚未设置封面</p>'}</div>
    <form id="action-form"><label>操作<select name="action" aria-label="操作"><option value="${w.operations.hidden?'restore':'hide'}">${w.operations.hidden?'解除运营下架':'从公开发现下架'}</option><option value="cover" ${w.archivedAt?'disabled':''}>更换首页封面</option><option value="categorize">修改作品分类</option><option value="recommend">调整推荐</option></select></label>
      <div id="cover-field" hidden><label>新封面图片<input type="file" name="cover" accept="image/png,image/jpeg,image/webp"></label><p class="help">PNG、JPEG 或 WebP，最大 4 MiB。选择后预览，确认提交才会替换。</p><img id="cover-preview" alt="新封面预览" hidden></div>
      <label id="category-field" hidden>新分类<select name="category" aria-label="新分类">${categories.map(c=>`<option value="${esc(c.id)}" ${c.id===w.category?'selected':''}>${esc(c.label)}</option>`).join('')}</select></label>
      <div id="recommend-fields" class="recommend-fields" hidden><label>推荐模式<select name="excluded" aria-label="推荐模式"><option value="0" ${w.operations.excluded?'':'selected'}>参与推荐</option><option value="1" ${w.operations.excluded?'selected':''}>排除推荐</option></select></label><label>历史加权（已停用）<input name="boost" type="number" readonly value="${w.operations.boost}"></label></div>
      <p class="effect" id="effect"></p><label>操作原因<textarea name="reason" maxlength="1000" required placeholder="填写本次调整的依据，供之后复核"></textarea></label><p class="help">修改分类或推荐不会改动作品内容、作者或历史版本。提交会核对当前版本，防止覆盖他人的修改。</p><p id="action-status" role="alert"></p><button class="primary" type="submit">确认执行</button>
    </form><div class="history"><h3>操作记录</h3><div id="history-list">${data.history.length?historyMarkup(data.history):'<p class="muted">暂无运营操作记录。</p>'}</div><button id="history-more" type="button" ${historyNext?'':'hidden'}>更早的记录</button></div>`;
  updateEffect();listMarkup();
}
function updateEffect(){
  const form=$('#action-form'),action=form.elements.action.value;
  $('#cover-field').hidden=action!=='cover';form.elements.cover.required=action==='cover';form.elements.cover.disabled=action!=='cover';
  $('#category-field').hidden=action!=='categorize';$('#recommend-fields').hidden=action!=='recommend';
  form.elements.boost.disabled=form.elements.excluded.value==='1';form.elements.boost.value=form.elements.boost.disabled?'0':selected.operations.boost;
  const effects={cover:'执行后：首页作品卡片、该作品出现的顶部轮播和当前作品页会使用新封面。历史版本和已生成名片保留原图，作者之后仍可更换封面。',hide:'执行后：作品从所有公开发现排序与作者公开作品列表退出，相关名片退出 Feed。现有链接仍可访问。',restore:`执行后：解除运营下架。${selected.archivedAt||selected.authorVisibility!=='listed'?'作者仍隐藏或归档此作品，因此不会重新公开展示。':'作品将重新参与公开发现。'} 推荐设置保持不变。`,categorize:`执行后：分类更新为「${categoryLabel(form.elements.category.value)}」。作者之后仍可修改分类。`,recommend:form.elements.excluded.value==='1'?'执行后：作品退出首页全部推荐位和默认推荐排序。最新、点赞及评论榜单仍可看到。':`执行后：符合公开条件的作品可参与推荐。历史加权不影响排序，指定首页位置请使用「推荐管理」。`};
  $('#effect').textContent=effects[action];
}
async function detail(id,scroll=false){
  const epoch=++detailEpoch;notice('正在读取作品状态…');
  try{const data=await api('/api/operations/works/'+encodeURIComponent(id));if(epoch!==detailEpoch)return;detailMarkup(data);notice('请核对作品与作者后操作。');if(!$('#work-drawer').open)$('#work-drawer').showModal();}catch(e){if(epoch===detailEpoch)notice(e.message,true);}
}
function lock(value){busy=value;document.querySelectorAll('[data-work-tab],#reload-works,#works-list button,#works-list input,#works-list select,#work-drawer button,#work-drawer input,#work-drawer select,#work-drawer textarea,[data-section]').forEach(el=>el.disabled=value);if(!value){$('#previous').disabled=pages.length<2;$('#next').disabled=!next;if(selected)updateEffect();}}
$('#filters').addEventListener('submit',e=>{e.preventDefault();if(busy)return;pages=[null];list();});
$('#previous').addEventListener('click',()=>{if(busy||loadingList)return;pages.pop();list();});
$('#next').addEventListener('click',()=>{if(busy||loadingList||!next)return;pages.push(next);list();});
$('#filters').addEventListener('change',e=>{if(!busy&&e.target.tagName==='SELECT'){pages=[null];list();}});
$('#reload-works').addEventListener('click',()=>{if(!busy)list();});
$('#reset-filters').addEventListener('click',()=>{if(busy)return;$('#filters').reset();pages=[null];list();});
document.querySelectorAll('[data-state]').forEach(button=>button.addEventListener('click',()=>{if(busy)return;$('#filters').elements.state.value=button.dataset.state;pages=[null];list();}));
$('#close-detail').addEventListener('click',()=>{if(!busy){++detailEpoch;$('#work-drawer').close();}});
$('#work-drawer').addEventListener('cancel',event=>{if(busy)event.preventDefault();else ++detailEpoch;});
$('#works').addEventListener('click',e=>{const row=e.target.closest('[data-id]');if(row&&!busy)detail(row.dataset.id,true);});
$('#detail').addEventListener('change',e=>{
  if(busy)return;
  if(e.target.name==='cover'){
    pending=null;if(previewURL){URL.revokeObjectURL(previewURL);previewURL='';}
    const image=$('#cover-preview'),file=e.target.files[0];image.hidden=true;image.removeAttribute('src');
    e.target.setCustomValidity('');
    if(file){
      if(file.size>4*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))e.target.setCustomValidity('请选择 4 MiB 以内的 PNG、JPEG 或 WebP 图片。');
      else{previewURL=URL.createObjectURL(file);image.src=previewURL;image.hidden=false;}
    }
    e.target.reportValidity();
  }
  updateEffect();
});
$('#detail').addEventListener('click',async e=>{
  if(busy)return;
  if(e.target.id==='refresh')return detail(selected.id);
  if(e.target.id==='history-more'&&historyNext){const button=e.target,id=selected.id,epoch=detailEpoch;button.disabled=true;try{const data=await api('/api/operations/works/'+id+'?before='+historyNext);if(epoch!==detailEpoch||id!==selected.id)return;$('#history-list').insertAdjacentHTML('beforeend',historyMarkup(data.history));historyNext=data.next;button.hidden=!historyNext;}catch(error){notice(error.message,true);}finally{button.disabled=false;}}
});
$('#detail').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const form=e.target,action=form.elements.action.value;
  const body={action,reason:form.elements.reason.value.trim(),expected:selected.revisions,...action==='categorize'?{category:form.elements.category.value}:action==='recommend'?{excluded:form.elements.excluded.value==='1',boost:Number(form.elements.boost.value)}:{}};
  if(!body.reason){$('#action-status').textContent='请填写操作原因。';return;}
  const file=action==='cover'?form.elements.cover.files[0]:null;
  if(action==='cover'&&!file){$('#action-status').textContent='请选择新封面图片。';return;}
  const fingerprint=JSON.stringify(body);if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,key:crypto.randomUUID()};
  let payload=body;if(file){payload=new FormData();payload.set('cover',file);payload.set('reason',body.reason);payload.set('expected',JSON.stringify(body.expected));}
  const id=selected.id;++detailEpoch;lock(true);notice('正在执行操作…');$('#action-status').textContent='正在提交…';
  try{const result=await api('/api/operations/works/'+id+(file?'/cover':''),payload,pending.key);await detail(id);await list();notice(`已完成「${actionLabels[action]}」，审计记录 #${result.receipt.revision}。`);}
  catch(error){$('#action-status').textContent=error.status===409?error.message+' 请点击“刷新详情”，重新确认后提交。':error.message+' 如连接中断，可直接重试同一操作。';notice('操作未确认完成，请查看详情中的提示。',true);}
  finally{lock(false);}
});
function workTab(name,work,onCancel){
  const editing=name==='recommendations';
  $('#works-list').hidden=editing;$('#recommendations').hidden=!editing;$('#reload-works').hidden=editing;
  document.querySelectorAll('[data-work-tab]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.workTab===name)));
  $('#works-section .lead').textContent=editing?'安排首页内容，预览后再发布。':'找到作品，再调整它的展示。';
  notice(editing?'草稿仅管理员可见。发布后，访客下次加载首页时生效。':'找到作品后，点击打开详情。');
  history.replaceState(null,'',location.pathname+location.search+(editing?'#recommendations':''));
  if(editing){
    recommendationManager??=mountRecommendations($('#recommendations'),{api,esc});
    if(work)recommendationManager.place(work,onCancel);
    else recommendationManager.open();
  }
}
document.querySelectorAll('[data-work-tab]').forEach(button=>button.addEventListener('click',()=>workTab(button.dataset.workTab)));
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-recommend]');if(!button||busy)return;
  const drawer=$('#work-drawer'),fromDrawer=drawer.open;
  const work=fromDrawer?selected:works.find(w=>w.id===button.dataset.recommend);
  if(!work)return;
  if(fromDrawer){++detailEpoch;drawer.close();}
  workTab('recommendations',work,()=>{
    workTab('list');
    if(fromDrawer)drawer.showModal();
    (button.isConnected?button:$('[data-work-tab=list]')).focus();
  });
});
let loadReach,worksLoaded=false;
async function section(name){
  if(busy)return;
  const config=name==='config';notice(config?'配置修改发布后对新请求生效。':'找到作品后，点击打开详情。');
  const reach=name==='reach';$('#reach-section').hidden=!reach;
  $('#works-section').hidden=config||reach;$('#config-section').hidden=!config;
  document.querySelectorAll('[data-section]').forEach(el=>{el.classList.toggle('active',el.dataset.section===name);if(el.dataset.section===name)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');});
  history.replaceState(null,'',location.pathname+location.search+(config?'#config':reach?'#reach':''));
  if(reach){
    notice('仅管理员可见。匿名访问记录与创作者报表口径不同。');
    loadReach??=mountReach($('#reach-section'),api);
    return loadReach();
  }
  if(!config){
    if(!worksLoaded){worksLoaded=true;await list();}
    workTab($('#recommendations').hidden?'list':'recommendations');
  }
  if(config&&!configManager)configManager=mountConfigManager($('#config-root'),{api,notice});
}
document.querySelectorAll('[data-section]').forEach(button=>button.addEventListener('click',()=>section(button.dataset.section)));
try{
  await ensureAuth();const config=await api('/api/operations');actor=config.actorId;assertAuthAccount(actor);categories=config.categories;
  const profile=await api('/api/me');$('#current-actor').textContent=profile.user.name;$('#current-actor').title=actor;
  $('#filters').elements.category.innerHTML='<option value="all">全部分类</option>'+categories.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('');
  const params=new URLSearchParams(location.search);
  for(const name of filterNames){const input=$('#filters').elements[name],value=params.get(name);if(value!==null&&(name==='q'||[...input.options].some(o=>o.value===value)))input.value=value;}
  mountGA4($('#ga4-import'));
  $('#console').hidden=false;
  if(location.hash==='#reach')await section('reach');
  else {
    worksLoaded=true;await list();
    if(location.hash==='#config')await section('config');else if(location.hash==='#recommendations')workTab('recommendations');
  }
}catch(error){notice(error.message,true);if(error.status===401){const a=document.createElement('a');a.href=authURL('sign-in','/operations.html');a.textContent='登录后继续';$('#status').append(' ',a);}}
