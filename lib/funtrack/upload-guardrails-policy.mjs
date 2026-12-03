// Server-only admission policy. This does not enable the large-upload route.
export const UPLOAD_HARD_MAX_BYTES=100_000_000;
export const UPLOAD_PART_BYTES=8*1024*1024;
const FIELDS={
  maxBytes:['MAX_BYTES',100_000_000,1,UPLOAD_HARD_MAX_BYTES],
  ownerDailyBytes:['OWNER_DAILY_BYTES',1_000_000_000,0,100_000_000_000],
  ownerStorageBytes:['OWNER_STORAGE_BYTES',2_000_000_000,0,1_000_000_000_000],
  siteDailyBytes:['SITE_DAILY_BYTES',10_000_000_000,0,1_000_000_000_000],
  siteStorageBytes:['SITE_STORAGE_BYTES',100_000_000_000,0,10_000_000_000_000],
  ownerSessions:['OWNER_SESSIONS',3,0,10],
  siteSessions:['SITE_SESSIONS',20,0,100],
  ownerParts:['OWNER_PARTS',2,0,4],
  sessionSeconds:['SESSION_SECONDS',86400,60,86400],
};
export class UploadGuardError extends Error{
  constructor(code,status=429){super(code);this.name='UploadGuardError';this.code=code;this.status=status;this.retryAfter=status===429?60:null;}
}
const fail=(code,status)=>{throw new UploadGuardError(code,status);};
const freeze=policy=>Object.freeze({...policy,errors:Object.freeze(policy.errors)});
export function uploadGuardPolicy(env={}){
  const policy={version:1,partBytes:UPLOAD_PART_BYTES,transferMultiplier:2,errors:[]};
  for(const [name,[suffix,fallback,min,max]] of Object.entries(FIELDS)){
    const key='FUNTRACK_UPLOAD_'+suffix,value=env[key];
    const parsed=value===undefined?fallback:typeof value==='number'?value:typeof value==='string'&&/^\d+$/.test(value)?Number(value):NaN;
    if(!Number.isSafeInteger(parsed)||parsed<min||parsed>max){policy.errors.push(key);policy[name]=fallback;}else policy[name]=parsed;
  }
  for(const [name,key] of [['paused','FUNTRACK_UPLOAD_PAUSED'],['largePaused','FUNTRACK_LARGE_UPLOAD_PAUSED']]){
    const value=env[key];
    if(value===undefined||value==='0')policy[name]=false;
    else if(value==='1')policy[name]=true;
    else{policy.errors.push(key);policy[name]=true;}
  }
  // Invalid configuration never silently replaces an intended cap with a looser default.
  policy.valid=policy.errors.length===0;
  if(!policy.valid)policy.paused=true;
  return freeze(policy);
}
export function assertUploadAdmission(policy,bytes){
  if(!policy?.valid)fail('UPLOAD_CONFIG_INVALID',503);
  if(policy.paused)fail('UPLOAD_PAUSED',503);
  if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>policy.maxBytes)fail('UPLOAD_SIZE_LIMIT',413);
  if(bytes>16*1024*1024&&policy.largePaused)fail('LARGE_UPLOAD_PAUSED',503);
}
export function uploadGuardCapabilities(policy,{largeRouteReady=false}={}){
  return {accepting:policy.valid&&!policy.paused,
    maxBytes:Math.min(policy.maxBytes,largeRouteReady&&!policy.largePaused?UPLOAD_HARD_MAX_BYTES:16*1024*1024),
    partBytes:policy.partBytes,ownerDailyBytes:policy.ownerDailyBytes,ownerStorageBytes:policy.ownerStorageBytes};
}
