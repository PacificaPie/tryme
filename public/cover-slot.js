import {t,registerMessages} from './i18n.js';
import {HTML_MAX_BYTES} from './import-status.js';

export const COVER_SLOT_MESSAGES={
  '上传图片':'Upload an image',
  '从作品里截':'Capture from your work',
  '没有封面也可以，下一步我们会画一张':"A cover is optional; we'll draw one in the next step",
  '上传的图片':'Uploaded image',
  '从作品里截的':'Captured from your work',
  '开屏截图':'Opening screenshot',
  '换一张':'Choose another'
};
registerMessages(COVER_SLOT_MESSAGES);

const ORIGIN_LABEL={upload:'上传的图片',capture:'从作品里截的',server:'开屏截图'};
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// A shot from the work shows that work, so it goes when the work changes; an uploaded picture is the creator's own and stays.
export const coverShowsWork=origin=>origin==='capture'||origin==='server';

export function captureMode({source,file,buildId}={}){
  if(source==='url'||buildId)return 'server';
  if(file&&Number.isFinite(file.size)&&file.size<=HTML_MAX_BYTES)return 'frame';
  return null;
}

const UPLOAD_ICON='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>';
const CAPTURE_ICON='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/></svg>';

export function coverSlotHTML({cover=null,origin=null,mode=null,pending=false}={}){
  const off=pending?' disabled':'';
  if(cover){
    return `<div class="cover-slot filled" data-cover-slot><img src="${escape(cover)}" alt=""><div class="cover-slot-bar"><span>${escape(t(ORIGIN_LABEL[origin]||ORIGIN_LABEL.upload))}</span><button type="button" class="cover-slot-link" data-cover-reset${off}>${escape(t('换一张'))}</button></div></div>`;
  }
  const capture=mode?`<button type="button" data-cover-capture${off}>${CAPTURE_ICON}${escape(t('从作品里截'))}</button>`:'';
  return `<div class="cover-slot" data-cover-slot><span class="cover-slot-corners" aria-hidden="true"><i></i><i></i><i></i><i></i></span><div class="cover-slot-center"><div class="cover-slot-pair"><button type="button" data-cover-upload${off}>${UPLOAD_ICON}${escape(t('上传图片'))}</button>${capture}</div><p>${escape(t('没有封面也可以，下一步我们会画一张'))}</p></div></div>`;
}

export function mountCoverSlot(root,{getState,onUpload,onCapture,onReset,onDropFile}){
  const render=()=>{root.innerHTML=coverSlotHTML(getState());};
  const pending=()=>Boolean(getState()?.pending);
  const slot=()=>root.querySelector('[data-cover-slot]');
  root.addEventListener('click',event=>{
    const button=event.target?.closest?.('button');
    if(!button||!root.contains(button)||button.disabled||pending())return;
    if(button.hasAttribute('data-cover-upload'))onUpload?.();
    else if(button.hasAttribute('data-cover-capture'))onCapture?.();
    else if(button.hasAttribute('data-cover-reset'))onReset?.();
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
