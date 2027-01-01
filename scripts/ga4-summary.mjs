// Explicit operator action only. This module is never imported by the application.
import {ga4Requests,summarizeGA4} from '../public/ga4-summary.js';
import {mkdir,writeFile} from 'node:fs/promises';

const [mode,property,host,from,to]=process.argv.slice(2);
const token=process.env.GA4_READ_TOKEN;
if(mode!=='--fetch'||!/^\d{1,18}$/.test(property)||!token)
  throw Error('Use --fetch PROPERTY_NUMBER HOST YYYY-MM-DD YYYY-MM-DD with a local read-only GA4_READ_TOKEN.');
const scope={host,from,to},body=JSON.stringify(ga4Requests(scope));
const res=await fetch('https://analyticsdata.googleapis.com/v1beta/properties/'+property+':batchRunReports',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body,
  redirect:'error',signal:AbortSignal.timeout(20000)
});
if(!res.ok)throw Error('GA4 request failed (HTTP '+res.status+'). Check property access, scopes and API configuration.');
const summary=summarizeGA4(scope,await res.json());
await mkdir('.preview',{recursive:true});
const file='.preview/ga4-'+host+'-'+from+'-'+to+'-'+Date.now()+'.json';
await writeFile(file,JSON.stringify(summary,null,2),{flag:'wx',mode:0o600});
console.log(file);
