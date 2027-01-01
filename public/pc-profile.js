import {t,registerMessages} from './i18n.js';
import {glyph} from './pc-icons.js';
import {artwork} from './pc-art.js';
import {analyze,tonesFor} from './pc-tone.js';
import {icon,picture} from './pc-gallery.js';

registerMessages({'昵称':'Nickname','个人简介':'About me','更换背景':'Change cover','从作品中选择':'Choose from your work','编辑资料':'Edit profile','名片':'Card','主页背景':'Profile cover','上传背景':'Upload image',
  '自动选择':'Automatic','完整显示':'Fit image','拖动或用方向键调整位置':'Drag or use the arrow keys to reposition',
  '背景仅保存在当前浏览器':'The cover is saved in this browser only','缩放背景':'Cover zoom',
  '未能保存背景，请检查浏览器存储空间。':'Could not save the cover. Check browser storage.',
  '请选择不超过 12 MB 的 PNG、JPG 或 WebP 图片。':'Choose a PNG, JPG or WebP up to 12 MB.',
  '调整背景':'Adjust cover','完成调整':'Done','更多资料':'More details','个人链接（选填）':'Profile link (optional)','图片读取失败，请重试。':'Could not load image. Try again.'});

registerMessages({
  '调整位置和大小':'Adjust position and size','恢复自动':'Restore automatic cover','恢复默认':'Restore default',
  '添加背景':'Add cover','移除背景':'Remove cover','添加个人链接':'Add profile link','上传的背景':'Uploaded image',
  '拖动图片或使用方向键调整位置':'Drag or use arrow keys to reposition','背景缩放':'Cover zoom','头像缩放':'Avatar zoom',
  '选择作品背景':'Choose a game cover','裁切头像':'Crop avatar','重新裁切':'Crop again','以内':'max',
  '放弃修改？':'Discard changes?','这次修改还没保存，放弃后将恢复之前的资料。':'Your changes have not been saved. Discard them to restore the previous profile.',
  '放弃修改':'Discard','继续编辑':'Keep editing','自动裁切':'Auto crop','显示全图':'Fit image','缩放':'Zoom','重置':'Reset'
});

