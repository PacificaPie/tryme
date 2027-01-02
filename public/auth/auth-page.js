import {headerBack} from '../header-back.js';
import {loginMethods, mountSms} from './sms.js';
import { ensureAuth, getAuthConfig, getClerk, authURL, signOut, safeAuthReturnTo } from '../auth-client.js';
import { t, getLocale, setLocale, registerMessages } from '../i18n.js';
import { publicCardBackPath } from '../public-card-links.js';

registerMessages({
  '网站信息': 'Site information', '关于': 'About', '隐私政策': 'Privacy', '服务条款': 'Terms',
  '登录': 'Sign in', '退出登录': 'Sign out', '返回': 'Back', '继续': 'Continue',
  '正在加载…': 'Loading…', '正在退出…': 'Signing out…', '重试': 'Retry',
  '登录暂不可用': 'Sign-in is unavailable', '已登录': 'You are signed in', '已退出登录': 'You are signed out',
  '测试环境': 'Test environment', '退出当前账号': 'Sign out of your account',
  '登录后可继续发布游戏，游戏进度也会保存。': 'Sign in to continue publishing and keep your game progress.',
  '退出后需要重新登录才能继续。': 'You will need to sign in again to continue.',
});

const container = document.querySelector('#auth-main');
const main = document.querySelector('#auth-content');
const localeButton = document.querySelector('#auth-locale');
const action = document.body.dataset.authAction;
const returnTo = safeAuthReturnTo(new URLSearchParams(location.search).get('return_to'), location.origin);
const backTo = action === 'sign-in' ? publicCardBackPath(returnTo) || returnTo : returnTo;
const back = headerBack(backTo);
document.querySelector('.auth-header').prepend(back);
let disposeSms, phonePanel;
let loading = true, failure = null, signingOut = false, mountedNode = null;
const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const button = (label, attributes = '') => `<button type="button" class="auth-button" ${attributes}>${esc(t(label))}</button>`;
const link = (label, href) => `<a class="auth-button" href="${esc(href)}">${esc(t(label))}</a>`;

function unmountClerk() {
  if (!mountedNode) return;
  getClerk()?.unmountSignIn(mountedNode);
  mountedNode = null;
}

function unmountPhone() {
  disposeSms?.();
  disposeSms = phonePanel = null;
}

