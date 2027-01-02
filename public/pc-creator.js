import {headerBack} from './header-back.js';
import {registerMessages, t, localeDate} from './i18n.js';

registerMessages({
  '返回主页':'Back to profile',
  '拖入 HTML 文件，或点击选择':'Drop an HTML file here or click to browse',
  '一次只能选择一个 HTML 文件。':'Choose one HTML file at a time.',
  '发布游戏':'Publish game',
  '编辑信息':'Edit details',
  '返回':'Back',
});

// Keep management styles out of shared works, public cards and the phone shell.
export function creatorRoute(path, inWorkspace) {
  if (path === '/following' || path === '/notifications') return path.slice(1);
  if (!inWorkspace) return '';
  return path === '/publish' ? 'publish' : 'studio';
}

export function gameEntry(route, draft) {
  return route?.params.get('category') === 'game' && !draft.category && !draft.desc &&
    !draft.htmlName && !draft.html && !draft.media &&
    !draft.inbox && !draft.upload && !draft.fromAgent && !draft.name && !draft.url && !draft.githubURL;
}

// The native file input remains the keyboard target. Dragging and browsing use
// exactly the same file handler (validation, metadata suggestions and autosave).
export function mountHtmlDrop(field, onError) {
  const input = field.querySelector('#game-file');
  const label = field.querySelector('label[for="game-file"]');
  const prompt = document.createElement('span');
  prompt.className = 'pc-drop-prompt';
  prompt.innerHTML = `<svg aria-hidden="true" viewBox="0 0 32 32" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21V4m-6 6 6-6 6 6M5 19v5a3 3 0 003 3h16a3 3 0 003-3v-5"/></svg>${t('拖入 HTML 文件，或点击选择')}`;
  label.append(prompt);
  field.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (!input.disabled) field.classList.add('drag-over');
  });
  field.addEventListener('dragleave', event => {
    if (!field.contains(event.relatedTarget)) field.classList.remove('drag-over');
  });
  field.addEventListener('drop', event => {
    event.preventDefault();
    field.classList.remove('drag-over');
    if (input.disabled || !prompt.getClientRects().length) return;
    const files = event.dataTransfer.files;
    if (files.length !== 1) return onError(t('一次只能选择一个 HTML 文件。'));
    input.files = files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  });
}

// Existing route links provide the safe fallback on a first visit.
export function creatorBackTarget(main) {
  return main.querySelector('[data-an-back]:not([hidden])') ||
    main.querySelector('a.back:not([hidden]),a.studio-return:not([hidden])');
}

// Prefer a real same-site history entry. Deep links and sessions opened from
// another origin keep the route's own safe fallback.
export function previousSiteEntry(nav, current) {
  if(!nav?.currentEntry||!nav.entries)return null;
  const item=nav.entries()[nav.currentEntry.index-1];
  if(!item?.url)return null;
  const url=new URL(item.url);
  return url.origin===current.origin && url.href!==current.href &&
    ((url.pathname===current.pathname && (!url.hash||url.hash.startsWith('#/'))) || /^\/[cu]\/[\w-]+$/.test(url.pathname)) ? item : null;
}

export function mountCreatorBack(header, main) {
  const button = headerBack();
  button.addEventListener('click', () => {
    const publishing=main.querySelector('#publish-form[data-from-chooser]:not([data-entry])');
    if(publishing){
      const previous=publishing.querySelector('[data-return-step]:not([hidden])') || publishing.querySelector('.pc-change-method');
      if(previous?.getClientRects().length)return previous.click();
    }
    const fallback=creatorBackTarget(main);
    if(fallback?.hasAttribute('data-an-back'))return fallback.click();
    if(previousSiteEntry(window.navigation,location))history.back();
    else if(!window.navigation && history.state?.pcPrevious)history.back();
    else fallback?.click();
  });
  if(!window.navigation)window.addEventListener('hashchange',event=>{
    const url=new URL(event.oldURL);
    if(url.pathname===location.pathname && (!url.hash||url.hash.startsWith('#/')) && history.state==null)
      history.replaceState({pcPrevious:true},'');
  });
  header.prepend(button);
  return surface=>{
    const profile=surface==='card'&&previousSiteEntry(window.navigation,location)?.url.split('#')[1]?.startsWith('/author/');
    button.setAttribute('aria-label',t(profile?'返回主页':'返回'));
  };
}

