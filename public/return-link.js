import {avatarContent} from './avatars.js'
import {safeCover} from './work-tiles.js'

const paths={
 works:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 archive:'M3 4h18v5H3zM5 9v11h14V9m-9 4h4',
 draft:'M4 12V6a2 2 0 012-2h12a2 2 0 012 2v6M8 8h8M2 13h6l2 3h4l2-3h6v6a1 1 0 01-1 1H3a1 1 0 01-1-1z',
 cards:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 15q2-4 5 0M10 10a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M14 10h5m-5 4h3',
 clock:'M3 11a9 9 0 1 1 2 7M3 6v5h5M12 7v5l3 2',
 stats:'M3 3v18h18M8 16v-6m5 6V4m5 12v-4',
 details:'M9 8l7 4-7 4zM21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0',
 choice:'M9 6h11M9 12h11M9 18h11M3 6l1 1 2-2m-3 7 1 1 2-2m-3 7 1 1 2-2',
 done:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M8 12l3 3 5-6',
 feed:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M16 8l-2 6-6 2 2-6z',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 20q1-6 8-6t8 6',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15.5 15.5 21 21',
 star:'M12 3l3 6 6 .9-4.5 4.4 1 6-5.5-3-5.5 3 1-6L3 9.9 9 9z',
 bell:'M3 17q3-2 3-8a6 6 0 1 1 12 0q0 6 3 8H3m7 3q2 2 4 0',
 arrow:'M20 12H4m7-7-7 7 7 7',next:'M9 6l6 6-6 6',
 layers:'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
 game:'M8 6h8q4 0 5 6l1 5q0 4-3 2l-4-4H9l-4 4q-3 2-3-2l1-5q1-6 5-6M6 11h4M8 9v4M15 11h.1M18 10h.1',
 web:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M3 9h18M7 6.5h.2M10 6.5h.2'
}
const svg=key=>`<svg class="rt-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]||paths.arrow}"/></svg>`
const labels={
 works:['我的作品','My works','works'],archive:['已归档作品','Archived works','archive'],inbox:['作品草稿箱','Work drafts','draft'],history:['版本历史','Version history','clock'],
 cards:['我的名片','My card','cards'],cardInbox:['名片草稿箱','Card drafts','draft'],cardHistory:['历史版本','Card history','clock'],card:['名片','Card','cards'],
 choice:['名片选择','Card options','choice'],published:['发布完成页','Published work','done'],stats:['数据概览','Overview','stats'],detail:['作品详情','Work details','details'],preview:['名片预览','Card preview','cards'],
 feed:['Feed','Feed','feed'],game:['游戏','Games','game'],website:['网站灵感','Websites','web'],user:['个人主页','Profile','user'],search:['搜索结果','Results','search'],following:['关注列表','Following','user'],favorites:['收藏','Favorites','star'],notifications:['互动消息','Notifications','bell'],
 welcome:['创作方式','Choices','choice'],unknown:['返回','Back','arrow']
}
const name=(key,en=false)=>labels[key]?.[en?1:0]||labels.unknown[+en]
export function destination(raw){
 const [p,q='']=raw.replace(/^#/,'').split('?'), s=new URLSearchParams(q)
 if(p==='/studio'||p==='/studio/works')return s.get('inbox')==='1'?'inbox':s.get('state')==='archived'?'archive':'works'
 if(p==='/studio/data')return 'stats'
 if(/^\/studio\/works\/[^/]+\/versions$/.test(p))return 'history'
 if(p==='/cards')return s.get('inbox')==='1'?'cardInbox':s.get('history')==='1'?'cardHistory':s.get('following')==='1'?'following':'cards'
 if(p==='/cards/me/preview')return 'preview'
 if(p==='/cards/me'&&s.has('addWork'))return 'choice'
 if(p.startsWith('/card/')||p.startsWith('/cards/'))return 'card'
 if(p.startsWith('/work/'))return 'detail'
 if(p.startsWith('/published/'))return 'published'
 if(p.startsWith('/author/'))return 'user'
 if(['/feed','/','/discover'].includes(p))return s.get('q')?'search':['game','website'].includes(s.get('category'))?s.get('category'):'feed'
 return ({'/notifications':'notifications','/favorites':'favorites','/following':'following','/welcome':'welcome'})[p]??'unknown'
}
export const workID=raw=>{
 const [p,q]=raw.replace(/^#/,'').split('?'), s=new URLSearchParams(q)
 return p.match(/^\/(?:studio\/works|work|published)\/([^/]+)/)?.[1]||s.get('work')||s.get('append')||s.get('addWork')||s.get('sourceWork')||''
}
// Use only first-party images from the actual destination. Never fetch an
// extra list for a miniature, or substitute a different work for a missing one.
export function selectArt(key,id,visible=[]){
 if(!['works','feed','game','website','published','detail','history'].includes(key))return []
 const chosen=id&&visible.find(row=>row.id===id)
 const front=chosen&&safeCover(chosen.src)
 if(id&&!front)return []
 if(['published','detail','history'].includes(key))return front?[front]:[]
 const art=new Set(front?[front]:[])
 for(const row of visible){
  const src=safeCover(row.src)
  if(src)art.add(src)
  if(art.size===3)break
 }
 return [...art]
}
const part=(k,body='')=>`<span class="rt-${k}">${body}</span>`
function object(key,art,user){
 const face=()=>part('face',(user?avatarContent(user):part('silhouette'))+part('lines')+part('serial'))
 switch(key){
 case 'inbox': case 'cardInbox':
  return part('folder',part('leaves')+part('slip',key==='cardInbox'?face():part('writing'))+part('flap'))
 case 'archive': return part('box',part('lid')+part('handle'))
 case 'stats': return part('graph',`<svg width="42" height="24" viewBox="0 0 42 24" fill="none"><path stroke="#fff2" stroke-dasharray="1 3" d="M4 6h34M4 12h34M4 18h34"/><path fill="#eb9c7920" d="M4 18l9-7 6 3 11-8 6 3v12H4"/><path stroke="#ffb398" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 18l9-7 6 3 11-8 6 3"/><circle cx="36" cy="9" r="2" fill="#ffd8ba"/></svg>`)
 case 'history': case 'cardHistory':
  return part('history',part('copy')+part('copy')+(art.length?part('print',`<img src="${escape(art[0])}" alt="">`):face())+part('time',svg('clock')))
 case 'user':return user?part('portrait',avatarContent(user)):''
 case 'following':return part('friends',svg('user').repeat(3))
 case 'notifications':return part('mail',part('note')+part('seal'))
 case 'favorites':return part('book',part('bookmark'))
 case 'search':return part('lens',part('glass'))
 case 'choice':return part('choice',face()+part('new','+'))
 case 'cards':case 'card':case 'preview':return part('identity',(key==='cards'?part('rear'):'')+face())
 default:return ''
 }
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function paint(node,{key,id='',visible=[],user,context='',en=false,style='mix',query='',title=''}){
 const label=title||name(key,en)
 const art=style==='b'?[]:selectArt(key,id,visible)
 const model=style==='b'?'':object(key,art,user)
 const c=style!=='b'&&!!(model||art.length)
 node.classList.add('rt')
 node.dataset.look=c?'c':'b'
 node.dataset.kind=key
 const word=(query||'').trim()
 const detail=word?(en?' “'+word+'”':'「'+word+'」'):''
 const prefix=en?'Back to ':c?(key==='feed'?'回到 ':'回到'):(key==='feed'?'返回 ':'返回')
 node.setAttribute('aria-label',(key==='unknown'?label:prefix+label)+detail)
 let icon=''
 if(c&&model){
  icon=`<span class="rt-object" aria-hidden="true">${model}${part('badge',svg('arrow'))}</span>`
 }else if(c){
  const pieces=art.map((asset,i)=>`<span class="rt-sheet" style="--i:${i}"><img alt="" src="${escape(asset)}">${i?'':svg('arrow')}</span>`).reverse().join('')
  icon=`<span class="rt-pack" aria-hidden="true" data-count="${art.length}">${pieces}</span>`
 }else{
  icon=`<span class="rt-swap" aria-hidden="true">${svg(labels[key]?.[2])}${svg('arrow')}</span>`
 }
 const text=escape((c?prefix:'')+label)
 node.innerHTML=icon+part('label',text)+(word?part('word',escape(detail)):'')+(!c&&context?part('crumb',svg('next')+escape(context)):'')
 if(c)node.querySelectorAll('img').forEach(img=>img.onerror=()=>{
  if(node.contains(img))paint(node,{key,id,context,en,style:'b',query,title})
 })
}
