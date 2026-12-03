// Manual check of the AI helpers against the real providers. Not part of `npm test`: it uses the network and
// spends real money (one text call and one image call per configured provider).
//
//   OPENAI_API_KEY=... ARK_API_KEY=... node diagnostics/ai-smoke.mjs [--out <directory>]
//
// It reads the same names as the Worker: the two keys, and the optional FUNTRACK_AI_*_BASE_URL and
// FUNTRACK_AI_*_MODEL settings. Each call goes through lib/funtrack/ai-providers.mjs, so the request is the one
// production sends. Printed per call: provider, model, HTTP status, latency and output size. A key is never
// printed, and neither is anything a provider says except its short machine error code.
// With --out the generated images are saved there, to look at (for example: is the Ark watermark really off).
// The calls leave from this machine: OpenAI refuses mainland China, Hong Kong and Macao, so run it elsewhere.
import {deflateSync,crc32} from 'node:zlib';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {aiProviders,requestText,requestImage} from '../lib/funtrack/ai-providers.mjs';
import {POLISH_SYSTEM_PROMPT,polishMaterial,polishOutput,coverPrompt} from '../lib/funtrack/ai-service.mjs';

// A small picture made here, so the script needs no file: sky, ground and one square "character".
export function testPNG(width=256,height=160){
  const row=width*3+1,raw=Buffer.alloc(row*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const [red,green,blue]=x>100&&x<156&&y>70&&y<126?[240,90,60]:y>125?[60,140,80]:[90,170,230];
    raw.set([red,green,blue],y*row+1+x*3);
  }
  const chunk=(type,data)=>{
    const body=Buffer.concat([Buffer.from(type,'latin1'),data]),out=Buffer.alloc(body.length+8);
    out.writeUInt32BE(data.length,0);body.copy(out,4);out.writeUInt32BE(crc32(body),body.length+4);return out;
  };
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
  return new Uint8Array(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
}

// `fetchImpl` and `log` are parameters so the printing can be tested without a network. Resolves to true when
// at least one provider was configured and every call worked.
export async function smoke({env=process.env,fetchImpl=(input,init)=>fetch(input,init),log=console.log,outDirectory=null}={}){
  const providers=aiProviders(env),secrets=[providers.openai.key,providers.ark.key].filter(Boolean);
  // Last line of defence: whatever is about to be printed, a key inside it is blanked first.
  const say=line=>log(secrets.reduce((text,secret)=>text.split(secret).join('[key]'),String(line)));
  // Watches the one HTTP exchange of a call: its status, and on failure the provider's machine error code.
  function watch(){
    const seen={status:'-',code:''};
    return {seen,watched:async(input,init)=>{
      const response=await fetchImpl(input,init);seen.status=response.status;
      if(!response.ok)try{
        const error=(await response.clone().json())?.error;
        seen.code=[error?.code,error?.type].filter(value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(value)).join(' / ');
      }catch{}
      return response;
    }};
  }
  async function attempt(provider,label,model,work){
    const {seen,watched}=watch(),started=Date.now();let result,ok=true;
    try{result=await work(watched);}
    catch(error){ok=false;result='failed '+(error?.code||'UNEXPECTED')+(seen.code?' (provider code: '+seen.code+')':'');}
    say([provider.id.padEnd(7),label.padEnd(6),model.padEnd(30),'http '+String(seen.status).padEnd(4),String(Date.now()-started).padStart(7)+' ms',' '+result].join(' '));
    return ok;
  }
  let configured=0,failures=0;
  for(const provider of [providers.openai,providers.ark]){
    if(!provider.key){say(provider.id.padEnd(7)+' no key set, skipped');continue;}
    configured++;
    if(!provider.usable){failures++;say(provider.id.padEnd(7)+' key set, but the key, base URL or a model name cannot be used as written');continue;}
    const text=await attempt(provider,'text',provider.textModel,async watched=>{
      const material=polishMaterial({name:'Block Runner',category:'游戏',draft:'',pageText:'Block Runner. Press the arrow keys to move. Avoid the red blocks. Score 0. Press Space to start.'});
      const {desc,questions}=polishOutput(await requestText(provider,{system:POLISH_SYSTEM_PROMPT,user:material},{fetchImpl:watched}));
      return 'ok, description '+desc.length+' characters, '+questions.length+' question(s)';
    });
    const image=await attempt(provider,'image',provider.imageModel,async watched=>{
      const {mime,base64}=await requestImage(provider,{prompt:coverPrompt({name:'Block Runner'}),image:{bytes:testPNG(),mime:'image/png'},size:'1280x800'},{fetchImpl:watched});
      const bytes=Buffer.from(base64,'base64');
      if(outDirectory){mkdirSync(outDirectory,{recursive:true});writeFileSync(path.join(outDirectory,provider.id+'-cover.'+mime.split('/')[1]),bytes);}
      return 'ok, '+mime+', '+bytes.length+' bytes'+(outDirectory?', saved':'');
    });
    failures+=[text,image].filter(ok=>!ok).length;
  }
  if(!configured)say('Nothing to check: set OPENAI_API_KEY and/or ARK_API_KEY in the environment of this command.');
  return configured>0&&failures===0;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),outAt=args.indexOf('--out'),outDirectory=outAt>=0?args[outAt+1]:null;
  if(args.includes('--help')||(outAt>=0&&!outDirectory)){console.log('Usage: OPENAI_API_KEY=... ARK_API_KEY=... node diagnostics/ai-smoke.mjs [--out <directory>]');process.exit(outAt>=0?1:0);}
  process.exit(await smoke({outDirectory})?0:1);
}
