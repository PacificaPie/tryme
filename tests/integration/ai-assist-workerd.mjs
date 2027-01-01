// The AI assist service inside a real local Workers runtime (workerd) with a real local D1. It checks what the
// Node tests cannot: D1's own results and atomic inserts, and workerd's fetch, FormData, base64 and abort.
// Run by hand from the repository root; it is not part of `npm test`:
//
//   node tests/integration/ai-assist-workerd.mjs            (a few seconds)
//   node tests/integration/ai-assist-workerd.mjs --timeout  (also waits out the 20 second text timeout)
//
// Nothing leaves this machine and no real key is used: both keys are made up, the service's fetch is pointed
// at names under .test before anything is sent, and every outbound request of the Worker is answered here.
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Miniflare} from 'miniflare';
import {configureToolEnvironment} from '../../scripts/tool-environment.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),withTimeout=process.argv.includes('--timeout');
configureToolEnvironment(root);
const migration=readFileSync(path.join(root,'drizzle/0027_ai_attempts.sql'),'utf8');

// The Worker under test: the real service module, the real D1 binding, and a fetch that can only reach .test names.
const worker=[
  "import {createAiService} from './lib/funtrack/ai-service.mjs';",
  "import {ApiError} from './lib/funtrack/rules.mjs';",
  "const REWRITE=[['https://api.openai.com/v1','http://openai.upstream.test/v1'],['https://ark.cn-beijing.volces.com/api/v3','http://ark.upstream.test/api/v3'],['https://api.deepseek.com','http://deepseek.upstream.test']];",
  "export default {",
  "  async fetch(request, env) {",
  "    const url = new URL(request.url);",
  "    if (url.pathname === '/__migrate') {",
  "      const sql = (await request.text()).split('\\n').filter(line => !line.trim().startsWith('--')).join('\\n');",
  "      for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) await env.DB.prepare(statement).run();",
  "      return new Response('migrated');",
  "    }",
  "    if (url.pathname === '/__ledger') return Response.json((await env.DB.prepare('SELECT owner_id,kind,status,provider,model,reason FROM ft_ai_attempts ORDER BY created_at,rowid').all()).results);",
  "    const service = createAiService({",
  "      db: () => env.DB, env: () => url.searchParams.has('describe') ? {...env, DEEPSEEK_API_KEY: 'made-up-deepseek-key', FUNTRACK_AI_ENABLED_PROVIDERS: 'deepseek', FUNTRACK_AI_DESCRIBE_DAILY: '2'} : env,",
  "      bodyJSON: async incoming => incoming.json(),",
  "      readForm: async incoming => incoming.formData(),",
  "      json: (value, status = 200) => Response.json(value, { status }),",
  "      fetchImpl: (input, init) => {",
  "        const target = String(input), pair = REWRITE.find(([from]) => target.startsWith(from + '/'));",
  "        if (!pair) throw new Error('Refusing to send ' + target);",
  "        return fetch(pair[1] + target.slice(pair[0].length), init);",
  "      },",
  "    });",
  "    try {",
  "      const response = await service.handle(request, { id: request.headers.get('x-user') || 'runtime-user' });",
  "      return response || new Response('not owned', { status: 404 });",
  "    } catch (error) {",
  "      if (error instanceof ApiError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });",
  "      return Response.json({ crash: String(error && error.stack || error) }, { status: 500 });",
  "    }",
  "  },",
  "};",
].join('\n');

