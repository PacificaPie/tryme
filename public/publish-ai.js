// Description polish and creator-approved cover suggestions. Covers start once
// on the cover step, using a screenshot when available or the work's description.
// Neither helper changes the chosen description/cover until the creator accepts.
import { t, registerMessages } from './i18n.js';
import { createCoverSuggestionController } from './publish-cover-ai.js';
import {COVER_MAX_BYTES} from './cover-rules.js';
export {COVER_MAX_BYTES};

registerMessages({
  '帮我润色':'Polish this for me', '用这段':'Use this', '再来一次':'Try again', '不用了':'Discard',
  '正在写，稍等几秒…':'Writing, a few seconds…', '还缺这些信息：':'Still missing:',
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
  '今天的次数用完了，明天再来。':'No more for today. Come back tomorrow.',
  '这次没有成功，可以再试一次。':'That did not work. You can try again.',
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

export function publishPolishMarkup(){
  return `<div id="publish-polish" class="publish-ai" hidden><button type="button" class="button small" data-ai-run>${t('帮我润色')}</button><div class="publish-ai-result" hidden><p data-ai-text></p><p data-ai-questions hidden></p><div class="publish-ai-actions"><button type="button" class="button small primary" data-ai-use>${t('用这段')}</button><button type="button" class="button small" data-ai-again>${t('再来一次')}</button><button type="button" class="button small quiet" data-ai-drop>${t('不用了')}</button></div></div><p class="publish-ai-status" role="status" aria-live="polite"></p></div>`;
}
export function publishAiCoverMarkup(){
  return `<div id="publish-ai-cover" class="publish-ai" hidden><p>${t('没有选好的封面时，我们会先为你画一张。喜欢再采用，也可以上传自己的图片或跳过。')}</p><button type="button" class="button small" data-ai-run>${t('AI 做一张封面')}</button><div class="publish-ai-result" hidden><img data-ai-image alt="${t('AI 画的封面')}"><div class="publish-ai-actions"><button type="button" class="button small primary" data-ai-use>${t('用这张')}</button><button type="button" class="button small" data-ai-again>${t('再来一张')}</button><button type="button" class="button small quiet" data-ai-drop>${t('不用了')}</button></div></div><p class="publish-ai-status" role="status" aria-live="polite"></p></div>`;
}

const failure=error=>error?.code==='AI_LIMIT'?t('今天的次数用完了，明天再来。'):error?.code&&error.message?t(error.message):t('这次没有成功，可以再试一次。');

// One helper block: a run button, a suggestion with use / again / discard, a status line.
function helper(root,{run,show,use,clear=()=>{}}){
  const q=selector=>root.querySelector(selector),status=q('.publish-ai-status'),result=q('.publish-ai-result'),buttons=[...root.querySelectorAll('button')];
  let busy=false,value=null;
  const lock=state=>{busy=state;buttons.forEach(button=>{button.disabled=state;});};
  async function start(){
    if(busy)return;lock(true);
    try{const next=await run(message=>{status.textContent=message;});if(next==null)return;clear(value);value=next;show(value,result);result.hidden=false;q('[data-ai-run]').hidden=true;status.textContent='';}
    catch(error){status.textContent=failure(error);}
    finally{lock(false);}
  }
  const reset=()=>{clear(value);value=null;result.hidden=true;q('[data-ai-run]').hidden=false;status.textContent='';};
  q('[data-ai-run]').addEventListener('click',start);q('[data-ai-again]').addEventListener('click',start);
  q('[data-ai-use]').addEventListener('click',()=>{if(busy||value==null)return;const chosen=value;value=null;use(chosen);result.hidden=true;q('[data-ai-run]').hidden=false;status.textContent='';});
  q('[data-ai-drop]').addEventListener('click',()=>{if(!busy)reset();});
  return {reset};
}

// api: the page's signed-in request helper. getFile: the chosen HTML file, if any.
// getCoverSource: the picture a cover is redrawn from (a Blob) or null. applyCover: takes the accepted File.
// onCover: when given, the page shows the cover suggestion itself (the publish page's cover slot);
// the helper block stays hidden and every change is reported as {offer,canDraw,busy,file,status}.
export function mountPublishAi(form,{api,getFile=()=>null,getCoverSource=async()=>null,applyCover=()=>{},isCurrent=()=>true,fitCover=fitCoverFile,getCoverContext=null,savedCovers={},persistCovers=()=>{},restoreCover=async()=>null,onCover=null}){
  const polishRoot=form.querySelector('#publish-polish'),coverRoot=form.querySelector('#publish-ai-cover');
  if(!coverRoot)return {refresh(){},dispose(){}};
  let disposed=false;const alive=()=>!disposed&&isCurrent()&&form.isConnected,urls=new Set();
  const polish=polishRoot&&helper(polishRoot,{
    async run(say){
      say(t('正在写，稍等几秒…'));
      const file=getFile();let pageText='';
      if(file&&typeof file.slice==='function'){try{pageText=pageTextFromHTML(await file.slice(0,600000).text());}catch{pageText='';}}
      const body={name:form.elements.name.value.trim().slice(0,80),category:form.elements.category?.value||'',draft:form.elements.desc.value.trim().slice(0,500),pageText};
      const answer=await api('/api/ai/polish',{method:'POST',body,signal:AbortSignal.timeout(40000)});
      return alive()?{desc:String(answer.desc||''),questions:Array.isArray(answer.questions)?answer.questions.map(String).filter(Boolean).slice(0,2):[]}:null;
    },
    show(value,result){
      result.querySelector('[data-ai-text]').textContent=value.desc;
      const questions=result.querySelector('[data-ai-questions]');questions.hidden=!value.questions.length;questions.textContent=value.questions.length?t('还缺这些信息：')+value.questions.join(' '):'';
    },
    // Written the way typing would write it, so the form's own saving and checks run.
    use(value){const field=form.elements.desc;field.value=value.desc.slice(0,500);field.dispatchEvent(new Event('input',{bubbles:true}));field.focus({preventScroll:true});},
  });
  const q=selector=>coverRoot.querySelector(selector),result=q('.publish-ai-result'),status=q('.publish-ai-status');
  const manualKey=crypto.randomUUID();let shownFile=null,shownURL='';
  const context=()=>getCoverContext?.()||{key:manualKey,draftId:manualKey,active:true,choice:'manual'};
  const cover=createCoverSuggestionController({
    getContext:context,saved:savedCovers,persist:persistCovers,restore:restoreCover,
    async generate(snapshot){
      const signal=AbortSignal.timeout(150000);
      let source=null;
      try{source=await getCoverSource(signal);}catch{ /* A screenshot download failure can still use the work description. */ }
      if(!alive()||!snapshot.isCurrent())throw Error('STALE');
      const body=new FormData();
      body.set('name',form.elements.name.value.trim().slice(0,80));body.set('desc',form.elements.desc.value.trim().slice(0,500));
      if(source)body.set('image',new File([source],'source',{type:source.type||'image/png'}));
      else{
        body.set('mode','text');body.set('category',form.elements.category?.value||'');
        const input=getFile();let pageText='';
        if(input?.slice)try{pageText=pageTextFromHTML(await input.slice(0,600000).text());}catch{}
        body.set('pageText',pageText);
      }
      if(!alive()||!snapshot.isCurrent())throw Error('STALE');
      const answer=await api('/api/ai/cover',{method:'POST',headers:{'Idempotency-Key':snapshot.requestId},body,signal});
      const image=answer.image;
      const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[image?.mime];
      if(!extension)throw Error('AI_BAD_OUTPUT');
      const bytes=Uint8Array.from(atob(image.base64),char=>char.charCodeAt(0));
      return {file:await fitCover(new File([bytes],'ai-cover.'+extension,{type:image.mime})),basis:source?'screenshot':'description'};
    },
    onChange({record,file,busy,available}){
      if(!alive())return;
      const state=context(),interactive=Boolean(state.active&&state.key&&!state.pending);
      coverRoot.hidden=Boolean(onCover);coverRoot.inert=Boolean(state.pending);
      if(shownFile!==file){
        if(shownURL){URL.revokeObjectURL(shownURL);urls.delete(shownURL);}
        shownFile=file;shownURL=file?URL.createObjectURL(file):'';
        if(shownURL){urls.add(shownURL);q('[data-ai-image]').src=shownURL;}
      }
      result.hidden=!file;q('[data-ai-run]').hidden=Boolean(file);
      for(const button of coverRoot.querySelectorAll('button'))button.disabled=busy||!interactive;
      const canDraw=available?.enabled&&available.remaining>0;
      q('[data-ai-run]').disabled=q('[data-ai-again]').disabled=busy||!interactive||!canDraw;
      status.textContent=t(busy?'正在画，大约半分钟…':record?.error==='AI_LIMIT'||available?.enabled&&available.remaining<=0&&!file?'今天的封面名额用完了。你可以上传图片或先跳过。':
        record?.error?'封面没有生成成功。可以重试、上传图片或先跳过。':record?.status==='interrupted'?'上次生成未能恢复。你可以重新生成、上传封面或先跳过。':record?.status==='stale'?'作品画面已更换，需要的话可以重新生成。':
        file?(record.basis==='description'?'根据作品介绍绘制的主题插画，请确认是否符合你的作品。':'参考作品画面绘制，喜欢的话就用这张。'):available&&!available.enabled?'暂时无法生成封面。你可以上传图片或先跳过。':'');
      // Unavailable generation offers nothing on the page, so it says nothing there either.
      const offer=Boolean(available?.enabled);
      onCover?.({offer,canDraw:Boolean(!busy&&interactive&&canDraw),busy:Boolean(busy),interactive,file:shownURL||null,status:offer?status.textContent:''});
    },
  });
  q('[data-ai-run]').addEventListener('click',()=>cover.retry());q('[data-ai-again]').addEventListener('click',()=>cover.retry());
  const useSuggestion=()=>{if(context().pending)return;const file=cover.accept();if(file)applyCover(file);};
  q('[data-ai-use]').addEventListener('click',useSuggestion);
  q('[data-ai-drop]').addEventListener('click',()=>cover.discard());
  // Capabilities gate paid calls; unavailable covers keep the manual/skip guidance visible.
  Promise.resolve().then(()=>api('/api/ai/capabilities')).then(result=>{
    if(!alive())return;const available=name=>result?.capabilities?.[name]?.enabled===true&&result.capabilities[name].remaining>0;
    if(polishRoot)polishRoot.hidden=!available('polish');cover.setAvailability(result?.capabilities?.cover||{enabled:false,remaining:0});
  }).catch(()=>{if(alive())cover.setAvailability({enabled:false,remaining:0});});
  return {refresh:()=>cover.sync(),cover:{draw:()=>cover.retry(),use:useSuggestion,discard:()=>cover.discard()},dispose(){disposed=true;polish?.reset();cover.dispose();urls.forEach(url=>URL.revokeObjectURL(url));urls.clear();}};
}
