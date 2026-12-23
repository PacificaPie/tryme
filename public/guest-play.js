// What differs on the work page when the player is a signed-out visitor (2026-12-23): where their play
// is posted, what happens when it could not be counted, and what stands in for the save and the
// discussion they have no account for. site.js calls these; nothing here touches the page by itself.
import {t,registerMessages} from './i18n.js';

registerMessages({
  '未登录，进度不会保存':"Not signed in, so progress isn't saved",
  '登录后可以查看和参与讨论。':'Sign in to read and join the discussion.',
  '讨论':'Discussion',
  '登录 / 注册':'Sign in / Sign up',
});

// Asks for a play that is counted. When it cannot be counted (too many visitors this minute, or the
// request does not get through) the work opens all the same, with nothing to post events to. Only
// "sign in" is passed on: that work is not open to visitors. Either way the game document is asked
// for with ?guest=1: the saveless copy, never an account's.
export async function guestSession(api,work,now=Date.now()){
  try{return await api('/api/public/sessions',{method:'POST',body:{workId:work.id,versionId:work.versionId}});}
  catch(error){
    if(error?.status===401)throw error;
    return {id:null,token:'',gameUrl:'/game/'+encodeURIComponent(work.versionId)+'?guest=1',expiresAt:new Date(now+3600000).toISOString()};
  }
}

// A visitor has no account to keep progress in. The game still gets a working localStorage for this
// visit (game-document.js); the first time it saves, the toolbar says where that leaves them.
export function guestSaves(note){
  let told=false;
  return {hasPending:false,state:'guest',
    receive(){if(told||!note)return;told=true;note.textContent=t('未登录，进度不会保存');note.hidden=false;if(note.dataset)note.dataset.saveState='guest';},
    async flush(){return true;},async close(){},suspend(){},discardPending(){}};
}

export const sessionEventsPath=queue=>(queue.guest?'/api/public/sessions/':'/api/sessions/')+encodeURIComponent(queue.id)+'/events';

// An answer that asking again will not change. An account's 401 may be a session being refreshed, so
// it is asked again; a visitor's means the work closed to visitors, and 429 that this minute's plays
// are not being recorded.
export function answerIsFinal(error,guest,also=[]){
  const status=error?.status;
  return [400,403,404,422,...also].includes(status)||(Boolean(guest)&&[401,429].includes(status));
}

export function guestDiscussionMarkup({count=0,signInHref,esc,n}){
  return `<div class="discussion-head"><h2>${t('讨论')}${count?`<span>${esc(n(count))}</span>`:''}</h2></div><div class="discussion-guest"><p>${t('登录后可以查看和参与讨论。')}</p><a class="button quiet" href="${esc(signInHref)}" target="_top">${t('登录 / 注册')}</a></div>`;
}

// `route` is a hash route with its own query, such as /work/a?from=%2Ffeed.
export function withParam(route,name,value){
  const [path,query='']=route.split('?'),params=new URLSearchParams(query);
  if(params.get(name)===value)return route;
  return path+'?'+(query?query+'&':'')+encodeURIComponent(name)+'='+encodeURIComponent(value);
}
