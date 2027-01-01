import { t, registerMessages, getLocale } from './i18n.js';
import {glyph} from './pc-icons.js';
import { closeDialog } from './experience.js?v=20261117-creator-actions';

registerMessages({
  '看看我在 TryMe 制作的名片吧！': 'Take a look at the card I made on TryMe!',
  '来看看 {name} 在 TryMe 的名片吧！': 'Take a look at {name}’s card on TryMe!',
  '分享给朋友': 'Share with friends', '分享文案': 'Share message',
  '复制文案和链接': 'Copy message and link', '只复制链接': 'Copy link only',
  '正在复制…': 'Copying…', '文案和链接已复制。': 'Message and link copied.', '链接已复制。': 'Link copied.',
  '复制失败，请手动复制选中的内容。': 'Copy failed. Copy the selected text manually.',
  '关闭': 'Close', '更多分享方式': 'More ways to share',
  '未能打开系统分享，请复制链接。': "Couldn't open the share menu. Copy the link instead.",
  '扫码查看名片':'Scan to view card', '生成分享图':'Create share image', '生成中…':'Creating…',
  '保存图片':'Save image', '分享图':'Share image', '分享名片':'Share card',
  '打开原图':'Open full image', '分享图片':'Share image file',
  '若未开始下载，可打开原图后长按保存；也可复制链接。':'If downloading does not start, open the full image and press and hold to save, or copy the link.',
  '未能分享图片，可下载或打开原图保存。':'Could not share the image. Download it or open the full image to save.',
  '分享图包含姓名和二维码；动态效果需打开链接查看。':'The image includes your name and QR code. Open the link for the interactive card.',
  '分享图生成失败，仍可复制链接。':'The image could not be created. You can still copy the link.',
  '名片已不可访问，请返回检查。':'This card is no longer available. Return to check it.',
  '图片不会随名片更新，分享前请重新生成。':'Saved images do not update with the card. Regenerate before sharing.',
});

export const cardShareText = (card, own) => own ? t('看看我在 TryMe 制作的名片吧！') : t('来看看 {name} 在 TryMe 的名片吧！', { name: card.name });
export const shareMessage = (text, url) => text ? `${text}\n${url}` : url;

