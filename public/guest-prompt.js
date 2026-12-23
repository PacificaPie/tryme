// The sign-in suggestion a signed-out visitor sees (guest-visits.js says when, and in what words).
// It never stands between a visitor and a work: anything but the sign-in button answers 'stay', and a
// page that cannot show a dialog answers 'stay' at once.
import {closeDialog} from './experience.js?v=20261117-creator-actions';
import {guestPromptCopy} from './guest-visits.js';

let pending=null;

export function openGuestPrompt(kind,{signInHref='',category='game',document:doc=globalThis.document}={}){
  if(!doc)return Promise.resolve('stay');
  if(pending&&doc.querySelector('#guest-prompt'))return pending;
  const copy=guestPromptCopy(kind,{category}),previous=doc.activeElement;
  let dialog,answer='stay';
  const waiting=new Promise(resolve=>{
    try{
      dialog=doc.createElement('dialog');
      dialog.id='guest-prompt';dialog.className='share-dialog guest-prompt';
      dialog.setAttribute('aria-labelledby','guest-prompt-title');dialog.setAttribute('aria-describedby','guest-prompt-body');
      dialog.innerHTML='<div class="guest-prompt-mark" aria-hidden="true"></div><h2 id="guest-prompt-title"></h2><p id="guest-prompt-body"></p><div class="form-footer"><button class="button quiet" data-stay type="button"></button><a class="button primary" data-sign-in target="_top"></a></div>';
      const stay=dialog.querySelector('[data-stay]'),signIn=dialog.querySelector('[data-sign-in]');
      dialog.querySelector('h2').textContent=copy.title;dialog.querySelector('p').textContent=copy.body;
      stay.textContent=copy.stay;signIn.textContent=copy.signIn;signIn.setAttribute('href',signInHref);
      stay.addEventListener('click',()=>closeDialog(dialog));
      // The link navigates by itself; the answer only tells the caller not to carry on underneath it.
      signIn.addEventListener('click',()=>{answer='signin';resolve(answer);});
      dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog);});
      dialog.addEventListener('click',event=>{if(event.target===dialog)closeDialog(dialog);});
      dialog.addEventListener('close',()=>{dialog.remove();if(previous?.isConnected)previous.focus({preventScroll:true});resolve(answer);},{once:true});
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
