export const channels=['direct','internal','search','ai','social','creator','community','other'];
export const entries=['home','feed','work','guide','publish','other'];
export const surfaces=['none','featured','grid','search','library'];
const tags={
    'chatgpt.com':'ai','gemini.google.com':'ai',gemini:'ai',deepseek:'ai','chat.deepseek.com':'ai',
    doubao:'ai',kimi:'ai',qwen:'ai',douyin:'social',weibo:'social',zhihu:'social',qq:'social',
    wx:'social',weixin:'social',xhs:'social',bili:'social',sogou:'search',bingcn:'search',
    google:'search',bing:'search',baidu:'search',chatgpt:'ai',perplexity:'ai',claude:'ai',
    rednote:'social',xiaohongshu:'social',wechat:'social',x:'social',bilibili:'social',
    creator:'creator',community:'community',discord:'community',guide:'internal'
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
