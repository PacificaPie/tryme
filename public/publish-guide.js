import {startReach} from './site-reach.js';
const button=document.querySelector('.prompt button'),text=document.querySelector('#instructions');
button.hidden=false;
button.onclick=async()=>{
  const status=document.querySelector('.prompt [role=status]');
  try{await navigator.clipboard.writeText(text.textContent);status.textContent='已复制';}
  catch{window.getSelection()?.selectAllChildren(text);status.textContent='请手动复制选中文字';}
};
void startReach(true);
