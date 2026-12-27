// Creator-approved cover suggestions, drawn only when asked and never the cover until the creator accepts.
// Each draw takes turns: a screenshot of the work (with its name and description), then the work's text alone.
// The model draws a background; cover-title.js lays the work's current name over it.
// (The description is filled from the work itself by publish-desc.js; the old "polish this" button is gone.)
import { t, registerMessages } from './i18n.js';
import { createCoverSuggestionController } from './publish-cover-ai.js';
import { composeCover, GAME_TITLE_LAYOUT, PHONE_TITLE_LAYOUT } from './cover-title.js';
import { workMaterial, materialIsEmpty } from './work-material.js';
import {COVER_MAX_BYTES} from './cover-rules.js';
export {COVER_MAX_BYTES};

const NEEDS_TEXT='先写一句介绍，AI 才知道画什么';
// As much of a file as the one-line description reads (publish-desc.js).
const MATERIAL_READ_BYTES=2_000_000;

registerMessages({
  '不用了':'Discard',
  'AI 做一张封面':'Draw a cover with AI', '用这张':'Use this one', '再来一张':'Draw another',
  '正在画，大约半分钟…':'Drawing, about half a minute…', 'AI 画的封面':'Cover drawn by AI',
  '没有选好的封面时，我们会先为你画一张。喜欢再采用，也可以上传自己的图片或跳过。':'We will draw a cover if you have not chosen one. Use it if you like it, upload your own, or skip.',
  '根据作品介绍绘制的主题插画，请确认是否符合你的作品。':'A thematic illustration based on your work description. Check that it fits your work.',
  '参考作品画面绘制，喜欢的话就用这张。':'Drawn from your work image. Use it if you like it.',
  '上次生成未能恢复。你可以重新生成、上传封面或先跳过。':'The previous result could not be restored. Draw another, upload a cover, or skip.',
  '作品画面已更换，需要的话可以重新生成。':'The work image changed. You can draw a new cover.',
  '暂时无法生成封面。你可以上传图片或先跳过。':'Cover generation is unavailable. Upload an image or skip.',
  '今天的封面名额用完了。你可以上传图片或先跳过。':'No cover generations remain today. Upload an image or skip.',
  '封面没有生成成功。可以重试、上传图片或先跳过。':'The cover did not finish. Try again, upload an image, or skip.',
  '这次生成已发起，可重新生成或选择其他封面':'This generation was already requested. Draw another or choose another cover',
  [NEEDS_TEXT]:'Add a one-line description so the AI knows what to draw',
});

export const PAGE_TEXT_MAX=6000;
// The visible words of a page, for the model to read. Scripts, styles and markup are dropped.
export function pageTextFromHTML(html){
  return String(html??'').replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' ')
    .replace(/&nbsp;|&#160;/gi,' ').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&amp;/gi,'&')
    .replace(/\s+/g,' ').trim().slice(0,PAGE_TEXT_MAX);
}

// A cover may be at most 4 MiB; a drawn one can come back larger. It is re-encoded, then made
// smaller, until it fits, so accepting it never ends in a size error the creator did not cause.
export async function fitCoverFile(file,{limit=COVER_MAX_BYTES,decode=source=>createImageBitmap(source),createCanvas=()=>document.createElement('canvas')}={}){
  if(file.size<=limit)return file;
  const image=await decode(file);
  try{
    for(const [scale,quality] of [[1,.9],[1,.8],[.8,.8],[.6,.75],[.45,.7]]){
      const canvas=createCanvas();canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      if(blob&&blob.size<=limit)return new File([blob],'ai-cover.jpg',{type:'image/jpeg'});
    }
  }finally{image.close?.();}
  throw Error('AI_BAD_OUTPUT');
}

export function publishAiCoverMarkup(){
  return `<div id="publish-ai-cover" class="publish-ai" hidden><p>${t('没有选好的封面时，我们会先为你画一张。喜欢再采用，也可以上传自己的图片或跳过。')}</p><button type="button" class="button small" data-ai-run>${t('AI 做一张封面')}</button><div class="publish-ai-result" hidden><img data-ai-image alt="${t('AI 画的封面')}"><div class="publish-ai-actions"><button type="button" class="button small primary" data-ai-use>${t('用这张')}</button><button type="button" class="button small" data-ai-again>${t('再来一张')}</button><button type="button" class="button small quiet" data-ai-drop>${t('不用了')}</button></div></div><p class="publish-ai-status" role="status" aria-live="polite"></p></div>`;
}

// The first picture is drawn from the work's text; the next shows a screenshot of it, and after that each one is
// drawn the other way from the one before.
export const nextCoverMode=previousBasis=>previousBasis==='description'?'screenshot':'description';

