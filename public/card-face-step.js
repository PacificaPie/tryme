// The second step of making a card. AI redraws and local photo processing are
// distinct choices; both are adjusted in the browser and explicitly accepted.
import { t, registerMessages } from './i18n.js';
import { cleanCardFace } from './lit-city/data.js';
import { drawPortraitFace, faceProfile, initialPortrait, qrRows } from './lit-city/portrait-face.js';
import { mountPortraitLight } from './lit-city/portrait-light.js';
import { portraitFileError, preparePortrait, shrinkPhoto, tonePortraitCanvas, portraitCanvasBlob } from './portrait-prep.js';

registerMessages({
  '名片正面预览':'Preview of the front of your card',
  '形象':'Portrait', '上传照片':'Upload a photo', '换一张照片':'Use another photo', '去掉':'Remove',
  '选一张照片，做成你的名片形象。':'Choose a photo for your card portrait.',
  'AI 卡通':'AI cartoon', '再画一张':'Draw another',
  '黑白照片':'Black-and-white photo',
  '正在检查 AI 可用状态…':'Checking AI availability…',
  'AI 卡通暂不可用。':'AI cartoons are currently unavailable.',
  '今天的 AI 次数已用完。':'No AI drawings left today.',
  '请先同意照片使用说明。':'Please agree to the photo use notice first.',
  '一句话':'One line', '写一句印在名片上的话':'A line printed on your card',
  '同意将照片发送给第三方模型生成形象。每次选图可生成一次，平台不保存原图。':'I agree to send this photo to a third-party model. One portrait per selection. TryMe does not keep the original.',
  '调整形象':'Adjust the portrait', '亮度':'Brightness', '对比度':'Contrast', '简单去背景':'Remove simple background',
  '恢复默认调整':'Reset adjustments', '保存形象':'Save portrait', '取消':'Cancel',
  '正在处理图片…':'Preparing the picture…', '正在保存形象…':'Saving the portrait…', '正在画，大约半分钟…':'Drawing, about half a minute…',
  '形象已更新。':'Portrait updated.', '形象已去掉。':'Portrait removed.',
  '请先保存或取消这次形象调整。':'Save or cancel your portrait changes to continue.',
  '生成失败，请重试。':'Could not create the cartoon. Please try again.',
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
    <p class="card-face-hint">${t('选一张照片，做成你的名片形象。')}</p>
    <div class="card-face-actions"><button type="button" class="button small primary" data-portrait-upload>${t('上传照片')}</button><button type="button" class="button small quiet" data-portrait-remove hidden>${t('去掉')}</button><input type="file" accept="image/png,image/jpeg,image/webp" hidden data-portrait-file></div>
    <canvas class="photo-source" width="124" height="124" hidden aria-hidden="true"></canvas>
    <p class="card-face-hint" data-portrait-availability hidden role="status">${t('正在检查 AI 可用状态…')}</p>
    <label class="card-face-consent" hidden><input type="checkbox" data-portrait-consent><span>${t('同意将照片发送给第三方模型生成形象。每次选图可生成一次，平台不保存原图。')}</span></label>
    <div class="card-face-actions" data-photo-options hidden><button type="button" class="button small" data-portrait-ai disabled>${t('AI 卡通')}</button><button type="button" class="button small" data-portrait-local disabled>${t('黑白照片')}</button></div>
    <fieldset class="card-face-adjust" hidden><legend>${t('调整形象')}</legend>
      <p class="card-face-kind" data-portrait-kind></p>
      <label for="portrait-brightness">${t('亮度')} <output for="portrait-brightness" data-brightness-value>0</output></label><input id="portrait-brightness" data-portrait-brightness type="range" min="-50" max="50" value="0">
      <label for="portrait-contrast">${t('对比度')} <output for="portrait-contrast" data-contrast-value>100%</output></label><input id="portrait-contrast" data-portrait-contrast type="range" min="50" max="180" value="100">
      <label class="card-face-consent"><input type="checkbox" data-portrait-background checked><span>${t('简单去背景')}</span></label>
      <button type="button" class="button small quiet" data-portrait-reset>${t('恢复默认调整')}</button>
    </fieldset>
    <div class="card-face-candidate" hidden><button type="button" class="button small primary" data-candidate-use>${t('保存形象')}</button><button type="button" class="button small quiet" data-candidate-drop>${t('取消')}</button></div>
    <p class="card-face-status" role="status" aria-live="polite"></p></div>${person}
    <div class="field"><label for="card-signature">${t('一句话')}</label><input id="card-signature" name="signature" maxlength="80" value="${escape(signature)}" placeholder="${t('写一句印在名片上的话')}"></div></div></section>`;
}

export function mountCardFaceStep({root,user,api,english=false,isCurrent=()=>true,onUser=()=>{},notify=()=>{}}){
  const q=selector=>root.querySelector(selector),canvas=q('[data-face-canvas]'),status=q('.card-face-status'),file=q('[data-portrait-file]');
  const removeLight=mountPortraitLight(canvas);
  const signature=q('#card-signature'),candidateBar=q('.card-face-candidate'),consentBox=q('[data-portrait-consent]'),consent=consentBox.closest('.card-face-consent');
  const uploadButton=q('[data-portrait-upload]'),aiButton=q('[data-portrait-ai]'),localButton=q('[data-portrait-local]'),removeButton=q('[data-portrait-remove]');
  const adjust=q('.card-face-adjust'),brightness=q('[data-portrait-brightness]'),contrast=q('[data-portrait-contrast]'),background=q('[data-portrait-background]');
  let person=user,figure=null,figureSource='',candidate=null,photo=null,busy=false,disposed=false,frame=0,drawing=false;
  const alive=()=>!disposed&&isCurrent()&&root.isConnected;
  const say=(message='')=>{if(alive())status.textContent=message?t(message):'';};
  function paint(){
    frame=0;if(!alive())return;
    const author=previewAuthor(person,signature.value.trim(),location.origin),compact=canvas.getBoundingClientRect().width<480;
    drawPortraitFace(canvas,faceProfile(author,english),{portrait:candidate?.canvas||figure,qr:qrRows(author.profileUrl),compact});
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
    const choosing=!!photo&&!candidate;
    q('.photo-source').hidden=!choosing;
    q('[data-photo-options]').hidden=!choosing;
    q('[data-portrait-availability]').hidden=!choosing||drawing;
    consent.hidden=!choosing||!drawing;consentBox.disabled=busy;adjust.disabled=busy;
    for(const button of [uploadButton,removeButton,...candidateBar.querySelectorAll('button')])button.disabled=busy;
    aiButton.disabled=busy||!drawing||!photo;localButton.disabled=aiButton.disabled;
    aiButton.textContent=t('AI 卡通');
    q('[data-portrait-kind]').textContent=t(candidate?.kind==='ai'?'AI 卡通':'黑白照片');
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
    candidate={source,kind,base:prepared.canvas,canvas:prepared.canvas};tone();controls();say('');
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
    const availability=q('[data-portrait-availability]');
    availability.textContent=drawing?'':t(portrait?.enabled?'今天的 AI 次数已用完。':'AI 卡通暂不可用。');availability.hidden=drawing;controls();
  }
  async function draw(kind){
    if(!photo||candidate||!drawing)return;
    if(!consentBox.checked){say('请先同意照片使用说明。');consentBox.focus();return;}
    say('正在画，大约半分钟…');
    try{
      const form=new FormData();form.set('photo',new File([await shrinkPhoto(photo)],'photo.jpg',{type:'image/jpeg'}));form.set('consent','1');form.set('style',kind==='ai'?'cartoon':'mono');
      if(!alive())return;
      const {image}=await api('/api/ai/portrait',{method:'POST',body:form,signal:AbortSignal.timeout(150000)});
      if(!alive())return;
      const bytes=Uint8Array.from(atob(image.base64),char=>char.charCodeAt(0));
      await preview(new Blob([bytes],{type:image.mime}),kind);
    }catch(error){
      say(error?.code==='AI_LIMIT'?'今天的 AI 次数已用完。':'生成失败，请重试。');
    }finally{await capabilities();}
  }
  async function run(task){
    if(busy||!alive())return;setBusy(true);
    try{await task();}
    catch(error){say(/^IMAGE_/.test(error?.message||'')?'这张图片无法读取，请换一张。':error?.message||'这张图片无法读取，请换一张。');}
    finally{setBusy(false);}
  }
  uploadButton.addEventListener('click',()=>file.click());
  aiButton.addEventListener('click',()=>run(()=>draw('ai')));
  localButton.addEventListener('click',()=>run(()=>draw('mono')));
  file.addEventListener('change',()=>{
    const chosen=file.files?.[0];file.value='';if(!chosen||busy)return;
    const problem=portraitFileError(chosen);if(problem){say(problem);return;}
    run(async()=>{
      say('正在处理图片…');
      const thumb=await preparePortrait(chosen,{removeBackground:false});
      if(!alive())return;
      q('.photo-source').getContext('2d').drawImage(thumb.canvas,0,0,124,124);
      candidate=null;photo=chosen;consentBox.checked=false;controls();repaint();say('');
      q('[data-portrait-availability]').textContent=t('正在检查 AI 可用状态…');
      await capabilities();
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
      if(candidate){say('请先保存或取消这次形象调整。');q('[data-candidate-use]').focus();return false;}
      return true;
    },
    update(next){person={...person,...next};loadFigure();controls();repaint();},
    dispose(){disposed=true;removeLight();clearCandidate();observer?.disconnect();if(frame)cancelAnimationFrame(frame);},
  };
}
