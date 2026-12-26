import {registerMessages,t} from './i18n.js';
import {composeCover,PHONE_TITLE_LAYOUT} from './cover-title.js';
import {fitCoverFile} from './publish-ai.js';
registerMessages({
 '手机预览':'Phone preview','自动裁切':'Auto crop','重新构图（消耗 1 次生成）':'Recompose (uses 1 generation)',
 '正在生成手机封面…':'Creating phone cover…','生成失败，已保留自动裁切':'Generation failed. Keeping auto crop.',
 '改用自动裁切':'Use auto crop','独立竖图':'Portrait cover','请等待手机封面生成，或取消生成。':'Wait for the phone cover or cancel.',
 '取消生成':'Cancel generation','竖图仅随本次发布保存':'Portrait saved on publication only'
});
export function mountPortrait(root,api,get){
 const box=document.createElement('div');
 box.className='game-portrait';
 box.innerHTML='<img alt=""><div><strong></strong><small role="status"></small><button type="button"></button></div>';
 root.after(box);
 const img=box.querySelector('img'),status=box.querySelector('small'),button=box.querySelector('button');
 box.querySelector('strong').textContent=t('手机预览')+' · 3:4';
 let file=null,url='',job=null,failed=false,source,signature;
 function clear(){
   job?.abort();job=null;
   if(url)URL.revokeObjectURL(url);
   file=null;url='';failed=false;
 }
 function refresh(){
   const s=get(),next=JSON.stringify([s.category,s.devices,s.name,s.desc]);
   if(source!==s.file||signature!==next){clear();source=s.file;signature=next;}
   root.classList.toggle('phone-only',s.category==='game'&&s.devices==='mobile');
   box.hidden=!source||!(s.category==='website'||(s.category==='game'&&s.devices==='both'));
   if(box.hidden)return;
   if(img.getAttribute('src')!==(url||s.preview))img.src=url||s.preview;
   status.textContent=t(job?'正在生成手机封面…':file?'竖图仅随本次发布保存':failed?'生成失败，已保留自动裁切':'自动裁切');
   button.hidden=(!s.offer&&!file&&!job);
   button.disabled=s.pending||(!job&&!file&&!s.available);
   button.textContent=t(job?'取消生成':file?'改用自动裁切':'重新构图（消耗 1 次生成）');
 }
 button.onclick=async()=>{
   if(file||job){clear();refresh();return;}
   const s=get(),controller=new AbortController();
   job=controller;refresh();
   try{
     const body=new FormData();
     body.set('image',source);body.set('name',s.name||'');body.set('desc',s.desc||'');
     body.set('category',s.category);body.set('aspect','portrait');
     const {image}=await api('/api/ai/cover',{method:'POST',body,headers:{'Idempotency-Key':crypto.randomUUID()},signal:controller.signal,timeoutMs:150000});
     if(job!==controller)return;
     const bg=new File([Uint8Array.from(atob(image.base64),c=>c.charCodeAt(0))],'art.jpg',{type:image.mime});
     const result=await composeCover(bg,s.name,{fit:fitCoverFile,layout:PHONE_TITLE_LAYOUT});
     if(job!==controller)return;
     file=result;url=URL.createObjectURL(file);
   }catch{if(job===controller)failed=true;}
   finally{if(job===controller){job=null;refresh();}}
 };
 refresh();
 return {refresh,dispose:clear,get file(){return file;},get busy(){return Boolean(job);}};
}
