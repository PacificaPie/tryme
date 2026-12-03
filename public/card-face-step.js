// The second step of making a card: the creator sees the portrait face with
// their real numbers while choosing the picture and the one line printed on it.
import { t, registerMessages } from './i18n.js';
import { cleanCardFace } from './lit-city/data.js';
import { drawPortraitFace, faceProfile, initialPortrait, qrRows } from './lit-city/portrait-face.js';
import { portraitFileError, preparePortrait, shrinkPhoto } from './portrait-prep.js';

registerMessages({
  '名片正面预览':'Preview of the front of your card',
  '形象':'Portrait', '上传照片':'Upload a photo', '换一张照片':'Use another photo', '去掉':'Remove',
  '上传照片，画成卡通':'Upload a photo, draw a cartoon', '直接用照片':'Use the photo as it is', '先勾选上面这句说明。':'Tick the note above first.',
  '一句话':'One line', '写一句印在名片上的话':'A line printed on your card',
  '照片会发给第三方模型用于画像，平台不保存原图。':'The photo is sent to a third-party model to draw the portrait. The original is not kept.',
  '用这张':'Use this one', '再来一张':'Draw another', '不用了':'Discard',
  '正在处理图片…':'Preparing the picture…', '正在保存形象…':'Saving the portrait…', '正在画，大约半分钟…':'Drawing, about half a minute…',
  '形象已更新。':'Portrait updated.', '形象已去掉。':'Portrait removed.',
  '这是预览，点「用这张」后才会保存。':'This is a preview. Choose “Use this one” to save it.',
  '先点「用这张」保存形象，或点「不用了」保留原图。':'Choose “Use this one” to save the portrait, or “Discard” to keep the original.',
  '这张图片无法读取，请换一张。':'This image could not be read. Choose another image.',
  '请上传 PNG、JPG 或 WebP 图片。':'Choose a PNG, JPG or WebP image.', '图片不能超过 12 MiB。':'Images must be no larger than 12 MiB.',
  '今天的次数用完了，明天再来，或者直接用照片。':'No drawings left today. Come back tomorrow, or use the photo as it is.',
});

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// What the face prints for this person before a card is saved.
export function previewAuthor(user,signature,origin){
  return {name:user.name||'',headline:user.headline||'',bio:user.bio||'',signature:signature||'',avatarUrl:user.avatarUrl||'',
    ...cleanCardFace({latin:user.latinName,serial:user.serial,since:user.since,stats:user.stats,portraitUrl:user.portraitUrl,profileUrl:user.profileUrl},origin)};
}

export function cardFaceStepMarkup({signature='',person=''}={}){
  return `<section class="card-face-maker"><div class="card-face-preview"><canvas data-face-canvas width="1600" height="1013" role="img" aria-label="${t('名片正面预览')}"></canvas></div>
    <div class="card-face-tools"><div class="card-face-portrait"><strong>${t('形象')}</strong><div class="card-face-actions"><button type="button" class="button small primary" data-portrait-ai hidden>${t('上传照片，画成卡通')}</button><button type="button" class="button small" data-portrait-upload>${t('上传照片')}</button><button type="button" class="button small quiet" data-portrait-remove hidden>${t('去掉')}</button><input type="file" accept="image/png,image/jpeg,image/webp" hidden data-portrait-file></div>
    <label class="card-face-consent" hidden><input type="checkbox" data-portrait-consent><span>${t('照片会发给第三方模型用于画像，平台不保存原图。')}</span></label>
    <div class="card-face-candidate" hidden><button type="button" class="button small primary" data-candidate-use>${t('用这张')}</button><button type="button" class="button small" data-candidate-again>${t('再来一张')}</button><button type="button" class="button small quiet" data-candidate-drop>${t('不用了')}</button></div>
    <p class="card-face-status" role="status" aria-live="polite"></p></div>${person}
    <div class="field"><label for="card-signature">${t('一句话')}</label><input id="card-signature" name="signature" maxlength="80" value="${escape(signature)}" placeholder="${t('写一句印在名片上的话')}"></div></div></section>`;
}

