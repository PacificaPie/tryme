import {UPLOAD_HARD_MAX_BYTES,UPLOAD_PART_BYTES} from '../../lib/funtrack/upload-guardrails-policy.mjs';
import {api,readLimited} from './protocol.mjs';

// The container owns the whole artifact. Only one bounded part crosses either
// Worker at a time; the existing upload service validates hashes and budgets.
export async function uploadArtifact(env,task,containerFetch,metadata,beforeComplete=async()=>{}){
  const response=await containerFetch('/artifact/manifest');
  const manifest=JSON.parse(await readLimited(response,4096));
  if(!response.ok||!Number.isSafeInteger(manifest.size)||manifest.size<1||manifest.size>UPLOAD_HARD_MAX_BYTES||!Array.isArray(manifest.parts)||manifest.parts.length!==Math.ceil(manifest.size/UPLOAD_PART_BYTES)||manifest.parts.some(x=>typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x)))throw Object.assign(Error('构建产物清单无效或超过 100 MB。'),{code:'OUTPUT_TOO_LARGE'});
  const path=task.buildId+'/upload',options={attempts:3,leaseId:task.leaseId};
  const upload=await api(env,path,{name:'index.html',...manifest},options);
  for(let part=1;part<=manifest.parts.length;part++){
    if(upload.parts.includes(part))continue;
    const response=await containerFetch('/artifact?part='+part),expected=Math.min(UPLOAD_PART_BYTES,manifest.size-(part-1)*UPLOAD_PART_BYTES);
    const bytes=await readLimited(response,expected,true,{code:'OUTPUT_TOO_LARGE',label:'构建分片'});
    if(!response.ok||bytes.byteLength!==expected)throw Object.assign(Error('构建分片大小不符。'),{code:'BUILD_FAILED'});
    await api(env,path+'/parts/'+part,bytes,options);
  }
  await beforeComplete();
  await api(env,path+'/complete',{},options);
  await api(env,task.buildId+'/complete',{leaseId:task.leaseId,uploadId:task.buildId,metadata},{attempts:3});
}