const key=id=>'tryme:pc:profile-cover:v1:'+id;
const reset=()=>({panX:0,panY:0,magnify:1,fit:false});
function read(id){
  try{
    const data=JSON.parse(localStorage.getItem(key(id)));
    if(data?.src&&!/^data:image\/(webp|jpeg|png);base64,/.test(data.src))return reset();
    return {...reset(),...data};
  }catch{return reset();}
}
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
function axis(size,focus,center,pan){
  const offset=size>=1?clamp(center-focus*size,1-size,0):clamp(center-size/2,0,1-size);
  const margin=Math.min(size/2,center>.6?.18:.12);
  return clamp(offset+pan,Math.max(Math.min(0,1-size),(center>.6?.44:.18)+margin-size),Math.min(Math.max(0,1-size),.99-margin));
}
export function cropLayout(meta,art,crop){
  const {aspect,fx,fy}=meta;
  const contain=crop.fit||meta.small,edge=art?.edge||0;
  const scale=contain?Math.min(.63,.46/aspect):aspect<.76?1.05:aspect>1.5?1/aspect:Math.max(1,1/aspect)*(edge?1.17:1);
  const magnify=(crop.magnify??1)*(contain||aspect<.76||aspect>1.5?1:1.07);
  const height=scale*magnify,width=height*aspect;
  const left=axis(width,edge&&!contain?1:art?.focus?.[0]??fx,contain?.706:.69,crop.panX);
  const top=axis(height,art?.focus?.[1]??fy,contain?.5:.48,crop.panY);
  return {left,top,width,height,contain,fade:!contain&&edge?Math.min(.47,left+edge*width):0};
}
function selectedWork(works,crop){
  const priority=w=>{const i=artwork.get(w.id)?.priority;return i>=0?i:99;};
  return works.find(w=>w.id===crop.work)||works.filter(picture).sort((a,b)=>priority(a)-priority(b))[0];
}
function scene(host,works,crop){
  const choice=selectedWork(works,crop);
  const art=artwork.get(choice?.id),src=crop.src||(choice&&picture(choice));
  host.replaceChildren();
  if(!src)return;
  const editing=host.classList.contains('pc-crop');
  const container=editing?document.createElement('div'):host;
  if(editing){
    container.className='profileScene';
    host.append(container);
  }
  const surface=document.createElement('div');container.append(surface);
  if(!editing)surface.className='pc-panorama';
  const img=new Image(),blur=new Image();
  if(editing||container.classList.contains('pc-profile-art')){
    const tint=document.createElement('div');tint.className='profileTint';container.prepend(tint);
    surface.classList.add('profileVisual');img.className='mainArt';blur.className='extendArt';
  }
  let data;
  function position(){
    if(!data)return;
    const rect=cropLayout(data,art?.image||crop.src?null:art,crop);
    for(const name of ['left','top','width','height'])img.style[name]=rect[name]*100+'%';
    surface.style.setProperty('--edge-fade',Math.max(6,rect.fade*100)+'%');
    surface.style.setProperty('--safe-edge','var(--edge-fade)');
    surface.classList.toggle('fullArt',rect.contain);
    const tone=tonesFor(data.colors,rect);
    for(const name of ['--profile-hue','--profile-shine'])container.style.setProperty(name,tone[name]??219);
    const padded=rect.width<.999||rect.height<.999;
    surface.classList.toggle('padded',padded);
    if(editing)blur.hidden=!padded;
    surface.classList.toggle('fit',rect.contain);
  }
  img.onload=()=>{
    if(!surface.isConnected)return;
    let info={colors:[],fx:.5,fy:.5};try{info=analyze(img);}catch{}
    data={...info,aspect:img.naturalWidth/img.naturalHeight/2,small:Math.max(img.naturalWidth,img.naturalHeight)<420};
    position();img.dataset.ready='true';
    if(!editing)img.style.opacity=1;
  };
  img.onerror=()=>surface.remove();
  img.draggable=false;img.alt='';blur.alt='';blur.draggable=false;
  surface.append(blur,img);blur.src=img.src=src;
  return position;
}

// Lazy so a closed account menu never needs a profile query. An owner
// visiting another creator should still see their own artwork here.
export async function accountCover(container,owner,api,signal){
  if(!document.documentElement.dataset.creatorRoute)return;
  const crop=read(owner);
  container.classList.add('profileScene');
  try{
    const works=crop.src?[]:(await api('/api/discover?limit=48&author='+encodeURIComponent(owner),{signal})).works;
    if(!signal.aborted)scene(container,works,crop);
  }catch{/* The account remains usable with the brand gradient. */}
}

