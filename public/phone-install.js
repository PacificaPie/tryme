// The browser owns installation. Only consume a real prompt from a direct tap.
const snoozeKey = 'tryme.install.snooze';
const playsKey = 'tryme.install.plays';
const installedKey = 'tryme.install.installed';
const month = 30 * 86400000;
function get(key, session = false) {
  try { return (session ? sessionStorage : localStorage).getItem(key); } catch { return null; }
}
function put(key, value, session = false) {
  try { (session ? sessionStorage : localStorage).setItem(key, String(value)); } catch { /* private browsing */ }
}
export function installState() {
  let prompt, busy = false, installed = false;
  return {
    get installed() { return installed; },
    get ready() { return !!prompt && !busy && !installed; },
    get busy() { return busy; },
    offer(event) {
      if (typeof event.prompt !== 'function' || installed) return;
      event.preventDefault();
      prompt = event;
    },
    complete() { installed = true; prompt = null; },
    async request() {
      if (!this.ready) return;
      const event = prompt;
      prompt = null;
      busy = true;
      try {
        const result = await event.prompt();
        return (result || await event.userChoice)?.outcome;
      } finally { busy = false; }
    }
  };
}
const state = installState();
let played = 0, reminded = false;
const standalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const hidden = () => standalone() || state.installed || (!state.ready && get(installedKey) === '1');
function sync() {
  for (const button of document.querySelectorAll('[data-tryme-install]')) {
    button.hidden = hidden();
    button.disabled = state.busy;
  }
  if (hidden()) document.querySelector('.install-note')?.remove();
}
export function enableInstall(signal) {
  window.addEventListener('beforeinstallprompt', event => {
    if (standalone() || !document.documentElement.hasAttribute('data-phone')) return;
    state.offer(event);
    if (state.ready) put(installedKey, 0);
    sync();
  }, {signal});
  window.addEventListener('appinstalled', () => {
    state.complete();
    put(installedKey, 1);
    sync();
  }, {signal});
  matchMedia('(display-mode: standalone)').addEventListener?.('change', sync, {signal});
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = '/tryme.webmanifest';
  document.head.append(manifest);
  signal.addEventListener('abort', () => manifest.remove(), {once:true});
}

export function installSteps(agent, label) {
  if (/MicroMessenger|Weibo|QQ\/|Instagram|FBAV/i.test(agent))
    return [label('打开右上角菜单。','Open the menu at the top right.'),
      label('选择在浏览器中打开，再从 TryMe 的「我的」点安装。','Open in your browser, then tap Install under Me in TryMe.')];
  if (/Android/i.test(agent))
    return [label('点 Chrome 右上角的 ⋮。','Open TryMe in Chrome and tap ⋮.'),
      label('选择「添加到主屏幕」。','Choose Add to Home screen.'),
      label('按提示安装或创建快捷方式。','Follow the prompt to install or create a shortcut.')];
  if (/iPhone|iPad|iPod/i.test(agent))
    return [label('在 Safari 中轻点分享按钮。','Tap Share in Safari.'),
      label('选择「添加到主屏幕」。','Choose Add to Home Screen.'),
      label('开启「作为网页 App 打开」（如有），点「添加」。','Keep Open as Web App on if available, then tap Add.')];
  return [label('在浏览器菜单中选择「安装应用」或「添加到主屏幕」。','Choose Install app or Add to Home Screen in the browser menu.'),
    label('如果没有此选项，请用手机上的 Safari 或 Chrome 打开。','If unavailable, open in Safari or Chrome on your phone.')];
}
function guide(label, parent) {
  const panel = document.createElement('dialog');
  panel.className = 'install-guide';
  panel.ariaLabel = label('添加到主屏幕','Add to Home Screen');
  panel.innerHTML = '<img src="/assets/tryme-192.png" alt="" width="48" height="48"><h2></h2><ol></ol><p></p><button type="button"></button>';
  panel.querySelector('h2').textContent = panel.ariaLabel;
  for (const text of installSteps(navigator.userAgent, label)) {
    const li = document.createElement('li');
    li.textContent = text;
    panel.querySelector('ol').append(li);
  }
  panel.querySelector('p').textContent = label('想直达推荐页？请在首页添加。','To save the feed, go to Home before adding.');
  const close = panel.querySelector('button');
  close.textContent = label('知道了','Got it');
  close.onclick = () => panel.close();
  panel.onclose = () => panel.remove();
  parent.append(panel);
  panel.showModal();
}
export function installButton(label, menu) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.trymeInstall = '';
  button.textContent = label('安装 TryMe','Install TryMe');
  button.hidden = hidden();
  button.onclick = async () => {
    if (state.busy || hidden()) return;
    const parent = document.fullscreenElement || document.body;
    menu?.close();
    document.querySelector('.install-note')?.remove();
    put(snoozeKey, Date.now() + month);
    if (!state.ready) return guide(label, parent);
    const result = state.request();
    sync();
    try {
      const outcome = await result;
      if (outcome === 'accepted') state.complete();
    } catch {
      if (parent.isConnected && document.documentElement.hasAttribute('data-phone') && !hidden()) guide(label, parent);
    } finally { sync(); }
  };
  return button;
}

export function notePlayExit(label, page, signal) {
  if (hidden() || reminded || Number(get(snoozeKey)) > Date.now()) return;
  played = Math.max(played, Number(get(playsKey, true)) || 0) + 1;
  put(playsKey, played, true);
  if (played < 2) return;
  requestAnimationFrame(() => {
    if (signal.aborted || !page.isConnected || page.querySelector('#exit-game') || hidden() || reminded || document.querySelector('dialog[open]')) return;
    reminded = true;
    put(snoozeKey, Date.now() + month);
    const note = document.createElement('aside');
    note.className = 'install-note';
    note.innerHTML = '<img src="/assets/tryme-192.png" alt="" width="34" height="34"><span></span><button type="button">×</button>';
    note.querySelector('span').textContent = label('下次从桌面打开','Open from your home screen');
    const dismiss = note.querySelector('button');
    dismiss.ariaLabel = label('暂时不用','Not now');
    dismiss.onclick = () => note.remove();
    note.insertBefore(installButton(label), dismiss);
    page.append(note);
    const timer = setTimeout(() => { if (!note.matches(':focus-within')) note.remove(); }, 9000);
    signal.addEventListener('abort', () => { clearTimeout(timer); note.remove(); }, {once:true});
  });
}
