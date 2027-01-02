// Manual only. Verify read access to the exact property, then request one dimensionless total.
import {mkdir,writeFile} from 'node:fs/promises';
import {guideQuery,guideSummary} from '../public/search-console.js';

const [mode,property,from,to]=process.argv.slice(2);
const token=process.env.GSC_READ_TOKEN;
if(mode!=='--fetch'||!['sc-domain:trymecard.com','https://trymecard.com/'].includes(property)||!token)
  throw Error('Use --fetch PROPERTY YYYY-MM-DD YYYY-MM-DD with a local read-only GSC_READ_TOKEN.');
const scope={host:'trymecard.com',from,to},query=guideQuery(scope);
const endpoint='https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(property);
async function read(path,init={}){
  const response=await fetch(endpoint+path,{...init,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Search Console HTTP '+response.status+'. Check property verification, read access and API setup.');
  return response.json();
}
const site=await read('');
if(site.siteUrl!==property||!['siteOwner','siteFullUser','siteRestrictedUser'].includes(site.permissionLevel))
  throw Error('Search Console property not verified or unavailable.');
const result=guideSummary(scope,await read('/searchAnalytics/query',{method:'POST',body:JSON.stringify(query)}));
await mkdir('.preview',{recursive:true});
const file='.preview/gsc-guide-'+from+'-'+to+'-'+Date.now()+'.json';
await writeFile(file,JSON.stringify(result,null,2),{flag:'wx',mode:0o600});
console.log(file);
