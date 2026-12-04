// The second step of making a card. AI redraws and local photo processing are
// distinct choices; both are adjusted in the browser and explicitly accepted.
import { t, registerMessages } from './i18n.js';
import { cleanCardFace } from './lit-city/data.js';
import { drawPortraitFace, faceProfile, initialPortrait, qrRows } from './lit-city/portrait-face.js';
import { portraitFileError, preparePortrait, shrinkPhoto, tonePortraitCanvas, portraitCanvasBlob } from './portrait-prep.js';

registerMessages({
  '名片正面预览':'Preview of the front of your card',
  '形象':'Portrait', '上传照片':'Upload a photo', '换一张照片':'Use another photo', '去掉':'Remove',
  '选照片 → 生成或处理 → 调整 → 放入名片':'Choose a photo → Create a portrait → Adjust → Add to card',
  'AI 画成黑白卡通':'Draw a black-and-white AI cartoon', '再画一张':'Draw another',
  '本地黑白处理':'Local black-and-white photo',
  '本地处理只做裁切、灰度和简单去背景，不会把照片重绘成卡通。复杂背景可取消去背景。':'Local processing crops the photo, converts it to greyscale and removes simple backgrounds. It does not redraw it as a cartoon. Turn background removal off for complex scenes.',
  '正在检查 AI 可用状态…':'Checking AI availability…',
  'AI 卡通暂不可用，可先用本地黑白处理。':'AI cartoons are currently unavailable. You can use local photo processing.',
  '今天的 AI 次数用完了，仍可用本地黑白处理。':'No AI drawings left today. Local photo processing is still available.',
  '选好照片后，点击 AI 按钮生成黑白卡通，再调整明暗。':'Choose a photo, then use the AI button to draw a cartoon and adjust its tones.',
  '先勾选上面这句说明。':'Tick the note above first.',
  '一句话':'One line', '写一句印在名片上的话':'A line printed on your card',
  '照片会发给第三方模型用于画像，平台不保存原图。':'The photo is sent to a third-party model to draw the portrait. The original is not kept.',
  '当前预览：本地黑白照片（非 AI 卡通）':'Preview: locally processed photo (not an AI cartoon)',
  '当前预览：AI 生成的黑白卡通':'Preview: AI-generated black-and-white cartoon',
  '调整形象':'Adjust the portrait', '亮度':'Brightness', '对比度':'Contrast', '简单去背景':'Remove simple background',
  '恢复默认调整':'Reset adjustments', '用这张':'Use this one', '不用了':'Discard',
  '正在处理图片…':'Preparing the picture…', '正在保存形象…':'Saving the portrait…', '正在画，大约半分钟…':'Drawing, about half a minute…',
  '形象已更新。':'Portrait updated.', '形象已去掉。':'Portrait removed.',
  '这是预览，点「用这张」后才会保存。':'This is a preview. Choose “Use this one” to save it.',
  '先点「用这张」保存形象，或点「不用了」保留原图。':'Choose “Use this one” to save the portrait, or “Discard” to keep the original.',
  'AI 生成未完成，已保留当前预览。可重试或使用本地黑白处理。':'AI drawing did not finish. Your preview is unchanged. Retry or use local photo processing.',
  '这张图片无法读取，请换一张。':'This image could not be read. Choose another image.',
  '请上传 PNG、JPG 或 WebP 图片。':'Choose a PNG, JPG or WebP image.', '图片不能超过 12 MiB。':'Images must be no larger than 12 MiB.',
});

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function previewAuthor(user,signature,origin){
  return {name:user.name||'',headline:user.headline||'',bio:user.bio||'',signature:signature||'',avatarUrl:user.avatarUrl||'',
    ...cleanCardFace({latin:user.latinName,serial:user.serial,since:user.since,stats:user.stats,portraitUrl:user.portraitUrl,profileUrl:user.profileUrl},origin)};
}

