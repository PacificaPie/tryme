export const channels=['direct','internal','search','ai','social','creator','community','other','qa'];
export const entries=['home','feed','work','guide','publish','other'];
export const surfaces=['none','featured','grid','search','library','recommend'];
const tags={
    'chatgpt.com':'ai','gemini.google.com':'ai',gemini:'ai',deepseek:'ai','chat.deepseek.com':'ai',
    doubao:'ai',kimi:'ai',qwen:'ai',douyin:'social',weibo:'social',zhihu:'social',qq:'social',
    wx:'social',weixin:'social',xhs:'social',bili:'social',sogou:'search',bingcn:'search',
    google:'search',bing:'search',baidu:'search',chatgpt:'ai',perplexity:'ai',claude:'ai',
    rednote:'social',xiaohongshu:'social',wechat:'social',x:'social',bilibili:'social',
    qa:'qa',creator:'creator',community:'community',discord:'community',guide:'internal'
  };
// Only approved UTM labels survive the redirect. Never propagate a raw search string.
export function redirectSource(value){
  const source=typeof value==='string'?value.toLowerCase():'';
  return source?(Object.hasOwn(tags,source)?source:'other'):'';
}
export function channelOf(url,referrer){
  const source=redirectSource(url.searchParams.get('utm_source'));
  if(source)return Object.hasOwn(tags,source)?tags[source]:'other';
  if(!referrer)return 'direct';
  try{
    const ref=new URL(referrer);
    if(ref.origin===url.origin)return 'internal';
    const host=ref.hostname;
    if(host==='gemini.google.com')return 'ai';
    if(/(^|\.)(google\.com|google\.com\.hk|bing\.com|baidu\.com)$/.test(host))return 'search';
    if(/(^|\.)(chatgpt\.com|perplexity\.ai|claude\.ai|deepseek\.com|kimi\.com|doubao\.com|qwen\.ai)$/.test(host))return 'ai';
    if(/(^|\.)(xiaohongshu\.com|x\.com|qq\.com|bilibili\.com|weibo\.com|zhihu\.com|douyin\.com|xhslink\.com)$/.test(host))return 'social';
  }catch{ /* no untrusted value leaves the page */ }
  return 'other';
}

// A finite label, never an arbitrary referrer, UTM, campaign or account.
export const sites=['cn','com','other'];
export const audiences=['guest','member'];
export const sources=[...channels,'xhs','wechat'];
export const methods=['tag','referrer','none'];
export const timings=['fast','medium','slow'];
export function attributionOf(url,referrer){
  const tag=redirectSource(url.searchParams.get('utm_source'));
  const channel=channelOf(url,referrer);
  let source=channel;
  if(channel==='social'){
    if(['xhs','rednote','xiaohongshu'].includes(tag))source='xhs';
    else if(['wx','weixin','wechat'].includes(tag))source='wechat';
    else if(!tag){
      const host=new URL(referrer).hostname;
      if(/(^|\.)(xiaohongshu\.com|xhslink\.com)$/.test(host))source='xhs';
      if(/(^|\.)weixin\.qq\.com$/.test(host))source='wechat';
    }
  }
  return {channel,source,attribution:tag?'tag':referrer?'referrer':'none'};
}
