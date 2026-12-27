import {workText} from './work-localization.js';
// An external-link work shown inside its page.
//
// The work is someone else's site. Whether it may be framed is that site's
// decision, which only the server can read (lib/funtrack/external-embed.mjs);
// the page asks, and frames the site only on a yes. Otherwise the cover and the
// outbound link stay as they were.
//
// The frame gets script and same-origin rights, because an ordinary site needs
// its own storage and cookies to work. That is safe for another origin and
// never for this one, so an address on the site itself is refused here as well
// as on the server. It gets no right to navigate the top page: a site that
// tries to break out of the frame does nothing instead of replacing TryMe.
// No play session is created and nothing is counted: a site in a frame reports
// nothing back, and only a real click on the outbound link is an outbound click.
import {t,registerMessages} from './i18n.js';
import {loadingMark} from './empty-state.js';
import {mountGameDisplay} from './game-display.js';

registerMessages({'新窗口打开':'Open in new window'});

export const SITE_FRAME_SANDBOX='allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock';
// The frame stays hidden behind the loading mark until it reports loading. A heavy site paints long before that,
// and whether a framed page loaded at all cannot be read across origins, so after this long it is shown anyway.
export const SITE_FRAME_REVEAL_MS=3000;

export {frameableAddress} from './embed-policy.js';

export function siteFrameMarkup({work,url,esc,loading}){
  return `<section class="game-shell outside-site" data-game-status="loading" aria-busy="true"><div class="game-tools"><span class="game-title">${workText('name',work.name,esc)}</span><div class="game-tool-actions"><a class="button quiet small" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-outbound="${esc(work.id)}" data-version="${esc(work.versionId)}">${t('新窗口打开')} <span aria-hidden="true">↗</span></a><button class="button quiet small" id="expand-game" type="button" aria-controls="game-frame" aria-pressed="false" hidden>${t('全屏')}</button></div></div><div class="game-load-state" role="status" aria-live="polite">${loadingMark()}<p>${esc(loading)}</p></div><iframe id="game-frame" class="game-frame" sandbox="${SITE_FRAME_SANDBOX}" referrerpolicy="no-referrer" title="${esc(work.name)}" aria-hidden="true" tabindex="-1"></iframe></section>`;
}

// Replaces the cover in `area` with the framed site. The caller disposes it when the page changes.
export function mountSiteFrame(area,{work,url,esc,loading,labels,mountDisplay=mountGameDisplay,timers=globalThis,embeddedOnly=false}){
  area.innerHTML=siteFrameMarkup({work,url,esc,loading});
  const shell=area.querySelector('.game-shell'),frame=shell.querySelector('#game-frame'),state=shell.querySelector('.game-load-state'),button=shell.querySelector('#expand-game');
  if(embeddedOnly){
    shell.querySelector('[data-outbound]')?.remove();
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-pointer-lock');
  }
  let display=null,shown=false,disposed=false;
  const reveal=()=>{
    if(shown||disposed)return;
    shown=true;timers.clearTimeout(timer);
    shell.dataset.gameStatus='ready';shell.setAttribute('aria-busy','false');state.hidden=true;
    frame.removeAttribute('aria-hidden');frame.removeAttribute('tabindex');button.hidden=false;
    display=mountDisplay(shell,{button,labels});
  };
  frame.addEventListener('load',reveal);
  const timer=timers.setTimeout(reveal,SITE_FRAME_REVEAL_MS);
  frame.src=url;
  return {dispose(){if(disposed)return;disposed=true;timers.clearTimeout(timer);frame.removeEventListener('load',reveal);display?.dispose();display=null;}};
}

registerMessages({
  '这个链接不支持站内打开。':'This link cannot be opened inside TryMe.',
  '链接没有返回可展示的网页。':'The link did not return a web page.',
  '暂时无法确认能否站内打开，请重试。':'Could not check if this site can open here. Please try again.',
  '重新检测':'Check again'
});

export function embedFeedback(reason) {
  switch (reason) {
    case 'REFUSED': return {message:t('这个网站不允许在站内打开。'), retry:false};
    case 'ADDRESS': return {message:t('这个链接不支持站内打开。'), retry:false};
    case 'NOT_A_PAGE': return {message:t('链接没有返回可展示的网页。'), retry:true};
    default: return {message:t('暂时无法确认能否站内打开，请重试。'), retry:true};
  }
}
