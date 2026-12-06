const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const display=value=>typeof value==='boolean'?value?'开启':'关闭':String(value??'');
export function mountConfigManager(root,{api,notice}){
  let entries=[],group='prompts',selected=null,draft=null,history=[],next=null,epoch=0,pending=null,busy=false,dirty=false;
  root.innerHTML='<div class="config-tabs" role="group" aria-label="配置类型"><button type="button" data-config-group="prompts" aria-pressed="true">Prompt 提示词</button><button type="button" data-config-group="limits" aria-pressed="false">功能与额度</button></div><div class="config-layout"><nav class="config-menu" aria-label="配置列表"></nav><div class="config-editor"><p class="config-placeholder">正在读取当前配置…</p></div></div>';
  const $=selector=>root.querySelector(selector),error=message=>{const status=$('.config-status');if(status)status.textContent=message;else notice(message,true);};
  function menu(){
    $('.config-menu').innerHTML=entries.filter(d=>d.group===group).map(d=>`<button type="button" class="config-item" data-config-key="${esc(d.key)}" aria-current="${d.key===selected?.key}"><strong>${esc(d.label)}</strong><small>${d.value===null?'默认配置':'已自定义'} · ${d.revision?'v'+d.revision:'初始版本'}</small></button>`).join('');
  }
  function historyMarkup(rows){return rows.map(h=>`<article><div class="version-top"><strong>v${h.revision} · ${h.value===null?'恢复默认':'发布修改'}</strong><button type="button" data-restore-version="${h.revision}">载入此版本</button></div><p>${esc(h.reason)}</p><p class="muted">${esc(new Date(h.createdAt).toLocaleString())} · ${esc(h.actorId)}</p><details><summary>查看该版本内容</summary><pre>${esc(h.value===null?'使用部署默认值':display(h.value))}</pre></details></article>`).join('');}
  function editor(){
    const d=selected,value=draft??d.default;
    $('.config-editor').innerHTML=`<div class="config-heading"><h2>${esc(d.label)}</h2><button class="button" type="button" data-config-refresh>刷新配置</button></div><p class="config-description">${esc(d.description)}</p>
      ${d.blockedByDeployment?'<p class="config-warning">这项功能已被部署层关闭。此处开启后也不会绕过部署限制。</p>':''}
      <form id="config-form"><label>${d.type==='text'?'提示词内容':'配置值'}${d.type==='text'?`<textarea name="value" aria-label="提示词内容" minlength="${d.min}" maxlength="${d.max}" spellcheck="false">${esc(value)}</textarea>`:d.type==='boolean'?`<select name="value" aria-label="配置值"><option value="true" ${value?'selected':''}>开启</option><option value="false" ${value?'':'selected'}>关闭</option></select>`:`<input name="value" aria-label="配置值" type="number" min="${d.min}" max="${d.max}" step="1" required value="${value}">`}</label>
      <div class="config-meta"><span id="config-source">${draft===null?'使用默认值':'自定义配置'}</span><span>当前版本 ${d.revision?'v'+d.revision:'初始版本'}</span><span id="config-length">${d.type==='text'?`${String(value).length} / ${d.max} 字`:d.type==='integer'?`范围 ${d.min}–${d.max}`:''}</span></div>
      <div class="config-actions"><button type="button" class="button quiet" data-config-default>恢复默认值</button><button type="button" class="button" data-config-compare>预览改动</button></div>
      <div class="config-diff" hidden><div><h3>当前生效</h3><pre data-diff-current></pre></div><div><h3>发布后</h3><pre data-diff-next></pre></div></div>
      <div class="config-publish"><label>修改原因<textarea name="reason" aria-label="配置修改原因" maxlength="1000" required placeholder="说明调整目的，便于之后比较和恢复"></textarea></label><p class="config-status" role="alert"></p><button class="button primary" type="submit">发布配置</button><p>发布后对新请求生效。未发布的修改不会影响线上。</p></div></form>
      <div class="history config-history"><h3>版本记录</h3><div id="config-history-list">${history.length?historyMarkup(history):'<p class="muted">尚无修改记录，当前使用默认配置。</p>'}</div><button type="button" data-config-more ${next?'':'hidden'}>更早的版本</button></div>`;
    menu();
  }
  async function load(key){
    const turn=++epoch,wasBusy=busy;lock(true);
    try{const data=await api('/api/operations/config/'+encodeURIComponent(key));if(turn!==epoch)return;
      selected=data.config;draft=selected.value;history=data.history;next=data.next;pending=null;dirty=false;
      entries=entries.map(d=>d.key===key?selected:d);editor();
    }catch(e){if(turn===epoch)error(e.message);}
    finally{if(turn===epoch)lock(wasBusy);}
  }
  function lock(value){busy=value;root.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=value);}
  const canDiscard=()=>!dirty||confirm('有未发布的修改，仍要切换或刷新配置吗？');
  function updateLength(){if(selected.type==='text')$('#config-length').textContent=String(draft??selected.default).length+' / '+selected.max+' 字';}
  function readDraft(){
    const form=$('#config-form'),value=form.elements.value.value;
    draft=selected.type==='boolean'?value==='true':selected.type==='integer'?Number(value):value;
    dirty=true;pending=null;updateLength();$('#config-source').textContent='未发布的修改';$('.config-diff').hidden=true;
  }
  root.addEventListener('input',e=>{if(!busy&&e.target.name==='value')readDraft();});
  root.addEventListener('change',e=>{if(!busy&&e.target.name==='value')readDraft();});
  root.addEventListener('click',async e=>{
    if(busy)return;const button=e.target.closest('button');if(!button)return;
    if(button.hasAttribute('data-config-initialize')){await initialize();}
    else if(button.dataset.configGroup){if(!canDiscard())return;group=button.dataset.configGroup;dirty=false;root.querySelectorAll('[data-config-group]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.configGroup===group)));menu();await load(entries.find(d=>d.group===group).key);}
    else if(button.dataset.configKey){if(canDiscard())await load(button.dataset.configKey);}
    else if(button.hasAttribute('data-config-refresh')){if(canDiscard())await load(selected.key);}
    else if(button.hasAttribute('data-config-default')){draft=null;dirty=true;pending=null;const input=$('#config-form').elements.value;input.value=String(selected.default);updateLength();$('#config-source').textContent='待发布：恢复默认值';$('.config-diff').hidden=true;}
    else if(button.hasAttribute('data-config-compare')){$('[data-diff-current]').textContent=display(selected.effective);$('[data-diff-next]').textContent=display(selected.blockedByDeployment?false:draft??selected.default);$('.config-diff').hidden=false;}
    else if(button.dataset.restoreVersion){const row=history.find(h=>h.revision===Number(button.dataset.restoreVersion));if(!row)return;draft=row.value;dirty=true;pending=null;$('#config-form').elements.value.value=String(draft??selected.default);updateLength();$('#config-source').textContent='待发布：恢复到 v'+row.revision;$('.config-diff').hidden=true;error('已载入旧版本。填写原因并发布后才会生效。');$('#config-form').scrollIntoView({block:'start',behavior:'smooth'});}
    else if(button.hasAttribute('data-config-more')&&next){const key=selected.key,turn=epoch;button.disabled=true;try{const data=await api('/api/operations/config/'+key+'?before='+next);if(turn!==epoch||selected.key!==key)return;history.push(...data.history);$('#config-history-list').insertAdjacentHTML('beforeend',historyMarkup(data.history));next=data.next;button.hidden=!next;}catch(e){error(e.message);}finally{button.disabled=false;}}
  });
  root.addEventListener('submit',async e=>{
    if(e.target.id!=='config-form')return;e.preventDefault();if(busy)return;
    const reason=e.target.elements.reason.value.trim();if(!reason){error('请填写修改原因。');return;}
    if(!dirty){error('请先修改配置内容或选择恢复的版本。');return;}
    const body={value:draft,expectedRevision:selected.revision,reason},fingerprint=JSON.stringify([selected.key,body]);
    if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,key:crypto.randomUUID()};
    const key=selected.key;lock(true);error('正在发布…');
    try{const result=await api('/api/operations/config/'+key,body,pending.key);await load(key);notice(`已发布「${result.config.label}」v${result.receipt.revision}，新请求开始使用。`);}
    catch(e){error(e.status===409?e.message+' 请刷新配置后重新确认。':e.message+' 如连接中断，可直接重试同一提交。');}
    finally{lock(false);}
  });
  async function initialize(){
    lock(true);
    try{const data=await api('/api/operations/config');entries=data.configs;menu();await load(entries[0].key);}
    catch(e){$('.config-editor').innerHTML='<p class="config-placeholder">'+esc(e.message)+'</p><button type="button" data-config-initialize>重新加载</button>';notice(e.message,true);}
    finally{lock(false);if(!entries.length)root.querySelectorAll('[data-config-group]').forEach(el=>el.disabled=true);}
  }
  initialize();
  return {refresh:()=>selected&&load(selected.key)};
}
