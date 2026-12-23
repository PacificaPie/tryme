// The sign-in suggestion a signed-out visitor sees (guest-visits.js says when, and in what words).
// It never stands between a visitor and a work. Its sign-in button is a plain link that leaves the
// page; the suggestion itself is answered only by being closed, always with 'stay', so a visitor who
// opened the link elsewhere or came back can still carry on. A page that cannot show a dialog
// answers at once.
import {closeDialog} from './experience.js?v=20261117-creator-actions';
import {guestPromptCopy} from './guest-visits.js';

let pending=null;

export function openGuestPrompt(kind,{signInHref='',category='game',document:doc=globalThis.document}={}){
  if(!doc)return Promise.resolve('stay');
  if(pending&&doc.querySelector('#guest-prompt'))return pending;
  const copy=guestPromptCopy(kind,{category}),previous=doc.activeElement;
  let dialog;
  const waiting=new Promise(resolve=>{
    try{
      dialog=doc.createElement('dialog');
      dialog.id='guest-prompt';dialog.className='share-dialog guest-prompt';
      dialog.setAttribute('aria-labelledby','guest-prompt-title');dialog.setAttribute('aria-describedby','guest-prompt-body');
      dialog.innerHTML='<div class="guest-prompt-mark" aria-hidden="true"></div><h2 id="guest-prompt-title"></h2><p id="guest-prompt-body"></p><div class="form-footer"><button class="button quiet" data-stay type="button"></button><a class="button primary" data-sign-in target="_top"></a></div>';
      const stay=dialog.querySelector('[data-stay]'),signIn=dialog.querySelector('[data-sign-in]');
      dialog.querySelector('h2').textContent=copy.title;dialog.querySelector('p').textContent=copy.body;
      stay.textContent=copy.stay;signIn.textContent=copy.signIn;signIn.setAttribute('href',signInHref);signIn.setAttribute('target','_top');
      stay.addEventListener('click',()=>closeDialog(dialog));
      dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog);});
      dialog.addEventListener('click',event=>{if(event.target===dialog)closeDialog(dialog);});
      dialog.addEventListener('close',()=>{dialog.remove();if(previous?.isConnected)previous.focus({preventScroll:true});resolve('stay');},{once:true});
      doc.body.appendChild(dialog);dialog.showModal();signIn.focus();
    }catch{
      try{dialog?.remove();}catch{/* nothing was shown */}
      resolve('stay');
    }
  });
  pending=waiting;
  const clear=()=>{if(pending===waiting)pending=null;};
  waiting.then(clear,clear);
  return waiting;
}

// The page moved on: a suggestion still open belongs to the page before. It is taken down at once and
// answers 'stay' to whoever was waiting, who then finds the page has changed and does nothing.
export function closeGuestPrompt(doc=globalThis.document){
  pending=null;
  try{
    const dialog=doc?.querySelector('#guest-prompt');if(!dialog)return;
    if(dialog.open)dialog.close();
    dialog.remove();
  }catch{/* no page to tidy */}
}