export function cardFaceStepMarkup({signature='',person=''}={}){
  return `<section class="card-face-maker"><div class="card-face-preview"><canvas data-face-canvas width="1600" height="1013" role="img" aria-label="${t('名片正面预览')}"></canvas></div>
    <div class="card-face-tools"><div class="card-face-portrait"><strong>${t('形象')}</strong>
    <p class="card-face-hint">${t('选照片 → 生成或处理 → 调整 → 放入名片')}</p>
    <div class="card-face-actions"><button type="button" class="button small primary" data-portrait-upload>${t('上传照片')}</button><button type="button" class="button small quiet" data-portrait-remove hidden>${t('去掉')}</button><input type="file" accept="image/png,image/jpeg,image/webp" hidden data-portrait-file></div>
    <p class="card-face-hint" data-portrait-availability role="status">${t('正在检查 AI 可用状态…')}</p>
    <label class="card-face-consent" hidden><input type="checkbox" data-portrait-consent><span>${t('照片会发给第三方模型用于画像，平台不保存原图。')}</span></label>
    <div class="card-face-actions"><button type="button" class="button small primary" data-portrait-ai disabled>${t('AI 画成黑白卡通')}</button><button type="button" class="button small" data-portrait-local disabled>${t('本地黑白处理')}</button></div>
    <p class="card-face-hint">${t('本地处理只做裁切、灰度和简单去背景，不会把照片重绘成卡通。复杂背景可取消去背景。')}</p>
    <fieldset class="card-face-adjust" hidden><legend>${t('调整形象')}</legend>
      <p class="card-face-kind" data-portrait-kind></p>
      <label for="portrait-brightness">${t('亮度')} <output for="portrait-brightness" data-brightness-value>0</output></label><input id="portrait-brightness" data-portrait-brightness type="range" min="-50" max="50" value="0">
      <label for="portrait-contrast">${t('对比度')} <output for="portrait-contrast" data-contrast-value>100%</output></label><input id="portrait-contrast" data-portrait-contrast type="range" min="50" max="180" value="100">
      <label class="card-face-consent"><input type="checkbox" data-portrait-background checked><span>${t('简单去背景')}</span></label>
      <button type="button" class="button small quiet" data-portrait-reset>${t('恢复默认调整')}</button>
    </fieldset>
    <div class="card-face-candidate" hidden><button type="button" class="button small primary" data-candidate-use>${t('用这张')}</button><button type="button" class="button small quiet" data-candidate-drop>${t('不用了')}</button></div>
    <p class="card-face-status" role="status" aria-live="polite"></p></div>${person}
    <div class="field"><label for="card-signature">${t('一句话')}</label><input id="card-signature" name="signature" maxlength="80" value="${escape(signature)}" placeholder="${t('写一句印在名片上的话')}"></div></div></section>`;
}

