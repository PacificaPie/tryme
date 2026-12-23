// A signed-out visitor may open and play works (2026-12-23). This is what their browser keeps for it:
// the random id their plays and views are counted under, and whether the two sign-in suggestions have
// been made. The first click to play suggests signing in, saying there is no save without it; opening
// a work for the fifth time suggests it once more; after that nothing is asked again.
import {t,registerMessages} from './i18n.js';

registerMessages({
  '登录 / 注册':'Sign in / Sign up',
  '取消':'Cancel',
  '要先登录吗？':'Sign in first?',
  '不登录也能直接玩，只是游戏进度不会保存。':"You can play without signing in, but your progress won't be saved.",
  '不登录也能直接体验，只是进度不会保存。':"You can go ahead without signing in, but your progress won't be saved.",
  '不登录，直接玩':'Play without signing in',
  '不登录，直接体验':'Continue without signing in',
  '登录 TryMe，把喜欢的留下来':'Sign in to keep what you like',
  '登录后可以保存游戏进度，收藏、点赞和评论作品，也能发布自己的作品。不登录也可以继续逛。':'With an account you can save game progress, favorite, like and comment on works, and publish your own. You can also keep browsing without one.',
  '继续逛':'Keep browsing',
  '登录后才能点赞':'Sign in to like',
  '登录后才能收藏':'Sign in to favorite',
  '这件作品要登录后才能打开':'Sign in to open this work',
  '登录后，点赞和收藏都会留在你的账号里。':'Your likes and favorites are kept with your account.',
  '登录后即可打开，游戏进度也会保存。':'It opens once you are signed in, and your progress is saved too.',
});

export const GUEST_STORAGE_KEY='tryme.guest';
export const GUEST_FIFTH_OPEN=5;
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function randomId(){
  const crypto=globalThis.crypto;
  if(typeof crypto?.randomUUID==='function')return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;
  const hex=[...b].map(n=>n.toString(16).padStart(2,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export function createGuestVisits({storage=()=>globalThis.localStorage,makeId=randomId}={}){
  // Storage can be missing or refuse (private browsing). The page then remembers for as long as it is open.
  let memory=null;
  function read(){
    let kept=memory;
    if(!kept)try{kept=JSON.parse(storage().getItem(GUEST_STORAGE_KEY));}catch{kept=null;}
    const usable=kept&&typeof kept==='object'&&!Array.isArray(kept)?kept:{};
    return {id:typeof usable.id==='string'&&ID.test(usable.id)?usable.id:'',
      opens:Number.isInteger(usable.opens)?Math.min(GUEST_FIFTH_OPEN,Math.max(0,usable.opens)):0,
      play:usable.play===true,fifth:usable.fifth===true,account:usable.account===true};
  }
  function write(state){
    memory=state;
    try{storage().setItem(GUEST_STORAGE_KEY,JSON.stringify(state));memory=null;}catch{/* kept in memory */}
  }
  return {
    // Whether this browser was last seen signed in. When the sign-in service cannot say who is asking, a page
    // uses it to tell a visitor from an account it must not treat as one: that player would start from
    // nothing, and the sitting's progress would go nowhere.
    signedIn(value){const state=read();if(state.account===Boolean(value))return;state.account=Boolean(value);write(state);},
    wasSignedIn(){return read().account;},
    // The id this browser's plays and views are counted under. It names no person and no account.
    id(){const state=read();if(!state.id){state.id=makeId();write(state);}return state.id;},
    // A game is about to start: true the one time signing in should be suggested first.
    beforePlay(){const state=read();if(state.play)return false;state.play=true;write(state);return true;},
    // A work was opened: true the one time, at the fifth, that signing in should be suggested again.
    // That suggestion also says there is no save without an account, so it stands in for the first-play one.
    opened(){
      const state=read();if(state.fifth)return false;
      state.opens=Math.min(GUEST_FIFTH_OPEN,state.opens+1);
      const ask=state.opens>=GUEST_FIFTH_OPEN;if(ask){state.fifth=true;state.play=true;}
      write(state);return ask;
    },
  };
}

// The words of each suggestion. 'play' and 'fifth' can be declined; the rest are things only an account can do.
export function guestPromptCopy(kind,{category='game'}={}){
  const signIn=t('登录 / 注册'),interactive=category!=='game';
  if(kind==='play')return {title:t('要先登录吗？'),body:t(interactive?'不登录也能直接体验，只是进度不会保存。':'不登录也能直接玩，只是游戏进度不会保存。'),signIn,stay:t(interactive?'不登录，直接体验':'不登录，直接玩')};
  if(kind==='fifth')return {title:t('登录 TryMe，把喜欢的留下来'),body:t('登录后可以保存游戏进度，收藏、点赞和评论作品，也能发布自己的作品。不登录也可以继续逛。'),signIn,stay:t('继续逛')};
  const titles={like:'登录后才能点赞',favorite:'登录后才能收藏',open:'这件作品要登录后才能打开'};
  if(!Object.hasOwn(titles,kind))throw new TypeError('Unknown guest prompt.');
  return {title:t(titles[kind]),body:t(kind==='open'?'登录后即可打开，游戏进度也会保存。':'登录后，点赞和收藏都会留在你的账号里。'),signIn,stay:t('取消')};
}
