import {randomUUID} from 'node:crypto';

// Gives a fixture's bucket what R2 has and the plain fixture leaves out: head, a streamed body on get, and
// multipart uploads. Like R2, an upload completes only when every part but the last has one size of at least
// 5 MiB, and a part is read while uploadPart runs (so the caller may reuse its buffer afterwards).
// `now` dates what is stored, for list(). hooks.completed runs right after an upload has completed.
export function withMultipart(f,{now=()=>new Date()}={}){
  const open=new Map(),log={created:0,completed:0,aborted:0,parts:[],keys:[]},faults={part:0,abort:0},hooks={completed:null},stored=new Map();
  const get=f.bucket.get.bind(f.bucket),put=f.bucket.put.bind(f.bucket);
  f.bucket.put=async(key,...rest)=>{const result=await put(key,...rest);stored.set(key,now());return result;};
  f.bucket.head=async key=>f.objects.has(key)?{key,size:f.objects.get(key).length}:null;
  // R2's list: keys under a prefix in order, a page at a time, each with when it was stored.
  f.bucket.list=async({prefix='',limit=1000,cursor,startAfter}={})=>{
    const keys=[...f.objects.keys()].filter(key=>key.startsWith(prefix)&&(cursor||!startAfter||key>startAfter)).sort(),from=cursor?keys.indexOf(cursor)+1:0,page=keys.slice(from,from+limit),truncated=from+limit<keys.length;
    return {objects:page.map(key=>({key,size:f.objects.get(key).length,uploaded:stored.get(key)??new Date(0)})),truncated,...truncated?{cursor:page.at(-1)}:{}};
  };
  f.bucket.get=async key=>{const object=await get(key);return object?{...object,body:new Blob([f.objects.get(key)]).stream()}:null;};
  const handle=(key,uploadId)=>({uploadId,
    async uploadPart(number,value){
      const upload=open.get(uploadId);if(!upload)throw Error('NoSuchUpload');
      if(faults.part&&--faults.part===0)throw Error('R2 part unavailable');
      const bytes=new Uint8Array(await new Response(value).arrayBuffer());
      upload.parts.set(number,bytes);log.parts.push(bytes.length);
      return {partNumber:number,etag:'etag-'+number+'-'+bytes.length};
    },
    async complete(parts){
      const upload=open.get(uploadId);if(!upload)throw Error('NoSuchUpload');
      const chosen=parts.map(part=>{const bytes=upload.parts.get(part.partNumber);if(!bytes||part.etag!=='etag-'+part.partNumber+'-'+bytes.length)throw Error('InvalidPart');return bytes;});
      if(!chosen.length)throw Error('MalformedXML: no parts');
      if(parts.some((part,index)=>part.partNumber!==index+1))throw Error('InvalidPartOrder');
      if(chosen.slice(0,-1).some(bytes=>bytes.length!==chosen[0].length||bytes.length<5*1024*1024))throw Error('EntityTooSmall: every part but the last must have one size of at least 5 MiB');
      f.objects.set(key,new Uint8Array(await new Blob(chosen).arrayBuffer()));stored.set(key,now());
      open.delete(uploadId);log.completed++;log.keys.push(key);
      await hooks.completed?.(key);
      return f.bucket.head(key);
    },
    async abort(){if(faults.abort){faults.abort--;throw Error('R2 unavailable');}if(!open.delete(uploadId))throw Error('NoSuchUpload');log.aborted++;},
  });
  f.bucket.createMultipartUpload=async(key,options)=>{const uploadId=randomUUID();open.set(uploadId,{key,options,parts:new Map()});log.created++;return handle(key,uploadId);};
  f.bucket.resumeMultipartUpload=handle;
  return {open,log,faults,hooks,stored};
}
