import {HOME_AREAS,HOME_TITLE,HOME_RULES,pinState} from './homepage-rules.js';

const base='/api/operations/recommendations';
const labels={featured:'Banner',game:'游戏',website:'网站灵感'};
const areas=Object.keys(HOME_AREAS);
const pad=i=>String(i+1).padStart(2,'0');
const localTime=iso=>{
  if(!iso)return '';
  const date=new Date(iso);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
const utc=input=>input.value?new Date(input.value).toISOString():null;
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
const options=(entries,value)=>Object.entries(entries).map(([key,text])=>`<option value="${key}" ${value===key?'selected':''}>${text}</option>`).join('');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// The board shows a live ranking. Moving only the rule would be a no-op for
// adjacent automatic slots with the same rule. Bind just the chosen work.
export function moveRecommendation(slots,works,from,to){
  if(from===to||!slots[from]||!slots[to])return null;
  const source=slots[from],work=works[from];
  let moved=source;
  if(!source.pin){
    if(!work)return {error:'这个位置暂无作品，请先指定作品。'};
    const existing=slots.findIndex(slot=>slot.pin?.workId===work.id);
    if(existing!==-1)return {error:'这件作品已在第 '+pad(existing)+' 位设置了展示时段，请先编辑或取消原指定。'};
    moved={...source,pin:{workId:work.id,start:null,end:null}};
  }
  const next=slots.slice();
  next.splice(from,1);
  next.splice(to,0,moved);
  return {slots:next,newPin:!source.pin};
}

// A native modal makes the background inert, but its last Tab can still
// leave the document. Treat the same-origin preview as part of the tab order.
function tabStops(container){
  if(!container)return [];
  return [...container.querySelectorAll('a[href],button,input,select,textarea,iframe,[tabindex]')]
    .filter(node=>node.tabIndex>=0&&!node.matches(':disabled')&&!node.closest('[inert],[aria-hidden="true"]')&&
      node.getClientRects().length&&node.ownerDocument.defaultView.getComputedStyle(node).visibility==='visible');
}

function cycleFocus(dialog,event){
  // Date controls have multiple native editable segments. Their neighboring
  // controls are always inside the dialog, so leave navigation within them intact.
  if(event.target.matches?.('input[type="datetime-local"]'))return;
  const step=event.shiftKey?-1:1;
  const outer=tabStops(dialog);
  const current=document.activeElement;
  let index=outer.indexOf(current);
  event.preventDefault();
  if(index===-1){
    (event.shiftKey?outer.at(-1):outer[0])?.focus();
    return;
  }
  if(current.tagName==='IFRAME'){
    const inner=tabStops(current.contentDocument);
    const i=inner.indexOf(current.contentDocument?.activeElement);
    if(i>=0&&inner[i+step]){inner[i+step].focus();return;}
  }
  for(let n=0;n<outer.length;n++){
    index=(index+step+outer.length)%outer.length;
    const target=outer[index];
    if(target.tagName!=='IFRAME'){target.focus();return;}
    const inner=tabStops(target.contentDocument);
    if(inner.length){(event.shiftKey?inner.at(-1):inner[0]).focus();return;}
  }
}

export function mountRecommendations(root,{api,esc}){
  let state,config,sample,area='featured',loading,busy=false,epoch=0,pending,drag,chooser,matched=false;
  const $=selector=>root.querySelector(selector);
  const dirty=()=>state&&!equal(config,state.draft||state.published);
  const post=(action,body,key=crypto.randomUUID())=>api(base+'/'+action,body,key);
  const message=(text,error=false)=>{
    const status=$('#rec-message');
    status.classList.toggle('rec-error',error);
    status.textContent=text;
  };
  root.innerHTML=`
    <div class="rec-toolbar">
      <div><strong id="rec-state">读取推荐设置…</strong><button class="rec-link" data-rec="reload">重新加载</button></div>
      <div class="rec-actions">
        <button class="button" data-rec="save">保存草稿</button>
        <button class="button primary" data-rec="preview">预览与发布 <span aria-hidden="true">↗</span></button>
      </div>
    </div>
    <p role="status" id="rec-message"></p>
    <div id="rec-content" hidden>
      <div class="rec-switch">
        <div class="config-tabs" role="group" aria-label="推荐区域">${areas.map(a=>`<button data-area="${a}">${labels[a]} <span>${HOME_AREAS[a]}</span></button>`).join('')}</div>
        <button class="rec-link" data-rec="restore">载入已发布设置</button>
      </div>
      <div class="rec-titles">
        <label>中文栏目名称<input name="title-zh" maxlength="48" placeholder="${HOME_TITLE.zh}"></label>
        <label>英文栏目名称<input name="title-en" maxlength="48" placeholder="${HOME_TITLE.en}"></label>
        <button class="rec-link" data-rec="titles">恢复默认名称</button>
      </div>
      <div class="rec-summary"><h2 id="rec-heading"></h2><span id="rec-count"></span></div>
      <p class="help">拖动卡片或点箭头，作品会固定在新位置。其他自动位继续更新。点「取消指定」恢复自动排序。</p>
      <div class="rec-grid" aria-labelledby="rec-heading"></div>
      <p class="help rec-foot">浏览量不计作者本人，浏览量和点赞量均为累计值，同分时新发布的作品在前。隐藏、下架、归档或排除推荐的作品不会入选。每个区域至少有 3 件作品才展示。</p>
    </div>
    <dialog class="rec-dialog" id="rec-picker" aria-labelledby="rec-picker-title"></dialog>
    <dialog class="rec-dialog" id="rec-preview" aria-labelledby="rec-preview-title"></dialog>`;
  function status(){
    const changed=dirty();
    $('#rec-state').textContent=state?
      (changed?'有未保存的修改':state.draft?'草稿已保存 · 未发布':state.publishedRevision?'已发布':'默认设置')+
      (state.publishedRevision?' · 线上 v'+state.publishedRevision:''):'尚未加载';
    $('[data-rec="save"]').disabled=!changed;
    $('[data-rec="preview"]').disabled=!state;
  }
  status();
  function cover(work){
    if(work?.coverUrl)return `<img src="${esc(work.coverUrl)}" alt="" draggable="false">`;
    return `<span class="rec-art" aria-hidden="true">${esc(work?.name?.slice(0,20)||'—')}</span>`;
  }
  function card(slot,i){
    const work=sample?.shelves[area][i],pin=slot.pin;
    const pinned=pin&&sample?.pins.find(w=>w.id===pin.workId);
    const valid=pinned?.eligible&&(area==='featured'||pinned.category===area);
    const phase=pinState(pin,sample?.at||new Date().toISOString());
    const index=pad(i);
    const pinText=!valid?'不可用 · 自动补位':phase==='scheduled'?localTime(pin.start).replace('T',' ')+' 开始':
      phase==='expired'?'已到期 · 自动补位':pin.end?localTime(pin.end).replace('T',' ')+' 结束':'长期展示';
    return `<article class="rec-slot ${pin?'is-pinned':''}" data-slot="${i}" draggable="true">
      <div class="rec-card-head"><span class="rec-number"><span aria-hidden="true">⠿</span> ${index}</span>
      <div class="rec-shift"><button data-rec="back" aria-label="第 ${index} 位前移" ${i===0?'disabled':''}>←</button><button data-rec="forward" aria-label="第 ${index} 位后移" ${i===config[area].length-1?'disabled':''}>→</button></div></div>
      <button class="rec-cover" data-rec="choose" aria-label="为第 ${index} 位选择作品">${cover(work)}${pin?'<span class="rec-tag">手动指定</span>':''}</button>
      <div class="rec-copy"><strong title="${esc(work?.name)}">${esc(work?.name||(sample?'暂无可选作品':'正在匹配…'))}</strong>
      <small>${work?esc(work.authorName)+' · '+work.viewsCount+' 浏览 · '+work.likesCount+' 赞':'&nbsp;'}</small></div>
      ${pin?`<div class="rec-pin">${work?.id===pin.workId?'':`<strong>${esc(pinned?.name||pin.workId)}</strong>`}<small>${esc(pinText)}</small></div>`:''}
      <label class="rec-rule">${pin?'补位':'排序'}<select data-rule aria-label="第 ${index} 位${pin?'补位规则':'排序规则'}">${options(HOME_RULES,slot.rule)}</select></label>
      <div class="rec-buttons"><button data-rec="choose">${pin?'编辑指定':'指定作品'}</button>${pin?'<button data-rec="unpin">取消指定</button>':''}</div>
    </article>`;
  }
  function board(){
    root.querySelectorAll('[data-area]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.area===area)));
    $('.rec-titles').hidden=area!=='featured';
    $('#rec-heading').textContent=labels[area]+(area==='featured'?' ':'')+'推荐位';
    const counts={};
    for(const slot of config[area]){
      const key=slot.pin?'手动指定':HOME_RULES[slot.rule];
      counts[key]=(counts[key]||0)+1;
    }
    const sparse=sample&&sample.shelves[area].filter(Boolean).length<3;
    $('#rec-count').textContent=Object.entries(counts).map(([key,n])=>key+' '+n).join('  ·  ')+(sparse?' · 不足 3 件，首页暂不展示':'');
    const grid=$('.rec-grid');
    // A refreshed preview replaces the slot DOM. Keep keyboard focus on
    // the corresponding control, including after applying a manual choice.
    const focused=grid.contains(document.activeElement)?document.activeElement:null;
    const slotId=focused?.closest('[data-slot]')?.dataset.slot;
    const control=focused?.matches('select')?'select':focused?.matches('.rec-cover')?'.rec-cover':
      focused?.dataset.rec==='choose'?'.rec-buttons [data-rec=choose]':'[data-rec="'+focused?.dataset.rec+'"]';
    grid.dataset.zone=area;
    grid.innerHTML=config[area].map(card).join('');
    if(slotId!==undefined){
      const slot=grid.querySelector('[data-slot="'+slotId+'"]');
      (slot?.querySelector(control)||slot?.querySelector('.rec-cover'))?.focus({preventScroll:true});
    }
    status();
  }
  function titles(){
    for(const lang of ['zh','en'])$('[name="title-'+lang+'"]').value=config.title[lang];
  }
  async function refresh(){
    const seq=++epoch;
    matched=false;
    $('.rec-grid').setAttribute('aria-busy','true');
    try{
      const data=await post('preview',{config});
      if(seq!==epoch)return;
      sample=data;matched=true;
      board();
    }catch(e){if(seq===epoch)message('预览未更新。'+e.message,true);}
    finally{if(seq===epoch)$('.rec-grid').removeAttribute('aria-busy');}
  }
  function change(){
    pending=null;
    message(dirty()?'修改仅在本页可见，保存草稿后可以继续编辑。':'');
    board();
    void refresh();
  }
  async function load(){
    busy=true;root.inert=true;
    try{
      const result=await api(base);
      state=result.state;config=structuredClone(state.draft||state.published);
      sample=null;pending=null;
      $('#rec-content').hidden=false;
      titles();board();
      message(state.draft?'已载入共享草稿，上次保存于 '+new Date(state.updatedAt).toLocaleString('zh-CN')+'。':'');
      await refresh();
    }catch(e){message(e.message,true);}
    finally{busy=false;root.inert=false;loading=null;}
  }
  async function open(){
    if(loading)return loading;
    if(!state)return loading=load();
    if(!busy)await refresh();
  }
  function move(from,to){
    const slots=config[area];
    if(busy||from===to||!slots[from]||!slots[to])return;
    if(!matched&&!slots[from].pin){
      message('推荐结果尚未更新，请等匹配完成后再移动。',true);return;
    }
    const works=sample?.shelves[area];
    if(!works)return;
    const result=moveRecommendation(slots,works,from,to);
    if(result.error){message(result.error,true);return;}
    const work=works[from];
    config[area]=result.slots;
    // Move the visible card immediately, then reconcile with the live ranking.
    if(result.newPin)sample.pins.push({id:work.id,name:work.name,category:work.category,eligible:true});
    works.splice(to,0,works.splice(from,1)[0]);
    change();
    const target=$('[data-slot="'+to+'"]');
    const direction=to>from?'forward':'back';
    (target.querySelector('[data-rec="'+direction+'"]:enabled')||target.querySelector('.rec-cover')).focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
    if(result.newPin)message('已将「'+work.name+'」指定到第 '+pad(to)+' 位，发布后长期展示。可在「编辑指定」中设置时段。');
    else if(dirty())message('指定作品已移到第 '+pad(to)+' 位，原展示时段保留。');
  }
  const grid=$('.rec-grid');
  grid.addEventListener('dragstart',e=>{
    const card=e.target.closest('[data-slot]');if(!card||busy)return;
    drag=Number(card.dataset.slot);e.dataTransfer.setData('text/plain',String(drag));e.dataTransfer.effectAllowed='move';
  });
  grid.addEventListener('dragover',e=>{
    const card=e.target.closest('[data-slot]');if(drag==null||!card)return;
    e.preventDefault();card.classList.add('rec-target');
  });
  grid.addEventListener('dragleave',e=>{
    const card=e.target.closest('[data-slot]');if(card&&!card.contains(e.relatedTarget))card.classList.remove('rec-target');
  });
  grid.addEventListener('drop',e=>{
    const card=e.target.closest('[data-slot]');if(drag==null||!card)return;
    card.classList.remove('rec-target');e.preventDefault();move(drag,Number(card.dataset.slot));drag=null;
  });
  grid.addEventListener('dragend',()=>{drag=null;grid.querySelectorAll('.rec-target').forEach(c=>c.classList.remove('rec-target'));});
  root.addEventListener('input',e=>{
    if(!e.target.name?.startsWith('title-'))return;
    config.title[e.target.name.slice(6)]=e.target.value;
    message('');status();
  });
  grid.addEventListener('change',e=>{
    if(!e.target.matches('[data-rule]'))return;
    config[area][Number(e.target.closest('[data-slot]').dataset.slot)].rule=e.target.value;change();
  });
  window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
  const picker=$('#rec-picker');
  let searchEpoch=0;
  function positions(){
    const {work,zone:zoneId}=chooser,slots=config[zoneId];
    const existing=slots.findIndex(s=>s.pin&&s.pin.workId===work?.id);
    const free=slots.findIndex(s=>!s.pin||pinState(s.pin,new Date().toISOString())==='expired');
    chooser.free=free;
    const target=chooser.quick?Math.max(existing,0):chooser.i;
    $('#rec-position').innerHTML=slots.map((s,i)=>`<option value="${i}">${pad(i)} · ${s.pin?'已指定 '+esc(sample?.pins.find(p=>p.id===s.pin.workId)?.name||s.pin.workId):HOME_RULES[s.rule]}</option>`).join('');
    if(chooser.quick&&existing<0&&free>=0){
      $('#rec-position').insertAdjacentHTML('afterbegin',`<option value="auto">自动 · 第 ${pad(free)} 位</option>`);
      $('#rec-position').value='auto';
    }else $('#rec-position').value=String(target);
    schedule();
  }
  function position(){
    const selection=$('#rec-position').value;
    return selection==='auto'?chooser.free:Number(selection);
  }
  function schedule(){
    const slot=config[chooser.zone][position()];
    const pin=slot.pin;
    const same=pin&&pin.workId===chooser.work?.id;
    $('#rec-start').value=same?localTime(pin.start):'';
    $('#rec-end').value=same?localTime(pin.end):'';
    $('#rec-replace').textContent=pin&&!same?'该位置已有手动指定，应用后会替换原作品。':'';
  }
  function selected(){
    const w=chooser.work;
    $('#rec-picked').textContent=w?'已选「'+w.name+'」'+(w.authorName?' · '+w.authorName:''):'请选择一件作品';
    $('#rec-apply').disabled=!w;
    $('#rec-results').querySelectorAll('[data-pick]').forEach(b=>b.setAttribute('aria-pressed',String(w?.id===b.dataset.pick)));
  }
  async function search(more=false){
    const seq=++searchEpoch,params=new URLSearchParams({state:'recommendable',limit:'10',q:$('#rec-query').value});
    if(chooser.zone!=='featured')params.set('category',chooser.zone);
    if(more&&chooser.next)params.set('before',chooser.next);
    $('#rec-more').hidden=true;
    $('#rec-error').textContent='';
    try{
      const data=await api('/api/operations/works?'+params);
      if(seq!==searchEpoch)return;
      chooser.results=more?[...chooser.results,...data.works]:data.works;
      chooser.next=data.next;
      $('#rec-results').innerHTML=chooser.results.map(w=>`<button type="button" data-pick="${esc(w.id)}">${cover(w)}<span><strong>${esc(w.name)}</strong><small>${esc(w.authorName)} · ${esc(w.id.slice(0,8))}</small></span></button>`).join('')||'<p class="help">没有找到可推荐的作品。</p>';
      $('#rec-more').hidden=!data.next;selected();
    }catch(e){if(seq===searchEpoch)$('#rec-error').textContent=e.message;}
  }
  function choose(i,work=null,opener=null,onCancel=null){
    const quick=Boolean(work),pin=quick?null:config[area][i].pin;
    const current=pin&&sample?.pins.find(w=>w.id===pin.workId&&w.eligible&&(area==='featured'||w.category===area));
    chooser={quick,i,opener,onCancel,work:work||current,zone:quick?'featured':area,results:[]};
    picker.innerHTML=`<div class="rec-dialog-head"><h2 id="rec-picker-title">${quick?'推荐到首页':'指定作品'}</h2><button data-rec="close" aria-label="关闭选择">×</button></div>
      <div class="rec-pair">
        <label>推荐区域<select id="rec-zone" ${quick?'':'disabled'}>${areas.filter(a=>!quick||a==='featured'||a===work.category).map(a=>`<option value="${a}">${labels[a]}</option>`).join('')}</select></label>
        <label>推荐位置<select id="rec-position" ${quick?'':'disabled'}></select></label>
      </div>
      <p class="rec-error" id="rec-replace"></p>
      <div ${quick?'hidden':''}>
        <form id="rec-search"><input type="search" id="rec-query" aria-label="搜索推荐作品" placeholder="搜索作品、作者或 ID" maxlength="100"><button>搜索</button></form>
        <div id="rec-results"></div><button class="rec-link" id="rec-more" data-rec="more" hidden>加载更多</button>
      </div>
      <p id="rec-picked"></p>
      <form id="rec-assign">
        <div class="rec-pair"><label>开始时间<input type="datetime-local" id="rec-start"></label><label>结束时间<input type="datetime-local" id="rec-end"></label></div>
        <p class="help">按 ${esc(zone)} 时间。开始留空即发布时生效，结束留空则长期展示。</p>
        <div class="rec-duration">${[1,3,7,0].map(d=>`<button type="button" data-days="${d}">${d?d+' 天':'长期'}</button>`).join('')}</div>
        <p id="rec-error" class="rec-error" role="alert"></p>
        <button id="rec-apply" class="button primary">应用到草稿</button>
      </form>`;
    $('#rec-zone').value=chooser.zone;
    positions();selected();
    if(!quick)void search();
    picker.showModal();
  }
  picker.addEventListener('close',()=>{
    ++searchEpoch;
    if(picker.open)return;
    const {opener,applied,i,onCancel}=chooser;
    if(applied===undefined&&onCancel){onCancel();return;}
    const fallback=$('[data-slot="'+(applied??i??0)+'"] .rec-cover');
    (opener?.isConnected?opener:fallback)?.focus();
  });
  picker.addEventListener('change',e=>{
    if(e.target.id==='rec-zone'){chooser.zone=e.target.value;positions();}
    if(e.target.id==='rec-position')schedule();
  });
  picker.addEventListener('click',e=>{
    const btn=e.target.closest('button');if(!btn)return;
    if(btn.dataset.pick){
      chooser.work=chooser.results.find(w=>w.id===btn.dataset.pick);
      selected();schedule();
    }
    if(btn.hasAttribute('data-days')){
      const days=Number(btn.dataset.days);
      const from=Math.max(Date.parse(utc($('#rec-start')))||0,Date.now());
      $('#rec-end').value=days?localTime(from+days*86400000):'';
    }
  });
  picker.addEventListener('submit',e=>{
    e.preventDefault();
    if(e.target.id==='rec-search'){void search();return;}
    const {zone:target,work}=chooser;
    if(!work)return;
    const i=position(),slots=config[target],start=utc($('#rec-start')),end=utc($('#rec-end'));
    if(end&&(end<=new Date().toISOString()||(start&&end<=start))){$('#rec-error').textContent='结束时间须晚于开始时间和当前时间。';return;}
    if(slots.some((s,j)=>i!==j&&s.pin?.workId===work.id)){$('#rec-error').textContent='同一区域已指定过这件作品，可直接拖动原卡片。';return;}
    slots[i].pin={workId:work.id,start,end};area=target;
    chooser.applied=i;picker.close();change();
    $('[data-slot="'+i+'"]').scrollIntoView({block:'nearest'});
  });

  const preview=$('#rec-preview');
  let previewEpoch=0;
  async function showPreview(){
    const seq=++previewEpoch,frame=document.createElement('iframe');
    frame.id='rec-frame';frame.title='推荐区域预览';
    $('#rec-frame').replaceWith(frame);
    $('#rec-confirm').disabled=true;
    frame.hidden=true;
    $('#rec-preview-status').textContent='正在匹配推荐作品…';
    try{
      const result=await post('preview',{config,at:utc($('#rec-at'))});
      if(seq!==previewEpoch||!preview.open)return;
      const hidden=areas.filter(a=>result.shelves[a].filter(Boolean).length<3);
      frame.onload=()=>{
        if(seq!==previewEpoch||!preview.open)return;
        // Key events inside an iframe do not bubble to the parent dialog.
        // A replaced frame loses its listener along with its document.
        frame.contentDocument?.addEventListener('keydown',dialogKey);
        frame.contentWindow.postMessage({type:'homepage-preview',lang:$('#rec-lang').value,title:result.title,shelves:result.shelves},location.origin);
        $('#rec-preview-status').textContent=hidden.length?hidden.map(a=>labels[a]).join('、')+'不足 3 件，暂不展示。':'';
        $('#rec-confirm').disabled=equal(config,state.published)&&!state.draft;
      };
      frame.src='/recommendation-preview.html';
      frame.hidden=false;
    }catch(e){if(seq===previewEpoch)$('#rec-preview-status').textContent=e.message;}
  }
  function review(){
    const compact=matchMedia('(max-height:480px) and (max-width:959px)').matches;
    preview.innerHTML=`<header class="rec-preview-bar">
      <h2 id="rec-preview-title">首页预览</h2>
      <div class="rec-simulation" id="rec-settings" ${compact?'hidden':''}>
        <label>预览语言<select id="rec-lang"><option value="zh-CN">中文</option><option value="en">English</option></select></label>
        <label>模拟时间 · ${esc(zone)}<input type="datetime-local" id="rec-at" aria-describedby="rec-scope"></label>
        <button class="rec-link" data-rec="now">回到现在</button>
      </div>
      <button class="rec-link" data-rec="settings" aria-controls="rec-settings" aria-expanded="${!compact}">${compact?'展开设置':'收起设置'}</button>
      <button class="icon-button" data-rec="close" aria-label="关闭预览">×</button>
    </header>
    <p id="rec-scope"><strong>仅模拟手动指定的生效时段。</strong>作品范围、发布时间、展示资格和热度均以当前数据为准，无法还原历史或预测未来。</p>
    <p id="rec-preview-status" role="status"></p>
    <div class="rec-stage"><div id="rec-frame"></div></div>
    <form id="rec-publish"><input aria-label="发布原因" required maxlength="1000" name="reason" placeholder="填写发布原因，便于日后复核">
      <button id="rec-confirm" class="button primary" disabled>确认发布全部区域</button></form>`;
    preview.showModal();void showPreview();
  }
  preview.addEventListener('change',e=>{if(e.target.id==='rec-at'||e.target.id==='rec-lang')void showPreview();});
  function dialogKey(event){
    const dialog=preview.open?preview:picker.open?picker:null;
    if(!dialog||event.defaultPrevented||event.isComposing||event.keyCode===229||
       event.metaKey||event.altKey||event.ctrlKey)return;
    if(event.key==='Escape'){
      event.preventDefault();
      if(!busy)dialog.close();
    }else if(event.key==='Tab'){
      if(busy)event.preventDefault();
      else cycleFocus(dialog,event);
    }
  }
  document.addEventListener('keydown',dialogKey);
  preview.addEventListener('close',()=>{
    if(preview.open)return;
    ++previewEpoch;preview.replaceChildren();
    $('[data-rec=preview]').focus();
  });
  preview.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  preview.addEventListener('submit',e=>{
    e.preventDefault();
    const reason=e.target.elements.reason.value.trim();
    if(!reason){$('#rec-preview-status').textContent='请填写发布原因。';return;}
    if(!$('#rec-confirm').disabled)void save('publish',reason);
  });
  async function save(action,reason){
    if(busy)return;
    busy=true;
    ++epoch;
    const publishing=action==='publish';
    const body={config,expectedRevision:state.revision,...publishing?{reason}:{}};
    const fingerprint=JSON.stringify([action,body]);
    if(pending?.fingerprint!==fingerprint)pending={fingerprint,key:crypto.randomUUID()};
    root.inert=true;preview.inert=true;
    if(publishing)$('#rec-preview-status').textContent='正在发布…';
    else message('正在保存…');
    try{
      const result=await post(action,body,pending.key);
      state=result.state;config=structuredClone(state.draft||state.published);pending=null;
      if(publishing)preview.close();
      titles();board();
      message(result.receipt.revision!==state.revision?'这次提交已完成，之后有其他修改。已加载最新设置。':
        publishing?'已发布全部区域。下次加载首页时生效。':'草稿已保存，线上推荐没有变化。');
      void refresh();
    }catch(e){
      const text=e.message+(e.status===409&&publishing?' 请关闭预览并重新加载。':!e.status||e.status>=500?' 可直接重试同一提交。':'');
      if(publishing)$('#rec-preview-status').textContent=text;
      else message(text,true);
    }finally{
      busy=false;root.inert=false;preview.inert=false;
      if(publishing&&preview.open)$('#rec-confirm').focus();
    }
  }
  root.addEventListener('click',e=>{
    if(busy)return;
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.area){area=b.dataset.area;board();return;}
    const i=Number(b.closest('[data-slot]')?.dataset.slot);
    switch(b.dataset.rec){
      case 'close':b.closest('dialog').close();break;
      case 'reload':if(!dirty()||confirm('放弃本页未保存的修改，重新加载吗？'))loading=load();break;
      case 'save':void save('draft');break;
      case 'preview':review();break;
      case 'settings':{
        const settings=$('#rec-settings');
        settings.hidden=!settings.hidden;
        b.setAttribute('aria-expanded',String(!settings.hidden));
        b.textContent=settings.hidden?'展开设置':'收起设置';
        break;
      }
      case 'now':$('#rec-at').value='';void showPreview();break;
      case 'titles':config.title={...HOME_TITLE};titles();message('');status();break;
      case 'restore':if(!dirty()||confirm('放弃本页未保存的修改，载入已发布设置吗？')){
        config=structuredClone(state.published);titles();change();
      }break;
      case 'choose':choose(i,null,b);break;
      case 'more':void search(true);break;
      case 'unpin':delete config[area][i].pin;change();break;
      case 'back':move(i,i-1);break;
      case 'forward':move(i,i+1);break;
    }
  });
  return {open,async place(work,onCancel){
    await open();
    if(state&&!busy&&!root.closest('[hidden]')&&!picker.open)choose(null,work,null,onCancel);
  }};
}
