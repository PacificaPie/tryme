import {t,registerMessages} from './i18n.js';
import {isPickableCategory} from './work-categories.js';
registerMessages({
 '上传步骤':'Publishing steps','选择作品':'Choose work','填写介绍':'Add details','选择封面':'Choose cover','预览结果':'Preview result',
 '选择作品的来源':'Choose where your work comes from','上传单个 HTML 文件或一个文件夹，导入 GitHub 项目，或填写已经上线的网址。':'Upload a single HTML file or a folder, import a GitHub project, or enter a live website URL.',
 '介绍你的作品':'Introduce your work','让大家一眼知道这是什么、有什么值得体验。':'Help people understand what it is and why they should try it.',
 '准备好第一眼的样子':'Choose the first impression','上传封面或用 AI 制作，也可以直接发布，稍后再添加封面。':'Upload a cover or make one with AI. You can also publish now and add a cover later.',
 '有自己的封面？可以先选好，没有就由我们画一张。':'Have your own cover? Choose it now, or we will draw one for you.',
 '选择已有封面':'Choose an existing cover',
 '上一步':'Back','下一步':'Next','确认并发布':'Confirm and publish',
 '封面已选好。':'Your cover is selected.','先填写介绍，随后选择封面。':'Add the details, then choose your cover.',
 '作品已发布。可以查看展示效果，或继续编辑作品信息。':'Your work is published. View it or continue editing its details.',
 '作品已发布，可以在这里完善封面。':'Your work is published. Finish choosing its cover here.',
 '外链封面已保存，可以查看作品的展示效果。':'Your website cover is saved. Review how your work appears.',
 '完成，去看 Feed':'Done, view Feed','请先选择作品文件。':'Choose your work file first.','请先完成仓库导入。':'Finish importing the repository first.',
 '请先选择作品文件夹。':'Choose your work folder first.','请填写完整的作品网址。':'Enter a complete work URL.','请填写作品名称。':'Enter a work name.','请填写一句介绍。':'Add a short description.','请选择作品类型。':'Choose a work type.',
});
// A work comes from a file, a folder packed into one file, a GitHub project, or
// a link to a site that is already live somewhere else.
export const PUBLISH_SOURCES=Object.freeze(['html','folder','github','url']);
// A stored draft with a source this page does not know becomes a file upload
// from the first step. Its text is kept; media prepared for it is not reused.
// A category that is no longer offered is cleared, so the creator picks one of the current ones.
export function normalizePublishDraft(draft){
 const rest={...draft};
 if(rest.category&&!isPickableCategory(rest.category))rest.category='';
 if(PUBLISH_SOURCES.includes(rest.source))return rest;
 const {media,upload,...kept}=rest;
 return {...kept,source:'html',step:0};
}
// A link needs a complete address, a GitHub import a finished import, and every
// other source a selected file, so a source this page does not know can never
// pass as "nothing to check".
export function publishStepIssue(step,{source,file,ready,url,name,desc,category}){
 if(step===0){
  if(source==='github'){if(!ready)return {field:'github-url',message:'请先完成仓库导入。'};}
  else if(source==='url'){try{const u=new URL(url);if(!['http:','https:'].includes(u.protocol)||!u.hostname)throw Error();if(u.hostname==='github.com')return {field:'publish-url',message:'这是 GitHub 仓库页面，请选择 GitHub 导入，或填写部署后的 GitHub Pages 地址。'};}catch{return {field:'publish-url',message:'请填写完整的作品网址。'};}}
  else if(!file)return source==='folder'?{field:'folder-input',message:'请先选择作品文件夹。'}:{field:'game-file',message:'请先选择作品文件。'};
 }
 if(step===1){if(!name?.trim())return {field:'publish-name',message:'请填写作品名称。'};if(!desc?.trim())return {field:'publish-desc',message:'请填写一句介绍。'};if(!isPickableCategory(category))return {field:'publish-category',message:'请选择作品类型。'};}
 return null;
}
const labels=['选择作品','填写介绍','选择封面','预览结果'];
export function publishProgress(current){return `<nav class="publish-progress" aria-label="${t('上传步骤')}">${labels.map((label,i)=>`<span class="${i===current?'current':i<current?'complete':''}" ${i===current?'aria-current="step"':''}><b>${i<current?'✓':i+1}</b><span>${t(label)}</span></span>`).join('')}</nav>`;}
export function mountPublishWizard(form,{getState,onStep,onError,initialStep=0}){
 let step=Math.max(0,Math.min(2,Number(initialStep)||0)),disposed=false;
 form.noValidate=true;form.classList.add('publish-wizard');
 const progress=document.createElement('div');progress.innerHTML=publishProgress(step);form.prepend(progress);
 const stage=document.createElement('div');stage.className='publish-stage';progress.after(stage);
 const panels=Array.from({length:3},(_,i)=>{const p=document.createElement('section');p.className='publish-panel';p.dataset.step=i;p.setAttribute('aria-label',t(labels[i]));stage.append(p);return p;});
 const field=id=>form.querySelector('#'+id)?.closest('.field');
 const move=(i,nodes)=>nodes.filter(Boolean).forEach(node=>panels[i].append(node));
 move(0,[form.querySelector('.source-picker'),form.querySelector('#publish-import-availability'),field('game-file'),field('folder-input'),field('github-url'),field('publish-url'),form.querySelector('#publish-size-notice'),form.querySelector('#publish-prompts'),form.querySelector('#publish-related')]);
 move(1,[field('publish-name'),field('publish-desc'),field('publish-category')]);
 move(2,[form.querySelector('#publish-upload-status'),field('cover-file')]);
 const titles=['选择作品的来源','介绍你的作品','准备好第一眼的样子'],subtitles=['上传单个 HTML 文件或一个文件夹，导入 GitHub 项目，或填写已经上线的网址。','让大家一眼知道这是什么、有什么值得体验。','上传封面或用 AI 制作，也可以直接发布，稍后再添加封面。'];
 panels.forEach((p,i)=>{const intro=document.createElement('header');intro.className='publish-step-intro';intro.innerHTML=`<h2 tabindex="-1">${t(titles[i])}</h2><p>${t(subtitles[i])}</p>`;p.prepend(intro);});
 const existing=document.createElement('div');existing.className='publish-existing-cover';existing.innerHTML=`<p>${t('有自己的封面？可以先选好，没有就由我们画一张。')}</p><button type="button" class="button quiet small" data-existing-cover>${t('选择已有封面')}</button>`;panels[1].append(existing);
 const selectExisting=()=>form.querySelector('#cover-file')?.click();existing.querySelector('button').addEventListener('click',selectExisting);
 const status=document.createElement('div');status.className='publish-background-status';status.setAttribute('role','status');panels[1].append(status);
 const footer=form.querySelector('.form-footer'),submit=form.querySelector('[type="submit"]');
 const back=document.createElement('button');back.type='button';back.className='button quiet';back.textContent=t('上一步');
 const next=document.createElement('button');next.type='button';next.className='button primary';next.textContent=t('下一步');footer.prepend(back);submit.before(next);
 function validate(index){const issue=publishStepIssue(index,getState());if(issue){onError(issue.message);form.querySelector('#'+issue.field)?.focus();return false;}return true;}
 function show(nextStep,focus=true){
  const direction=nextStep<step?-1:1;step=nextStep;progress.innerHTML=publishProgress(step);panels.forEach((p,i)=>p.hidden=i!==step);
  const panel=panels[step];if(focus&&!matchMedia('(prefers-reduced-motion: reduce)').matches)panel.animate([{opacity:0,transform:`translateX(${direction*24}px)`},{opacity:1,transform:'translateX(0)'}],{duration:220,easing:'cubic-bezier(.2,.7,.2,1)'});
  back.hidden=step===0;next.hidden=step===2;submit.hidden=step!==2;onStep(step);refresh();if(focus){panel.querySelector('h2').focus({preventScroll:true});form.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
 }
 function advance(){if(getState().pending||!validate(step))return;onError('');show(Math.min(2,step+1));}
 const previous=()=>{if(!getState().pending){onError('');show(Math.max(0,step-1));}};
 const enter=event=>{if(step<2){event.preventDefault();event.stopImmediatePropagation();advance();}else{for(const index of [0,1])if(publishStepIssue(index,getState())){event.preventDefault();event.stopImmediatePropagation();show(index);validate(index);break;}}};
 function refresh(){if(disposed)return;const state=getState();existing.querySelector('button').disabled=back.disabled=next.disabled=Boolean(state.pending);submit.textContent=t(state.pending?'正在发布…':'确认并发布');status.textContent=t(state.cover?'封面已选好。':'先填写介绍，随后选择封面。');}
 back.addEventListener('click',previous);next.addEventListener('click',advance);form.addEventListener('submit',enter,true);
 // A saved later step is only restored if its earlier requirements still hold.
 for(let i=0;i<step;i++)if(publishStepIssue(i,getState())){step=i;break;}
 show(step,false);
 return {refresh,dispose(){disposed=true;existing.querySelector('button').removeEventListener('click',selectExisting);back.removeEventListener('click',previous);next.removeEventListener('click',advance);form.removeEventListener('submit',enter,true);}};
}
