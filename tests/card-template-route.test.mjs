import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CARD_TEMPLATES} from '../public/card-templates.js';
const source=ts.createSourceFile('site.js',readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declaration=name=>source.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name).getText(source);
function fixture(){
 const redirects=[],context=vm.createContext({CARD_TEMPLATES,t:value=>value,ApiError:class extends Error{constructor(message,status){super(message);this.status=status;}},me:{id:'owner'},draftOwner:'owner',routeNumber:1,location:{replace:value=>redirects.push(value)}});
 vm.runInContext(declaration('renderTemplateExperience')+'\n'+declaration('canonicalPath'),context);return {context,redirects};
}
test('all saved template preview links now lead directly to card management',()=>{
 for(const {id} of CARD_TEMPLATES){const f=fixture();f.context.renderTemplateExperience({path:'/cards/templates/'+id},1);assert.deepEqual(f.redirects,['#/cards']);}
});
test('invalid and stale template links do not redirect into an editor',()=>{
 for(const id of ['missing','','fold/extra']){const f=fixture();assert.throws(()=>f.context.renderTemplateExperience({path:'/cards/templates/'+id},1),e=>e.status===404);assert.deepEqual(f.redirects,[]);}
 const f=fixture();f.context.routeNumber=2;f.context.renderTemplateExperience({path:'/cards/templates/city'},1);assert.deepEqual(f.redirects,[]);
});
test('old builder aliases reach the actual profile step instead of restarting work selection',()=>{
 const {context}=fixture();for(const path of ['/studio/card/templates','/cards/me/templates'])assert.equal(context.canonicalPath(path),'/cards/me/template');
 assert.equal(context.canonicalPath('/studio/card/preview'),'/cards/me/preview');
});
