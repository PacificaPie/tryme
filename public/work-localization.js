import {getLocale} from './i18n.js';
import {reviewedEnglish} from './work-english.js';

const chinese=text=>typeof text==='string'&&/\p{Script=Han}/u.test(text)&&!/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);
const languages={sourceLanguage:'zh',targetLanguage:'en'};

// Public viewer copy only. No account data, work files, edits or server writes.
// Reviewed translations are keyed by field and source, independent of ordering.
export async function reviewedText(field,text) {
  if(!globalThis.crypto?.subtle)return null;
  const bytes=new TextEncoder().encode(field+'\n'+text.trim());
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const key=Array.from(hash.subarray(0,12),b=>b.toString(16).padStart(2,'0')).join('');
  return reviewedEnglish[key]||null;
}

export function createWorkTranslator(provider=()=>globalThis.Translator){
  const cache=new Map();
  let session;
  async function open(allowDownload=false,progress){
    if(session)return session;
    const api=provider();
    if(!api)return null;
    if(!allowDownload){
      const state=await api.availability(languages);
      if(state!=='available')return state==='downloadable'?'downloadable':null;
    }
    // create() may download a language pack. Only the detail-page button can
    // opt into that, in its own click handler.
    const options={...languages};
    if(allowDownload){
      options.signal=AbortSignal.timeout(120000);
      if(progress)options.monitor=monitor=>monitor.addEventListener('downloadprogress',event=>progress(event.loaded));
    }
    session??=api.create(options).catch(error=>{session=null;throw error;});
    return session;
  }
  async function translate(field,text){
    const reviewed=await reviewedText(field,text);
    if(reviewed)return {text:reviewed,source:'reviewed'};
    const model=await open();
    if(model==='downloadable')return {text,download:true};
    if(model){
      const result=await model.translate(text);
      if(typeof result==='string'&&result.trim()&&result.trim()!==text.trim())
        return {text:result.trim(),source:'device'};
    }
    return {text};
  }
  function read(field,text){
    if(!['name','desc'].includes(field)||!chinese(text)||text.length>1000)return Promise.resolve({text});
    const key=field+'\n'+text;
    if(cache.has(key))return cache.get(key);
    const task=translate(field,text).catch(()=>({text})).then(result=>{
      if(!result.source&&cache.get(key)===task)cache.delete(key);
      return result;
    });
    if(cache.size>=256)cache.delete(cache.keys().next().value);
    cache.set(key,task);
    return task;
  }
  return {read,enable:progress=>open(true,progress)};
}

export function workText(field,text,esc){
  const value=esc(text);
  return getLocale()==='en'&&chinese(text)
    ? `<tryme-work-text data-field="${field}" lang="zh-CN">${value}</tryme-work-text>`
    : value;
}

export function originalWorkMarkup(work,esc){
  if(getLocale()!=='en'||!(chinese(work.name)||chinese(work.desc)))return '';
  return `<div class="work-original" hidden>
    <button type="button" class="text-link" hidden>Download language pack to translate on this device</button>
    <details hidden><summary>Show original</summary><strong>${esc(work.name)}</strong><p>${esc(work.desc)}</p></details>
  </div>`;
}

const translator=createWorkTranslator();
function offerDownload(panel){
  const button=panel.querySelector('button');
  if(!button.hidden)return;
  panel.hidden=button.hidden=false;
  button.onclick=async()=>{
    button.disabled=true;button.textContent='Preparing English translation…';
    try{
      const ready=await translator.enable(fraction=>{
        if(panel.isConnected&&fraction>=0&&fraction<=1)button.textContent='Downloading language pack… '+Math.round(fraction*100)+'%';
      });
      if(!ready)throw Error();
      if(!panel.isConnected||getLocale()!=='en')return;
      button.hidden=true;
      panel.closest('.work-page')?.querySelectorAll('tryme-work-text[lang="zh-CN"]').forEach(node=>node.translateCopy());
    }catch{
      button.textContent='Translation unavailable. Try again';
      button.disabled=false;
    }
  };
}

// A scoped element also works for incoming pages, carousel replacements and
// favorites. Never translate a whole DOM subtree or inject translator output as HTML.
if(globalThis.customElements&&!customElements.get('tryme-work-text')){
  customElements.define('tryme-work-text',class extends HTMLElement{
    connectedCallback(){
      this.original??=this.textContent;
      if(this.lang!=='en')void this.translateCopy();
    }
    async translateCopy(){
      const field=this.dataset.field,original=this.original;
      const result=await translator.read(field,original);
      if(!this.isConnected||getLocale()!=='en'||this.textContent!==original)return;
      const panel=this.closest('.work-summary')?.querySelector('.work-original');
      if(result.download&&panel)offerDownload(panel);
      if(!result.source)return;
      this.textContent=result.text;
      this.lang='en';
      this.dataset.translation=result.source;
      if(panel){
        panel.hidden=false;
        panel.querySelector('details').hidden=false;
        if(result.source==='device')panel.querySelector('summary').textContent='Auto-translated · Show original';
      }
      if(field!=='name')return;
      const entry=this.closest('.work-tile')?.querySelector('.work-entry');
      const label=entry?.getAttribute('aria-label');
      if(label?.endsWith(original))entry.setAttribute('aria-label',label.slice(0,-original.length)+result.text);
      const frame=this.closest('.game-shell')?.querySelector('#game-frame');
      if(frame)frame.title=result.text;
      const cover=this.closest('.related-work')||this.closest('.work-detail')?.querySelector('.detail-cover');
      const img=cover?.querySelector('img'),placeholder=cover?.querySelector('.image-placeholder');
      if(img)img.alt=result.text;
      if(placeholder)placeholder.textContent=result.text;
    }
  });
}
