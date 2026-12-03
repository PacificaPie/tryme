import {gameDocument} from './rules.mjs';

// Only the bounded platform script and the player's save are built in memory.
// R2 bytes follow on demand. In particular, do not call object.text(), tee the
// body, or start an unbounded background pipe before the player reads it.
export function gameDocumentStream(body,parentOrigin,save=null){
  const source=typeof body?.getReader==='function'?body:new Response(body).body;
  if(!source)throw new TypeError('A game body is required');
  const reader=source.getReader(),prefix=new TextEncoder().encode(gameDocument('',parentOrigin,save));
  let started=false,finished=false;
  const release=()=>{if(!finished){finished=true;reader.releaseLock();}};
  return new ReadableStream({
    async pull(controller){
      if(!started){started=true;controller.enqueue(prefix);return;}
      try{
        const chunk=await reader.read();
        if(chunk.done){release();controller.close();}else controller.enqueue(chunk.value);
      }catch(error){release();controller.error(error);}
    },
    async cancel(reason){try{await reader.cancel(reason);}finally{release();}},
  },{highWaterMark:0});
}
