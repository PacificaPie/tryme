import {inlineSaveLiteral,SAVE_MAX_BYTES} from './game-save-rules.js';
// Interactive games may capture the mouse after a user gesture. Both this
// response policy and the embedding iframe must permit pointer lock.
export const GAME_CSP="sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; child-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";
// Storage for the sandboxed game. The frame has an opaque origin, where reading window.localStorage throws,
// so a game that saves progress the usual way either crashes or silently forgets. This gives it a working
// localStorage that starts with the player's saved data (`kept`) and reports every change to the page,
// which keeps it with the player's account. sessionStorage works too, in memory only.
// Reads are synchronous, as games expect: the save arrives inside this document, not by a later message.
const GAME_STORAGE=`var has=Object.prototype.hasOwnProperty,dirty=false,timer=null;
function storage(initial,changed){var data=Object.create(null),k;if(initial)for(k in initial)if(has.call(initial,k)&&typeof initial[k]==='string')data[k]=initial[k];
var base={getItem:function(key){key=String(key);return key in data?data[key]:null;},
setItem:function(key,value){key=String(key);value=String(value);if(data[key]===value)return;data[key]=value;changed();},
removeItem:function(key){key=String(key);if(key in data){delete data[key];changed();}},
clear:function(){var any=false,key;for(key in data){delete data[key];any=true;}if(any)changed();},
key:function(index){var keys=Object.keys(data);index=Number(index)||0;return index>=0&&index<keys.length?keys[index]:null;}};
Object.defineProperty(base,'length',{get:function(){return Object.keys(data).length;}});
var view=typeof Proxy==='function'?new Proxy(Object.create(base),{
get:function(t,p){if(typeof p!=='string'||p in base)return base[p];return p in data?data[p]:undefined;},
set:function(t,p,v){if(typeof p==='string')base.setItem(p,v);return true;},
has:function(t,p){return typeof p==='string'&&(p in base||p in data);},
deleteProperty:function(t,p){if(typeof p==='string')base.removeItem(p);return true;},
ownKeys:function(){return Object.keys(data);},
getOwnPropertyDescriptor:function(t,p){return typeof p==='string'&&p in data?{value:data[p],writable:true,enumerable:true,configurable:true}:undefined;},
defineProperty:function(t,p,d){if(typeof p==='string'&&d&&'value' in d)base.setItem(p,d.value);return true;}}):base;
return {view:view,data:data};}
function post(){timer=null;if(!dirty)return;dirty=false;var out=Object.create(null),k,size=2;for(k in local.data){out[k]=local.data[k];size+=k.length+out[k].length+6;}
if(size>cap+6*Object.keys(out).length+2){send('save',null,{tooLarge:true});return;}send('save',null,{data:out});}
function flush(){if(timer!==null&&typeof clearTimeout==='function')clearTimeout(timer);post();}
var local=storage(kept,function(){dirty=true;if(timer===null){timer=1;if(typeof queueMicrotask==='function')queueMicrotask(post);else if(typeof setTimeout==='function')timer=setTimeout(post,0);}}),session=storage(null,function(){});
function expose(name,value){try{Object.defineProperty(window,name,{value:value,writable:false,enumerable:true,configurable:true});}catch(e){}}
expose('localStorage',local.view);expose('sessionStorage',session.view);
if(typeof window.addEventListener==='function')window.addEventListener('pagehide',flush);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')flush();});`;
export function gameScript(parentOrigin,saveExpression,bridgeExpression="new URLSearchParams(location.hash.slice(1)).get('bridge')||''"){
  const origin=JSON.stringify(parentOrigin).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  const sdk=`(function(){'use strict';var o=${origin},kept=${saveExpression},cap=${SAVE_MAX_BYTES},b=${bridgeExpression},started=false,done=false;function send(t,r,s){if(parent===window||!b||b.length>160)return;var m={channel:'funtrack-game',version:1,bridge:b,type:t};if(r)m.result=r;if(s)m.save=s;parent.postMessage(m,o);}var measure=typeof location!=='undefined'&&new URLSearchParams(location.hash.slice(1)).get('reach')==='1',first=0,last=0,count=0;
function input(e){
  if(!e.isTrusted)return;
  if(!started){started=true;send('input');}
  if(!measure||done||document.hidden||e.repeat)return;
  var at=performance.now();
  if(count&&at-last<250)return;
  if(!count||at-last>12000){first=at;count=0;}
  last=at;count++;
  if(count>=3&&at-first>=5000){measure=false;send('engaged');}
}
if(measure)document.addEventListener('visibilitychange',function(){count=0;});
['pointerdown','keydown','touchstart'].forEach(function(t){document.addEventListener(t,input,{capture:true,passive:true});});
${GAME_STORAGE}
var api=Object.freeze({complete:function(value){if(done)return;var r={};if(value&&typeof value.score==='number'&&Number.isFinite(value.score)&&Math.abs(value.score)<=1e12)r.score=value.score;if(value&&typeof value.label==='string')r.label=value.label.slice(0,120);done=true;send('complete',r);},
save:function(value){var text;try{text=JSON.stringify(value);}catch(e){return false;}if(typeof text!=='string')return false;local.view.setItem('funtrack:state',text);return true;},
load:function(){var text=local.view.getItem('funtrack:state');if(text===null)return null;try{return JSON.parse(text);}catch(e){return null;}}});
Object.defineProperty(window,'funtrack',{value:api,writable:false,configurable:false});if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){send('ready');},{once:true});else send('ready');})();`;
  return sdk;
}
export function gameDocument(html,parentOrigin,save=null){
  return '<!doctype html><meta charset="utf-8"><script>'+gameScript(parentOrigin,inlineSaveLiteral(save))+'</script>\n'+html;
}
// A meta tag cannot carry `sandbox` or `frame-ancestors` (both are ignored there), so the page
// that runs a work itself relies on its iframe's sandbox attribute for those two.
export function gameCspMeta(){
  const policy=GAME_CSP.split(';').map(d=>d.trim()).filter(d=>d&&!/^(sandbox|frame-ancestors)\b/.test(d)).join('; ');
  return '<meta http-equiv="Content-Security-Policy" content="'+policy.replace(/"/g,'&quot;')+'">';
}
