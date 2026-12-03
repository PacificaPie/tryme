import {createHash} from 'node:crypto';
import {fail} from './rules.mjs';

// One chunk is live at a time. The R2 sink receives a runtime-known length;
// no request, assembled object, or UTF-8 document is buffered as a whole.
export async function writeUploadPart(body,bytes,expectedHash,write,{fixedLength=n=>new FixedLengthStream(n)}={}){
  if(!body)fail(413,'UPLOAD_PART_SIZE','上传分片为空，请重试');
  const stream=fixedLength(bytes),writer=stream.writable.getWriter(),reader=body.getReader(),hash=createHash('sha256');
  let count=0;
  const storing=Promise.resolve().then(()=>write(stream.readable));
  // Abort the source as well as the sink when R2 rejects early.
  storing.catch(async error=>{await Promise.allSettled([reader.cancel(error),writer.abort(error)]);});
  const pumping=(async()=>{
    try{
      while(true){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>bytes)fail(413,'UPLOAD_PART_SIZE','上传分片大小不符，请重新选择原文件');hash.update(value);await writer.write(value);}
      if(count!==bytes)fail(413,'UPLOAD_PART_SIZE','上传中断，请重试未完成的分片');
      if(hash.digest('hex')!==expectedHash)fail(422,'UPLOAD_HASH_MISMATCH','文件内容校验失败，请重新选择原文件');
      await writer.close();
    }catch(error){await Promise.allSettled([reader.cancel(error),writer.abort(error)]);throw error;}
    finally{reader.releaseLock();writer.releaseLock();}
  })();
  const [pumped,stored]=await Promise.allSettled([pumping,storing]);
  if(pumped.status==='rejected')throw pumped.reason;
  if(stored.status==='rejected')throw stored.reason;
  return stored.value;
}

export async function inspectUploadedHTML(object,expectedBytes){
  if(!object?.body||object.size!==expectedBytes)fail(422,'UPLOAD_OBJECT_CHANGED','上传文件不完整，请重试');
  const reader=object.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),hash=createHash('sha256');
  let count=0,prefix='',recognized=false;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;count+=value.byteLength;
      if(count>expectedBytes)fail(422,'UPLOAD_OBJECT_CHANGED','上传文件大小已变化');
      hash.update(value);const text=decoder.decode(value,{stream:true});
      if(!recognized){prefix+=text.slice(0,65536-prefix.length);recognized=/^\s*(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i.test(prefix);if(!recognized&&prefix.length>=65536)fail(422,'INVALID_HTML','请上传完整的 UTF-8 HTML 文档');}
    }
    decoder.decode();
    if(count!==expectedBytes||!recognized)fail(422,'INVALID_HTML','请上传完整的 UTF-8 HTML 文档');
    return hash.digest('hex');
  }catch(error){await reader.cancel(error).catch(()=>{});if(error instanceof TypeError)fail(422,'INVALID_HTML','HTML 必须使用 UTF-8 编码');throw error;}
  finally{reader.releaseLock();}
}
