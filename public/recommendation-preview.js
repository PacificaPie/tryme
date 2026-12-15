import './site.messages.js';
import {setLocale} from './i18n.js';
import {mountFeedShelves} from './feed-shelves.js';
import {createWorkTiles} from './work-tiles.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Only the operations page supplies data. Opening this file alone cannot read
// either the draft or an operator identity. Keep the controls, disable navigation.
document.addEventListener('click',event=>{if(event.target.closest('a'))event.preventDefault();});
window.addEventListener('message',event=>{
  if (event.source!==window.parent || window.parent===window || event.origin!==location.origin || event.data?.type!=='homepage-preview') return;
  const {shelves,title,lang}=event.data;
  document.documentElement.lang=setLocale(lang,{persist:false});
  const status=document.querySelector('[role="status"]');
  const panel=mountFeedShelves(document.querySelector('.feed-shelves'),{
    ...createWorkTiles(),guest:true,esc,onCategory(){},
    api:async url=>({works:shelves[new URL(url,location.href).searchParams.get('shelf')].filter(Boolean),title}),
    onReady(ready,{pending}={}){status.hidden=ready||pending;}
  });
  panel.update({category:'all',sort:'recommended'});
},{once:true});