// api: the page's signed-in request helper. getFile: the chosen HTML file, if any.
// getCoverSource: a screenshot of the work (a Blob) or null, asked for only when a draw uses it.
// getLink: the work's address when it is a link, read by the server for a text-only draw. applyCover: takes the accepted File.
// onCover: when given, the page shows the cover suggestion itself (the publish page's cover slot);
// the helper block stays hidden and every change is reported as {offer,canDraw,busy,interactive,file,basis,status}.
export function mountPublishAi(form,{api,getCategory=()=>form.elements.category?.value||'',phoneOnly=()=>false,getFile=()=>null,getLink=()=>'',compose=composeCover,getCoverSource=async()=>null,applyCover=()=>{},isCurrent=()=>true,fitCover=fitCoverFile,getCoverContext=null,savedCovers={},persistCovers=()=>{},restoreCover=async()=>null,onCover=null}){
  const coverRoot=form.querySelector('#publish-ai-cover');
  if(!coverRoot)return {refresh(){},dispose(){}};
  let disposed=false;const alive=()=>!disposed&&isCurrent()&&form.isConnected,urls=new Set();
  const q=selector=>coverRoot.querySelector(selector),result=q('.publish-ai-result'),status=q('.publish-ai-status');
  const manualKey=crypto.randomUUID();
  // A website mockup cannot become game artwork by changing its title.
  // Separate cached candidates and invalidate in-flight results on a category switch.
  const context=()=>{
    const source=getCoverContext?.()||{key:manualKey,draftId:manualKey,active:true,choice:'manual'};
    return source.key?{...source,key:JSON.stringify([source.key,getCategory(),...(phoneOnly()?['portrait']:[])])}:source;
  };
  const currentName=()=>form.elements.name.value.trim().slice(0,80);
  let last=null,background=null,backgroundName=null,backgroundCategory=null,titled=null,titledFor=null,titledURL='',composing=0,nameTimer=null;
  const cover=createCoverSuggestionController({
    getContext:context,saved:savedCovers,persist:persistCovers,restore:restoreCover,
    async generate(snapshot){
      const signal=AbortSignal.timeout(150000),category=getCategory(),name=currentName(),desc=form.elements.desc.value.trim().slice(0,500);
      const stale=()=>{if(!alive()||!snapshot.isCurrent())throw Error('STALE');};
      let source=null,shotTried=false;
      const takeShot=async()=>{shotTried=true;try{source=await getCoverSource(signal)||null;}catch{source=null;}stale();return source;};
      // The work's text: its address for a link (the server reads it), else what the file says. Null when there is not enough.
      const readText=async()=>{
        if(!name)return null;
        if(category==='game'&&desc)return {};
        const link=getLink()||'';if(link)return {url:link};
        const input=getFile();let material=null;
        if(input?.slice)try{material=workMaterial(await input.slice(0,MATERIAL_READ_BYTES).text());}catch{material=null;}
        stale();
        if(material&&!materialIsEmpty(material))return {material};
        return desc?{}:null;
      };
      // One mode per draw; one that cannot run this time hands over to the other, and with neither nothing is spent.
      let mode=nextCoverMode(snapshot.previousBasis),text=null;
      if(mode==='screenshot'&&!await takeShot())mode='description';
      if(mode==='description'){
        text=await readText();
        if(!text){if(!shotTried&&await takeShot())mode='screenshot';else throw Object.assign(Error('AI_CONTEXT_REQUIRED'),{code:'AI_CONTEXT_REQUIRED'});}
      }
      const body=new FormData();
      body.set('name',name);body.set('desc',desc);body.set('category',category);if(phoneOnly())body.set('aspect','portrait');
      if(mode==='screenshot')body.set('image',new File([source],'source',{type:source.type||'image/png'}));
      else{
        body.set('mode','text');
        if(text.url)body.set('url',text.url);else if(text.material)body.set('material',JSON.stringify(text.material));
      }
      stale();
      const answer=await api('/api/ai/cover',{method:'POST',headers:{'Idempotency-Key':snapshot.requestId},body,signal});
      const image=answer.image;
      const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[image?.mime];
      if(!extension)throw Error('AI_BAD_OUTPUT');
      const bytes=Uint8Array.from(atob(image.base64),char=>char.charCodeAt(0));
      // Kept as drawn, without a title: the title is added for showing and again on accepting, with the name at that time.
      return {file:new File([bytes],'ai-cover.'+extension,{type:image.mime}),basis:mode};
    },
    onChange(state){last=state;retitle();render();},
  });
  // The picture shown is the background with the current name on it. A failed composition shows the background as it is.
  const titleOf=(file,name,category)=>Promise.resolve().then(()=>compose(file,name,{fit:fitCover,layout:category==='game'?(phoneOnly()?PHONE_TITLE_LAYOUT:GAME_TITLE_LAYOUT):undefined})).catch(()=>fitCover(file));
  // titledFor: the background, category and name the shown picture was made from (a newer one may still be on its way).
  function show(file,made=null){
    if(titledURL){URL.revokeObjectURL(titledURL);urls.delete(titledURL);}
    titled=file;titledFor=made;titledURL=file?URL.createObjectURL(file):'';
    if(titledURL){urls.add(titledURL);q('[data-ai-image]').src=titledURL;}
  }
  function retitle(){
    const file=last?.file||null,name=currentName(),category=getCategory();
    if(file===background&&name===backgroundName&&category===backgroundCategory)return;
    background=file;backgroundName=name;backgroundCategory=category;const token=++composing;
    if(!file){show(null);return;}
    titleOf(file,name,category).then(made=>{if(token!==composing||!alive())return;show(made,{file,name,category});render();},()=>{if(token!==composing||!alive())return;show(null);render();});
  }
  function render(){
    if(!alive()||!last)return;
    const {record,file,busy,available}=last,picture=file?titledURL:'';
    const state=context(),interactive=Boolean(state.active&&state.key&&!state.pending);
    coverRoot.hidden=Boolean(onCover);coverRoot.inert=Boolean(state.pending);
    result.hidden=!picture;q('[data-ai-run]').hidden=Boolean(picture);
    for(const button of coverRoot.querySelectorAll('button'))button.disabled=busy||!interactive;
    const canDraw=available?.enabled&&available.remaining>0;
    q('[data-ai-run]').disabled=q('[data-ai-again]').disabled=busy||!interactive||!canDraw;
    status.textContent=t(busy?'正在画，大约半分钟…':record?.error==='AI_CONTEXT_REQUIRED'?NEEDS_TEXT:record?.error==='AI_LIMIT'||available?.enabled&&available.remaining<=0&&!file?'今天的封面名额用完了。你可以上传图片或先跳过。':
      record?.error?'封面没有生成成功。可以重试、上传图片或先跳过。':record?.status==='interrupted'?'上次生成未能恢复。你可以重新生成、上传封面或先跳过。':record?.status==='stale'?'作品画面已更换，需要的话可以重新生成。':
      file?(record.basis==='description'?'根据作品介绍绘制的主题插画，请确认是否符合你的作品。':'参考作品画面绘制，喜欢的话就用这张。'):available&&!available.enabled?'暂时无法生成封面。你可以上传图片或先跳过。':'');
    // Unavailable generation offers nothing on the page, so it says nothing there either.
    const offer=Boolean(available?.enabled);
    onCover?.({offer,canDraw:Boolean(!busy&&interactive&&canDraw),busy:Boolean(busy),interactive,file:picture||null,basis:picture?record?.basis||'':'',status:offer?status.textContent:''});
  }
  const nameField=form.elements.name,categoryField=form.elements.category;
  categoryField?.addEventListener?.('change',cover.sync);
  const onName=()=>{clearTimeout(nameTimer);nameTimer=setTimeout(()=>{nameTimer=null;if(alive())retitle();},200);};
  nameField?.addEventListener?.('input',onName);
  q('[data-ai-run]').addEventListener('click',()=>cover.retry());q('[data-ai-again]').addEventListener('click',()=>cover.retry());
  // The accepted cover carries the name as it is now; the one already shown is reused when it is current.
  const useSuggestion=async()=>{
    if(context().pending)return;
    const name=currentName(),category=getCategory(),ready=titled&&titledFor?.file===cover.state.file&&titledFor.name===name&&titledFor.category===category?titled:null;
    const acceptedKey=context().key;
    const file=cover.accept();if(!file)return;
    let made;try{made=ready||await titleOf(file,name,category);}catch{return;}
    if(alive()&&context().key===acceptedKey)applyCover(made);
  };
  q('[data-ai-use]').addEventListener('click',useSuggestion);
  q('[data-ai-drop]').addEventListener('click',()=>cover.discard());
  // Capabilities gate paid calls; unavailable covers keep the manual/skip guidance visible.
  Promise.resolve().then(()=>api('/api/ai/capabilities')).then(result=>{
    if(!alive())return;cover.setAvailability(result?.capabilities?.cover||{enabled:false,remaining:0});
  }).catch(()=>{if(alive())cover.setAvailability({enabled:false,remaining:0});});
  return {refresh:()=>cover.sync(),cover:{draw:()=>cover.retry(),use:useSuggestion,discard:()=>cover.discard()},dispose(){disposed=true;clearTimeout(nameTimer);nameField?.removeEventListener?.('input',onName);categoryField?.removeEventListener?.('change',cover.sync);cover.dispose();urls.forEach(url=>URL.revokeObjectURL(url));urls.clear();}};
}
