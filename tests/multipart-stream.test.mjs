import test from 'node:test';
import assert from 'node:assert/strict';
import {readMultipart} from '../lib/funtrack/multipart-stream.mjs';
import {ApiError} from '../lib/funtrack/rules.mjs';

const text=value=>new TextEncoder().encode(value),say=bytes=>new TextDecoder().decode(bytes);
const join=parts=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
// A body handed over in pieces of the given sizes (the last size repeats). `state.cancelled` says the reader let go of it.
function pieces(bytes,sizes,state={}){
  let at=0,turn=0;
  return new ReadableStream({pull(controller){if(at>=bytes.length){controller.close();return;}const size=sizes[Math.min(turn++,sizes.length-1)];controller.enqueue(bytes.slice(at,at+size));at+=size;},cancel(){state.cancelled=true;}});
}
// Collects every part whole, with where its content began.
async function collect(body,type,options){
  const parts=[];
  await readMultipart(body,type,(part,offset)=>{const chunks=[],entry={...part,offset,ended:false};parts.push(entry);return {write(bytes){chunks.push(bytes.slice());},end(){entry.bytes=join(chunks);entry.ended=true;}};},options);
  return parts;
}
// What curl -F sends: the file first, then the text fields, then the cover.
const BOUNDARY='------------------------4f1c9a7be02d5a11';
function curlBody(entries,boundary=BOUNDARY){
  const out=[];
  for(const entry of entries){
    out.push(text(`--${boundary}\r\nContent-Disposition: form-data; name="${entry.name}"${entry.filename===undefined?'':`; filename="${entry.filename}"`}\r\n${entry.type?`Content-Type: ${entry.type}\r\n`:''}\r\n`),entry.bytes,text('\r\n'));
  }
  out.push(text(`--${boundary}--\r\n`));
  return join(out);
}
const TYPE='multipart/form-data; boundary='+BOUNDARY;
const refuses=async(run,status,code)=>{await assert.rejects(run,error=>{assert(error instanceof ApiError,String(error?.stack||error));assert.equal(error.code,code);assert.equal(error.status,status);return true;});};

test('a curl upload is read part by part, whatever sizes its bytes arrive in',async()=>{
  // Content that almost looks like the boundary, lone carriage returns, and bytes that are not text at all.
  const tricky=join([text('<!doctype html><html><body>\r\n--'+BOUNDARY.slice(0,-1)+'Z\r\n-\r\n--\r\n\r\r\n'),new Uint8Array([0,255,13,10,45,45,13]),text('結束</body></html>')]);
  const png=new Uint8Array([137,80,78,71,13,10,26,10,13,10,45,45,1,2,3]);
  const entries=[
    {name:'file',filename:'index.html',type:'text/html',bytes:tricky},
    {name:'name',bytes:text('作品 "一" 号')},
    {name:'desc',bytes:text('')},
    {name:'category',bytes:text('game')},
    {name:'cover',filename:'cover.png',type:'image/png',bytes:png},
  ],body=curlBody(entries);
  for(const sizes of [[body.length],[1],[2],[3],[7],[64],[1000],[1,5,2,9,300],[body.length-1,1],[5,body.length]]){
    const parts=await collect(pieces(body,sizes),TYPE);
    assert.deepEqual(parts.map(part=>[part.name,part.filename,part.type]),[['file','index.html','text/html'],['name',undefined,''],['desc',undefined,''],['category',undefined,''],['cover','cover.png','image/png']],String(sizes));
    for(const [index,part] of parts.entries()){
      assert(part.ended);assert.deepEqual(part.bytes,entries[index].bytes,part.name+' in pieces of '+sizes);
      // The offset is where this part's own bytes begin in the body.
      assert.deepEqual(body.slice(part.offset,part.offset+part.bytes.length),entries[index].bytes,part.name+' offset');
    }
  }
});

test('it reads what a browser or fetch sends as FormData, with names that need quoting',async()=>{
  const form=new FormData(),file=new Uint8Array(70000).map((_,i)=>i%251);
  form.set('file',new File([file],'我的 "作品".html',{type:'text/html'}));form.set('name','Agent game');form.set('cover',new File([],'empty.png',{type:'image/png'}));
  const response=new Response(form),type=response.headers.get('content-type'),body=new Uint8Array(await response.arrayBuffer());
  for(const sizes of [[body.length],[4096],[13]]){
    const parts=await collect(pieces(body,sizes),type);
    assert.deepEqual(parts.map(part=>part.name),['file','name','cover']);
    assert.equal(parts[0].filename,'我的 "作品".html');assert.equal(parts[0].type,'text/html');assert.deepEqual(parts[0].bytes,file);
    assert.equal(say(parts[1].bytes),'Agent game');assert.equal(parts[1].filename,undefined);
    assert.equal(parts[2].filename,'empty.png');assert.equal(parts[2].bytes.length,0);
  }
  // A quoted boundary parameter, other parameters around it, and any letter case of the type.
  const quoted=await collect(pieces(curlBody([{name:'a',bytes:text('1')}],'simple boundary'),[9]),'Multipart/Form-Data; charset=utf-8; boundary="simple boundary"');
  assert.equal(say(quoted[0].bytes),'1');
});