// The desktop profile shares the normal clipboard, selection fallback and
// native share paths. Keep its compact panel attached to the invoking control.
function anchorShare(dialog,anchor){
  const controller=new AbortController(),{signal}=controller;
  dialog.classList.add('pc-share');
  dialog.show();
  function position(){
    if(!anchor.isConnected){dialog.close();return;}
    const rect=anchor.getBoundingClientRect();
    const {offsetWidth:w,offsetHeight:h}=dialog;
    const above=rect.top>h+16&&rect.bottom+h+16>innerHeight;
    dialog.style.left=Math.max(12,Math.min(innerWidth-w-12,rect.left+(rect.width-w)/2))+'px';
    dialog.style.top=Math.max(12,Math.min(innerHeight-h-12,above?rect.top-h-10:rect.bottom+10))+'px';
  }
  position();
  const observer=new ResizeObserver(position);
  observer.observe(dialog);
  dialog.addEventListener('close',()=>{
    controller.abort();observer.disconnect();anchor.setAttribute('aria-expanded','false');
  },{once:true});
  anchor.setAttribute('aria-expanded','true');
  window.addEventListener('hashchange',()=>dialog.close(),{signal});
  window.addEventListener('resize',position,{signal});
  window.addEventListener('scroll',()=>dialog.close(),{signal,passive:true});
  document.addEventListener('focusin',e=>{
    if(!dialog.contains(e.target)&&!anchor.contains(e.target))dialog.close();
  },{signal});
  document.addEventListener('pointerdown',e=>{
    if(!dialog.contains(e.target)&&!anchor.contains(e.target))dialog.close();
  },{signal});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();dialog.close();anchor.focus({preventScroll:true});}
  },{signal});
}
export function openShareDialog({ url, title = '', text = '', returnFocus = null, anchor = null, onCopied = null }) {
  const previousDialog = document.querySelector('#share-link-dialog');
  if (previousDialog) {
    const toggle=anchor&&previousDialog.open&&previousDialog.classList.contains('pc-share');
    previousDialog.close(); previousDialog.remove();
    if(toggle)return;
  }
  // Safari does not focus a button on pointer activation. Let callers retain
  // the actual trigger instead of restoring focus to the document body.
  const previous = returnFocus || document.activeElement, dialog = document.createElement('dialog');
  dialog.id = 'share-link-dialog'; dialog.className = 'share-dialog';
  dialog.setAttribute('aria-labelledby', 'share-title');
  dialog.innerHTML = `<div class="share-dialog-head"><h2 id="share-title"></h2><button class="share-close" type="button">×</button></div><p class="share-item-title"></p><textarea class="share-message" readonly rows="4"></textarea><div class="share-dialog-actions"><button class="button primary share-copy" type="button"></button><button class="button quiet share-link-only" type="button"></button><button class="button quiet share-native" type="button"></button></div><p class="share-status" role="status" aria-live="polite"></p>`;
  const q = selector => dialog.querySelector(selector), message = shareMessage(text, url);
  q('h2').textContent = t(text ? '分享给朋友' : '分享链接');
  q('.share-close').setAttribute('aria-label', t('关闭'));
  q('.share-item-title').textContent = title;
  q('.share-item-title').hidden = !title;
  q('textarea').value = message;
  q('textarea').setAttribute('aria-label', t(text ? '分享文案' : '可分享的链接'));
  q('.share-copy').textContent = t(text ? '复制文案和链接' : '复制链接');
  q('.share-link-only').textContent = t('只复制链接'); q('.share-link-only').hidden = !text;
  q('.share-native').textContent = t('更多分享方式'); q('.share-native').hidden = typeof navigator.share !== 'function';
  const status = q('.share-status'), actions = dialog.querySelectorAll('.share-dialog-actions button');
  let copying = false, resetTimer;
  function feedback(label = '', state = '') {
    clearTimeout(resetTimer);
    status.className = state ? 'share-status ' + state : 'share-status';
    status.textContent = t(label);
    if (label) status.scrollIntoView({ block: 'nearest' });
    if (state === 'success') resetTimer = anchor ? setTimeout(()=>dialog.close(),1600) : setTimeout(() => feedback(), 3000);
  }
  async function copy(value) {
    if (copying) return;
    copying = true;
    // Keep keyboard focus while serializing writes from both copy buttons.
    actions.forEach(button => button.setAttribute('aria-disabled', 'true'));
    feedback('正在复制…');
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      if (!dialog.open) return;
      const area = q('textarea');
      area.focus();
      // The URL is the final line. Keep the full share message intact on retry.
      area.setSelectionRange(value === message ? 0 : area.value.length - url.length, area.value.length);
      feedback('复制失败，请手动复制选中的内容。', 'error');
      return;
    } finally {
      copying = false;
      actions.forEach(button => button.removeAttribute('aria-disabled'));
    }
    if(dialog.open&&onCopied){dialog.close();onCopied();return;}
    if(dialog.open&&anchor){
      const button=q(value===message?'.share-copy':'.share-link-only');
      button.innerHTML=glyph.Check+t('已复制');
    }
    if (dialog.open) feedback(text && value === message ? '文案和链接已复制。' : '链接已复制。', 'success');
  }
  q('.share-copy').onclick = () => copy(message);
  q('.share-link-only').onclick = () => copy(url);
  q('.share-native').onclick = async () => {
    if (copying) return;
    feedback();
    try { await navigator.share({ title: title || 'TryMe', text, url }); }
    catch (error) { if (dialog.open && error?.name !== 'AbortError') feedback('未能打开系统分享，请复制链接。', 'error'); }
  };
  q('.share-close').onclick = () => closeDialog(dialog);
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(dialog); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const b = dialog.getBoundingClientRect();
    if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) closeDialog(dialog);
  });
  dialog.addEventListener('close', () => {
    clearTimeout(resetTimer);
    dialog.remove();
    if (previous?.isConnected&&(!anchor||document.activeElement===document.body)) previous.focus({ preventScroll: true });
  }, { once: true });
  document.body.appendChild(dialog);
  if(anchor){
    dialog.classList.add('profileShare');
    const preview=document.createElement('div'),link=document.createElement('a');
    preview.className='sharePreview';link.textContent=url;link.href=url;link.target='_blank';link.rel='noreferrer';
    preview.append(text,'\n',link);
    q('textarea').before(preview);
    q('.share-dialog-actions').classList.add('shareButtons');
    q('.share-copy').classList.add('copyMessage');
    q('.share-copy').insertAdjacentHTML('afterbegin',glyph.Copy);
    q('.share-link-only').insertAdjacentHTML('afterbegin',glyph.LinkSimpleRegular);
    q('.share-native').classList.add('nativeShare');
    q('.share-native').setAttribute('aria-label',t('更多分享方式'));
    q('.share-native').innerHTML=glyph.ShareFat;
    anchorShare(dialog,anchor);
  }else dialog.showModal();
  q('.share-copy').focus({preventScroll:true});
  mountCardExport(dialog, url);
  return dialog;
}

