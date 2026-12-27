import {registerMessages,t} from './i18n.js';
registerMessages({'电脑封面':'Desktop cover','手机封面':'Phone cover','已设置':'Ready','未设置':'Not set'});
export function targets(d){
  if(d.category!=='game'||!d.devices)return [];
  return d.devices==='both'?['desktop','mobile']:[d.devices];
}
export function mountTargets(root,d,change){
  const bar=document.createElement('div');
  bar.className='cover-targets';
  root.before(bar);
  let selected='desktop',last;
  const current=()=>targets(d).length===2?selected:targets(d)[0];
  bar.onclick=e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled||button.dataset.target===selected)return;
    selected=button.dataset.target;
    change();
    bar.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  };
  return {phone:()=>current()==='mobile',refresh(desktop,mobile,locked){
    const ids=targets(d);
    const key=JSON.stringify([ids,current(),desktop,mobile,locked]);
    if(key===last)return;
    last=key;
    bar.hidden=!ids.length;
    bar.replaceChildren();
    for(const id of ids){
      const phone=id==='mobile',url=phone?mobile:desktop;
      const el=document.createElement(ids.length===2?'button':'div');
      if(ids.length===2){
        el.type='button';el.dataset.target=id;el.disabled=locked;
        el.setAttribute('aria-pressed',String(current()===id));
      }
      const frame=document.createElement('span');
      frame.className='target-'+id;
      if(url){
        // Do not let a full-resolution cover size the picker before its styles load.
        const img=new Image(phone?18:27,phone?24:17);
        img.alt='';img.src=url;frame.append(img);
      }
      const label=document.createElement('span');
      label.textContent=t(phone?'手机封面':'电脑封面');
      const size=document.createElement('small');
      size.textContent=phone?'3:4':'16:10';
      el.setAttribute('aria-label',[label.textContent,size.textContent,t(url?'已设置':'未设置')].join(' · '));
      if(url)el.className='cover-ready';
      label.append(size);el.append(frame,label);bar.append(el);
    }
  }};
}
