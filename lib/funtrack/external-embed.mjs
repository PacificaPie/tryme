// Whether an external-link work may be shown inside the work page.
//
// The other site decides: `X-Frame-Options` and the `frame-ancestors` directive
// of its Content-Security-Policy tell browsers who may frame it. A page cannot
// read those headers for another origin, and a refused frame looks like a
// loaded one to scripts, so the answer has to come from the server: it asks the
// site once, the way the cover screenshot does (public HTTPS only, DNS checked,
// redirects re-checked, no cookies or credentials), and reads the two headers.
// When the answer is no, or cannot be had, the work keeps its outbound link.
import {frameableAddress} from '../../public/embed-policy.js';
import {createCaptureNetwork,externalURL} from './external-cover-network.mjs';

export const EMBED_CHECK={timeoutMs:6000,redirects:4,ttlMs:10*60*1000,entries:400};
const USER_AGENT='TryMe-Embed/1.0 (+https://trymecard.com)';

// One source expression of frame-ancestors against the embedding origin.
function sourceAllows(expression,site){
  const value=expression.toLowerCase();
  if(value==='*')return true;
  if(value==="'none'"||value==="'self'")return false;
  // `http:` also matches an https ancestor (schemes match upward), never the reverse.
  const schemeFits=scheme=>scheme+':'===site.protocol||(scheme==='http'&&site.protocol==='https:');
  if(/^[a-z][a-z0-9+.-]*:$/.test(value))return schemeFits(value.slice(0,-1));
  const match=/^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([a-z0-9.-]+|\*)(?::(\d+|\*))?(\/.*)?$/.exec(value);
  if(!match)return false;
  const [,scheme,wildcard,host,port,path]=match;
  // An ancestor is compared as a bare origin, so a source that names a path below the root never matches.
  if(path&&path!=='/')return false;
  // With no scheme written, the ancestor has to use the scheme of the framed page, which is always https here.
  if(scheme?!schemeFits(scheme):site.protocol!=='https:')return false;
  const sitePort=site.port||(site.protocol==='https:'?'443':'80');
  if(port&&port!=='*'&&port!==sitePort)return false;
  if(!port&&sitePort!==(site.protocol==='https:'?'443':'80'))return false;
  if(host==='*')return !wildcard;
  return wildcard?site.hostname.endsWith('.'+host):site.hostname===host;
}
// Every policy that names frame-ancestors has to allow the site. Returns null when none does.
function frameAncestors(headerValue,site){
  let named=false;
  for(const policy of String(headerValue||'').split(',')){
    for(const directive of policy.split(';')){
      const [name,...sources]=directive.trim().split(/\s+/);
      if(name.toLowerCase()!=='frame-ancestors')continue;
      named=true;
      if(!sources.some(source=>sourceAllows(source,site)))return false;
      break;
    }
  }
  return named?true:null;
}
// What the response headers of a page say about being framed by `siteOrigin`.
export function framingAllowed(headers,siteOrigin){
  const site=new URL(siteOrigin),read=name=>typeof headers.get==='function'?headers.get(name):headers[name];
  const ancestors=frameAncestors(read('content-security-policy'),site);
  // Where frame-ancestors is present, browsers ignore X-Frame-Options.
  if(ancestors!==null)return ancestors;
  const options=String(read('x-frame-options')||'').toLowerCase().split(',').map(value=>value.trim()).filter(Boolean);
  // ALLOW-FROM is obsolete and ignored by current browsers; anything unrecognised is ignored as well.
  return !options.some(value=>value==='deny'||value==='sameorigin');
}
// The address must be a public https page on another host. A page of the site itself is never framed
// with its own origin: that frame gets script and same-origin rights.
export function embedTarget(value,siteOrigin){
  const candidate=frameableAddress(value,siteOrigin);
  if(!candidate)return null;
  try{return externalURL(candidate);}catch{return null;}
}

// The global fetch is looked up at call time, so a runtime or a test that replaces it is respected.
export function createEmbedCheck({fetcher=(...args)=>globalThis.fetch(...args),now=()=>Date.now(),timers=globalThis}={}){
  const known=new Map();
  async function ask(address,siteOrigin){
    const first=embedTarget(address,siteOrigin);if(!first)return {allowed:false,reason:'ADDRESS'};
    const controller=new AbortController(),timer=timers.setTimeout(()=>controller.abort(),EMBED_CHECK.timeoutMs);
    try{
      const network=createCaptureNetwork({fetcher,signal:controller.signal});
      let url=first;
      for(let hop=0;hop<=EMBED_CHECK.redirects;hop++){
        await network.check(url.href);
        const response=await fetcher(url.href,{method:'GET',redirect:'manual',credentials:'omit',headers:{'User-Agent':USER_AGENT,'Accept':'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5'},signal:controller.signal});
        void response.body?.cancel().catch(()=>{});
        if(response.status>=300&&response.status<400){
          const next=embedTarget(new URL(response.headers.get('location')||'',url.href).href,siteOrigin);
          if(!next)return {allowed:false,reason:'ADDRESS'};
          url=next;continue;
        }
        if(response.status<200||response.status>=300)return {allowed:false,reason:'UNREACHABLE'};
        if(!/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type')||''))return {allowed:false,reason:'NOT_A_PAGE'};
        return framingAllowed(response.headers,siteOrigin)?{allowed:true}:{allowed:false,reason:'REFUSED'};
      }
      return {allowed:false,reason:'UNREACHABLE'};
    }catch{return {allowed:false,reason:'UNREACHABLE'};}
    finally{timers.clearTimeout(timer);}
  }
  // The answer is kept for a while: a site rarely changes these headers, and the work page asks on every visit.
  return async function check(address,siteOrigin){
    const key=siteOrigin+' '+address,held=known.get(key);
    if(held&&now()-held.at<EMBED_CHECK.ttlMs)return held.result;
    const result=await ask(address,siteOrigin);
    // A timeout or temporary upstream error must not block a subsequent retry.
    if(!result.allowed && result.reason!=='REFUSED')return result;
    if(known.size>=EMBED_CHECK.entries)known.delete(known.keys().next().value);
    known.set(key,{at:now(),result});
    return result;
  };
}
