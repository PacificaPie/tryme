// One automatic attempt per private work draft. A terminal or interrupted attempt
// is never retried by navigation; only an explicit click creates another paid attempt.
// A manual-only context (the publish page, where a cover is drawn only on request) never starts by itself.
// How the last picture for this draft was drawn ('screenshot' or 'description'), so the next one can use the other way.
// Kept across failed and discarded attempts; older saved records only have `basis`.
const drawnBasis=record=>record?.lastBasis??(['ready','accepted','discarded'].includes(record?.status)?record.basis||'':'');
export function createCoverSuggestionController({getContext,generate,restore=async()=>null,persist=()=>{},onChange=()=>{},saved={},uuid=()=>crypto.randomUUID(),timers=globalThis,waitMs=15000}){
  const records={...saved};
  let key='',record=null,file=null,busy=false,disposed=false,revision=0,waitTimer,waited=false,available=null;
  const emit=()=>{if(!disposed)onChange({record,file,busy,available});};
  const save=()=>{if(key&&record)records[key]={...record};persist({...records});emit();};
  const current=(r,k)=>!disposed&&revision===r&&key===k&&getContext().key===k;
  async function start(explicit=false){
    const context=getContext();
    if(disposed||busy||!context.key||context.key!==key||context.pending||!context.active||!available?.enabled||available.remaining<=0)return;
    if(!explicit&&(context.choice||context.manualOnly||record))return;
    const r=++revision,k=key;
    busy=true;
    const previous=file,previousRecord=record,previousBasis=drawnBasis(previousRecord);
    record={status:'running',id:explicit?uuid():'auto:'+context.draftId,reference:context.reference||'',basis:context.reference?'screenshot':'description',lastBasis:previousBasis};
    save(); // Write the attempt marker BEFORE obtaining source bytes or dispatching a request.
    try{
      const result=await generate({...context,requestId:record.id,previousBasis,isCurrent:()=>current(r,k)});
      if(!current(r,k))return;
      file=result.file;record={...record,status:'ready',basis:result.basis,lastBasis:result.basis};
      await persist({...records,[k]:{...record}},{id:record.id,file});
      if(!current(r,k))return;
      records[k]={...record};available={...available,remaining:Math.max(0,available.remaining-1)};
    }catch(error){
      if(!current(r,k))return;
      const reason=error?.code||(error?.message==='AI_BAD_OUTPUT'?'AI_BAD_OUTPUT':'NETWORK');
      const interrupted=['NETWORK','AI_ALREADY_ATTEMPTED'].includes(reason);
      file=previous;record={...record,status:interrupted?'interrupted':'failed',error:interrupted?'':reason};
      if(error?.code==='AI_LIMIT')available={...available,remaining:0};
      // Preserve the previous usable candidate when an explicit replacement failed.
      if(previous)record={...previousRecord,status:'ready',error:error?.code||'NETWORK'};
      save();
    }finally{if(current(r,k)){busy=false;emit();}}
  }
  function sync(){
    if(disposed)return;
    const context=getContext(),nextKey=context.key||'';
    if(nextKey!==key){
      revision++;timers.clearTimeout(waitTimer);waitTimer=null;waited=false;key=nextKey;file=null;busy=false;record=records[key]||null;
      if(record?.status==='running'){record={...record,status:'interrupted'};save();}
      if(record?.status==='ready'){
        const r=revision,k=key,id=record.id;busy=true;
        void restore(id).then(value=>{
          if(!current(r,k))return;
          file=value;if(!file)record={...record,status:'interrupted',lastBasis:drawnBasis(record)};
        }).catch(()=>{if(current(r,k))record={...record,status:'interrupted',lastBasis:drawnBasis(record)};}).finally(()=>{if(current(r,k)){busy=false;save();}});
      }
    }
    // A replacement screenshot makes an unaccepted screenshot-based suggestion stale.
    // Do not spend again automatically just because the creator changed reference material.
    if(record?.reference&&context.reference&&record.reference!==context.reference){
      revision++;busy=false;file=null;record={...record,status:'stale',reference:context.reference};save();
    }
    emit();
    if(!context.active||context.pending||context.choice||context.manualOnly||record||!key)return;
    if(context.capturePending&&!waited){
      if(!waitTimer)waitTimer=timers.setTimeout(()=>{waited=true;waitTimer=null;sync();},waitMs);
      return;
    }
    void start();
  }
  return {
    sync,
    setAvailability(value){available=value;sync();},
    retry(){return start(true);},
    accept(){if(busy||!file||getContext().key!==key)return null;const chosen=file;file=null;record={...record,status:'accepted',error:''};save();return chosen;},
    discard(){if(busy)return;file=null;if(record){record={...record,status:'discarded',error:''};save();}},
    get state(){return {record,file,busy,available};},
    dispose(){disposed=true;revision++;timers.clearTimeout(waitTimer);},
  };
}