export function profileHeader(root,{creator,card,me,api,likesOf}){
  root.classList.add('pc-profile','browseWrap');
  const profile=document.createElement('div');
  profile.className='profilePage';
  profile.append(...root.children);root.append(profile);
  for(const [selector,style] of [
    ['.creator-home-hero','profileMast'],['.creator-home-identity','identity'],['.creator-home-copy','creatorInfo'],
    ['.creator-home-avatar-edit','faceEdit'],['.creator-home-counts','profileStats'],['.creator-home-actions','peopleActions'],
    ['.creator-home-website','creatorSite'],['.creator-home-actions [data-edit-profile]','primary'],['.creator-home-actions [data-share-url]','shareProfile']
  ])profile.querySelector(selector)?.classList.add(style);
  const mast=root.querySelector('.creator-home-hero'),actions=mast.querySelector('.creator-home-actions');
  const art=document.createElement('div');art.className='pc-profile-art profileScene';mast.prepend(art);
  const own=creator.id===me?.id,share=actions.querySelector('[data-share-url]');
  document.title=(own?t('我的主页'):creator.name)+' · TryMe';
  const abort=new AbortController();
  if(share){
    share.querySelector('svg').outerHTML=glyph.ShareFat;
    share.title=share.textContent;share.setAttribute('aria-label',share.title);
    share.lastChild.nodeType===3&&share.lastChild.remove();
  }
  if(own)actions.querySelector('[data-edit-profile]').textContent=t('编辑资料');
  const exhibit=mast.querySelector('.creator-home-card');
  let delay;
  if(exhibit){
    const group=document.createElement('div'),entry=document.createElement('a');
    group.className='pc-card-entry';entry.className='button profileCard';
    // The owner uses the signed-in route even on reload. Shared URLs remain public.
    if(own&&card)for(const link of exhibit.querySelectorAll('a[href^="#/card/"]')){
      link.setAttribute('href',link.hash.replace('#/card/','#/cards/'));
    }
    entry.setAttribute('aria-label',own?t('我的名片'):t('查看名片')+' · '+creator.name);
    entry.href=exhibit.querySelector('a').getAttribute('href');
    entry.innerHTML=glyph.IdentificationCard+t(card?'名片':'制作名片');
    group.append(entry);actions.insertBefore(group,share);
    if(card){
      exhibit.classList.add('cardPrint');
      // Keep the hover print inside the single card link. Actions live in the viewer.
      const print=exhibit.querySelector('.creator-card-face')||exhibit.querySelector('.creator-card-stage')?.firstElementChild;
      if(print){
        exhibit.replaceChildren(print);exhibit.setAttribute('aria-hidden','true');
        entry.append(exhibit);
      }else exhibit.remove();
      const close=()=>{clearTimeout(delay);delete group.dataset.open;delete entry.dataset.zoom;};
      const show=()=>{
        const box=entry.getBoundingClientRect(),above=box.top-document.querySelector('.site-header').getBoundingClientRect().bottom-16;
        const below=innerHeight-box.bottom-16,under=above<148&&below>above;
        const width=Math.floor(Math.min(under?below:above,300)*(card?.template==='city'?2248/1497:1600/1013));
        entry.style.setProperty('--card-width',width+'px');
        entry.dataset.zoom='true';
        entry.dataset.side=under?'bottom':'top';
        group.dataset.open=under?'below':'above';
      };
      group.onpointerenter=e=>{if(e.pointerType==='mouse')delay=setTimeout(show,260);};
      group.onpointerleave=group.onpointercancel=close;
      window.addEventListener('resize',close,{signal:abort.signal});
      window.addEventListener('scroll',close,{signal:abort.signal,passive:true});
      document.addEventListener('keydown',e=>{if(e.key==='Escape')close();},{signal:abort.signal});
      group.onfocusin=e=>{if(e.target.matches(':focus-visible'))show();};
      group.onfocusout=e=>{if(!group.contains(e.relatedTarget))close();};
      group.onkeydown=e=>{if(e.key==='Escape'){entry.focus();close();}};
    }else exhibit.remove();
  }
  if(own){
    const studio=document.createElement('a');studio.href='#/studio/works';studio.className='button studioLink';studio.textContent=t('创作中心')+' ↗';
    actions.insertBefore(studio,share);
  }
  const crop=read(creator.id);
  let likeTotal;
  const page={
    works:[],setWorks(works){
      const previous=selectedWork(page.works,crop);
      page.works=works;
      if(!art.firstElementChild||(!crop.src&&picture(selectedWork(works,crop)||{})!==picture(previous||{})))scene(art,works,crop);
      const stats=mast.querySelector('.profileStats');
      if(!stats||!works.length||works.length!==creator.worksCount)return;
      if(works.every(w=>w.category==='game'))stats.firstElementChild.lastChild.textContent=' '+t('公开游戏');
      if(own)return;
      if(likeTotal)return page.refreshLikes();
      // Keep the site's live follower counter mounted for follow/unfollow.
      for(const item of [...stats.children].slice(1))item.hidden=true;
      const total=document.createElement('span');
      likeTotal=document.createElement('strong');
      total.append(likeTotal,' '+t('获赞'));
      stats.append(total);
      page.refreshLikes();
    },
    refreshLikes(){
      if(likeTotal)likeTotal.textContent=page.works.reduce((sum,w)=>sum+likesOf(w),0).toLocaleString();
    },
    dispose(){clearTimeout(delay);abort.abort();}
  };
  if(crop.src)page.setWorks([]);
  if(own&&new URLSearchParams(location.hash.split('?')[1]).get('tab')==='likes'){
    api('/api/discover?limit=48&author='+encodeURIComponent(creator.id),{signal:abort.signal}).then(d=>{
      if(!abort.signal.aborted)page.setWorks(d.works.filter(w=>w.category==='game'));
    }).catch(()=>{});
  }
  return page;
}

