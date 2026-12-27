import test from 'node:test';
import assert from 'node:assert/strict';
import {targets,mountTargets} from '../public/cover-targets.js';
test('game cover targets depend on selected devices, not browser width',()=>{
 for(const devices of ['desktop','mobile','both']){
  assert.deepEqual(targets({category:'game',devices}),devices==='both'?['desktop','mobile']:[devices]);
  assert.deepEqual(targets({category:'website',devices}),[]);
 }
});
test('both cover thumbnails have bounded intrinsic dimensions even without picker CSS',t=>{
 const images=[];
 const element=()=>({dataset:{},append(){},replaceChildren(){},setAttribute(){}});
 globalThis.document={createElement:element};
 globalThis.Image=class {
  constructor(width,height){this.width=width;this.height=height;}
  set src(url){images.push([url,this.width,this.height]);}
 };
 t.after(()=>{delete globalThis.document;delete globalThis.Image;});
 const picker=mountTargets({before(){}},{category:'game',devices:'both'},()=>{});
 picker.refresh('landscape','portrait',false);
 assert.deepEqual(images,[['landscape',27,17],['portrait',18,24]]);
});