async function mountCardExport(dialog, url) {
  const task = new AbortController(); let imageURL = '', timer;
  const clean = () => { task.abort(); clearTimeout(timer); if (imageURL) URL.revokeObjectURL(imageURL); };
  dialog.addEventListener('close', clean, { once: true });
  try {
    const { exportCardTarget, qrMatrix, drawQR, renderCardPoster } = await import('./card-export.js');
    const target = exportCardTarget(url); if (!target || !dialog.isConnected || task.signal.aborted) return;
    const section = document.createElement('section'); section.className = 'share-card-tools';
    section.innerHTML = `<div class="share-qr-row"><canvas width="220" height="220" role="img"></canvas><div><strong></strong><p></p><button class="button" type="button"></button></div></div><div class="share-poster-preview" hidden><img alt=""><div class="share-image-actions"><a class="button primary" data-download download="TryMe-card.png"></a><a class="button" data-open-image target="_blank" rel="noopener"></a><button class="button" data-share-image hidden type="button"></button></div><p class="tiny muted"></p></div><p class="share-image-status" role="status"></p>`;
    const status = section.querySelector('.share-image-status');
    dialog.appendChild(section);
    const qr = section.querySelector('canvas'), button = section.querySelector('.share-qr-row button');
    qr.setAttribute('aria-label', t('扫码查看名片')); drawQR(qr.getContext('2d'), qrMatrix(target.url), 0, 0, 220);
    section.querySelector('strong').textContent = t('扫码查看名片');
    section.querySelector('.share-qr-row p').textContent = t('分享图包含姓名和二维码；动态效果需打开链接查看。');
    button.textContent = t('生成分享图');
    button.onclick = async () => {
      button.disabled = true; button.textContent = t('生成中…'); status.textContent = '';
      section.querySelector('.share-poster-preview').hidden = true;
      if (imageURL) { URL.revokeObjectURL(imageURL); imageURL = ''; }
      const renderTask = new AbortController();
      const abort = () => renderTask.abort(); task.signal.addEventListener('abort', abort, { once: true });
      timer = setTimeout(abort, 15000);
      try {
        const response = await fetch('/api/public/cards/' + encodeURIComponent(target.id), { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: renderTask.signal });
        if (!response.ok) throw Object.assign(Error('CARD_UNAVAILABLE'), { status: response.status });
        const { card } = await response.json();
        if (card?.id !== target.id || !Array.isArray(card.works)) throw Error('INVALID_CARD');
        const canvas = document.createElement('canvas');
        await renderCardPoster({ card, url: target.url, canvas, signal: renderTask.signal, locale: getLocale() });
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw Error('EXPORT_FAILED');
        if (task.signal.aborted || renderTask.signal.aborted || !dialog.isConnected) return;
        if (imageURL) URL.revokeObjectURL(imageURL); imageURL = URL.createObjectURL(blob);
        const preview = section.querySelector('.share-poster-preview'), image = preview.querySelector('img'), download = preview.querySelector('[data-download]');
        image.src = imageURL; image.alt = t('分享图'); download.href = imageURL; download.textContent = t('保存图片');
        const open = preview.querySelector('[data-open-image]'), share = preview.querySelector('[data-share-image]');
        open.href = imageURL; open.textContent = t('打开原图');
        const file = new File([blob], 'TryMe-card.png', { type: 'image/png' });
        share.hidden = !(typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }));
        share.textContent = t('分享图片');
        share.onclick = async () => {
          try { await navigator.share({ files: [file], title: card.name + ' · TryMe' }); }
          catch (error) { if (error?.name !== 'AbortError') status.textContent = t('未能分享图片，可下载或打开原图保存。'); }
        };
        preview.querySelector('p').textContent = t('若未开始下载，可打开原图后长按保存；也可复制链接。') + ' ' + t('图片不会随名片更新，分享前请重新生成。'); preview.hidden = false;
        download.focus({ preventScroll: true });
      } catch (error) {
        if (!task.signal.aborted && dialog.isConnected) status.textContent = t(error.status === 404 ? '名片已不可访问，请返回检查。' : '分享图生成失败，仍可复制链接。');
      } finally {
        clearTimeout(timer); task.signal.removeEventListener('abort', abort);
        if (dialog.isConnected) { button.disabled = false; button.textContent = t('生成分享图'); }
      }
    };
  } catch { /* Link sharing remains usable if export support cannot load. */ }
}