// Keep the original profile form and avatar cropper. Nothing is persisted until
// the host accepts the profile save, and cancelling discards the entire draft.
export function profileImages(dialog,owner,works,notify,avatarFirst,avatarEditor){
  const q=s=>dialog.querySelector(s);
  const extra=document.createElement('details');
  extra.className='pc-more-fields';extra.innerHTML=`<summary>${t('更多资料')}</summary>`;
  q('.profile-editor-fields').append(extra);
  extra.append(q('#profile-latin').parentElement,q('#profile-headline').parentElement);
  q('[for=profile-website]').textContent=t('个人链接（选填）');
  extra.addEventListener('invalid',()=>extra.open=true,true);
  const section=document.createElement('section');
  section.className='pc-photo';
  section.innerHTML=`<div class="pc-crop" role="group" aria-label="${t('拖动或用方向键调整位置')}" tabindex="0"></div>
    <input type="file" accept="image/png,image/jpeg,image/webp" hidden>
    <div class="pc-photo-error" role="alert"></div>`;
  const avatar=q('.profile-avatar-section'),fields=q('.profile-editor-fields'),form=q('form');
  avatar.before(section);
  dialog.classList.add('editDialog');
  q('.profile-editor-head').classList.add('editHeading');
  q('.profile-editor-footer').classList.add('editActions');
  q('#profile-editor-title').textContent=t('编辑资料');
  q('[type=submit]').textContent=t('保存');
  q('[for=profile-name]').textContent=t('昵称');
  const bio=q('#profile-bio'),counter=document.createElement('small');
  bio.rows=3;
  q('[for=profile-bio]').textContent=t('个人简介');
  q('[for=profile-bio]').append(counter);
  const count=()=>counter.textContent=bio.value.length+' / '+bio.maxLength;
  count();bio.addEventListener('input',count);
  fields.classList.add('editFields');
  const body=document.createElement('div');body.className='editBody';
  form.insertBefore(body,section);body.append(section,avatar,q('.avatar-crop'),q('.profile-image-status'),fields);
  // Keep the native form mounted while the picker and crop tools are open.
  const make=(tag,css='',text='')=>{
    const el=document.createElement(tag);
    el.className=css;el.textContent=text;
    if(tag==='button')el.type='button';
    return el;
  };
  const nav=q('.editHeading'),title=q('#profile-editor-title'),close=q('.share-close'),footer=q('.editActions');
  const back=make('button','stepBack'),actions=make('div','editActions'),cancel=make('button'),done=make('button','primary');
  const discard=make('p','discardText',t('这次修改还没保存，放弃后将恢复之前的资料。'));
  const gallery=make('div','sourceList'),tool=make('div','cropTool'),controls=make('div','cropControls');
  const help=make('p','',t('拖动图片或使用方向键调整位置'));
  const zoom=make('label','',t('缩放')),percent=make('output'),resetButton=make('button'),fit=make('button');
  const range=make('input','cropRange');
  range.type='range';range.min='1';range.max='3';range.step='.02';
  zoom.append(range,percent);
  resetButton.innerHTML=glyph.ArrowCounterClockwise+t('重置');
  fit.dataset.fit='';resetButton.dataset.clear='';
  controls.append(zoom,fit,resetButton);
  tool.append(help,controls);
  const canvas=q('.avatar-crop canvas'),cropPanel=q('.avatar-crop');
  const avatarPreview=make('div','avatarPreview');
  canvas.classList.add('avatarPhoto');
  back.innerHTML=glyph.ArrowLeft;back.setAttribute('aria-label',t('返回'));nav.prepend(back);
  close.innerHTML=glyph.X;
  actions.append(cancel,done);form.append(actions);body.append(gallery,tool,discard);
  const changeAvatar=make('button','chooseAvatar'),changeBanner=make('button','chooseBanner');
  changeAvatar.setAttribute('aria-label',t('更换头像'));
  const current=q('.profile-avatar-current'),avatarFile=q('#profile-avatar-file');
  changeAvatar.append(current);
  changeAvatar.insertAdjacentHTML('beforeend','<span aria-hidden="true">'+glyph.CameraFill+'</span>');
  const coverMenu=make('div','photoOptions bannerOptions'),area=q('.pc-crop'),error=q('.pc-photo-error'),input=section.querySelector('[type=file]');
  changeBanner.dataset.adjust='';
  avatar.classList.add('photoOptions','avatarOptions');
  const uploadAvatar=avatar.querySelector('[data-upload]'),removeAvatar=q('[data-remove-avatar]'),presets=avatar.querySelector('.avatar-presets div');
  const recrop=make('button');
  presets.className='presetRow';
  const menuItem=(button,icon,text,click)=>{
    button.innerHTML=icon+t(text);
    if(click)button.onclick=click;
    return button;
  };
  menuItem(uploadAvatar,glyph.UploadSimple,'上传头像');
  menuItem(removeAvatar,glyph.ArrowCounterClockwise,'恢复默认');
  avatar.replaceChildren(uploadAvatar,recrop,presets,removeAvatar,avatarFile,make('small','','JPG、PNG、WebP · 4 MB '+t('以内')));
  const choose=menuItem(make('button'),glyph.Images,'从作品中选择',()=>move('gallery'));
  const adjust=menuItem(make('button'),glyph.Crop,'调整位置和大小',()=>start(crop));
  adjust.dataset.reposition='';
  const auto=menuItem(make('button'),glyph.ArrowCounterClockwise,works.length?'恢复自动':'移除背景',()=>{dirty=true;update(reset());menus('');});
  const upload=menuItem(make('button'),glyph.UploadSimple,'上传背景',()=>{menus('');input.click();});
  upload.dataset.upload='';
  coverMenu.append(upload,choose,adjust,auto,make('small','','JPG、PNG、WebP · 12 MB '+t('以内')));
  section.append(changeAvatar,changeBanner,avatar,coverMenu);
  let step='profile',from='profile',dirty=false,crop=read(owner),pending,position,drag,request=0,previous;
  let uploaded=crop.src,lastTrigger=bio,avatarChanged=false,applied=false;
  const values=[...fields.querySelectorAll('input,textarea')].map(el=>[el,el.value]);
  const changed=()=>dirty||avatarChanged||values.some(([el,value])=>el.value!==value);
  const titles={profile:'编辑资料',gallery:'选择作品背景',banner:'调整背景',avatar:'裁切头像',discard:'放弃修改？'};
  function menus(which){
    avatar.hidden=which!=='avatar';coverMenu.hidden=which!=='cover';
    changeAvatar.setAttribute('aria-expanded',String(!avatar.hidden));
    changeBanner.setAttribute('aria-expanded',String(!coverMenu.hidden));
    recrop.hidden=!applied;
  }
  const hasWorks=works.some(picture);
  function update(next){
    crop=next;
    scene(area,works,crop);
    changeBanner.innerHTML=glyph.Camera+t(crop.src||hasWorks?'更换背景':'添加背景');
    choose.hidden=!hasWorks;adjust.hidden=!hasWorks&&!crop.src;auto.hidden=!crop.src&&!crop.work;
  }
  function menuToggle(menu,key,button){
    lastTrigger=button;
    menus(menu.hidden?key:'');
  }
  changeAvatar.onclick=()=>menuToggle(avatar,'avatar',changeAvatar);
  changeBanner.onclick=()=>menuToggle(coverMenu,'cover',changeBanner);
  avatar.onclick=e=>{
    if(e.target.closest('[data-preset],[data-remove-avatar]')){avatarChanged=true;applied=false;}
    if(e.target.closest('button'))menus('');
  };
  dialog.addEventListener('pointerdown',e=>{if(!e.target.closest('.photoOptions,.chooseAvatar,.chooseBanner'))menus('');});
  const more=make('button','pc-more-trigger');
  more.title=t('更多资料');more.setAttribute('aria-label',more.title);more.innerHTML=glyph.DotsThree;
  close.before(more);extra.hidden=true;
  const showMore=()=>{extra.hidden=false;extra.open=true;extra.scrollIntoView({block:'nearest'});};
  more.onclick=()=>{if(extra.hidden)showMore();else extra.hidden=true;};
  extra.addEventListener('invalid',showMore,true);
  const site=q('#profile-website');
  if(!site.value){
    const add=menuItem(make('button','siteSwitch'),glyph.LinkSimpleRegular,'添加个人链接',()=>{
      site.parentElement.hidden=false;add.remove();site.focus();
    });
    site.parentElement.hidden=true;site.parentElement.before(add);
  }
  function list(){
    gallery.replaceChildren();
    const selected=!crop.src&&selectedWork(works,crop);
    const item=(src,label,active,data)=>{
      const button=make('button'),img=new Image();
      button.title=label;button.setAttribute('aria-pressed',active);
      if(data.work)button.dataset.art=data.work;
      img.src=src;img.alt='';img.loading='lazy';
      button.append(img,make('span','',label));
      button.onclick=()=>start(active?crop:{...reset(),...data},'gallery');
      gallery.append(button);
    };
    if(uploaded)item(uploaded,t('上传的背景'),!!crop.src,{src:uploaded});
    for(const work of [selected,...works.filter(w=>w!==selected)]){
      if(work&&picture(work))item(picture(work),work.name,work===selected,{work:work.id});
    }
  }
  gallery.onkeydown=e=>{
    const delta={ArrowRight:1,ArrowLeft:-1,ArrowUp:-3,ArrowDown:3}[e.key];
    if(!delta)return;
    e.preventDefault();const items=[...gallery.children];items[items.indexOf(e.target)+delta]?.focus();
  };
  function showZoom(value){
    range.value=value;percent.textContent=Math.round(value*100)+'%';
  }
  function move(next){
    step=dialog.dataset.page=next;menus('');error.textContent='';
    const profile=step==='profile',cropping=step==='avatar'||step==='banner',banner=step==='banner';
    section.hidden=!profile;fields.hidden=!profile;footer.hidden=!profile;more.hidden=!profile;close.hidden=!profile;
    back.hidden=profile||step==='discard';gallery.hidden=step!=='gallery';discard.hidden=step!=='discard';
    actions.hidden=profile||step==='gallery';tool.hidden=!cropping;fit.hidden=!banner;
    tool.classList.toggle('adjusting',banner);
    title.textContent=t(titles[step]);cancel.textContent=t(cropping?'取消':'放弃修改');done.textContent=t(cropping?'完成':'继续编辑');
    if(step==='gallery')list();
    if(banner){
      tool.prepend(area);
      range.setAttribute('aria-label',t('背景缩放'));
      position=scene(area,works,pending);refreshFit();
    }else if(!section.contains(area)){section.prepend(area);scene(area,works,crop);}
    if(step==='avatar'){
      avatarPreview.append(canvas);tool.prepend(avatarPreview);range.setAttribute('aria-label',t('头像缩放'));showZoom(avatarEditor.snapshot().crop.zoom);
    }
    avatarPreview.hidden=canvas.hidden=step!=='avatar';
    cropPanel.hidden=true;current.hidden=false;
    body.scrollTop=0;
    const focus=profile?lastTrigger:cropping?range:step==='gallery'?gallery.querySelector('[aria-pressed=true]')||gallery.firstChild:done;
    focus?.focus({preventScroll:true});
  }
  function refreshFit(){
    fit.setAttribute('aria-pressed',pending.fit);
    fit.textContent=t(pending.fit?'自动裁切':'显示全图');
    showZoom(pending.magnify);
  }
  function start(next,origin='profile'){
    pending={...next};from=origin;lastTrigger=changeBanner;move('banner');
  }
  function previewAvatar(){
    current.hidden=false;cropPanel.hidden=true;recrop.hidden=!applied;
    if(applied){
      const img=new Image();img.className='profile-avatar-large';img.alt='';
      img.src=canvas.toDataURL();current.replaceChildren(img);
    }
  }
  avatarEditor.onZoom=showZoom;
  avatarEditor.onReady=saved=>{previous=saved;lastTrigger=changeAvatar;move('avatar');};
  menuItem(recrop,glyph.Crop,'重新裁切',()=>avatarEditor.onReady(avatarEditor.snapshot()));
  q('#profile-name').addEventListener('input',previewAvatar);
  function leave(){
    if(!avatar.hidden||!coverMenu.hidden){menus('');lastTrigger.focus();return;}
    if(step==='profile'){
      if(changed())move('discard');else footer.querySelector('[data-cancel]').click();
    }else if(step==='avatar'){
      avatarEditor.restore(previous);previewAvatar();move('profile');
    }else move(step==='banner'?from:'profile');
  }
  back.onclick=leave;
  cancel.onclick=()=>step==='discard'?footer.querySelector('[data-cancel]').click():leave();
  done.onclick=()=>{
    if(step==='banner'){dirty=true;uploaded=pending.src||uploaded;update(pending);}
    if(step==='avatar'){applied=avatarChanged=true;previewAvatar();}
    move('profile');
  };
  dialog.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing)return;
    e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)leave();
  },true);
  dialog.addEventListener('cancel',e=>{e.preventDefault();e.stopImmediatePropagation();leave();},true);
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog&&!close.contains(e.target))return;
    if(e.target===dialog){
      const r=dialog.getBoundingClientRect();
      if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)return;
    }
    e.preventDefault();e.stopImmediatePropagation();leave();
  },true);
  form.addEventListener('submit',e=>{if(step!=='profile'){e.preventDefault();e.stopImmediatePropagation();}},true);
  dialog.ondragover=e=>e.preventDefault();
  dialog.ondrop=e=>{
    e.preventDefault();
    if(step!=='profile'||!e.dataTransfer.files.length)return;
    const file=changeAvatar.contains(e.target)?avatarFile:input;
    file.files=e.dataTransfer.files;file.dispatchEvent(new Event('change'));
  };
  resetButton.onclick=()=>{
    if(step==='avatar')return avatarEditor.reset();
    Object.assign(pending,reset());refreshFit();position?.();
  };
  fit.onclick=()=>{Object.assign(pending,reset(),{fit:!pending.fit});refreshFit();position?.();};
  update(crop);move('profile');
  if(avatarFirst){lastTrigger=changeAvatar;menus('avatar');}
  input.onchange=async()=>{
    const file=input.files[0];input.value='';if(!file)return;
    const generation=++request;
    error.textContent='';
    if(!['image/jpeg','image/webp','image/png'].includes(file.type)||file.size>12*1024**2){
      error.textContent=t('请选择不超过 12 MB 的 PNG、JPG 或 WebP 图片。');return;
    }
    try{
      const image=await createImageBitmap(file);
      const canvas=document.createElement('canvas'),scale=Math.min(1,1920/Math.max(image.width,image.height));
      canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);image.close();
      if(generation===request&&dialog.isConnected&&step==='profile')start({...reset(),src:canvas.toDataURL('image/webp',.87)});
    }catch{if(generation===request)error.textContent=t('图片读取失败，请重试。');}
  };
  range.oninput=()=>{
    if(step==='avatar')avatarEditor.zoomTo(Number(range.value));
    else{pending.magnify=Number(range.value);showZoom(pending.magnify);position?.();}
  };
  const pan=(x,y)=>{pending.panX=clamp(pending.panX+x,-1,1);pending.panY=clamp(pending.panY+y,-1,1);position?.();};
  area.onpointerdown=e=>{if(step!=='banner'||e.button!==0)return;area.setPointerCapture(e.pointerId);drag=e;};
  area.onpointermove=e=>{if(drag&&area.hasPointerCapture(e.pointerId)){pan((e.clientX-drag.clientX)/area.offsetWidth,(e.clientY-drag.clientY)/area.offsetHeight);drag=e;}};
  area.onlostpointercapture=()=>{drag=null;};
  area.onkeydown=e=>{
    if(step!=='banner')return;
    const delta={ArrowLeft:[-.025,0],ArrowRight:[.025,0],ArrowUp:[0,-.025],ArrowDown:[0,.025]}[e.key];
    if(delta){e.preventDefault();pan(...delta);}
  };
  return {save(){if(!dirty)return;try{localStorage.setItem(key(owner),JSON.stringify(crop));dirty=false;}catch{notify(t('未能保存背景，请检查浏览器存储空间。'));}}};
}
