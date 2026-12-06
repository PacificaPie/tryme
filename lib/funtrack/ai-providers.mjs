import {ApiError} from './rules.mjs';

// The only way out to a model provider: three providers (OpenAI, Volcengine Ark, DeepSeek) and two calls (text, image).
// DeepSeek writes text only; pictures stay with the other two.
// What holds for every call: the address comes from configuration and never from a request; there is one
// attempt, no retry and no switch to the other provider; a hard timeout and a byte cap bound the response;
// nothing the provider says reaches the message the user sees; keys and bodies are never logged.
// API references: https://developers.openai.com/api/docs/api-reference/images/createEdit
// https://www.volcengine.com/docs/82379/1541523 (images) and /1494384 (chat)
// https://api-docs.deepseek.com/api/create-chat-completion (chat; `deepseek-flash` is DeepSeek-V4.1-Flash)
export const AI_DEFAULTS=Object.freeze({
  openai:Object.freeze({baseURL:'https://api.openai.com/v1',imageModel:'gpt-image-2.6-sunburst',textModel:'gpt-6-luna'}),
  ark:Object.freeze({baseURL:'https://ark.cn-beijing.volces.com/api/v3',imageModel:'doubao-seedream-5.5',textModel:'deepseek-v4.1-flash'}),
  deepseek:Object.freeze({baseURL:'https://api.deepseek.com',imageModel:'',textModel:'deepseek-flash'}),
});
export const AI_TEXT_TIMEOUT_MS=20000,AI_IMAGE_TIMEOUT_MS=110000;
export const AI_TEXT_RESPONSE_MAX_BYTES=64*1024,AI_IMAGE_RESPONSE_MAX_BYTES=12*1024*1024;
export const AI_OUTPUT_IMAGE_MIN_BYTES=512,AI_OUTPUT_IMAGE_MAX_BYTES=8*1024*1024;

const ERRORS={
  AI_UNAVAILABLE:[503,'这项功能暂时用不了'],
  AI_BLOCKED:[422,'这份内容没有通过审核，换一份再试'],
  AI_TIMEOUT:[504,'等得太久，这次没有完成，可以再试'],
  AI_REGION_BLOCKED:[502,'当前线路暂时用不了，请稍后再试'],
  AI_UPSTREAM:[502,'这次没有成功，可以再试'],
  AI_BAD_OUTPUT:[502,'这次的结果用不了，可以再试'],
};
export const aiError=code=>new ApiError(ERRORS[code][0],code,ERRORS[code][1]);

