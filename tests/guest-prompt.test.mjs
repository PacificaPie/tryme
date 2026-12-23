import test from 'node:test';
import assert from 'node:assert/strict';
import {openGuestPrompt,closeGuestPrompt} from '../public/guest-prompt.js';
import {guestPromptCopy} from '../public/guest-visits.js';

// A stand-in for the page: one <dialog> at a time, with the handful of nodes the prompt fills in.
function page(){
  const made=[],focused=[];
  const node=name=>({name,textContent:'',hidden:false,attributes:{},listeners:new Map(),setAttribute(key,value){this.attributes[key]=value;},addEventListener(type,handler){this.listeners.set(type,handler);},focus(){focused.push(name);}});
  const previous={isConnected:true,focus(){focused.push('previous');}};
  const doc={activeElement:previous,body:{appendChild(dialog){dialog.isConnected=true;}},
    querySelector:selector=>selector==='#guest-prompt'?made.find(dialog=>dialog.isConnected)||null:null,
    createElement(tag){
      assert.equal(tag,'dialog');
      const nodes=new Map(['h2','p','[data-stay]','[data-sign-in]'].map(key=>[key,node(key)])),listeners=new Map();
      const dialog={id:'',className:'',innerHTML:'',isConnected:false,open:false,attributes:{},nodes,listeners,
        setAttribute(key,value){this.attributes[key]=value;},querySelector:selector=>nodes.get(selector)||null,
        addEventListener(type,handler){listeners.set(type,handler);},showModal(){this.open=true;},
        close(){this.open=false;listeners.get('close')?.();},remove(){this.isConnected=false;}};
      made.push(dialog);return dialog;
    }};
  return {doc,made,focused};
}
const settled=async promise=>Promise.race([promise,new Promise(resolve=>setTimeout(()=>resolve('still open'),20))]);

test('the first-play suggestion shows its words, leads to sign-in, and lets the visitor go on without it',async()=>{
  const {doc,made,focused}=page(),copy=guestPromptCopy('play',{category:'game'});
  const answer=openGuestPrompt('play',{signInHref:'/auth/sign-in.html?return_to=%2Fsite.html%23%2Fwork%2Fa',category:'game',document:doc});
  const dialog=made[0];assert.equal(made.length,1);assert.equal(dialog.open,true);assert.equal(dialog.isConnected,true);
  assert.equal(dialog.id,'guest-prompt');assert.match(dialog.className,/\bshare-dialog\b/);assert.equal(dialog.attributes['aria-labelledby'],'guest-prompt-title');
  assert.equal(dialog.nodes.get('h2').textContent,copy.title);assert.equal(dialog.nodes.get('p').textContent,copy.body);
  assert.equal(dialog.nodes.get('[data-stay]').textContent,copy.stay);assert.equal(dialog.nodes.get('[data-sign-in]').textContent,copy.signIn);
  assert.equal(dialog.nodes.get('[data-sign-in]').attributes.href,'/auth/sign-in.html?return_to=%2Fsite.html%23%2Fwork%2Fa');
  assert.deepEqual(focused,['[data-sign-in]'],'signing in is the suggested choice');
  assert.equal(await settled(answer),'still open');
  dialog.nodes.get('[data-stay]').listeners.get('click')({});
  assert.equal(await answer,'stay');assert.equal(dialog.isConnected,false);assert.equal(focused.at(-1),'previous');
});

test('Escape and a click outside both mean "not now"; a click inside the box does nothing',async()=>{
  for(const dismiss of ['escape','backdrop']){
    const {doc,made}=page(),answer=openGuestPrompt('fifth',{signInHref:'/auth/sign-in.html',document:doc}),dialog=made[0];
    dialog.listeners.get('click')({target:dialog.nodes.get('p')});
    assert.equal(await settled(answer),'still open',dismiss);
    if(dismiss==='escape'){let prevented=false;dialog.listeners.get('cancel')({preventDefault(){prevented=true;}});assert.equal(prevented,true);}
    else dialog.listeners.get('click')({target:dialog});
    assert.equal(await answer,'stay',dismiss);assert.equal(dialog.isConnected,false);
  }
});

test('the sign-in button is a plain link; the suggestion is answered only by being closed',async()=>{
  // Going to sign in leaves the page, so there is nothing to answer. If the link opened elsewhere, or the visitor
  // comes back, the suggestion is still there and closing it carries on exactly as "not now" does.
  const {doc,made}=page(),answer=openGuestPrompt('fifth',{signInHref:'/auth/sign-in.html',document:doc}),link=made[0].nodes.get('[data-sign-in]');
  assert.equal(link.listeners.has('click'),false,'nothing intercepts the link');assert.equal(link.attributes.target,'_top');
  assert.equal(await settled(answer),'still open');
  made[0].nodes.get('[data-stay]').listeners.get('click')({});assert.equal(await answer,'stay');
});

test('a suggestion left open when the page moves on is taken down, and the next one is its own',async()=>{
  const {doc,made}=page(),first=openGuestPrompt('play',{signInHref:'/a',document:doc});
  closeGuestPrompt(doc);
  assert.equal(await first,'stay');assert.equal(made[0].isConnected,false);assert.equal(made[0].open,false);
  // Not the old promise handed back: a new dialog, with its own words.
  const next=openGuestPrompt('fifth',{signInHref:'/b',document:doc});
  assert.equal(made.length,2);assert.notEqual(next,first);assert.equal(made[1].nodes.get('h2').textContent,guestPromptCopy('fifth').title);
  closeGuestPrompt(doc);assert.equal(await next,'stay');
  closeGuestPrompt(doc);closeGuestPrompt(null);closeGuestPrompt({querySelector(){throw Error('no page');}});
});

test('only one suggestion is ever open, and a page without a document is never held up',async()=>{
  const {doc,made}=page(),first=openGuestPrompt('fifth',{signInHref:'/a',document:doc}),second=openGuestPrompt('play',{signInHref:'/b',document:doc});
  assert.equal(made.length,1);assert.equal(second,first);
  made[0].nodes.get('[data-stay]').listeners.get('click')({});assert.equal(await second,'stay');
  // Once it has closed, the next one opens normally.
  const third=openGuestPrompt('play',{signInHref:'/c',document:doc});assert.equal(made.length,2);
  made[1].nodes.get('[data-stay]').listeners.get('click')({});assert.equal(await third,'stay');
  assert.equal(await openGuestPrompt('play',{signInHref:'/d',document:null}),'stay');
  const broken={activeElement:null,querySelector:()=>null,createElement(){return {setAttribute(){},querySelector:()=>null,addEventListener(){},showModal(){throw Error('no dialogs here');},remove(){}};},body:{appendChild(){}}};
  assert.equal(await openGuestPrompt('play',{signInHref:'/e',document:broken}),'stay');
});