const filled=(head,size)=>{const bytes=new Uint8Array(size).fill(7);bytes.set(head);return bytes;};
const jpeg=size=>filled([255,216,255,224],size),png=size=>filled([137,80,78,71,13,10,26,10],size);
const bigOutput=jpeg(6*1024*1024);
// The stand-in for both providers. `mode` changes how it answers; `escaped` must stay empty.
const upstream={mode:'ok',seen:[],escaped:[],pages:[],dns:[]};
async function outbound(request){
  const url=new URL(request.url);
  if(url.hostname==='cloudflare-dns.com'){
    const host=url.searchParams.get('name');upstream.dns.push(host);
    return Response.json({Status:0,Answer:url.searchParams.get('type')==='A'?[{type:1,data:host==='private.example.org'?'10.0.0.1':'93.184.216.34'}]:[]});
  }
  if(['game.example.org','private.example.org'].includes(url.hostname)){
    upstream.pages.push(request.url);
    if(url.pathname==='/redirect')return new Response(null,{status:302,headers:{Location:'https://private.example.org/'}});
    return new Response('<title>星空连线</title><p>点击两颗星星连成星座</p>',{headers:{'Content-Type':'text/html'}});
  }
  if(!['openai.upstream.test','ark.upstream.test','deepseek.upstream.test'].includes(url.hostname)){upstream.escaped.push(request.url);return new Response('escaped',{status:599});}
  const record={host:url.hostname,path:url.pathname,key:request.headers.get('authorization'),type:request.headers.get('content-type')||''};upstream.seen.push(record);
  if(upstream.mode==='hang'){await new Promise(resolve=>setTimeout(resolve,26000));return Response.json({late:true});}
  if(upstream.mode==='slow')await new Promise(resolve=>setTimeout(resolve,800));
  if(upstream.mode==='redirect')return new Response(null,{status:302,headers:{Location:'http://elsewhere.upstream.test/'}});
  if(upstream.mode==='blocked')return Response.json({error:{code:url.hostname.startsWith('ark')?'InputImageSensitiveContentDetected':'moderation_blocked',message:'not shown'}},{status:400});
  if(url.pathname.endsWith('/chat/completions')){
    record.body=await request.json();
    return Response.json({choices:[{message:{role:'assistant',content:JSON.stringify({desc:'runtime description',questions:['one?'],...(url.hostname==='deepseek.upstream.test'?{gameplay:'puzzle'}:{})})},finish_reason:'stop'}]});
  }
  if(url.pathname.endsWith('/images/edits')){
    const form=await request.formData(),file=form.get('image[]');
    record.fields=Object.fromEntries([...form.entries()].filter(([,value])=>typeof value==='string').map(([name,value])=>[name,name==='prompt'?value.slice(0,40):value]));
    record.file={name:file.name,type:file.type,size:file.size,head:[...new Uint8Array(await file.arrayBuffer()).slice(0,8)]};
    return Response.json({data:[{b64_json:Buffer.from(bigOutput).toString('base64')}]});
  }
  if(url.pathname.endsWith('/images/generations')){
    const body=await request.json();record.body={...body,...body.image?{image:body.image.slice(0,27),imageChars:body.image.length}:{}};
    return Response.json({data:[{b64_json:Buffer.from(jpeg(300000)).toString('base64'),size:body.size}],usage:{generated_images:1}});
  }
  return new Response('unknown path',{status:404});
}

const mf=new Miniflare({modules:true,script:worker,scriptPath:path.join(root,'ai-assist-workerd-entry.mjs'),modulesRoot:root,
  modulesRules:[{type:'ESModule',include:['**/*.js','**/*.mjs']}],compatibilityDate:'2026-05-15',d1Databases:['DB'],
  bindings:{OPENAI_API_KEY:'made-up-openai-key',ARK_API_KEY:'made-up-ark-key'},cf:{country:'US',colo:'DFW'},outboundService:outbound});