const text=value=>typeof value==='string'?value.trim():'';
// https only, no credentials, query or fragment. Anything else leaves the provider switched off:
// a setting that cannot be used never falls back to a guess.
function baseURL(value,fallback){
  let url;try{url=new URL(text(value)||fallback);}catch{return '';}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return '';
  return url.href.replace(/\/+$/,'');
}
function modelName(value,fallback){const name=text(value)||fallback;return /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(name)?name:'';}
// DeepSeek's flash model thinks before it answers unless told not to. A short suggestion does not need it, and
// it is several seconds faster without. FUNTRACK_AI_DEEPSEEK_REASONING_EFFORT=low|high|max turns it back on.
function deepseekOptions(effort){
  const value=text(effort).toLowerCase();
  return Object.freeze(['low','high','max'].includes(value)?{reasoning_effort:value}:{thinking:{type:'disabled'}});
}
function provider(id,key,base,imageModel,textModel,textOptions={}){
  const defaults=AI_DEFAULTS[id],secret=text(key),drawing=Boolean(defaults.imageModel);
  const entry={id,baseURL:baseURL(base,defaults.baseURL),imageModel:drawing?modelName(imageModel,defaults.imageModel):'',textModel:modelName(textModel,defaults.textModel),draws:drawing,textOptions};
  // A key must be safe to place in a header as it is. A provider that draws needs its picture model too.
  entry.usable=Boolean(entry.baseURL&&entry.textModel&&(!drawing||entry.imageModel))&&/^[\x21-\x7e]{1,512}$/.test(secret);
  // Not enumerable: a provider that is printed or serialised by mistake does not carry its key.
  Object.defineProperty(entry,'key',{value:secret,enumerable:false});
  return Object.freeze(entry);
}
// `env` is the Worker's bindings, or process.env in the manual smoke script. Only names are read here.
export function aiProviders(env={}){
  return {
    openai:provider('openai',env.OPENAI_API_KEY,env.FUNTRACK_AI_OPENAI_BASE_URL,env.FUNTRACK_AI_OPENAI_IMAGE_MODEL,env.FUNTRACK_AI_OPENAI_TEXT_MODEL),
    ark:provider('ark',env.ARK_API_KEY,env.FUNTRACK_AI_ARK_BASE_URL,env.FUNTRACK_AI_ARK_IMAGE_MODEL,env.FUNTRACK_AI_ARK_TEXT_MODEL),
    deepseek:provider('deepseek',env.DEEPSEEK_API_KEY,env.FUNTRACK_AI_DEEPSEEK_BASE_URL,'',env.FUNTRACK_AI_DEEPSEEK_TEXT_MODEL,deepseekOptions(env.FUNTRACK_AI_DEEPSEEK_REASONING_EFFORT)),
  };
}
// OpenAI does not serve mainland China, Hong Kong or Macao, and traffic from there can get a key flagged.
// Those callers use Ark or nothing. Everyone else prefers OpenAI and uses Ark only when it is the one configured.
const ARK_ONLY_REGIONS=new Set(['CN','HK','MO']);
export function providerForCountry(country,providers){
  if(ARK_ONLY_REGIONS.has(country))return providers.ark.usable?providers.ark:null;
  return providers.openai.usable?providers.openai:providers.ark.usable?providers.ark:null;
}
// Text goes to DeepSeek wherever the caller is, when it is switched on: it is reachable from mainland China,
// the cheapest of the three, and fast with thinking off. Otherwise text follows the picture rules above.
export function textProviderForCountry(country,providers){
  return providers.deepseek?.usable?providers.deepseek:providerForCountry(country,providers);
}

export function imageType(bytes){
  if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value))return 'image/png';
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
  return '';
}
export function bytesToBase64(bytes){
  let binary='';for(let at=0;at<bytes.length;at+=0x8000)binary+=String.fromCharCode.apply(null,bytes.subarray(at,at+0x8000));
  return btoa(binary);
}

const defaultFetch=(input,init)=>fetch(input,init);
// OpenAI: moderation_blocked (images), content_policy_violation (older name). Ark: every content-safety code
// contains SensitiveContentDetected or RiskDetection. Only these short machine codes are read from an error body.
const blocked=error=>[error?.code,error?.type].some(value=>typeof value==='string'&&/^(?:moderation_blocked|content_policy_violation)$|SensitiveContentDetected|RiskDetection/.test(value));
function upstreamError(status,data){
  if(blocked(data?.error))return aiError('AI_BLOCKED');
  if(status===403&&data?.error?.code==='unsupported_country_region_territory')return aiError('AI_REGION_BLOCKED');
  if(status===408||status===504)return aiError('AI_TIMEOUT');
  return aiError('AI_UPSTREAM');
}
async function readCapped(response,max){
  const reader=response.body?.getReader();if(!reader)return new Uint8Array();
  const chunks=[];let length=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){reader.cancel().catch(()=>{});return null;}chunks.push(value);}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return bytes;
}
// One POST. Resolves with the parsed JSON body of a 2xx answer; every other outcome is one of the errors above.
async function send(fetchImpl,url,init,timeoutMs,maxBytes){
  const controller=new AbortController();let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(aiError('AI_TIMEOUT'));},timeoutMs);});
  try{return await Promise.race([timeout,(async()=>{
    // A redirect is never followed: the key must not travel to an address that was not configured.
    const response=await fetchImpl(url,{...init,method:'POST',redirect:'manual',signal:controller.signal});
    const bytes=await readCapped(response,maxBytes);
    let data=null;if(bytes)try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{}
    if(!response.ok)throw upstreamError(response.status,data);
    if(!data||typeof data!=='object'||Array.isArray(data))throw aiError('AI_BAD_OUTPUT');
    return data;
  })()]);}
  catch(error){if(error instanceof ApiError)throw error;throw aiError(controller.signal.aborted?'AI_TIMEOUT':'AI_UPSTREAM');}
  finally{clearTimeout(timer);}
}
const authorization=provider=>({Authorization:'Bearer '+provider.key});