export function mountCardFaceStep({root,user,api,english=false,isCurrent=()=>true,onUser=()=>{},notify=()=>{}}){
  const q=selector=>root.querySelector(selector),canvas=q('[data-face-canvas]'),status=q('.card-face-status'),file=q('[data-portrait-file]');
  const signature=q('#card-signature'),candidateBar=q('.card-face-candidate'),consent=q('.card-face-consent'),consentBox=q('[data-portrait-consent]');
  const uploadButton=q('[data-portrait-upload]'),aiButton=q('[data-portrait-ai]'),removeButton=q('[data-portrait-remove]');
  let person=user,figure=null,figureSource='',candidate=null,photo=null,mode='upload',busy=false,disposed=false,frame=0,drawing=false;
  const alive=()=>!disposed&&isCurrent()&&root.isConnected;
  const say=(message='')=>{if(alive())status.textContent=message?t(message):'';};
  function paint(){
    frame=0;if(!alive())return;
    const author=previewAuthor(person,signature.value.trim(),location.origin),compact=canvas.getBoundingClientRect().width<480;
    drawPortraitFace(canvas,faceProfile(author,english),{portrait:candidate?.canvas||figure,qr:qrRows(author.profileUrl||location.origin+'/'),compact});
  }
  const repaint=()=>{if(!frame)frame=requestAnimationFrame(paint);};
  // The saved portrait, else the avatar, else the first character of the name.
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
    // The intended way in: a photo is drawn as a cartoon first, then dotted. Where drawing is available it is the
    // first button, and using the photo as it is becomes the plain alternative beside it.
    uploadButton.textContent=t(drawing?'直接用照片':person.portraitUrl?'换一张照片':'上传照片');
    removeButton.hidden=!person.portraitUrl||!!candidate;candidateBar.hidden=!candidate;
    // Only a drawing can be drawn again; a prepared photo is used or dropped.
    q('[data-candidate-again]').hidden=mode!=='ai';
    for(const button of [uploadButton,aiButton,removeButton,...candidateBar.querySelectorAll('button')])button.disabled=busy;
    // The preview is generated from the saved profile, so it waits for a save in flight.
    if(submit)submit.disabled=busy;
  }
  const setBusy=value=>{busy=value;if(alive())controls();};
  function accept(next){person={...person,...next};onUser(next);loadFigure();controls();repaint();}
  async function store(blob){
    say('正在保存形象…');
    const form=new FormData();form.set('portrait',new File([blob],'portrait.png',{type:'image/png'}));
    const result=await api('/api/me/portrait',{method:'POST',body:form,signal:AbortSignal.timeout(30000)});
    // The portrait is saved whether or not this step is still on screen: the page must know.
    if(!alive()){onUser(result.user);return;}
    candidate=null;figureSource='';accept(result.user);say('');notify(t('形象已更新。'));
  }
  async function draw(){
    say('正在画，大约半分钟…');
    const form=new FormData();form.set('photo',new File([await shrinkPhoto(photo)],'photo.jpg',{type:'image/jpeg'}));form.set('consent','1');
    const {image}=await api('/api/ai/portrait',{method:'POST',body:form,signal:AbortSignal.timeout(150000)});
    const bytes=Uint8Array.from(atob(image.base64),char=>char.charCodeAt(0));
    candidate=await preparePortrait(new Blob([bytes],{type:image.mime}));
    if(!alive())return;say('这是预览，点「用这张」后才会保存。');controls();repaint();
  }
  async function run(task){
    if(busy)return;setBusy(true);
    try{await task();}
    catch(error){if(alive())status.textContent=error?.code==='AI_LIMIT'?t('今天的次数用完了，明天再来，或者直接用照片。'):/^IMAGE_/.test(error?.message||'')?t('这张图片无法读取，请换一张。'):t(error?.message||'这张图片无法读取，请换一张。');}
    finally{setBusy(false);}
  }
  uploadButton.addEventListener('click',()=>{mode='upload';file.click();});
  // The photo leaves the browser for a third-party model, so the note beside it is agreed to first.
  aiButton.addEventListener('click',()=>{if(!consentBox.checked){say('先勾选上面这句说明。');consentBox.focus?.();return;}mode='ai';file.click();});
  consentBox.addEventListener('change',()=>{if(consentBox.checked&&!busy)say('');});
  file.addEventListener('change',()=>{
    const chosen=file.files?.[0];file.value='';if(!chosen)return;
    const problem=portraitFileError(chosen);if(problem){say(problem);return;}
    if(mode==='ai'){photo=chosen;run(draw);return;}
    // The prepared picture is shown on the card first; nothing is saved until it is accepted.
    run(async()=>{say('正在处理图片…');const prepared=await preparePortrait(chosen);if(!alive())return;candidate=prepared;say('这是预览，点「用这张」后才会保存。');controls();repaint();});
  });
  q('[data-candidate-use]').addEventListener('click',()=>run(()=>store(candidate.blob)));
  q('[data-candidate-again]').addEventListener('click',()=>run(draw));
  q('[data-candidate-drop]').addEventListener('click',()=>{candidate=null;photo=null;say('');controls();repaint();});
  removeButton.addEventListener('click',()=>run(async()=>{
    const result=await api('/api/me/profile',{method:'POST',body:{portrait:null},signal:AbortSignal.timeout(30000)});
    if(!alive()){onUser(result.user);return;}
    figureSource='';accept(result.user);notify(t('形象已去掉。'));
  }));
  signature.addEventListener('input',repaint);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(repaint):null;observer?.observe(canvas);
  // The drawing entry only exists when the site has it switched on and today's allowance is not used up.
  api('/api/ai/capabilities').then(result=>{
    const portrait=result?.capabilities?.portrait;if(!alive()||!portrait?.enabled||!(portrait.remaining>0))return;
    drawing=true;aiButton.hidden=false;consent.hidden=false;controls();
  }).catch(()=>{});
  loadFigure();controls();repaint();
  return {
    canSubmit(){
      if(!alive()||busy)return false;
      if(candidate){say('先点「用这张」保存形象，或点「不用了」保留原图。');q('[data-candidate-use]').focus();return false;}
      return true;
    },
    update(next){person={...person,...next};loadFigure();controls();repaint();},
    dispose(){disposed=true;observer?.disconnect();if(frame)cancelAnimationFrame(frame);},
  };
}