export function mountHeaderFade(header) {
  let frame = 0;
  function update() {
    frame = 0;
    const progress = Math.min(1, Math.max(0, window.scrollY / 90));
    header.style.setProperty('--header-progress', String(progress));
  }
  window.addEventListener('scroll', () => {
    if (!frame && document.documentElement.dataset.creatorRoute) frame = requestAnimationFrame(update);
  }, {passive:true});
  return update;
}

registerMessages({
  '拖入 HTML 文件或已构建的文件夹':'Drop an HTML file or a built folder here',
  '选择 HTML':'Select HTML',
  '选择文件夹':'Select folder',
  '获取提示词':'Get instructions',
  '确认资料':'Review details',
  '发布完成':'Published',
  '更换文件：{name}':'Change file: {name}',
  '由 Agent 打包上传，你来确认发布':'Your agent packages and uploads. You review and publish.',
  '从草稿箱继续':'Continue from drafts',
  '切换上传方式':'Change upload method',
  '粘贴游戏网址或 GitHub 仓库链接':'Paste the live game URL or a GitHub repository link',
  '继续':'Continue',
  '查看导入选项':'Import options',
  '已有游戏链接':'Already online',
  '粘贴玩家能直接打开的网址':'Use the live link that players can open',
  '代码在 GitHub':'Code on GitHub',
  '导入公开仓库或其中的 HTML 文件':'Import a public repo or an HTML file in it',
  '需要连接外部服务？':'Connects to a remote service?',
  '选择联网上传':'Use connected upload',
  '让 Agent 打包':'Package with an Agent',
  '用 Codex、Cursor 等工具打开项目，打包后回到这里确认。':'Open your project in Codex or Cursor. Return here to review the upload.',
  '从 GitHub 导入':'Import from GitHub',
  '游戏网址':'Game URL',
  '填写公开仓库的链接，或直接导入仓库里的 HTML 文件。':'Enter a public repository URL or import an HTML file from it.',
  '填写玩家能直接打开的游戏网址，无需再上传文件。':'Enter the live URL players can open. No files are needed.',
  '使用游戏网址':'Use game URL',
  '请输入完整的游戏网址或 GitHub 链接。':'Enter a valid game URL or GitHub link.',
  '请使用公开仓库的首页链接或 HTML 文件链接。':'Use a public repository URL or a link to an HTML file.',
  '如何打包？':'Packaging help',
  '上传需要联网的作品':'Upload a work that needs network access',
  '需要调用 API、连接 WebSocket 或加载外部资源时使用。':'For API calls, WebSocket connections or remote resources.',
  '需要 AI 帮忙打包？':'Need help packaging with AI?',
  '发布于 {date}':'Published {date}',
  '版本 {version}':'Version {version}',
  'HTML 文件':'HTML file',
  '外部链接':'External link',
});

// Use the same publication timestamp as the original work list, in local time.
export function workPublicationDate(value, now = new Date()) {
  if (!value) return null;
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  if (!Number.isFinite(date.getTime())) return null;
  const day = {month:'short', day:'numeric'};
  if (date.getFullYear() !== now.getFullYear()) day.year = 'numeric';
  const clock = {hour:'2-digit', minute:'2-digit', hourCycle:'h23'};
  const full = localeDate(date, {year:'numeric',month:'long',day:'numeric',...clock});
  return {iso:date.toISOString(), short:localeDate(date, day), time:localeDate(date, clock), label:t('发布于 {date}', {date:full})};
}

// Work list search replaces rows. Delegate to the stable workspace element.
export function mountPublicationDates(root) {
  const show = (button, open) => {
    button.setAttribute('aria-expanded', String(open));
  };
  root.addEventListener('pointerover', event => {
    const button = event.target.closest('.pc-work-date button');
    if (button && event.pointerType === 'mouse' && !button.contains(event.relatedTarget)) show(button, true);
  });
  root.addEventListener('pointerout', event => {
    const date = event.target.closest('.pc-work-date');
    if (date && !date.contains(event.relatedTarget) && event.pointerType === 'mouse') show(date.firstElementChild, false);
  });
  root.addEventListener('focusin', event => {
    if (event.target.matches('.pc-work-date button:focus-visible')) show(event.target, true);
  });
  root.addEventListener('focusout', event => {
    if (event.target.matches('.pc-work-date button')) show(event.target, false);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest('.pc-work-date button');
    if (button) {
      button.focus({preventScroll:true});
      show(button, true);
    }
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') root.querySelectorAll('.pc-work-date [aria-expanded="true"]').forEach(button => show(button, false));
  });
}

