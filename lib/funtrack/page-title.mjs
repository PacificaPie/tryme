// The title of a live web page, so a work published from a link starts with a name.
//
// The page sits on another site, which a browser page cannot read, so the server asks for it the way the cover
// screenshot and the embed check do (public HTTPS only, DNS checked, every redirect re-checked, no cookies or
// credentials). Only the start of the page is read: the title is in its head. Any failure is an empty title, and
// the creator writes the name themselves.
import {createCaptureNetwork,externalURL} from './external-cover-network.mjs';

export const PAGE_TITLE={timeoutMs:6000,redirects:4,headBytes:256*1024,maxLength:80,ttlMs:10*60*1000,entries:400};
const USER_AGENT='TryMe-Title/1.0 (+https://trymecard.com)';

const NAMED={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',middot:'·',ndash:'–',mdash:'—',hellip:'…',laquo:'«',raquo:'»',copy:'©',reg:'®',trade:'™'};
function decodeEntities(text){
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(whole,code)=>{
    if(code[0]==='#'){const n=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):Number(code.slice(1));return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):whole;}
    return NAMED[code.toLowerCase()]??whole;
  });
}
const tidy=text=>Array.from(decodeEntities(text).replace(/[\s​﻿]+/g,' ').trim()).slice(0,PAGE_TITLE.maxLength).join('').trim();
const attribute=(tag,name)=>new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,'i').exec(tag)?.slice(1).find(value=>value!==undefined)??'';

// <title> first; a page that has none (or an empty one) may still name itself for link previews.
export function pageTitleFrom(html){
  const text=String(html||''),title=/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(text);
  const named=title&&tidy(title[1]);if(named)return named;
  for(const tag of text.match(/<meta\b[^>]*>/gi)||[]){
    const key=(attribute(tag,'property')||attribute(tag,'name')).toLowerCase();
    if(key==='og:title'||key==='twitter:title'){const value=tidy(attribute(tag,'content'));if(value)return value;}
  }
  return '';
}

// The page's own charset: from the header, else from a <meta> near the top; UTF-8 when neither names one the
// runtime can decode.
function decode(bytes,contentType){
  const head=String.fromCharCode(...bytes.subarray(0,2048));
  const named=/charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType||'')?.[1]||/<meta\b[^>]*charset\s*=\s*["']?([\w.:-]+)/i.exec(head)?.[1]||'utf-8';
  try{return new TextDecoder(named).decode(bytes);}catch{return new TextDecoder().decode(bytes);}
}
async function readHead(response,max){
  const reader=response.body?.getReader();if(!reader)return new Uint8Array();
  const chunks=[];let size=0;
  try{while(size<max){const {value,done}=await reader.read();if(done)break;chunks.push(value);size+=value.length;}}
  finally{void reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(Math.min(size,max));let offset=0;
  for(const value of chunks){if(offset>=bytes.length)break;const part=value.subarray(0,bytes.length-offset);bytes.set(part,offset);offset+=part.length;}
  return bytes;
}

// The start of a live page as text ('' when it cannot be had safely). The AI description reads it too.
// The global fetch is looked up at call time, so a runtime or a test that replaces it is respected.
export async function readPageHead(address,{fetcher=(...args)=>globalThis.fetch(...args),timers=globalThis}={}){
  let url;try{url=externalURL(address);}catch{return '';}
  const controller=new AbortController(),timer=timers.setTimeout(()=>controller.abort(),PAGE_TITLE.timeoutMs);
  try{
    const network=createCaptureNetwork({fetcher,signal:controller.signal});
    for(let hop=0;hop<=PAGE_TITLE.redirects;hop++){
      await network.check(url.href);
      const response=await fetcher(url.href,{method:'GET',redirect:'manual',credentials:'omit',headers:{'User-Agent':USER_AGENT,'Accept':'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5'},signal:controller.signal});
      if(response.status>=300&&response.status<400){
        void response.body?.cancel().catch(()=>{});
        url=externalURL(new URL(response.headers.get('location')||'',url.href).href);continue;
      }
      const type=response.headers.get('content-type')||'';
      if(response.status<200||response.status>=300||!/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type)){void response.body?.cancel().catch(()=>{});return '';}
      return decode(await readHead(response,PAGE_TITLE.headBytes),type);
    }
    return '';
  }catch{return '';}
  finally{timers.clearTimeout(timer);}
}
export function createPageTitle({fetcher=(...args)=>globalThis.fetch(...args),now=()=>Date.now(),timers=globalThis}={}){
  const known=new Map();
  const ask=async address=>pageTitleFrom(await readPageHead(address,{fetcher,timers}));
  // Kept for a while: the creator may leave the field and come back, and a title rarely changes in minutes.
  return async function title(address){
    const key=String(address||''),held=known.get(key);
    if(held&&now()-held.at<PAGE_TITLE.ttlMs)return held.title;
    const found=await ask(key);
    if(known.size>=PAGE_TITLE.entries)known.delete(known.keys().next().value);
    known.set(key,{at:now(),title:found});
    return found;
  };
}
