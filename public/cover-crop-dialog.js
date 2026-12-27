import {coverCrop} from './tab-capture.js';
import {registerMessages,t} from './i18n.js';
registerMessages({'调整取景':'Adjust crop','左右移动':'Move horizontally','上下移动':'Move vertically','图片无法读取，请换一张。':'Unable to read this image. Choose another.'});

export async function cropImage(file,phone,signal,automatic=false){
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  canvas.width=phone?900:1200;
  canvas.height=phone?1200:750;
  const dialog=document.createElement('dialog');
  try{
    if(signal?.aborted)return null;
    const w=bitmap.width,h=bitmap.height;
    if(w*canvas.height===h*canvas.width)return file;
    const rect=coverCrop(w,h,canvas);
    const ctx=canvas.getContext('2d',{alpha:false});
    function draw(position){
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,(w-rect.width)*position,(h-rect.height)*position,rect.width,rect.height,0,0,canvas.width,canvas.height);
    }
    draw(.5);
    if(!automatic){
      dialog.className='cover-crop';
      dialog.setAttribute('aria-labelledby','crop-title');
      dialog.innerHTML=`<form method="dialog"><strong id="crop-title">${t('调整取景')} · ${phone?'3:4':'16:10'}</strong>
        <label>${t(rect.x?'左右移动':'上下移动')}<input type="range" min="0" max="100" value="50"></label>
        <footer><button value="cancel" class="button quiet">${t('取消')}</button><button value="use" class="button primary">${t('用这张')}</button></footer></form>`;
      dialog.querySelector('label').before(canvas);
      dialog.querySelector('input').oninput=e=>draw(e.target.valueAsNumber/100);
      document.body.append(dialog);
      const abort=()=>dialog.close('cancel');
      signal?.addEventListener('abort',abort,{once:true});
      dialog.showModal();
      await new Promise(resolve=>dialog.onclose=resolve);
      signal?.removeEventListener('abort',abort);
      if(dialog.returnValue!=='use')return null;
    }
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
    if(!blob)throw Error('ENCODE_FAILED');
    return new File([blob],'cover.jpg',{type:blob.type});
  }finally{bitmap.close();dialog.remove();}
}
