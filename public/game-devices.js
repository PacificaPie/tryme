import {getLocale,registerMessages,t} from './i18n.js';
registerMessages({
 '也想支持手机？':'Add mobile support?', '也想支持电脑？':'Add desktop support?',
 '适配提示词':'AI prompt','收起':'Collapse',
 '支持设备（可多选）':'Supported devices (select all that apply)',
 '只在电脑端推荐':'Desktop recommendations only','只在手机端推荐':'Mobile recommendations only','将向两端推荐，请确认游戏已适配电脑和手机。':'Eligible for both feeds. Please confirm your game supports desktop and mobile.',
 '至少保留一项。要切换设备，请先选中另一项。':'Keep at least one device selected. To switch, select the other device first.',
 '还没适配手机？':'Need mobile support?', '还没适配电脑？':'Need desktop support?',
 '复制 AI 适配提示词':'Copy AI prompt', '粘贴到 AI 编程工具中使用':'Paste into your AI coding tool',
 '电脑':'Desktop','手机':'Mobile','复制提示词':'Copy prompt','已复制':'Copied',
 '获取手机适配提示词':'Get a mobile adaptation prompt','获取电脑适配提示词':'Get a desktop adaptation prompt',
 '请选择至少一种支持设备。':'Select at least one supported device.',
 '请选中提示词手动复制':'Select the prompt and copy manually'
});
export function adaptationPrompt(device,en=getLocale()==='en'){
 const mobile=device==='desktop';
 return en
  ? 'Inspect the current game and preserve its mechanics, art and existing controls. '+(mobile?
    'Add touch controls for every keyboard, mouse and hover action. Respect safe areas and portrait/landscape layouts. Test on a narrow phone.':
    'Add keyboard and mouse alternatives to touch gestures, visible control hints and responsive desktop scaling.')+
    ' Verify starting, playing, pausing and restarting on both devices. Report anything untested.'
  : '请先检查当前游戏的实际玩法，保留原有美术、规则和操作方式。'+(mobile?
    '为键盘、鼠标和悬停操作提供触屏替代，适配横竖屏与安全区，确保小屏上按钮不遮挡游戏。':
    '为触屏手势补充键盘和鼠标操作，显示按键提示，适配桌面窗口缩放。')+
    '在手机和电脑上分别验证开始、核心玩法、暂停和重新开始，列出未验证的部分。';
}
// Unmarked games have always been eligible for desktop recommendations only.
export const gameDevices=value=>['desktop','mobile','both'].includes(value)?value:'desktop';
export function toggleDevice(value,device){
 if(value==='both')return device==='desktop'?'mobile':'desktop';
 return value===device?value:'both';
}
export function mountDevices(select,initial,onChange){
 const box=document.createElement('fieldset');
 box.className='game-devices';
 box.innerHTML=`<legend>${t('支持设备（可多选）')}</legend>
 <div class="device-options">${['desktop','mobile'].map((id,i)=>`<div class="device-choice"><button type="button" data-device="${id}" aria-pressed="false">
 <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">${i?'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>':'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-4 0h8"/>'}</svg>${t(i?'手机':'电脑')}<span aria-hidden="true">✓</span></button></div>`).join('')}</div>
 <small aria-live="polite"></small>
 <div class="adapt" hidden>
 <button class="adapt-open" type="button" aria-expanded="false">
 <svg class="adapt-terminal" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="4"/><path d="m6.5 9 3 3-3 3M13 15h4"/></svg>
 <strong></strong><span></span>
 <svg class="adapt-arrow" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button>
 <div class="adapt-panel" inert><div><div class="adapt-body"><p></p><div class="adapt-foot"><span>${t('粘贴到 AI 编程工具中使用')}</span><button type="button" aria-live="polite"></button></div></div></div></div></div>`;
 select.closest('.field').after(box);
 const buttons=[...box.querySelectorAll('[data-device]')],bar=box.querySelector('.adapt'),guide=box.querySelector('.adapt-panel'),help=box.querySelector('.adapt-open'),copy=guide.querySelector('button');
 function expand(open){
   guide.inert=!open;
   help.querySelector('span').textContent=t(open?'收起':'适配提示词');
   help.setAttribute('aria-expanded',String(open));
 }
 help.onclick=()=>expand(guide.inert);
 bar.onkeydown=e=>{
   if(e.key==='Escape'&&!guide.inert){e.preventDefault();e.stopPropagation();expand(false);help.focus();}
 };
 let value,feedback;
 function update(next){
   clearTimeout(feedback);delete copy.dataset.done;
   value=gameDevices(next);box.hidden=select.value!=='game';
   for(const b of buttons)b.setAttribute('aria-pressed',String(value==='both'||value===b.dataset.device));
   box.querySelector(':scope > small').textContent=t(value==='both'?'将向两端推荐，请确认游戏已适配电脑和手机。':value==='desktop'?'只在电脑端推荐':'只在手机端推荐');
   expand(false);bar.hidden=value==='both';
   if(!bar.hidden){
     bar.querySelector('strong').textContent=t(value==='desktop'?'也想支持手机？':'也想支持电脑？');
     guide.querySelector('p').textContent=adaptationPrompt(value);
     copy.textContent=t('复制提示词');
   }
 }
 buttons.forEach(b=>b.onclick=()=>{
   const next=toggleDevice(value,b.dataset.device);
   if(next===value){
     box.querySelector(':scope > small').textContent=t('至少保留一项。要切换设备，请先选中另一项。');
     return;
   }
   update(next);
   onChange(value);
 });
 copy.onclick=async()=>{
   const prompt=guide.querySelector('p');
   const text=prompt.textContent;
   try{
     await navigator.clipboard.writeText(text);
     if(text!==prompt.textContent||bar.hidden)return;
     copy.dataset.done='true';copy.textContent=t('已复制');
     clearTimeout(feedback);
     feedback=setTimeout(()=>{delete copy.dataset.done;copy.textContent=t('复制提示词');},1800);
   }
   catch{window.getSelection()?.selectAllChildren(prompt);copy.textContent=t('请选中提示词手动复制');}
 };
 select.addEventListener('input',()=>update(value));
 update(initial);
 return {box,update,get value(){return value;}};
}
