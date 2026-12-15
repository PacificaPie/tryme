import {ApiError} from './rules.mjs';

// A multipart/form-data body read as it arrives, so that one large file in it never has to be held whole.
// request.formData() keeps the entire body in memory, which a Worker cannot do for a file of 100 MB.
//
//   await readMultipart(request.body, request.headers.get('content-type'), (part, offset) => sink, {maxBytes})
//
// `open` is called for each part in order with {name, filename, type} (filename is undefined for a plain
// field) and with `offset`, the number of body bytes that came before this part's own content. It answers a
// sink: write(bytes) receives the content piece by piece and may be async (nothing more is read until it
// settles); end() is called once when the part is complete. Whatever a sink throws is what readMultipart
// throws, and the rest of the body is then let go unread.
const HEADER_BYTES=16*1024;
const encoder=new TextEncoder();
const invalid=()=>new ApiError(400,'INVALID_FORM','上传表单无效');

// Where `needle` first begins in `bytes` at or after `from`; -1 when it does not.
function find(bytes,needle,from=0){
  const last=bytes.length-needle.length;
  for(let at=bytes.indexOf(needle[0],from);at!==-1&&at<=last;at=bytes.indexOf(needle[0],at+1)){
    let matched=1;
    while(matched<needle.length&&bytes[at+matched]===needle[matched])matched++;
    if(matched===needle.length)return at;
  }
  return -1;
}

function boundaryOf(contentType){
  const type=String(contentType??'');
  if(!/^multipart\/form-data\s*;/i.test(type))return '';
  const match=/;\s*boundary=(?:"([^"]+)"|([^;\s"]+))/i.exec(type),boundary=match?.[1]??match?.[2]??'';
  return boundary.length<=70?boundary:'';
}

// The parameters of a Content-Disposition value, read left to right so that text inside one quoted value is
// never taken for another parameter. Quoted values are written the way browsers and curl write them: a
// double quote as %22 and line breaks as %0D and %0A.
function parameters(value){
  const found={},pattern=/\s*;\s*([A-Za-z0-9_*-]+)=(?:"([^"]*)"|([^;]*))/y;
  pattern.lastIndex='form-data'.length;
  for(let match;(match=pattern.exec(value));){
    const key=match[1].toLowerCase();
    if(!(key in found))found[key]=(match[2]??match[3].trim()).replace(/%0A/gi,'\n').replace(/%0D/gi,'\r').replace(/%22/g,'"');
  }
  return found;
}
function describe(block){
  let name,filename,type='';
  for(const line of block.split('\r\n')){
    const colon=line.indexOf(':');
    if(colon<1)throw invalid();
    const key=line.slice(0,colon).trim().toLowerCase(),value=line.slice(colon+1).trim();
    if(key==='content-disposition'){
      if(!/^form-data\s*(?:;|$)/i.test(value))throw invalid();
      ({name,filename}=parameters(value));
    }else if(key==='content-type')type=value.toLowerCase();
  }
  if(typeof name!=='string')throw invalid();
  return {name,filename,type};
}

export async function readMultipart(body,contentType,open,{maxBytes=Infinity}={}){
  const boundary=boundaryOf(contentType);
  if(!boundary)throw new ApiError(415,'FORM_REQUIRED','请使用文件上传表单');
  if(!body)throw invalid();
  const reader=body.getReader(),opening=encoder.encode('--'+boundary),delimiter=encoder.encode('\r\n--'+boundary),blank=encoder.encode('\r\n\r\n');
  // `held` is what has arrived and not yet been used; `taken` counts the bytes used before it.
  let held=new Uint8Array(0),taken=0,received=0,ended=false;
  async function more(){
    while(!ended){
      const {done,value}=await reader.read();
      if(done){ended=true;break;}
      if(!value?.byteLength)continue;
      received+=value.byteLength;
      if(received>maxBytes)throw new ApiError(413,'BODY_TOO_LARGE','请求内容过大');
      const next=new Uint8Array(held.length+value.byteLength);next.set(held);next.set(value,held.length);held=next;
      return true;
    }
    return false;
  }
  const need=async count=>{while(held.length<count)if(!await more())return false;return true;};
  const drop=count=>{held=held.subarray(count);taken+=count;};
  try{
    if(!await need(opening.length)||find(held.subarray(0,opening.length),opening)!==0)throw invalid();
    drop(opening.length);
    while(true){
      // After a boundary: two dashes close the form, a line break begins the next part.
      if(!await need(2))throw invalid();
      if(held[0]===45&&held[1]===45)return;
      if(held[0]!==13||held[1]!==10)throw invalid();
      drop(2);
      let headers;
      while((headers=find(held,blank))===-1)if(held.length>HEADER_BYTES||!await more())throw invalid();
      if(headers>HEADER_BYTES)throw invalid();
      const part=describe(new TextDecoder().decode(held.subarray(0,headers)));
      drop(headers+blank.length);
      const sink=await open(part,taken);
      // The content runs to the next boundary. A boundary can arrive split across two pieces, so the last
      // few bytes are kept back until more has come.
      while(true){
        const at=find(held,delimiter);
        if(at!==-1){
          if(at)await sink.write(held.subarray(0,at));
          drop(at+delimiter.length);
          break;
        }
        const safe=held.length-(delimiter.length-1);
        if(safe>0){await sink.write(held.subarray(0,safe));drop(safe);}
        if(!await more())throw invalid();
      }
      await sink.end();
    }
  }finally{
    // Lets go of whatever was not read: a refused upload does not keep arriving.
    await reader.cancel().catch(()=>{});
  }
}