async function call(pathname,{method='GET',body,country='US',user='runtime-user',headers={}}={}){
  // A form is encoded here, so the request carries its multipart boundary the way a browser sends it.
  if(body instanceof FormData){const encoded=new Response(body);headers={...headers,'Content-Type':encoded.headers.get('content-type')};body=new Uint8Array(await encoded.arrayBuffer());}
  const started=Date.now(),response=await mf.dispatchFetch('http://site.test'+pathname,{method,body,headers:{'x-user':user,...headers},cf:{country}});
  const text=await response.text();let data;try{data=JSON.parse(text);}catch{data=text;}
  return {status:response.status,data,ms:Date.now()-started};
}
const json=value=>({method:'POST',body:JSON.stringify(value),headers:{'Content-Type':'application/json'}});
const form=(field,bytes,extra={})=>{const data=new FormData();data.set(field,new File([bytes],'upload.bin',{type:'application/octet-stream'}));for(const [name,value] of Object.entries(extra))data.set(name,value);return data;};
const show=(label,value)=>console.log(label.padEnd(32),typeof value==='string'?value:JSON.stringify(value));
try{
  // Keys are configured but migration 0027 has not run: D1's own "no such table" must read as "off", not as a crash.
  const early=await call('/api/ai/capabilities');show('capabilities before migration',early.data);
  assert.deepEqual(early.data,{capabilities:{describe:{enabled:false,remaining:0,shot:false},check:{enabled:false,remaining:0},polish:{enabled:false,remaining:0},cover:{enabled:false,remaining:0},portrait:{enabled:false,remaining:0}}});
  assert.equal((await call('/api/ai/polish',json({name:'Too early'}))).data.error?.code,'AI_UNAVAILABLE');
  assert.equal(upstream.seen.length,0);
  assert.equal((await call('/__migrate',{method:'POST',body:migration})).data,'migrated');
  const before=await call('/api/ai/capabilities');show('capabilities, US',before.data);
  assert.deepEqual(before.data,{capabilities:{describe:{enabled:false,remaining:0,shot:false},check:{enabled:false,remaining:0},polish:{enabled:true,remaining:10},cover:{enabled:true,remaining:3},portrait:{enabled:true,remaining:3}}});

  const polish=await call('/api/ai/polish',json({name:'Block Runner',category:'game',pageText:'Press the arrow keys'}));
  show('polish, US',polish);assert.deepEqual(polish.data,{desc:'runtime description',questions:['one?']});
  assert.equal(upstream.seen.at(-1).host,'openai.upstream.test');assert.deepEqual(upstream.seen.at(-1).body.response_format,{type:'json_object'});

  const shot=png(3*1024*1024),cover=await call('/api/ai/cover',{method:'POST',body:form('image',shot,{name:'Block Runner'})});
  show('cover, US: 3 MiB in, 6 MiB out',{status:cover.status,mime:cover.data.image?.mime,base64Chars:cover.data.image?.base64.length,ms:cover.ms,crash:cover.data.crash});
  assert.equal(cover.status,200);assert.equal(cover.data.image.mime,'image/jpeg');assert.equal(Buffer.from(cover.data.image.base64,'base64').length,bigOutput.length);
  const edit=upstream.seen.at(-1);
  assert.deepEqual(edit.fields,{model:'gpt-image-2.6-sunburst',prompt:'Make a cover for a small web work that s',size:'1280x800',quality:'medium',output_format:'jpeg'});
  assert.deepEqual(edit.file,{name:'input.png',type:'image/png',size:shot.length,head:[137,80,78,71,13,10,26,10]});
  assert.equal(edit.key,'Bearer made-up-openai-key');assert(edit.type.startsWith('multipart/form-data; boundary='));

  const portrait=await call('/api/ai/portrait',{method:'POST',country:'CN',body:form('photo',jpeg(4*1024*1024),{consent:'1'})});
  show('portrait, CN: 4 MiB in',{status:portrait.status,mime:portrait.data.image?.mime,ms:portrait.ms,crash:portrait.data.crash});
  assert.equal(portrait.status,200);
  const generation=upstream.seen.at(-1);
  assert.equal(generation.host,'ark.upstream.test');assert.equal(generation.key,'Bearer made-up-ark-key');
  assert.deepEqual({...generation.body,prompt:generation.body.prompt.slice(0,39)},{model:'doubao-seedream-5.5',prompt:'Redraw the person in the attached photo',image:'data:image/jpeg;base64,/9j/',imageChars:23+Math.ceil(4*1024*1024/3)*4,size:'1024x1024',response_format:'b64_json',output_format:'jpeg',watermark:false});

  for(const country of ['HK','MO'])assert.equal((await call('/api/ai/portrait',{method:'POST',country,body:form('photo',jpeg(5000),{consent:'1'})})).status,200);
  assert(upstream.seen.slice(-2).every(entry=>entry.host==='ark.upstream.test'));
  const over=await call('/api/ai/portrait',{method:'POST',country:'CN',body:form('photo',jpeg(5000),{consent:'1'})});
  show('a fourth portrait today',over);assert.equal(over.status,429);assert.equal(over.data.error.code,'AI_LIMIT');
  const consent=await call('/api/ai/portrait',{method:'POST',user:'second-user',body:form('photo',jpeg(5000))});
  show('portrait without consent',consent);assert.equal(consent.data.error.code,'AI_CONSENT_REQUIRED');

  upstream.mode='blocked';
  const blocked=await call('/api/ai/cover',{method:'POST',user:'second-user',body:form('image',png(5000))});show('cover, provider blocks',blocked);assert.equal(blocked.data.error.code,'AI_BLOCKED');
  upstream.mode='redirect';
  const redirected=await call('/api/ai/cover',{method:'POST',user:'second-user',body:form('image',png(5000))});show('cover, provider redirects',redirected);assert.equal(redirected.data.error.code,'AI_UPSTREAM');
  // Six portraits at once from one account, each provider call taking a while: D1 must let exactly three through.
  upstream.mode='slow';
  const burst=await Promise.all(Array.from({length:6},()=>call('/api/ai/portrait',{method:'POST',user:'third-user',body:form('photo',jpeg(5000),{consent:'1'})})));
  show('six portraits at once',burst.map(result=>result.status).sort().join());
  assert.equal(burst.map(result=>result.status).sort().join(),'200,200,200,429,429,429');
  if(withTimeout){
    upstream.mode='hang';
    const slow=await call('/api/ai/polish',{...json({name:'Slow'}),user:'second-user'});
    show('polish, provider never answers',slow);assert.equal(slow.data.error.code,'AI_TIMEOUT');assert(slow.ms>=19500&&slow.ms<24000,'About 20 seconds');
  }
  upstream.mode='ok';
  const after=await call('/api/ai/capabilities',{country:'CN'});show('capabilities, CN, afterwards',after.data);
  assert.deepEqual(after.data.capabilities,{describe:{enabled:false,remaining:0,shot:false},check:{enabled:false,remaining:0},polish:{enabled:true,remaining:9},cover:{enabled:true,remaining:2},portrait:{enabled:true,remaining:0}});
  const ledger=(await call('/__ledger')).data;
  show('ledger',ledger.map(row=>[row.owner_id,row.kind,row.status,row.provider,row.reason||'-'].join(' ')).join(' | '));
  assert.deepEqual(ledger.filter(row=>row.status==='failed').map(row=>row.reason),['AI_BLOCKED','AI_UPSTREAM',...withTimeout?['AI_TIMEOUT']:[]]);
  assert.equal(ledger.filter(row=>row.status==='done').length,8);assert(!JSON.stringify(ledger).includes('made-up'));
  assert(upstream.seen.every(entry=>entry.host!=='elsewhere.upstream.test'),'A redirect was followed');
  assert.deepEqual(upstream.escaped,[],'A request tried to leave the sandbox');
  upstream.mode='slow';
  const textCover=()=>{const data=new FormData();data.set('mode','text');data.set('name','Rain garden');data.set('desc','A garden of rain sounds');return data;};
  const seen=upstream.seen.length;
  const requests=await Promise.all(Array.from({length:4},()=>call('/api/ai/cover',{method:'POST',user:'cover-dedup-user',headers:{'Idempotency-Key':'auto:cover-draft'},body:textCover()})));
  assert.deepEqual(requests.map(r=>r.status).sort(),[200,409,409,409]);assert.equal(upstream.seen.length,seen+1);
  assert.equal(upstream.seen.at(-1).path,'/v1/images/generations');assert(!upstream.seen.at(-1).body.image);
  assert.equal((await call('/api/ai/cover',{method:'POST',user:'cover-dedup-user',headers:{'Idempotency-Key':'auto:cover-draft'},body:textCover()})).data.error.code,'AI_ALREADY_ATTEMPTED');
  assert.equal(upstream.seen.length,seen+1);show('text cover and duplicate fence','one generation; four duplicate requests refused');
  upstream.mode='ok';
  const describePath='/api/ai/describe?describe=1',describeUser={user:'describe-worker'};
  const beforeDescribe=upstream.seen.length;
  const urlResult=await call(describePath,{...json({url:'https://game.example.org/'}),...describeUser});
  assert.equal(upstream.seen.length,beforeDescribe+1);
  assert.deepEqual(urlResult.data,{desc:'runtime description',gameplay:'puzzle'});assert.equal(urlResult.status,200);
  const model=upstream.seen.at(-1);assert.equal(model.host,'deepseek.upstream.test');
  assert.match(model.body.messages[0].content,/gameplay/);
  assert(model.body.messages[1].content.includes('点击两颗星星连成星座'));
  assert.deepEqual(model.body.thinking,{type:'disabled'});
  const beforeUnsafe=upstream.seen.length;
  for(const address of ['http://game.example.org/','https://game.example.org/redirect','https://127.0.0.1/']){
    const refused=await call(describePath,{...json({url:address}),...describeUser});assert.equal(refused.status,422);assert.equal(refused.data.error.code,'AI_CONTEXT_REQUIRED');
  }
  assert.equal(upstream.seen.length,beforeUnsafe);assert(!upstream.pages.some(url=>url.includes('private.example.org')));
  assert(upstream.dns.includes('private.example.org'),'The redirect target was rechecked');
  upstream.mode='slow';
  const descriptions=await Promise.all(Array.from({length:3},()=>call(describePath,{...json({material:{text:'点击星星连线'}}),...describeUser})));
  assert.deepEqual(descriptions.map(r=>r.status).sort(),[200,429,429]);
  const descriptionLedger=(await call('/__ledger')).data.filter(row=>row.kind==='describe');
  assert.equal(descriptionLedger.length,2);assert(descriptionLedger.every(row=>row.status==='done'&&row.provider==='deepseek'));
  assert.deepEqual(upstream.escaped,[]);show('describe: URL safety + quota','real workerd/D1; two DeepSeek fixture calls, unsafe URLs never fetched');
  console.log('AI assist runs in workerd with local D1: all checks passed.');
}finally{await mf.dispose();}
