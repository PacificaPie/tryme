// A bounded, indexed HTML transport. The runtime serves its files as real HTTP
// resources; this does not replace fetch/XHR or execute a virtual filesystem.
export const RUNTIME_MAGIC='<!doctype html>\n<!--TRYME-RUNTIME-1\n';
export const RUNTIME_HEADER_BYTES=128*1024;
export const RUNTIME_MAX_BYTES=100000000;
export const RUNTIME_TRAILER='\n-->\n';
const opening='\n-->\n<body><p>This work requires the TryMe isolated player.</p></body><!--\n';
export const NETWORK_KINDS=['connect','script','style','img','font','media'];
const types={html:'text/html',htm:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',txt:'text/plain',csv:'text/csv',tsv:'text/tab-separated-values',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',ico:'image/x-icon',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',mp4:'video/mp4',webm:'video/webm',glb:'model/gltf-binary',gltf:'model/gltf+json',bin:'application/octet-stream'};
export function runtimePath(value){
  if(typeof value!=='string'||value.length>500||!value||/[\\%?#:\x00-\x1f\x7f<>]/.test(value)||value.split('/').some(p=>!p||p==='.'||p==='..'||p.startsWith('.')||/^(?:node_modules|package-lock\.json|package\.json|yarn\.lock)$/i.test(p)))throw Error('Invalid runtime file path');
  return value;
}
export function runtimeMime(path){return types[path.split('.').pop().toLowerCase()]||'application/octet-stream';}
export function networkPolicy(value={}){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!NETWORK_KINDS.includes(k)))throw Error('Invalid network policy');
  return Object.fromEntries(NETWORK_KINDS.map(kind=>{
    const items=value[kind]||[];
    if(!Array.isArray(items)||items.length>12)throw Error('Too many network origins');
    const origins=[...new Set(items.map(item=>{
      const u=new URL(item);
      if(u.origin!==item||u.username||u.password||!['https:',...(kind==='connect'?['wss:']:[])].includes(u.protocol)||u.port||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||/(?:^|\.)(localhost|local|internal|invalid|test|example|onion|lan)$/.test(u.hostname))throw Error('Use exact public HTTPS origins (WSS for sockets)');
      return u.origin;
    }))].sort();return [kind,origins];
  }));
}
export function parseRuntimeHeader(bytes,totalBytes){
  const text=new TextDecoder().decode(bytes.subarray(0,RUNTIME_HEADER_BYTES));
  if(!text.startsWith(RUNTIME_MAGIC))return null;
  const end=text.indexOf(opening,RUNTIME_MAGIC.length);
  if(end<0)throw Error('Incomplete runtime header');
  const data=JSON.parse(text.slice(RUNTIME_MAGIC.length,end));
  if(data.v!==1||!Array.isArray(data.files)||!data.files.length||data.files.length>512)throw Error('Invalid runtime manifest');
  const entry=runtimePath(data.entry),network=networkPolicy(data.network),seen=new Set();let offset=0;
  const files=data.files.map(file=>{
    const path=runtimePath(file.path);
    if(seen.has(path)||file.type!==runtimeMime(path)||!Number.isSafeInteger(file.bytes)||file.bytes<0||file.offset!==offset||file.length!==4*Math.ceil(file.bytes/3))throw Error('Invalid runtime file index');
    seen.add(path);offset+=file.length;return {path,type:file.type,bytes:file.bytes,offset:file.offset,length:file.length};
  });
  const dataStart=new TextEncoder().encode(text.slice(0,end+opening.length)).length;
  if(dataStart>RUNTIME_HEADER_BYTES||!seen.has(entry)||runtimeMime(entry)!=='text/html'||dataStart+offset+RUNTIME_TRAILER.length!==totalBytes||totalBytes>RUNTIME_MAX_BYTES)throw Error('Invalid runtime package size or entry');
  return {v:1,entry,network,files,dataStart};
}
const asciiJSON=value=>JSON.stringify(value).replace(/[<>&\u0080-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
export async function makeRuntimePackage(entries,{entry='index.html',network={},maxBytes=RUNTIME_MAX_BYTES}={}){
  if(!entries.length||entries.length>512)throw Error('Choose at most 512 built files');
  const files=[],parts=[],seen=new Set();let offset=0;
  for(const item of entries){
    const path=runtimePath(item.path);if(seen.has(path))throw Error('Duplicate file: '+path);seen.add(path);
    if(offset+4*Math.ceil(item.file.size/3)>maxBytes)throw Error('Runtime package is too large');
    const bytes=new Uint8Array(await item.file.arrayBuffer());let encoded='';
    for(let at=0;at<bytes.length;at+=24576)encoded+=btoa(String.fromCharCode(...bytes.subarray(at,at+24576)));
    files.push({path,type:runtimeMime(path),bytes:bytes.length,offset,length:encoded.length});parts.push(encoded);offset+=encoded.length;
  }
  const header=RUNTIME_MAGIC+asciiJSON({v:1,entry:runtimePath(entry),network:networkPolicy(network),files})+opening;
  const file=new File([header,...parts,RUNTIME_TRAILER],'tryme-connected.html',{type:'text/html'});
  if(file.size>maxBytes)throw Error('Runtime package is too large');
  parseRuntimeHeader(new TextEncoder().encode(header),file.size);
  return file;
}