export function needsUploadChoice(draft,file,params) {
  return !file && !params?.has('agent') && params?.get('from')!=='inbox' &&
    (!draft.source || draft.source==='html') && !draft.upload?.key && !draft.upload?.id &&
    !['step','inbox','media','fromAgent','htmlName','html','name','desc','url','githubURL','folderPack','githubImport'].some(key=>draft[key]);
}

// Identify the destination locally. Existing import and website handlers still
// perform their own checks, and nothing is requested until the user continues.
export function publishLink(value) {
  const text=value.trim();
  if(!text || /[\s\\]/.test(text))return null;
  let url;
  try{
    const explicit=/^https?:\/\//i.test(text);
    if(!explicit&&!/^[^/:?#]+\.[^/:?#]+(?::\d+)?(?:[/?#]|$)/.test(text))return null;
    url=new URL(explicit?text:'https://'+text);
  }catch{return null;}
  if(url.username || url.password || !url.hostname)return null;
  const host=url.hostname.toLowerCase();
  if(host!=='github.com' && host!=='www.github.com' && host!=='raw.githubusercontent.com'){
    return {source:'url',href:url.href};
  }
  if(host==='www.github.com')url.hostname='github.com';
  const parts=url.pathname.split('/').filter(Boolean);
  const raw=host==='raw.githubusercontent.com';
  const html=/\.html?$/i.test(url.pathname);
  const repo=!raw&&parts.length===2;
  const file=html && (raw ? parts.length>=4 : parts.length>=5 && parts[2]==='blob');
  if((!repo&&!file)||url.port)return {error:'github'};
  url.protocol='https:';
  url.hash='';
  url.search='';
  return {source:'github',href:url.href};
}

const desktopPublish=()=>!document.documentElement.hasAttribute('data-phone') && matchMedia('(min-width:721px)').matches;

// The final screen shows the published result, not a pre-publication preview.
export function syncPublishProgress(root, fileName){
  if(!desktopPublish())return;
  const progress=root.querySelector('.publish-progress');
  if(!progress)return;
  progress.querySelector(':scope > span:nth-child(2) > span').textContent=t('确认资料');
  progress.querySelector(':scope > span:last-child > span').textContent=t('发布完成');
  const back=progress.querySelector('.publish-step-back');
  if(back && fileName){
    back.querySelector('span').textContent=fileName;
    back.title=t('更换文件：{name}',{name:fileName});
    back.setAttribute('aria-label',back.title);
  }
}

export function canSkipSourceReview(draft,source) {
  if(draft.step || draft.source!==source)return false;
  if(source==='html')return true;
  return source==='folder' && Boolean(draft.folderPack?.entry) && !draft.folderPack.warnings?.length;
}

const methodIcon = {
  self: '<path fill="#71c5ff" d="M5 17a6 6 0 0 1 6-6h15l7 7h20a6 6 0 0 1 6 6v23H5z"/><rect x="12" y="15" width="40" height="29" rx="4" fill="#d5edff" transform="rotate(-7 32 30)"/><path d="M3 27a5 5 0 0 1 5-5h48a5 5 0 0 1 5 5l-3 21a6 6 0 0 1-6 5H12a6 6 0 0 1-6-5z" fill="url(#pc-folder)"/><defs><linearGradient id="pc-folder" x2="0" y2="1"><stop stop-color="#60b8ff"/><stop offset="1" stop-color="#3374ed"/></linearGradient></defs><path d="M32 45V30m-7 7 7-7 7 7" stroke="white" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
  agent: '<path d="M32 18V9" stroke="#a6caff" stroke-width="3"/><circle cx="32" cy="8" r="4" fill="#ffdf54"/><rect x="3" y="26" width="58" height="17" rx="6" fill="#6595fa"/><rect x="8" y="15" width="48" height="38" rx="15" fill="url(#pc-agent)"/><defs><linearGradient id="pc-agent" x2="0" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="#9fbfff"/></linearGradient></defs><rect x="14" y="22" width="36" height="23" rx="11" fill="#143269"/><path d="M25 31v5m14-5v5" stroke="#70e4ff" stroke-width="4" stroke-linecap="round"/><path fill="#ffe176" d="m53 4 2.6 7.4L63 14l-7.4 2.6L53 24l-2.6-7.4L43 14l7.4-2.6z"/>',
};

export function mountPublishChoice(form, fresh, review) {
  if(!desktopPublish())return;
  const entry=document.createElement('section');
  entry.className='pc-upload-choice';
  entry.setAttribute('aria-label',t('上传方式'));
  const icon=via=>`<svg viewBox="0 0 64 64" aria-hidden="true" width="56" height="56">${methodIcon[via]}</svg>`;
  entry.innerHTML=`<div class="pc-upload-files">
    ${icon('self')}<strong>${t('自己上传')}</strong>
    <span class="pc-drop-caption">${t('拖入 HTML 文件或已构建的文件夹')}
      <button type="button" data-package-help aria-label="${t('如何打包？')}" title="${t('如何打包？')}"><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.83c-1 .4-1 1-1 1.67M12 17v-.2"/></svg></button>
    </span>
    <div class="pc-selected-file" hidden>
      <span id="pc-selected-name"></span>
      <button type="button" data-remove-file aria-label="${t('移除文件')}">${t('移除')}</button>
    </div>
    <div class="pc-file-actions">
      <button type="button" data-resume-file aria-describedby="pc-selected-name" hidden>${t('继续')} <span aria-hidden="true">→</span></button>
      <button type="button" data-file="html">${t('选择 HTML')}</button>
      <button type="button" data-file="folder">${t('选择文件夹')}</button>
    </div></div>
    <button type="button" data-via="agent" hidden>
      ${icon('agent')}<strong>${t('让 Agent 打包')}</strong><span>${t('用 Codex、Cursor 等工具打开项目，打包后回到这里确认。')}</span>
      <span class="pc-agent-action">${t('获取提示词')} <span aria-hidden="true">→</span></span>
    </button>
    <div class="pc-link-sources">
      <button type="button" data-link-kind="url" aria-controls="pc-link-area" aria-expanded="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>
        <span><strong>${t('已有游戏链接')}</strong>${t('粘贴玩家能直接打开的网址')}</span>
      </button>
      <button type="button" data-link-kind="github" aria-controls="pc-link-area" aria-expanded="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8v8M18 8c0 6-6 3-9 7"/><circle cx="6" cy="5" r="3"/><circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/></svg>
        <span><strong>${t('代码在 GitHub')}</strong>${t('导入公开仓库或其中的 HTML 文件')}</span>
      </button>
    </div>
    <div class="pc-link-area" id="pc-link-area" hidden>
      <div class="pc-link-input">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>
        </svg>
        <input id="pc-publish-link" type="url" inputmode="url" autocomplete="url" spellcheck="false" aria-label="${t('粘贴游戏网址或 GitHub 仓库链接')}" placeholder="${t('粘贴游戏网址或 GitHub 仓库链接')}" aria-describedby="pc-link-error">
        <button type="button" data-use-link disabled><span>${t('继续')}</span><span aria-hidden="true">→</span></button>
      </div>
      <p id="pc-link-error" role="alert"></p>
    </div>
    <div class="pc-other-methods">
      <button type="button" data-source="runtime" title="${t('需要调用 API、连接 WebSocket 或加载外部资源时使用。')}">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
        ${t('需要连接外部服务？')} ${t('选择联网上传')}
      </button>
      <a href="#/studio/works?inbox=1">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6"/><path d="m17 4 3 3M9 15l1-4 9-9 3 3-9 9z"/></svg>
        ${t('从草稿箱继续')}
      </a>
    </div>`;
  form.querySelector('.publish-stage').before(entry);
  const files=entry.querySelector('.pc-upload-files');
  const selected=files.querySelector('.pc-selected-file');
  const resume=files.querySelector('[data-resume-file]');
  const agent=entry.querySelector('[data-via="agent"]');
  const change=document.createElement('button');
  change.type='button';
  change.className='pc-change-method';
  change.textContent=t('切换上传方式');
  form.querySelector('.form-footer').prepend(change);
  function showChoice(source){
    form.dataset.entry='choose';
    if(source==='github'||source==='url'){
      if(linkArea.dataset.kind!==source)toggleSource(entry.querySelector(`[data-link-kind="${source}"]`));
      const current=form.querySelector(source==='github'?'#github-url':'#publish-url').value;
      if(publishLink(link.value)?.href!==current){
        link.value=current;
        updateLink();
      }
      return link;
    }
    const open=entry.querySelector('[data-link-kind][aria-expanded=true]');
    if(open)toggleSource(open);
    return files.querySelector(source==='folder'?'[data-file=folder]':'[data-file=html]');
  }
  change.onclick=()=>{
    const source=form.querySelector('input[name="source"]:checked')?.value;
    const viaAgent=!form.querySelector('#agent-panel').hidden;
    const target=showChoice(viaAgent?'':source);
    if(viaAgent)agent.focus();
    else if(form.dataset.fromChooser==='help')files.querySelector('[data-package-help]').focus();
    else if(source==='runtime')entry.querySelector('[data-source=runtime]').focus();
    else target.focus();
  };

  function select(via,source,origin='options'){
    selected.hidden=resume.hidden=true;
    form.dataset.fromChooser=origin;
    delete form.dataset.entry;
    const radio=form.querySelector(`input[name="via"][value="${via}"]`);
    radio.checked=true;
    radio.dispatchEvent(new Event('change',{bubbles:true}));
    if(source){
      const option=form.querySelector(`input[name="source"][value="${source}"]`);
      if(!option.checked)option.click();
    }
    if(via!=='agent')form.querySelector('.publish-panel h2')?.focus({preventScroll:true});
  }
  const link=entry.querySelector('#pc-publish-link');
  const linkArea=entry.querySelector('#pc-link-area');
  const sources=entry.querySelectorAll('[data-link-kind]');
  const entered={url:'',github:''};
  function toggleSource(button){
    const kind=button.dataset.linkKind;
    const active=linkArea.dataset.kind;
    if(active)entered[active]=link.value;
    const open=kind!==active;
    sources.forEach(item=>item.setAttribute('aria-expanded',open && item===button));
    linkArea.hidden=!open;
    linkArea.dataset.kind=open?kind:'';
    if(!open)return;
    link.placeholder=kind==='github'?'https://github.com/owner/project':'https://example.com/game';
    link.setAttribute('aria-label',t(kind==='github'?'从 GitHub 导入':'游戏网址'));
    link.value=entered[kind];
    updateLink();
    link.focus();
  }
  const useLink=entry.querySelector('[data-use-link]');
  const error=entry.querySelector('#pc-link-error');
  function updateLink(){
    const parsed=publishLink(link.value);
    useLink.disabled=!link.value.trim();
    useLink.firstElementChild.textContent=t(parsed?.source==='github'?'查看导入选项':parsed?.source==='url'?'使用游戏网址':'继续');
    link.removeAttribute('aria-invalid');
    error.textContent='';
  }
  function continueLink(){
    const parsed=publishLink(link.value);
    if(!parsed?.source){
      error.textContent=t(parsed?.error==='github'?'请使用公开仓库的首页链接或 HTML 文件链接。':'请输入完整的游戏网址或 GitHub 链接。');
      link.setAttribute('aria-invalid','true');
      link.focus();
      return;
    }
    const {source,href}=parsed;
    const direct=source==='url' && href.startsWith('https://');
    select('self',source,direct?'quick':'options');
    const input=form.querySelector(source==='github'?'#github-url':'#publish-url');
    if(input.disabled)return; // An existing repository build still owns the field.
    if(input.value!==href){
      input.value=href;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
    }
    if(direct)review(source);
    else input.focus();
  }
  link.oninput=updateLink;
  link.onkeydown=event=>{
    if(event.key==='Escape'){
      const open=entry.querySelector('[data-link-kind][aria-expanded=true]');
      if(open){toggleSource(open);open.focus();}
      return;
    }
    if(event.key!=='Enter'||event.isComposing)return;
    event.preventDefault();
    if(!useLink.disabled)continueLink();
  };
  entry.onclick=event=>{
    const button=event.target.closest('button');
    if(button?.dataset.linkKind)toggleSource(button);
    else if(button===useLink)continueLink();
    else if(button===resume){
      delete form.dataset.entry;
      review(resume.dataset.resumeFile);
    }else if(button?.hasAttribute('data-remove-file')){
      selected.hidden=resume.hidden=true;
      form.querySelector('#game-file-remove').click();
      files.querySelector(`[data-file="${resume.dataset.resumeFile}"]`).focus();
    }else if(button?.hasAttribute('data-package-help')){
      select('self','html','help');
      help.open=true;
      help.querySelector('summary').focus();
    }else if(files.contains(event.target)){
      // Keep the chooser visible on cancel. The real inputs own validation and storage.
      form.querySelector(button?.dataset.file==='folder'?'#folder-input':'#game-file').click();
    }else if(button===agent)select('agent');
    else if(button?.dataset.source)select('self',button.dataset.source);
  };
  form.addEventListener('change',event=>{
    if(!form.dataset.entry || !event.target.files?.length)return;
    if(event.target.id==='game-file')select('self','html','quick');
    if(event.target.id==='folder-input')select('self','folder','quick');
  },true);
  files.ondragover=event=>{
    if(!event.dataTransfer?.types.includes('Files'))return;
    event.preventDefault();
    files.classList.add('drag-over');
  };
  files.ondragleave=event=>{
    if(!files.contains(event.relatedTarget))files.classList.remove('drag-over');
  };
  files.ondrop=event=>{
    event.preventDefault();
    files.classList.remove('drag-over');
    const dataTransfer=event.dataTransfer;
    if(!dataTransfer?.types.includes('Files'))return;
    const source=dataTransfer.items[0]?.webkitGetAsEntry?.()?.isDirectory?'folder':'html';
    select('self',source,'quick');
    form.querySelector('#'+source+'-field').dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
  };

  const prompts=form.querySelector('#publish-prompts');
  const help=document.createElement('details');
  help.className='pc-package-help';
  help.innerHTML=`<summary>${t('需要 AI 帮忙打包？')}</summary>`;
  prompts.before(help);
  help.append(prompts);
  // Keep the original radio group and show the instructions for just its current source.
  const picker=form.querySelector('.source-picker');
  const hint=picker.querySelector('p');
  const localHint=hint.textContent;
  const hints={
    github:t('填写公开仓库的链接，或直接导入仓库里的 HTML 文件。'),
    url:t('填写玩家能直接打开的游戏网址，无需再上传文件。'),
    runtime:t('需要调用 API、连接 WebSocket 或加载外部资源时使用。'),
  };
  for(const [source,label] of [['github','从 GitHub 导入'],['url','游戏网址']]){
    const text=picker.querySelector(`input[value="${source}"]`).nextSibling;
    if(text?.nodeType===Node.TEXT_NODE)text.nodeValue=t(label);
  }
  const showHint=()=>{hint.textContent=hints[picker.querySelector('input:checked')?.value]||localHint;};
  showHint();
  picker.addEventListener('input',()=>{help.open=false;showHint();});

  if(fresh)form.dataset.entry='choose';
  return {
    // Only a user-initiated Back may bypass a source screen they never saw.
    // Drafts, build options, Agent handoffs and folder diagnostics keep their own step.
    restore(draft,file){
      if(!desktopPublish()||form.dataset.fromChooser!=='quick'||draft.fromAgent)return;
      const source=draft.source;
      if(source==='url')return {panel:entry,target:showChoice(source)};
      if(!file||!canSkipSourceReview(draft,source))return;
      showChoice(source);
      const name=selected.querySelector('#pc-selected-name');
      name.title=name.textContent=draft.folderPack?.folder||file.name;
      resume.dataset.resumeFile=source;
      selected.hidden=resume.hidden=false;
      return {panel:entry,target:resume};
    },
    available(enabled){agent.hidden=!enabled;},
    refresh(busy,pending){
      change.disabled=busy;
      if(pending)delete form.dataset.entry;
    },
  };
}
