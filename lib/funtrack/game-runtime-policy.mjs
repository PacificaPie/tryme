import {networkPolicy,NETWORK_KINDS,parseRuntimeHeader,RUNTIME_HEADER_BYTES} from '../../public/runtime-package.js';
export {parseRuntimeHeader,RUNTIME_HEADER_BYTES};
export function runtimeConfig(env){
  if(env.FUNTRACK_GAME_RUNTIME_ENABLED!=='1')return null;
  const parent=new URL(env.APP_ORIGIN),domain=String(env.GAME_CONTENT_DOMAIN||'');
  if(parent.protocol!=='https:'||parent.origin!==env.APP_ORIGIN||!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(domain)||domain===parent.hostname||domain.endsWith('.'+parent.hostname)||parent.hostname.endsWith('.'+domain))throw Error('Invalid independent game content domain');
  // Explicit operator attestation: checking strings alone cannot establish a
  // registrable-domain boundary for every public suffix (e.g. co.uk).
  if(env.GAME_CONTENT_DOMAIN_APPROVED!=='1')throw Error('Independent domain must be verified before enabling');
  const approved=networkPolicy(JSON.parse(env.GAME_NETWORK_ORIGINS||'{}'));
  for(const origins of Object.values(approved))for(const value of origins){const host=new URL(value).hostname;if(host===parent.hostname||host.endsWith('.'+parent.hostname)||parent.hostname.endsWith('.'+host)||host===domain||host.endsWith('.'+domain)||/(^|\.)clerk\.(com|accounts\.dev)$/.test(host))throw Error('Platform identity domains cannot be approved');}
  return {parent:parent.origin,domain,shell:'https://player.'+domain,approved};
}
export function approveRuntime(manifest,config){
  if(!config)throw Error('Connected works are not enabled');
  for(const kind of NETWORK_KINDS)for(const value of manifest.network[kind])if(!config.approved[kind].includes(value))throw Error('Network origin is not approved: '+value);
  return manifest;
}
export async function runtimeManifest(bucket,key){
  const object=await bucket.get(key,{range:{offset:0,length:RUNTIME_HEADER_BYTES}});
  if(!object)throw Error('Missing game object');
  const bytes=new Uint8Array(await object.arrayBuffer());
  return parseRuntimeHeader(bytes,object.size);
}
export function workOrigin(workId,scope,config){
  if(!/^[a-z0-9-]{8,40}$/.test(workId)||!/^[a-f0-9]{20}$/.test(scope))throw Error('Invalid work identity');
  return 'https://w-'+workId+'-'+scope+'.'+config.domain;
}
export function runtimeCSP(manifest,config){
  return ["sandbox allow-scripts allow-same-origin allow-pointer-lock","default-src 'none'",...NETWORK_KINDS.map(kind=>`${kind}-src 'self' ${['script','style'].includes(kind)?"'unsafe-inline' ":''}${['img','font','media'].includes(kind)?'data: blob: ':''}${manifest.network[kind].join(' ')}`),"worker-src 'none'","child-src 'none'","object-src 'none'","form-action 'none'","base-uri 'none'",'frame-ancestors '+config.parent+' '+config.shell].join('; ');
}

// Capture workers render offline HTML, not the indexed connected-work transport.
// Check before reserving browser time, including jobs queued by an older release.
export async function offlineCaptureAllowed(bucket,work){
  if(!work?.game_key)return true;
  const object=await bucket.get(work.game_key,{range:{offset:0,length:RUNTIME_HEADER_BYTES}});
  if(!object)return true;
  try{return !parseRuntimeHeader(new Uint8Array(await object.arrayBuffer()),object.size);}
  catch{return false;}
}
