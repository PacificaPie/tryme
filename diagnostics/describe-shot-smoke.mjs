// Manual check of the one-line description written from a screenshot, against the real DeepSeek. Not part of
// `npm test`: it uses the network and spends real money (one text call with one picture per file, well under a cent).
//
//   read -rs 'DEEPSEEK_API_KEY?DeepSeek key: '; echo; export DEEPSEEK_API_KEY
//   node diagnostics/describe-shot-smoke.mjs [--lang en] <picture> [<picture> ...]
//   unset DEEPSEEK_API_KEY
//
// Each picture (PNG, JPEG or WebP, at most 4 MiB) goes through the same request the Worker sends: the prompt
// DESCRIBE_SHOT_SYSTEM_PROMPT, the work's material as data (the file name stands in for the work's name and page
// title, with "载入中" as the only page text, like a site drawn by its script) and the picture inline as base64.
// Printed per picture: HTTP status, latency, the tokens DeepSeek counted and what they cost at the peak price,
// and the sentence (or that the model saw nothing to describe). A key is never printed, and of an error only the
// provider's short machine code is.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {aiProviders,requestText,imageType} from '../lib/funtrack/ai-providers.mjs';
import {DESCRIBE_SHOT_SYSTEM_PROMPT,describeMaterial,describeOutput,AI_INPUT_IMAGE_MAX_BYTES} from '../lib/funtrack/ai-service.mjs';

// deepseek-flash at peak hours, US dollars per million tokens (https://api-docs.deepseek.com/quick_start/pricing).
// Off-peak is half. Only used to print an estimate.
export const PEAK_PRICE={input:0.30,output:1.20};

// `fetchImpl`, `read` and `log` are parameters so the printing can be tested without a network or files.
// Resolves to true when a key was set and every picture got an answer (a sentence, or "nothing to describe").
export async function smokeShots(files,{env=process.env,lang='zh',fetchImpl=(input,init)=>fetch(input,init),read=file=>readFileSync(file),log=console.log}={}){
  const provider=aiProviders(env).deepseek,secret=provider.key;
  const say=line=>log(secret?String(line).split(secret).join('[key]'):String(line));
  if(!secret){say('先在这个终端里输入 DEEPSEEK_API_KEY（见文件开头的用法），再运行。');return false;}
  if(!provider.usable){say('DEEPSEEK_API_KEY 或 FUNTRACK_AI_DEEPSEEK_* 设置的格式不对，没有发请求。');return false;}
  if(!files.length){say('没有给截图文件。');return false;}
  say(`模型 ${provider.textModel}，${files.length} 张截图，写作语言 ${lang==='en'?'英文':'中文'}`);
  let failures=0;
  for(const file of files){
    const label=path.basename(file),name=label.replace(/\.[^.]+$/,'');
    let bytes;try{bytes=new Uint8Array(read(file));}catch{failures++;say(`${label}：读不到这个文件`);continue;}
    const mime=imageType(bytes);
    if(!mime||bytes.length>AI_INPUT_IMAGE_MAX_BYTES){failures++;say(`${label}：不是 4 MiB 以内的 PNG、JPEG 或 WebP，跳过`);continue;}
    const seen={status:'-',code:'',usage:null};
    const watched=async(input,init)=>{
      const response=await fetchImpl(input,init);seen.status=response.status;
      try{const data=await response.clone().json();
        if(response.ok)seen.usage=data?.usage||null;
        else seen.code=[data?.error?.code,data?.error?.type].filter(value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(value)).join(' / ');
      }catch{}
      return response;
    };
    const material={title:name,description:'',text:'载入中',code:''},started=Date.now();
    let result;
    try{
      const {desc}=describeOutput(await requestText(provider,{system:DESCRIBE_SHOT_SYSTEM_PROMPT,user:describeMaterial({name,category:'',lang,material}),image:{bytes,mime}},{fetchImpl:watched}),lang,{allowEmpty:true});
      result=desc?'「'+desc+'」':'（空：模型说看不出作品是什么）';
    }catch(error){failures++;result='失败 '+(error?.code||'UNEXPECTED')+(seen.code?'（DeepSeek 错误码：'+seen.code+'）':'');}
    const input=Number(seen.usage?.prompt_tokens)||0,output=Number(seen.usage?.completion_tokens)||0;
    const cost=seen.usage?`，输入 ${input} / 输出 ${output} token，约 ${((input*PEAK_PRICE.input+output*PEAK_PRICE.output)/1e6).toFixed(5)} 美元（高峰价）`:'';
    say(`${label}：http ${seen.status}，${Date.now()-started} ms${cost}\n  ${result}`);
  }
  return failures===0;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),at=args.indexOf('--lang'),lang=at>=0&&args[at+1]==='en'?'en':'zh';
  const files=args.filter((arg,index)=>arg!=='--lang'&&!(at>=0&&index===at+1));
  if(args.includes('--help')||!files.length){console.log("用法：read -rs 'DEEPSEEK_API_KEY?DeepSeek key: '; echo; export DEEPSEEK_API_KEY\n      node diagnostics/describe-shot-smoke.mjs [--lang en] <截图> [<截图> ...]");process.exit(args.includes('--help')?0:1);}
  process.exit(await smokeShots(files,{lang})?0:1);
}
