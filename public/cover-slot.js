import {t,registerMessages} from './i18n.js';
import {HTML_MAX_BYTES} from './import-status.js';

export const COVER_SLOT_MESSAGES={
  '当前封面':'Current cover',
  'AI 帮做竖版':'AI portrait cover',
  '留空则自动截图':'Leave blank for an automatic screenshot',
  '上传图片':'Upload an image',
  '上传封面，或用 AI 制作一张':'Upload a cover, or make one with AI',
  '从作品里截':'Capture from your work',
  'AI 帮做':'Make one with AI',
  '没有封面也可以，发布后会自动截一张作品画面':"A cover is optional; we'll capture one from your work after publishing",
  'AI 画的':'Drawn by AI',
  'AI 画的 · 参考作品截图':'Drawn by AI · from a screenshot',
  'AI 画的 · 根据作品文字':"Drawn by AI · from your work's text",
  '用这张':'Use this one',
  '再来一张':'Draw another',
  '不用了':'Discard',
  '上传的图片':'Uploaded image',
  '从作品里截的':'Captured from your work',
  '开屏截图':'Opening screenshot',
  '换一张':'Choose another'
};
registerMessages(COVER_SLOT_MESSAGES);

// How a suggestion was drawn: from a screenshot of the work, or from its text alone.
const BASIS_LABEL={screenshot:'AI 画的 · 参考作品截图',description:'AI 画的 · 根据作品文字'};
const ORIGIN_LABEL={existing:'当前封面',upload:'上传的图片',capture:'从作品里截的',server:'开屏截图',ai:'AI 画的'};
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// A shot from the work shows that work, and an AI cover is drawn from it and carries its name, so both go when the work
// changes; an uploaded picture is the creator's own and stays.
export const coverShowsWork=origin=>origin==='capture'||origin==='server'||origin==='ai';

export function captureMode({source,file,buildId,manualMediaOnly}={}){
  if(manualMediaOnly)return null;
  if(source==='url'||buildId)return 'server';
  if(file&&Number.isFinite(file.size)&&file.size<=HTML_MAX_BYTES)return 'frame';
  return null;
}

const UPLOAD_ICON='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>';
const AI_ICON='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/></svg>';
const CAPTURE_ICON='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/></svg>';

// ai: what the AI helper reports — {offer,canDraw,busy,interactive,file,basis,status}. A drawn picture waits in the slot
// until the creator uses or discards it; a chosen cover always comes first.
export function coverSlotHTML({editHint=null,phone=false,game=false,cover=null,origin=null,mode=null,pending=false,ai=null,manualMediaOnly=false}={}){
  const off=pending?' disabled':'';
  const status=ai?.status&&!cover?`<p class="cover-slot-status" role="status">${escape(ai.status)}</p>`:'';
  if(cover){
    return `<div class="cover-slot filled" data-cover-slot><img src="${escape(cover)}" alt=""><div class="cover-slot-bar"><span>${escape(t(ORIGIN_LABEL[origin]||ORIGIN_LABEL.upload))}</span><button type="button" class="cover-slot-link" data-cover-reset${off}>${escape(t('换一张'))}</button></div></div>`;
  }
  if(ai?.file){
    const act=ai.busy||!ai.interactive||pending?' disabled':'',again=ai.canDraw&&!pending?'':' disabled';
    return `<div class="cover-slot filled suggestion" data-cover-slot><img src="${escape(ai.file)}" alt=""><div class="cover-slot-bar"><span>${escape(t(BASIS_LABEL[ai.basis]||'AI 画的'))}</span><span class="cover-slot-actions"><button type="button" class="cover-slot-link" data-ai-use${act}>${escape(t('用这张'))}</button><button type="button" class="cover-slot-link" data-ai-again${again}>${escape(t('再来一张'))}</button><button type="button" class="cover-slot-link" data-ai-drop${act}>${escape(t('不用了'))}</button></span></div></div>${status}`;
  }
  const capture=mode?`<button type="button" data-cover-capture${off}>${CAPTURE_ICON}${escape(t('从作品里截'))}</button>`:'';
  const draw=ai?.offer?`<button type="button" data-cover-ai${ai.canDraw&&!pending?'':' disabled'}${ai.busy?' aria-busy="true"':''}>${AI_ICON}${escape(t(phone?'AI 帮做竖版':'AI 帮做'))}</button>`:'';
  return `<div class="cover-slot${ai?.busy?' drawing':''}" data-cover-slot><span class="cover-slot-corners" aria-hidden="true"><i></i><i></i><i></i><i></i></span><div class="cover-slot-center"><div class="cover-slot-pair"><button type="button" data-cover-upload${off}>${UPLOAD_ICON}${escape(t('上传图片'))}</button>${capture}${draw}</div><p>${escape(editHint||t(manualMediaOnly?'上传封面，或用 AI 制作一张':game?'留空则自动截图':'没有封面也可以，发布后会自动截一张作品画面'))}</p></div></div>${status}`;
}

export function mountCoverSlot(root,{getState,onUpload,onCapture,onReset,onDropFile,onAiDraw,onAiUse,onAiDiscard}){
  const render=()=>{root.innerHTML=coverSlotHTML(getState());};
  const pending=()=>Boolean(getState()?.pending);
  const slot=()=>root.querySelector('[data-cover-slot]');
  root.addEventListener('click',event=>{
    const button=event.target?.closest?.('button');
    if(!button||!root.contains(button)||button.disabled||pending())return;
    if(button.hasAttribute('data-cover-upload'))onUpload?.();
    else if(button.hasAttribute('data-cover-capture'))onCapture?.();
    else if(button.hasAttribute('data-cover-reset'))onReset?.();
    else if(button.hasAttribute('data-cover-ai')||button.hasAttribute('data-ai-again'))onAiDraw?.();
    else if(button.hasAttribute('data-ai-use'))onAiUse?.();
    else if(button.hasAttribute('data-ai-drop'))onAiDiscard?.();
  });
  const hasImage=event=>[...(event.dataTransfer?.items||[])].some(i=>i.kind==='file'&&(!i.type||i.type.startsWith('image/')))||[...(event.dataTransfer?.files||[])].some(f=>f.type?.startsWith('image/'));
  root.addEventListener('dragover',event=>{
    if(pending()||!hasImage(event))return;
    event.preventDefault();slot()?.classList.add('drag');
  });
  root.addEventListener('dragleave',event=>{if(!root.contains(event.relatedTarget))slot()?.classList.remove('drag');});
  root.addEventListener('drop',event=>{
    slot()?.classList.remove('drag');
    if(pending())return;
    const file=[...(event.dataTransfer?.files||[])].find(f=>f.type?.startsWith('image/'));
    if(!file)return;
    event.preventDefault();onDropFile?.(file);
  });
  render();
  return {refresh:render};
}