// All three speak the OpenAI chat format. Returns the model's reply text, still unparsed.
export async function requestText(provider,{system,user},{fetchImpl=defaultFetch}={}){
  const data=await send(fetchImpl,provider.baseURL+'/chat/completions',{headers:{...authorization(provider),'Content-Type':'application/json'},
    body:JSON.stringify({model:provider.textModel,messages:[{role:'system',content:system},{role:'user',content:user}],response_format:{type:'json_object'},...provider.textOptions})},AI_TEXT_TIMEOUT_MS,AI_TEXT_RESPONSE_MAX_BYTES);
  const choice=Array.isArray(data.choices)?data.choices[0]:null,message=choice?.message;
  if(choice?.finish_reason==='content_filter'||(typeof message?.refusal==='string'&&message.refusal))throw aiError('AI_BLOCKED');
  if(typeof message?.content!=='string'||!message.content.trim())throw aiError('AI_BAD_OUTPUT');
  return message.content;
}

const EXTENSION={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
// The reply is checked without decoding all of it: strict base64, a real image signature, a believable size.
function outputImage(value){
  if(typeof value!=='string'||value.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw aiError('AI_BAD_OUTPUT');
  const size=value.length/4*3-(value.endsWith('==')?2:value.endsWith('=')?1:0);
  let mime='';try{mime=imageType(Uint8Array.from(atob(value.slice(0,24)),character=>character.charCodeAt(0)));}catch{}
  if(!mime||size<AI_OUTPUT_IMAGE_MIN_BYTES||size>AI_OUTPUT_IMAGE_MAX_BYTES)throw aiError('AI_BAD_OUTPUT');
  return {mime,base64:value};
}
// A prompt and optional checked {bytes, mime} reference in; one {mime, base64} image out.
export async function requestImage(provider,{prompt,image,size},{fetchImpl=defaultFetch}={}){
  let path,init;
  if(provider.id==='openai'&&image){
    const form=new FormData();
    form.set('model',provider.imageModel);form.set('prompt',prompt);
    form.append('image[]',new Blob([image.bytes],{type:image.mime}),'input.'+EXTENSION[image.mime]);
    form.set('size',size);form.set('quality','medium');form.set('output_format','jpeg');
    // No Content-Type here: fetch writes the multipart boundary itself.
    path='/images/edits';init={headers:authorization(provider),body:form};
  }else if(provider.id==='openai'){
    path='/images/generations';init={headers:{...authorization(provider),'Content-Type':'application/json'},
      body:JSON.stringify({model:provider.imageModel,prompt,size,n:1,quality:'medium',output_format:'jpeg'})};
  }else{
    // Ark stamps "AI生成" on the picture unless the watermark is switched off, and answers with a link unless asked for base64.
    path='/images/generations';init={headers:{...authorization(provider),'Content-Type':'application/json'},
      body:JSON.stringify({model:provider.imageModel,prompt,...image?{image:`data:${image.mime};base64,${bytesToBase64(image.bytes)}`}:{},size,response_format:'b64_json',output_format:'jpeg',watermark:false})};
  }
  const data=await send(fetchImpl,provider.baseURL+path,init,AI_IMAGE_TIMEOUT_MS,AI_IMAGE_RESPONSE_MAX_BYTES);
  const first=Array.isArray(data.data)?data.data[0]:null;
  // Ark can report a picture that failed review inside the item instead of failing the whole request.
  if(blocked(first?.error))throw aiError('AI_BLOCKED');
  return outputImage(first?.b64_json);
}