export function mountCardFaceStep({root,user,api,english=false,isCurrent=()=>true,onUser=()=>{},notify=()=>{}}){
  const q=selector=>root.querySelector(selector),canvas=q('[data-face-canvas]'),status=q('.card-face-status'),file=q('[data-portrait-file]');
  const signature=q('#card-signature'),candidateBar=q('.card-face-candidate'),consent=q('.card-face-consent'),consentBox=q('[data-portrait-consent]');
  const uploadButton=q('[data-portrait-upload]'),aiButton=q('[data-portrait-ai]'),localButton=q('[data-portrait-local]'),removeButton=q('[data-portrait-remove]');
  const adjust=q('.card-face-adjust'),brightness=q('[data-portrait-brightness]'),contrast=q('[data-portrait-contrast]'),background=q('[data-portrait-background]');
  let person=user,figure=null,figureSource='',candidate=null,photo=null,busy=false,disposed=false,frame=0,drawing=false;
  const alive=()=>!disposed&&isCurrent()&&root.isConnected;
  const say=(message='')=>{if(alive())status.textContent=message?t(message):'';};
  function paint(){
    frame=0;if(!alive())return;
    const author=previewAuthor(person,signature.value.trim(),location.origin),compact=canvas.getBoundingClientRect().width<480;
    drawPortraitFace(canvas,faceProfile(author,english),{portrait:candidate?.canvas||figure,qr:qrRows(author.profileUrl||location.origin+'/'),compact});
  }
  const repaint=()=>{if(!frame)frame=requestAnimationFrame(paint);};
  function loadFigure(){
    const sources=[person.portraitUrl,person.avatarUrl].filter(Boolean),key=sources.join('|')+'|'+person.name;
    if(key===figureSource)return;figureSource=key;
    const next=()=>{
      const source=sources.shift();
      if(!source){figure=initialPortrait(person.name);repaint();return;}
      const image=new Image();image.onload=()=>{if(figureSource!==key||!alive())return;figure=image;repaint();};image.onerror=()=>{if(figureSource===key)next();};image.src=source;
    };
    next();
  }
  const submit=root.querySelector('button[type="submit"]');
  function controls(){
    uploadButton.textContent=t(photo||person.portraitUrl?'换一张照片':'上传照片');
    removeButton.hidden=!person.portraitUrl||!!candidate;candidateBar.hidden=!candidate;adjust.hidden=!candidate;
    consent.hidden=!drawing;consentBox.disabled=busy;adjust.disabled=busy;
    for(const button of [uploadButton,removeButton,...candidateBar.querySelectorAll('button')])button.disabled=busy;
    aiButton.disabled=busy||!drawing||!photo;localButton.disabled=busy||!photo;
    aiButton.textContent=t(candidate?.kind==='ai'?'再画一张':'AI 画成黑白卡通');
    q('[data-portrait-kind]').textContent=t(candidate?.kind==='ai'?'当前预览：AI 生成的黑白卡通':'当前预览：本地黑白照片（非 AI 卡通）');
    if(submit)submit.disabled=busy;
  }
  const setBusy=value=>{busy=value;if(alive())controls();};
  function accept(next){person={...person,...next};onUser(next);loadFigure();controls();repaint();}
  function tone(){
    if(!candidate)return;
    candidate.canvas=tonePortraitCanvas(candidate.base,{brightness:brightness.value,contrast:contrast.value});
    q('[data-brightness-value]').value=brightness.value;q('[data-contrast-value]').value=contrast.value+'%';repaint();
  }
  async function preview(source,kind,{reset=true}={}){
    const prepared=await preparePortrait(source,{removeBackground:background.checked});
    if(!alive())return;
    if(reset){brightness.value='0';contrast.value='100';}
    candidate={source,kind,base:prepared.canvas,canvas:prepared.canvas};tone();controls();say('这是预览，点「用这张」后才会保存。');
  }
  function clearCandidate(){candidate=null;photo=null;consentBox.checked=false;}
  async function store(){
    if(!candidate)return;
    say('正在保存形象…');
    const form=new FormData();form.set('portrait',new File([await portraitCanvasBlob(candidate.canvas)],'portrait.png',{type:'image/png'}));
    const result=await api('/api/me/portrait',{method:'POST',body:form,signal:AbortSignal.timeout(30000)});
    if(!alive()){onUser(result.user);return;}
    clearCandidate();figureSource='';accept(result.user);say('');notify(t('形象已更新。'));
  }
  async function capabilities(){
    let portrait;
    try{portrait=(await api('/api/ai/capabilities',{signal:AbortSignal.timeout(10000)}))?.capabilities?.portrait;}catch{/* Fail closed, with local processing still available. */}
    if(!alive())return;
    drawing=!!portrait?.enabled&&portrait.remaining>0;
    q('[data-portrait-availability]').textContent=t(drawing?'选好照片后，点击 AI 按钮生成黑白卡通，再调整明暗。':portrait?.enabled?'今天的 AI 次数用完了，仍可用本地黑白处理。':'AI 卡通暂不可用，可先用本地黑白处理。');controls();
  }
  async function draw(){
    if(!photo||!drawing)return;
    if(!consentBox.checked){say('先勾选上面这句说明。');consentBox.focus();return;}
    say('正在画，大约半分钟…');
    try{
      const form=new FormData();form.set('photo',new File([await shrinkPhoto(photo)],'photo.jpg',{type:'image/jpeg'}));form.set('consent','1');
      if(!alive())return;
      const {image}=await api('/api/ai/portrait',{method:'POST',body:form,signal:AbortSignal.timeout(150000)});
      if(!alive())return;
      const bytes=Uint8Array.from(atob(image.base64),char=>char.charCodeAt(0));
      await preview(new Blob([bytes],{type:image.mime}),'ai');
    }catch(error){
      say(error?.code==='AI_LIMIT'?'今天的 AI 次数用完了，仍可用本地黑白处理。':'AI 生成未完成，已保留当前预览。可重试或使用本地黑白处理。');
    }finally{await capabilities();}
  }
  async function run(task){
    if(busy||!alive())return;setBusy(true);
    try{await task();}
    catch(error){say(/^IMAGE_/.test(error?.message||'')?'这张图片无法读取，请换一张。':error?.message||'这张图片无法读取，请换一张。');}
    finally{setBusy(false);}
  }
  uploadButton.addEventListener('click',()=>file.click());
  aiButton.addEventListener('click',()=>run(draw));
  localButton.addEventListener('click',()=>run(()=>preview(photo,'local')));
  file.addEventListener('change',()=>{
    const chosen=file.files?.[0];file.value='';if(!chosen||busy)return;
    const problem=portraitFileError(chosen);if(problem){say(problem);return;}
    run(async()=>{
      say('正在处理图片…');
      await preview(chosen,'local');
      if(!alive())return;photo=chosen;consentBox.checked=false;controls();
    });
  });
  for(const input of [brightness,contrast])input.addEventListener('input',()=>{if(!busy)tone();});
  background.addEventListener('change',()=>run(async()=>{
    if(!candidate)return;
    try{await preview(candidate.source,candidate.kind,{reset:false});}
    catch(error){background.checked=!background.checked;throw error;}
  }));
  q('[data-portrait-reset]').addEventListener('click',()=>run(async()=>{
    if(!candidate)return;const previous=background.checked;background.checked=true;
    try{await preview(candidate.source,candidate.kind);}
    catch(error){background.checked=previous;throw error;}
  }));
  q('[data-candidate-use]').addEventListener('click',()=>run(store));
  q('[data-candidate-drop]').addEventListener('click',()=>{clearCandidate();say('');controls();repaint();});
  removeButton.addEventListener('click',()=>run(async()=>{
    const result=await api('/api/me/profile',{method:'POST',body:{portrait:null},signal:AbortSignal.timeout(30000)});
    if(!alive()){onUser(result.user);return;}
    figureSource='';accept(result.user);notify(t('形象已去掉。'));
  }));
  signature.addEventListener('input',repaint);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(repaint):null;observer?.observe(canvas);
  capabilities();loadFigure();controls();repaint();
  return {
    canSubmit(){
      if(!alive()||busy)return false;
      if(candidate){say('先点「用这张」保存形象，或点「不用了」保留原图。');q('[data-candidate-use]').focus();return false;}
      return true;
    },
    update(next){person={...person,...next};loadFigure();controls();repaint();},
    dispose(){disposed=true;clearCandidate();observer?.disconnect();if(frame)cancelAnimationFrame(frame);},
  };
}