// Keep genuine links for deep links, new tabs, and Clerk's own verification
// routes. Ordinary switches keep the header, method bar and back entry stable.
function showMethods(method) {
  const methods = container.querySelector('.sms-methods');
  if (!method) { methods?.remove(); return; }
  if (!methods || methods.lang !== getLocale()) {
    methods?.remove();
    main.insertAdjacentHTML('beforebegin', loginMethods(method, returnTo));
    container.querySelector('.sms-methods').lang = getLocale();
    return;
  }
  for (const tab of methods.querySelectorAll('a')) {
    if (new URL(tab.href).searchParams.get('method') === method) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
}

container.addEventListener('click', event => {
  const tab = event.target.closest('.sms-methods a');
  if (!tab || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (failure || location.hash || getClerk()?.isSignedIn) return;
  event.preventDefault();
  if (tab.hasAttribute('aria-current') || main.querySelector('.sms-panel [type=submit]:disabled')) return;
  unmountClerk();
  history.replaceState(history.state, '', tab.href);
  render({switching: true});
});

function render({switching = false} = {}) {
  // Switching methods must not restart the SMS timer or lose an entered code.
  // Keep just the detached form while on this page, never persist its fields.
  if (!switching) unmountPhone();
  const requested = new URLSearchParams(location.search).get('method');
  back.setAttribute('aria-label', t('返回'));
  const english = getLocale() === 'en';
  document.querySelector('.site-information nav')?.setAttribute('aria-label', t('网站信息'));
  for (const item of document.querySelectorAll('[data-footer-label]')) {
    item.textContent = t(item.dataset.footerLabel);
  }
  document.documentElement.lang = getLocale();
  document.title = `${t(action === 'sign-out' ? '退出登录' : '登录')} · TryMe`;
  localeButton.textContent = english ? '中文' : 'EN';
  localeButton.setAttribute('aria-label', english ? '切换到中文' : 'Switch to English');
  localeButton.disabled = signingOut;
  if (mountedNode) return;
  if (loading) { main.innerHTML = `<div class="auth-loading" role="status">${esc(t('正在加载…'))}</div>`; return; }
  const config = getAuthConfig();
  const badge = config.provider === 'clerk' && config.environment === 'test' && config.configured ? `<span class="auth-badge">${esc(t('测试环境'))}</span>` : '';
  const clerk=getClerk();
  const sms=action==='sign-in'&&config.smsEnabled;
  const binding=sms&&requested==='bind'&&clerk?.isSignedIn;
  const phoneFirst=requested==='sms'||(!requested&&!location.hash&&location.hostname==='trymecard.cn');
  const showPhone = sms && !config.smsSubject && (binding ||
    (!clerk?.isSignedIn && (phoneFirst || (failure && requested !== 'email'))));
  const canChoose = sms && !config.smsSubject && !clerk?.isSignedIn;
  showMethods(canChoose ? (showPhone ? 'sms' : 'email') : null);
  if (showPhone) {
    main.innerHTML = badge;
    if (!phonePanel) {
      phonePanel = document.createElement('div');
      phonePanel.id = 'sms-root';
      disposeSms = mountSms(phonePanel, {owner:binding?'clerk:'+clerk.user.id:null,returnTo});
    }
    main.append(phonePanel);
    return;
  }
  if (failure) {
    main.innerHTML = `<section class="auth-panel">${badge}<h1>${esc(t('登录暂不可用'))}</h1><p role="alert">${esc(t(failure.message))}</p><div class="auth-actions">${button('重试', 'data-retry')}</div></section>`;
    main.querySelector('[data-retry]').onclick = () => location.reload();
    return;
  }
  if (action === 'sign-out') {
    const signedOut = config.provider === 'clerk' && !config.smsSubject && !clerk?.session;
    main.innerHTML = `<section class="auth-panel">${badge}<h1>${esc(t(signedOut ? '已退出登录' : '退出当前账号'))}</h1>${signedOut ? '' : `<p>${esc(t('退出后需要重新登录才能继续。'))}</p>`}<div class="auth-actions">${signedOut ? link('继续', returnTo) : button(signingOut ? '正在退出…' : '退出登录', `data-sign-out ${signingOut ? 'disabled aria-busy="true"' : ''}`)}</div><p id="auth-error" role="alert" class="auth-error"></p></section>`;
    main.querySelector('[data-sign-out]')?.addEventListener('click', async () => {
      if (signingOut) return;
      signingOut = true; render();
      try { await signOut({ returnTo }); }
      catch (error) {
        signingOut = false; render();
        main.querySelector('#auth-error').textContent = t(error.message);
      }
    });
    return;
  }
  if (config.provider === 'sites') {
    main.innerHTML = `<section class="auth-panel"><h1>${esc(t('登录'))}</h1><p>${esc(t('登录后可继续发布游戏，游戏进度也会保存。'))}</p><div class="auth-actions">${link('登录', authURL('sign-in', returnTo))}</div></section>`;
    return;
  }
  if (config.smsSubject || clerk?.isSignedIn) {
    main.innerHTML = `<section class="auth-panel">${badge}<h1>${esc(t('已登录'))}</h1><div class="auth-actions">${link('继续', returnTo)}</div></section>`;
    return;
  }
  main.innerHTML = `<section class="auth-component">${badge}<div id="clerk-sign-in"></div></section>`;
  const node = main.querySelector('#clerk-sign-in');
  try {
    clerk.mountSignIn(node, {
      routing: 'hash', withSignUp: true,
      forceRedirectUrl: returnTo, signUpForceRedirectUrl: returnTo,
    });
    mountedNode = node;
  } catch {
    failure = new Error('登录暂不可用，请稍后再试。'); render();
  }
}

localeButton.addEventListener('click', () => {
  setLocale(getLocale() === 'en' ? 'zh-CN' : 'en');
  // Clerk's public JS API sets locale at load. Reload this auth page instead of
  // reaching into its private updateProps API; the safe return route is retained.
  if (mountedNode) location.reload();
  else render();
});
window.addEventListener('pagehide', () => {
  unmountPhone();
  unmountClerk();
});
window.addEventListener('pageshow', event => { if (event.persisted) render(); });
render();
try { await ensureAuth(); } catch (error) { failure = error; }
loading = false;
render();