test('a large file is handed over a piece at a time and never held whole',async()=>{
  const big=new Uint8Array(3*1024*1024+17).map((_,i)=>(i*31)%256),body=curlBody([{name:'file',filename:'big.html',type:'text/html',bytes:big},{name:'name',bytes:text('after')}]);
  let writing=0,overlap=false,largest=0,total=0,writes=0;const seen=[];
  await readMultipart(pieces(body,[65536]),TYPE,part=>({
    async write(bytes){if(writing)overlap=true;writing++;if(part.name==='file'){largest=Math.max(largest,bytes.length);total+=bytes.length;writes++;seen.push(bytes.slice());}await new Promise(done=>setTimeout(done,0));writing--;},
    end(){},
  }));
  assert.equal(overlap,false,'The next bytes are not read until a write has settled');
  assert.equal(total,big.length);assert.deepEqual(join(seen),big);
  assert(largest<=65536+BOUNDARY.length+8,'A piece is about what arrived, not the file: '+largest);assert(writes>=40);
});

test('a body that is not a complete form is refused',async()=>{
  const good=curlBody([{name:'file',filename:'a.html',type:'text/html',bytes:text('<!doctype html>hello')},{name:'name',bytes:text('x')}]);
  const broken={
    'cut off inside a part':good.slice(0,good.length-40),
    'no closing boundary':good.slice(0,good.length-(BOUNDARY.length+6)),
    'closing boundary without its dashes':join([good.slice(0,good.length-4),text('\r\n')]),
    'text before the first boundary':join([text('preamble\r\n'),good]),
    'no blank line after the headers':text(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="a"\r\n1\r\n--${BOUNDARY}--\r\n`),
    'a part with no name':text(`--${BOUNDARY}\r\nContent-Type: text/plain\r\n\r\n1\r\n--${BOUNDARY}--\r\n`),
    'something else after a boundary':text(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="a"\r\n\r\n1\r\n--${BOUNDARY}xx\r\n`),
    'headers that never end':join([text(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="a"\r\nX-Pad: `),new Uint8Array(20000).fill(97)]),
    'nothing at all':new Uint8Array(0),
  };
  for(const [what,body] of Object.entries(broken))for(const sizes of [[body.length||1],[5]])await refuses(()=>collect(pieces(body,sizes),TYPE),400,'INVALID_FORM').catch(error=>{error.message=what+': '+error.message;throw error;});
  // What was left unread is let go, so a refused upload does not keep arriving.
  const state={};
  await refuses(()=>collect(pieces(join([text('preamble\r\n'),good,new Uint8Array(100000)]),[5],state),TYPE),400,'INVALID_FORM');
  assert.equal(state.cancelled,true);
  // An empty form is a form: only the closing boundary.
  assert.deepEqual(await collect(pieces(text(`--${BOUNDARY}--\r\n`),[3]),TYPE),[]);
});

test('only a multipart form with a boundary is read at all',async()=>{
  const body=curlBody([{name:'a',bytes:text('1')}]);
  for(const type of ['','application/json','text/html','multipart/form-data','multipart/form-data; boundary=','multipart/mixed; boundary='+BOUNDARY,null]){
    const state={};let opened=0;
    await refuses(()=>readMultipart(pieces(body,[5],state),type,()=>{opened++;return {write(){},end(){}};}),415,'FORM_REQUIRED');
    assert.equal(opened,0);
  }
  await refuses(()=>readMultipart(null,TYPE,()=>({write(){},end(){}})),400,'INVALID_FORM');
});

test('reading stops at the size it was told, and when a part refuses its bytes',async()=>{
  const body=curlBody([{name:'file',filename:'a.html',type:'text/html',bytes:new Uint8Array(50000)},{name:'name',bytes:text('x')}]);
  assert.equal((await collect(pieces(body,[4096]),TYPE,{maxBytes:body.length})).length,2,'Exactly the size allowed is read');
  const over={};let written=0;
  await refuses(()=>readMultipart(pieces(body,[4096],over),TYPE,()=>({write(bytes){written+=bytes.length;},end(){}}),{maxBytes:20000}),413,'BODY_TOO_LARGE');
  assert(written<=20000,'Nothing past the limit reaches a part');assert.equal(over.cancelled,true);
  // A part can stop the upload with its own reason: that reason is what comes out, and the rest is not read.
  const stopped={},reason=new ApiError(413,'HTML_TOO_LARGE','too big');let after=0;
  await assert.rejects(()=>readMultipart(pieces(body,[4096],stopped),TYPE,part=>({write(bytes){after+=bytes.length;if(after>10000)throw reason;},end(){}})),error=>error===reason);
  assert.equal(stopped.cancelled,true);assert(after<20000);
  // The same when opening a part fails, or when ending it does.
  const opening=new Error('no room');
  await assert.rejects(()=>readMultipart(pieces(body,[4096]),TYPE,()=>{throw opening;}),error=>error===opening);
  const ending=new Error('could not finish');
  await assert.rejects(()=>readMultipart(pieces(body,[4096]),TYPE,()=>({write(){},end(){throw ending;}})),error=>error===ending);
});
