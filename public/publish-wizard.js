import {gameDevices} from './game-devices.js';
import {t,registerMessages} from './i18n.js';
import {isPickableCategory} from './work-categories.js';
registerMessages({
 '上传步骤':'Publishing steps','选择游戏':'Choose game','填写介绍':'Add details','预览结果':'Preview result',
 '选择游戏的来源':'Choose where your game comes from',
 '介绍你的游戏':'Introduce your game','让大家一眼知道这是什么、有什么值得体验。':'Help people understand what it is and why they should try it.',
 '封面':'Cover',
 '上一步':'Back','下一步':'Next','确认并发布':'Confirm and publish',
 '游戏已发布，可以在这里完善封面。':'Your game is published. Finish choosing its cover here.',
 '外链封面已保存，可以查看游戏的展示效果。':'Your cover is saved. Review how your game appears.',
 '请先选择游戏文件。':'Choose your game file first.','请先完成仓库导入。':'Finish importing the repository first.',
 '请先选择游戏文件夹。':'Choose your game folder first.','等 Agent 传上来，或者改成自己上传。':'Wait for your Agent to upload it, or switch to uploading it yourself.','请填写完整的游戏网址。':'Enter a complete game URL.','请填写游戏名称。':'Enter a game name.','请填写一句介绍。':'Add a short description.','请选择游戏类型。':'Choose a game type.',
});
// A work comes from a file, a folder packed into one file, a GitHub project, or
// a link to a site that is already live somewhere else.
export const PUBLISH_SOURCES=Object.freeze(['html','folder','github','url','runtime']);
// A stored draft with a source this page does not know becomes a file upload
// from the first step. Its text is kept; media prepared for it is not reused.
// Never silently reclassify an old non-game draft. Ask before publishing it as a game.
export function normalizePublishDraft(draft){
 const rest={...draft};
 if(rest.category&&!isPickableCategory(rest.category))rest.confirmGame=true;
 rest.category='game';
 rest.devices=gameDevices(rest.devices);
 if(PUBLISH_SOURCES.includes(rest.source))return rest;
 const {media,upload,...kept}=rest;
 return {...kept,source:'html',step:0};
}
// A link needs a complete address, a GitHub import a finished import, and every
// other source a selected file, so a source this page does not know can never
// pass as "nothing to check". With 交给 Agent the first step waits for the Agent's upload,
// which the page loads and leaves as a file upload.
export function publishStepIssue(step,{via,source,file,ready,url,name,desc,category,devices}){
 if(step===0){
  if(via==='agent')return {field:'agent-panel',message:'等 Agent 传上来，或者改成自己上传。'};
  if(source==='github'){if(!ready)return {field:'github-url',message:'请先完成仓库导入。'};}
  else if(source==='url'){try{const u=new URL(url);if(!['http:','https:'].includes(u.protocol)||!u.hostname)throw Error();if(u.hostname==='github.com')return {field:'publish-url',message:'这是 GitHub 仓库页面，请选择 GitHub 导入，或填写部署后的 GitHub Pages 地址。'};}catch{return {field:'publish-url',message:'请填写完整的游戏网址。'};}}
  else if(!file)return source==='folder'?{field:'folder-input',message:'请先选择游戏文件夹。'}:{field:'game-file',message:'请先选择游戏文件。'};
 }
 if(step===1){if(!name?.trim())return {field:'publish-name',message:'请填写游戏名称。'};if(!desc?.trim())return {field:'publish-desc',message:'请填写一句介绍。'};if(!isPickableCategory(category))return {field:'publish-category',message:'请选择游戏类型。'};if(category==='game'&&gameDevices(devices)!==devices)return {field:'publish-devices',message:'请选择至少一种支持设备。'};}
 return null;
}
// The cover is chosen on the details step, which also publishes; the last label is the published result page.
const labels=['选择游戏','填写介绍','预览结果'];
export const PUBLISH_LAST_FORM_STEP=1;
export function publishProgress(current){
 const steps=labels.map((label,i)=>{
  if(current===1&&i===0){
   return `<span class="complete"><button type="button" class="publish-step-back"><b aria-hidden="true">←</b><span>${t(label)}</span></button></span>`;
  }
  return `<span class="${i===current?'current':i<current?'complete':''}" ${i===current?'aria-current="step"':''}><b>${i<current?'✓':i+1}</b><span>${t(label)}</span></span>`;
 });
 return `<nav class="publish-progress" aria-label="${t('上传步骤')}">${steps.join('')}</nav>`;
}
export function mountPublishWizard(form,{getState,onStep,onError,initialStep=0,onBack}){
 const last=PUBLISH_LAST_FORM_STEP;
 // A draft saved on the retired cover step comes back to the details step, where the cover now lives.
 let step=Math.max(0,Math.min(last,Number(initialStep)||0)),disposed=false;
 form.noValidate=true;form.classList.add('publish-wizard');
 const progress=document.createElement('div');form.prepend(progress);
 let stepBack;
 const stage=document.createElement('div');stage.className='publish-stage';progress.after(stage);
 const panels=Array.from({length:last+1},(_,i)=>{const p=document.createElement('section');p.className='publish-panel';p.dataset.step=i;p.setAttribute('aria-label',t(labels[i]));stage.append(p);return p;});
 const field=id=>form.querySelector('#'+id)?.closest('.field');
 const move=(i,nodes)=>nodes.filter(Boolean).forEach(node=>panels[i].append(node));
 move(0,[form.querySelector('#agent-pending'),form.querySelector('#publish-via'),form.querySelector('#agent-panel'),form.querySelector('.source-picker'),form.querySelector('#publish-import-availability'),field('game-file'),field('folder-input'),form.querySelector('#runtime-field'),field('github-url'),field('publish-url'),form.querySelector('#publish-size-notice'),form.querySelector('#publish-prompts'),form.querySelector('#publish-related')]);
 move(1,[form.querySelector('#agent-ready'),field('publish-name'),field('publish-desc'),field('publish-category'),field('main-gameplay'),form.querySelector('.game-devices')]);
 const titles=['选择游戏的来源','介绍你的游戏'],subtitles=['','让大家一眼知道这是什么、有什么值得体验。'];
 panels.forEach((p,i)=>{const intro=document.createElement('header');intro.className='publish-step-intro';intro.innerHTML=`<h2 tabindex="-1">${t(titles[i])}</h2>${subtitles[i]?`<p>${t(subtitles[i])}</p>`:''}`;p.prepend(intro);});
 // The cover slot itself is mounted by the page into the body of this section; the upload input,
 // its limits and the hidden AI helper follow it. The work's upload status sits just above publishing.
 panels[1].insertAdjacentHTML('beforeend',`<section class="publish-cover-slot" data-cover-slot><h3>${t('封面')}</h3><div class="publish-cover-slot-body"></div></section>`);
 const slot=panels[1].querySelector('.publish-cover-slot'),extras=form.querySelector('#publish-cover-extras');
 if(extras){slot.append(...extras.childNodes);extras.remove();}
 move(1,[form.querySelector('#publish-upload-status')]);
 const footer=form.querySelector('.form-footer'),submit=form.querySelector('[type="submit"]');
 const back=document.createElement('button');back.type='button';back.className='button quiet';back.textContent=t('上一步');back.dataset.returnStep='unknown';
 const next=document.createElement('button');next.type='button';next.className='button primary';next.textContent=t('下一步');footer.prepend(back);submit.before(next);
 function validate(index){const issue=publishStepIssue(index,getState());if(issue){onError(issue.message);form.querySelector('#'+issue.field)?.focus();return false;}return true;}
 function show(nextStep,focus=true,restore){
  const direction=nextStep<step?-1:1;step=nextStep;progress.innerHTML=publishProgress(step);
  stepBack=progress.querySelector('.publish-step-back');
  if(stepBack)stepBack.onclick=previous;
  panels.forEach((p,i)=>p.hidden=i!==step);
  back.hidden=step===0;next.hidden=step===last;submit.hidden=step!==last;onStep(step);refresh();
  if(!focus)return;
  const {panel=panels[step],target}=restore?.()||{};
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!reduced)panel.animate([{opacity:0,transform:`translateX(${direction*24}px)`},{opacity:1,transform:'translateX(0)'}],{duration:220,easing:'cubic-bezier(.2,.7,.2,1)'});
  (target||panel.querySelector('h2')).focus({preventScroll:true});
  const belowFold=target && target.getBoundingClientRect().bottom-form.getBoundingClientRect().top+parseFloat(getComputedStyle(form).scrollMarginTop)>innerHeight;
  (belowFold?target:form).scrollIntoView({block:belowFold?'center':'start',behavior:reduced?'instant':'smooth'});
 }
 function advance(){if(getState().pending||!validate(step))return;onError('');show(Math.min(last,step+1));}
 const previous=()=>{if(!disposed&&step>0&&!getState().pending){onError('');show(Math.max(0,step-1),true,onBack);}};
 const enter=event=>{if(step<last){event.preventDefault();event.stopImmediatePropagation();advance();}else{for(let index=0;index<=last;index++)if(publishStepIssue(index,getState())){event.preventDefault();event.stopImmediatePropagation();show(index);validate(index);break;}}};
 // 交给 Agent has nothing to go on with on the first step: the page moves on by itself once the work arrives.
 function refresh(){if(disposed)return;const state=getState();back.disabled=next.disabled=Boolean(state.pending);if(stepBack)stepBack.disabled=back.disabled;next.hidden=step===last||step===0&&state.via==='agent';submit.textContent=t(state.pending?'正在发布…':'确认并发布');}
 // A step chosen by the page rather than by 下一步, landing on the first earlier step that is not done.
 function goTo(target){const state=getState();let index=Math.max(0,Math.min(last,Number(target)||0));for(let i=0;i<index;i++)if(publishStepIssue(i,state)){index=i;break;}show(index);}
 back.addEventListener('click',previous);next.addEventListener('click',advance);form.addEventListener('submit',enter,true);
 // A saved later step is only restored if its earlier requirements still hold.
 for(let i=0;i<step;i++)if(publishStepIssue(i,getState())){step=i;break;}
 show(step,false);
 return {refresh,goTo,dispose(){disposed=true;back.removeEventListener('click',previous);next.removeEventListener('click',advance);form.removeEventListener('submit',enter,true);}};
}
