import {ensureAuth,authHeaders,assertAuthAccount,authURL} from './auth-client.js';
const $=selector=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let actor=null,categories=[],works=[],selected=null,next=null,pages=[null],listEpoch=0,detailEpoch=0,busy=false,pending=null,historyNext=null;
const actionLabels={hide:'从公开发现下架',restore:'解除运营下架',categorize:'修改作品分类',recommend:'调整推荐'};
const categoryLabel=id=>categories.find(c=>c.id===id)?.label||id;
const stateLabel=w=>w.archivedAt?'作者已归档':w.operations.hidden?'运营已下架':w.authorVisibility!=='listed'?'作者已隐藏':'公开展示中';
const recommendationLabel=w=>w.operations.excluded?'排除推荐':w.operations.boost?`推荐加权 +${w.operations.boost}`:'默认推荐';
function notice(message,error=false){$('#status').textContent=message;$('#status').classList.toggle('error',error);}
async function api(path,body,key){
  const headers=await authHeaders(actor);assertAuthAccount(actor);
  if(actor)headers['X-Funtrack-Expected-User']=actor;
  if(body)Object.assign(headers,{'Content-Type':'application/json','X-Funtrack-CSRF':'1','Idempotency-Key':key});
  const response=await fetch(path,{method:body?'POST':'GET',headers,credentials:'same-origin',cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();assertAuthAccount(actor);
  if(!response.ok)throw Object.assign(new Error(data.error?.message||'请求失败，请重试。'),{status:response.status,code:data.error?.code});
  return data;
}
function listMarkup(){
  $('#works').innerHTML=works.length?works.map(w=>`<button type="button" class="work" data-id="${esc(w.id)}" aria-current="${w.id===selected?.id}"><span class="work-title">${esc(w.name)}</span><span class="work-author">${esc(w.authorName)} · ${esc(w.authorId)}</span><span class="tags"><span class="pill">${esc(categoryLabel(w.category))}</span><span class="pill ${w.eligible?'':'warning'}">${stateLabel(w)}</span><span class="pill">${recommendationLabel(w)}</span></span></button>`).join(''):'<p class="muted">没有符合条件的作品。</p>';
  $('#list-count').textContent=`第 ${pages.length} 页 · ${works.length} 件`;
  $('#previous').disabled=pages.length<2;$('#next').disabled=!next;
}
async function list(){
  const epoch=++listEpoch,params=new URLSearchParams({q:$('#filters').elements.q.value,state:$('#filters').elements.state.value});if(pages.at(-1))params.set('before',pages.at(-1));
  notice('正在加载作品…');
  try{const data=await api('/api/operations/works?'+params);if(epoch!==listEpoch)return;works=data.works;next=data.next;listMarkup();notice('已加载作品。每次修改都需要填写原因。');}catch(e){if(epoch===listEpoch)notice(e.message,true);}
}
function historyMarkup(history){return history.map(h=>`<article><strong>#${h.revision} ${esc(actionLabels[h.action])}</strong><p>${esc(h.reason)}</p><p class="muted">${esc(h.actorId)} · ${esc(new Date(h.createdAt).toLocaleString())}</p><details><summary>查看前后状态与版本</summary><pre>${esc(JSON.stringify({before:h.before,after:h.after},null,2))}</pre></details></article>`).join('');}
function detailMarkup(data){
  selected=data.work;pending=null;historyNext=data.next;const w=selected;
  $('#detail').innerHTML=`<div class="detail-title"><h2>${esc(w.name)}</h2><button id="refresh" type="button">刷新详情</button></div>
    <p class="help">${esc(w.description)}</p><p class="help"><a href="/site.html#/work/${encodeURIComponent(w.id)}" target="_blank" rel="noopener">打开作品核对 ↗</a></p>
    <dl class="facts"><dt>作者</dt><dd>${esc(w.authorName)}<small>${esc(w.authorId)}</small></dd><dt>作品 ID</dt><dd><code>${esc(w.id)}</code></dd><dt>分类</dt><dd>${esc(categoryLabel(w.category))}</dd><dt>公开发现</dt><dd>${stateLabel(w)}<small>作者：${w.archivedAt?'已归档 / ':''}${w.authorVisibility==='listed'?'允许展示':'已隐藏'} · 运营：${w.operations.hidden?'已下架':'允许展示'}</small></dd><dt>推荐</dt><dd>${recommendationLabel(w)}</dd><dt>内容版本</dt><dd><code>${esc(w.versionId)}</code></dd></dl>
    <form id="action-form"><label>操作<select name="action" aria-label="操作"><option value="${w.operations.hidden?'restore':'hide'}">${w.operations.hidden?'解除运营下架':'从公开发现下架'}</option><option value="categorize">修改作品分类</option><option value="recommend">调整推荐</option></select></label>
      <label id="category-field" hidden>新分类<select name="category" aria-label="新分类">${categories.map(c=>`<option value="${esc(c.id)}" ${c.id===w.category?'selected':''}>${esc(c.label)}</option>`).join('')}</select></label>
      <div id="recommend-fields" class="recommend-fields" hidden><label>推荐模式<select name="excluded" aria-label="推荐模式"><option value="0" ${w.operations.excluded?'':'selected'}>参与推荐</option><option value="1" ${w.operations.excluded?'selected':''}>排除推荐</option></select></label><label>加权分数（0–200）<input name="boost" type="number" min="0" max="200" step="1" value="${w.operations.boost}"></label></div>
      <p class="effect" id="effect"></p><label>操作原因<textarea name="reason" maxlength="1000" required placeholder="填写本次调整的依据，供之后复核"></textarea></label><p class="help">修改分类或推荐不会改动作品内容、作者或历史版本。提交会核对当前版本，防止覆盖他人的修改。</p><p id="action-status" role="alert"></p><button class="primary" type="submit">确认执行</button>
    </form><div class="history"><h3>操作记录</h3><div id="history-list">${data.history.length?historyMarkup(data.history):'<p class="muted">暂无运营操作记录。</p>'}</div><button id="history-more" type="button" ${historyNext?'':'hidden'}>更早的记录</button></div>`;
  updateEffect();listMarkup();
}
function updateEffect(){
  const form=$('#action-form'),action=form.elements.action.value;
  $('#category-field').hidden=action!=='categorize';$('#recommend-fields').hidden=action!=='recommend';
  if(form.elements.excluded.value==='1'){form.elements.boost.value='0';form.elements.boost.disabled=true;}else form.elements.boost.disabled=false;
  const effects={hide:'执行后：作品从所有公开发现排序与作者公开作品列表退出，相关名片退出 Feed。现有链接仍可访问。',restore:`执行后：解除运营下架。${selected.archivedAt||selected.authorVisibility!=='listed'?'作者仍隐藏或归档此作品，因此不会重新公开展示。':'作品将重新参与公开发现。'} 推荐设置保持不变。`,categorize:`执行后：分类更新为「${categoryLabel(form.elements.category.value)}」。作者之后仍可修改分类。`,recommend:form.elements.excluded.value==='1'?'执行后：作品和引用它的名片仅退出“推荐”排序；最新、点赞和评论排序不受影响。隐藏与归档状态仍然生效。':`执行后：默认推荐分数 +${form.elements.boost.value||0}，不保证置顶或曝光。0 分恢复默认排序；新一轮列表加载生效。`};
  $('#effect').textContent=effects[action];
}
async function detail(id,scroll=false){
  const epoch=++detailEpoch;notice('正在读取作品状态…');
  try{const data=await api('/api/operations/works/'+encodeURIComponent(id));if(epoch!==detailEpoch)return;detailMarkup(data);notice('请核对作品与作者后操作。');if(scroll&&matchMedia('(max-width:800px)').matches)$('#detail').scrollIntoView({behavior:'smooth',block:'start'});}catch(e){if(epoch===detailEpoch)notice(e.message,true);}
}
function lock(value){busy=value;document.querySelectorAll('#console button,#console input,#console select,#console textarea').forEach(el=>el.disabled=value);if(!value){$('#previous').disabled=pages.length<2;$('#next').disabled=!next;if(selected)updateEffect();}}
$('#filters').addEventListener('submit',e=>{e.preventDefault();if(busy)return;pages=[null];list();});
$('#previous').addEventListener('click',()=>{if(busy)return;pages.pop();list();});
$('#next').addEventListener('click',()=>{if(busy||!next)return;pages.push(next);list();});
$('#works').addEventListener('click',e=>{const row=e.target.closest('[data-id]');if(row&&!busy)detail(row.dataset.id,true);});
$('#detail').addEventListener('change',()=>{if(!busy)updateEffect();});
$('#detail').addEventListener('input',e=>{if(e.target.name==='boost'&&!busy)updateEffect();});
$('#detail').addEventListener('click',async e=>{
  if(busy)return;
  if(e.target.id==='refresh')return detail(selected.id);
  if(e.target.id==='history-more'&&historyNext){const button=e.target,id=selected.id,epoch=detailEpoch;button.disabled=true;try{const data=await api('/api/operations/works/'+id+'?before='+historyNext);if(epoch!==detailEpoch||id!==selected.id)return;$('#history-list').insertAdjacentHTML('beforeend',historyMarkup(data.history));historyNext=data.next;button.hidden=!historyNext;}catch(error){notice(error.message,true);}finally{button.disabled=false;}}
});
$('#detail').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const form=e.target,action=form.elements.action.value;
  const body={action,reason:form.elements.reason.value.trim(),expected:selected.revisions,...action==='categorize'?{category:form.elements.category.value}:action==='recommend'?{excluded:form.elements.excluded.value==='1',boost:Number(form.elements.boost.value)}:{}};
  if(!body.reason){$('#action-status').textContent='请填写操作原因。';return;}
  const fingerprint=JSON.stringify(body);if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,key:crypto.randomUUID()};
  const id=selected.id;++detailEpoch;lock(true);notice('正在执行操作…');$('#action-status').textContent='正在提交…';
  try{const result=await api('/api/operations/works/'+id,body,pending.key);await detail(id);await list();notice(`已完成「${actionLabels[action]}」，审计记录 #${result.receipt.revision}。`);}
  catch(error){$('#action-status').textContent=error.status===409?error.message+' 请点击“刷新详情”，重新确认后提交。':error.message+' 如连接中断，可直接重试同一操作。';notice('操作未确认完成，请查看详情中的提示。',true);}
  finally{lock(false);}
});
try{await ensureAuth();const config=await api('/api/operations');actor=config.actorId;assertAuthAccount(actor);categories=config.categories;$('#current-actor').textContent='当前管理账号：'+actor;$('#console').hidden=false;await list();}
catch(error){notice(error.message,true);if(error.status===401){const a=document.createElement('a');a.href=authURL('sign-in','/operations.html');a.textContent='登录后继续';$('#status').append(' ',a);}}
