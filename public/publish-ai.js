// Two optional helpers in the publish form: a suggested description and a cover
// redrawn from a picture chosen by the author. Both only appear when the site reports
// them available, both only suggest: nothing changes until the creator accepts.
import { t, registerMessages } from './i18n.js';
import {COVER_MAX_BYTES} from './cover-rules.js';
export {COVER_MAX_BYTES};

registerMessages({
  '帮我润色':'Polish this for me', '用这段':'Use this', '再来一次':'Try again', '不用了':'Discard',
  '正在写，稍等几秒…':'Writing, a few seconds…', '还缺这些信息：':'Still missing:',
  'AI 做一张封面':'Draw a cover with AI', '用这张':'Use this one', '再来一张':'Draw another',
  '正在画，大约半分钟…':'Drawing, about half a minute…', 'AI 画的封面':'Cover drawn by AI',
  '请先上传一张作品画面，AI 会据此制作封面。':'Upload a picture of your work first. AI will use it to create the cover.',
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
  return `<div id="publish-ai-cover" class="publish-ai" hidden><button type="button" class="button small" data-ai-run>${t('AI 做一张封面')}</button><div class="publish-ai-result" hidden><img data-ai-image alt="${t('AI 画的封面')}"><div class="publish-ai-actions"><button type="button" class="button small primary" data-ai-use>${t('用这张')}</button><button type="button" class="button small" data-ai-again>${t('再来一张')}</button><button type="button" class="button small quiet" data-ai-drop>${t('不用了')}</button></div></div><p class="publish-ai-status" role="status" aria-live="polite"></p></div>`;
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
export function mountPublishAi(form,{api,getFile=()=>null,getCoverSource=async()=>null,applyCover=()=>{},isCurrent=()=>true,fitCover=fitCoverFile}){
  const polishRoot=form.querySelector('#publish-polish'),coverRoot=form.querySelector('#publish-ai-cover');
  if(!coverRoot)return {dispose(){}};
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
  const cover=helper(coverRoot,{
    async run(say){
      const source=await getCoverSource();
      if(!source){say(t('请先上传一张作品画面，AI 会据此制作封面。'));return null;}
      say(t('正在画，大约半分钟…'));
      const body=new FormData();body.set('image',new File([source],'source',{type:source.type||'image/png'}));body.set('name',form.elements.name.value.trim().slice(0,80));body.set('desc',form.elements.desc.value.trim().slice(0,500));
      const {image}=await api('/api/ai/cover',{method:'POST',body,signal:AbortSignal.timeout(150000)});
      if(!alive())return null;
      const bytes=Uint8Array.from(atob(image.base64),char=>char.charCodeAt(0)),extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[image.mime];
      if(!extension)throw Error('AI_BAD_OUTPUT');
      const file=await fitCover(new File([bytes],'ai-cover.'+extension,{type:image.mime}));if(!alive())return null;
      const url=URL.createObjectURL(file);urls.add(url);
      return {file,url};
    },
    show(value,result){result.querySelector('[data-ai-image]').src=value.url;},
    use(value){applyCover(value.file);},
    clear(value){if(value?.url){URL.revokeObjectURL(value.url);urls.delete(value.url);}},
  });
  // Shown only when the site has the feature switched on and today's allowance is not used up.
  Promise.resolve().then(()=>api('/api/ai/capabilities')).then(result=>{
    if(!alive())return;const available=name=>result?.capabilities?.[name]?.enabled===true&&result.capabilities[name].remaining>0;
    if(polishRoot)polishRoot.hidden=!available('polish');coverRoot.hidden=!available('cover');
  }).catch(()=>{});
  return {dispose(){disposed=true;polish?.reset();cover.reset();urls.forEach(url=>URL.revokeObjectURL(url));urls.clear();}};
}
