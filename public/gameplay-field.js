import {gameplayLabels,isGameplay} from './gameplay.js';
import {registerMessages,t} from './i18n.js';

registerMessages({
  '网站仅通过链接或名片分享，不进入游戏发现页。':'Websites are shared by link or card and stay out of game discovery.',
  '主玩法（可选）':'Main gameplay (optional)', '暂不选择':'Leave blank',
  'AI 建议，可修改或清空':'AI suggestion. Change it or leave it blank.',
  '轻松解压':'Relax','挑战手速':'Reflexes','动动脑筋':'Puzzles',
  '和朋友玩':'Multiplayer','模拟经营':'Simulation','沉浸剧情':'Story'
});
export function mountGameplay(category,initial,onChange,ai=false) {
  const box=document.createElement('div');
  box.className='field gameplay-field';
  box.innerHTML=`<label for="main-gameplay">${t('主玩法（可选）')}</label>
    <select id="main-gameplay"><option value="">${t('暂不选择')}</option>
    ${Object.entries(gameplayLabels).map(([id,label])=>`<option value="${id}">${t(label)}</option>`).join('')}</select>
    <small aria-live="polite"></small>`;
  const notice=document.createElement('small');
  notice.className='website-scope';
  notice.textContent=t('网站仅通过链接或名片分享，不进入游戏发现页。');
  category.closest('.field').append(notice);
  category.closest('.field').after(box);
  function showFields(){
    box.hidden=category.value!=='game';
    notice.hidden=category.value!=='website';
  }
  const select=box.querySelector('select');
  function update(key,suggested=false){
    showFields();
    select.value=isGameplay(key)?key:'';
    box.querySelector('small').textContent=suggested && select.value?t('AI 建议，可修改或清空'):'';
  }
  select.onchange=()=>{update(select.value);onChange(select.value);};
  category.addEventListener('input',showFields);
  update(initial,ai);
  return {select,update};
}
