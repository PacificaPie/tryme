// Keep the real session buttons (and their handlers), never move the iframe.
export function mountPhoneGameTools(shell, label) {
  const bar = shell.querySelector('.game-tools');
  const actions = bar.querySelector('.game-tool-actions');
  const exit = actions.querySelector('#exit-game');
  const expand = actions.querySelector('#expand-game');
  const capsule = document.createElement('div');
  capsule.className = 'play-capsule';
  const more = document.createElement('button');
  more.type = 'button';
  more.ariaLabel = label('游戏菜单', 'Game menu');
  more.setAttribute('aria-haspopup', 'dialog');
  more.innerHTML = '<svg width="22" height="12" fill="currentColor" aria-hidden="true"><circle cx="4" cy="6" r="2"/><circle cx="11" cy="6" r="2"/><circle cx="18" cy="6" r="2"/></svg>';
  exit.ariaLabel = exit.title = exit.textContent;
  capsule.append(more, exit);
  const menu = document.createElement('dialog');
  menu.className = 'play-menu';
  menu.ariaLabel = more.ariaLabel;
  const heading = document.createElement('strong');
  heading.textContent = bar.querySelector('.game-title').textContent;
  const resume = document.createElement('button');
  resume.type = 'button';
  resume.textContent = label('继续游戏', 'Continue playing');
  resume.autofocus = true;
  resume.onclick = () => menu.close();
  menu.append(heading, actions, resume);
  shell.append(capsule, menu);
  shell.classList.add('play-immersive');

  for (const [selector, text] of [['.discussion-jump', label('查看讨论','Discussion')], ['[data-share-url]', label('分享作品','Share')]]) {
    const source = shell.closest('.work-page').querySelector('.detail-social ' + selector);
    if (!source) continue;
    const action = document.createElement('button');
    action.className = 'play-social-action';
    action.type = 'button';
    action.textContent = text;
    action.onclick = () => { menu.close(); source.click(); };
    actions.append(action);
  }
  if (!navigator.standalone && !matchMedia('(display-mode: standalone)').matches) {
    const guide = document.createElement('details');
    guide.innerHTML = '<summary></summary><p></p><ol><li></li><li></li><li></li></ol>';
    guide.querySelector('summary').textContent = label('添加到主屏幕', 'Add to Home Screen');
    guide.querySelector('p').textContent = label('想直达推荐页？请在首页添加。','For a shortcut to TryMe home, go to For you first.');
    const steps = /Android/i.test(navigator.userAgent) ? [
      label('在 Chrome 打开 TryMe。','Open TryMe in Chrome.'),
      label('点右上角 ⋮ → 添加到主屏幕。','Tap ⋮ → Add to Home screen.'),
      label('按提示安装或创建快捷方式。','Follow the prompt to install or create a shortcut.')
    ] : [
      label('在 iPhone 的 Safari 中点分享按钮。','In Safari on iPhone, tap Share.'),
      label('选择「添加到主屏幕」。','Choose Add to Home Screen.'),
      label('开启「作为网页 App 打开」（如有），点「添加」。','Keep Open as Web App on if available, then tap Add.')
    ];
    guide.querySelectorAll('li').forEach((li,i) => li.textContent = steps[i]);
    menu.insertBefore(guide, resume);
    guide.ontoggle = () => { if (guide.open) menu.scrollTop = 0; };
    menu.addEventListener('close', () => { guide.open = false; });
  }

  // Keep save failures visible even when the menu is closed.
  const status = actions.querySelector('.game-save-state');
  const warning = document.createElement('span');
  warning.className = 'play-warning';
  warning.setAttribute('role','status');
  const observeSave = new MutationObserver(() => {
    warning.textContent = ['failed','too-large','conflict'].includes(status.dataset.saveState) ? status.textContent : '';
  });
  if (status) {
    shell.append(warning);
    observeSave.observe(status, {childList:true, attributes:true, attributeFilter:['data-save-state']});
  }
  // When the capsule contracts, players can still leave from the menu.
  const leave = document.createElement('button');
  leave.type = 'button';
  leave.textContent = exit.textContent;
  leave.onclick = () => { menu.close(); exit.click(); };
  actions.append(leave);
  const life = new AbortController();
  const {signal} = life;
  const supported = typeof shell.requestFullscreen === 'function' && document.fullscreenEnabled !== false;
  shell.classList.toggle('play-no-native', !supported);
  let timer, drag, moved;
  function wake() {
    clearTimeout(timer);
    capsule.classList.remove('quiet');
    if (!menu.open && !drag) timer = setTimeout(() => capsule.classList.add('quiet'), 3000);
  }
  // Close the dialog before the original fullscreen handler runs, preserving user activation.
  expand.addEventListener('click', () => menu.close(), {capture:true,signal});
  menu.addEventListener('click', e => {
    if (e.target !== menu) return;
    const r = menu.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) menu.close();
  });
  menu.onclose = () => {
    wake();
    if (shell.isConnected && !shell.querySelector('dialog[open]') && document.activeElement === document.body)
      more.focus({preventScroll:true});
  };
  more.onclick = () => {
    leave.hidden = supported && !shell.classList.contains('game-display-active');
    menu.classList.toggle('no-native', !supported && !shell.classList.contains('game-display-active'));
    menu.showModal();
    wake();
  };
  capsule.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    moved = false;
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY};
    e.target.setPointerCapture(e.pointerId);
    wake();
  };
  capsule.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    if (!moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y) < 8) return;
    moved = true;
    const r = shell.getBoundingClientRect();
    capsule.classList.toggle('on-left', e.clientX < r.left+r.width/2);
    capsule.style.setProperty('--play-y', (100*(e.clientY-r.top)/r.height)+'%');
  };
  capsule.onlostpointercapture = e => { if (drag?.id === e.pointerId) { drag = null; wake(); } };
  capsule.addEventListener('click', e => {
    if (moved && e.detail) { e.stopImmediatePropagation(); e.preventDefault(); moved = false; }
  }, true);
  capsule.onfocusin = wake;
  requestAnimationFrame(() => { if (capsule.isConnected) more.focus({preventScroll:true}); });
  document.addEventListener('fullscreenchange', wake, {signal});
  wake();
  return () => {
    life.abort();
    observeSave.disconnect();
    warning.remove();
    clearTimeout(timer);
    menu.onclose = null;
    if (menu.open) menu.close();
    actions.querySelectorAll('.play-social-action').forEach(el => el.remove());
    leave.remove();
    actions.append(exit);
    bar.append(actions);
    capsule.remove();
    menu.remove();
    shell.classList.remove('play-immersive', 'play-no-native');
    shell.querySelector('.launch-veil')?.remove();
  };
}
