// A photo or a cartoon becomes what the card's dither wants: a square, greyscale
// figure on pure black with its tones spread out. Everything happens in the
// browser; only the prepared square is ever uploaded.
export const PORTRAIT_SIZE=768;
export const PORTRAIT_MAX_BYTES=2*1024*1024;
// How far down the two sides the background may start from.
export const BACKGROUND_SIDE_SHARE=0.62;
const TYPES=new Set(['image/png','image/jpeg','image/webp']);

export function portraitFileError(file){
  if(!file||!TYPES.has(file.type))return '请上传 PNG、JPG 或 WebP 图片。';
  if(!Number.isFinite(file.size)||file.size<=0||file.size>12*1024*1024)return '图片不能超过 12 MiB。';
  return '';
}

// Where to cut the square from. A tall photo usually has the head in its upper part.
export function portraitCrop(width,height){
  const side=Math.min(width,height);
  return {x:(width-side)/2,y:height>width?(height-side)*0.18:(height-side)/2,side};
}

// RGBA pixels of a size×size square, changed in place.
// 1. The background is whatever spreads inward from the top edge and the upper
//    part of the two sides while staying close to the colour it started from. It
//    becomes pure black, which the card never dots. The bottom edge is never a
//    starting point: in a head-and-shoulders picture that is the person's clothes.
//    A picture with a busy background keeps all of itself.
// 2. The rest becomes grey and its darkest and lightest tones are pulled apart.
export function preparePortraitPixels(data,size,{tolerance=20,removeBackground=true}={}){
  const n=size*size,back=new Uint8Array(n),seedR=new Uint8Array(n),seedG=new Uint8Array(n),seedB=new Uint8Array(n),queue=new Int32Array(n),limit=tolerance*tolerance*3;
  let head=0,tail=0;
  const add=(i,r,g,b)=>{back[i]=1;seedR[i]=r;seedG[i]=g;seedB[i]=b;queue[tail++]=i;};
  const sides=Math.floor(size*BACKGROUND_SIDE_SHARE);
  for(let k=0;k<size;k++)for(const i of [k,...(k<sides?[k*size,k*size+size-1]:[])])if(!back[i])add(i,data[i*4],data[i*4+1],data[i*4+2]);
  const step=[-1,1,-size,size];
  while(head<tail){
    const i=queue[head++],x=i%size,r=seedR[i],g=seedG[i],b=seedB[i];
    for(let s=0;s<4;s++){
      const j=i+step[s];
      if(j<0||j>=n||back[j]||(s===0&&x===0)||(s===1&&x===size-1))continue;
      const dr=data[j*4]-r,dg=data[j*4+1]-g,db=data[j*4+2]-b;
      if(dr*dr+dg*dg+db*db<=limit)add(j,r,g,b);
    }
  }
  // Too little found: no plain background to remove. Too much: the figure went with it.
  const share=tail/n,cut=removeBackground&&share>=0.08&&share<=0.9;
  const light=new Float32Array(n),histogram=new Uint32Array(256);let kept=0;
  for(let i=0;i<n;i++){
    if(cut&&back[i]){light[i]=-1;continue;}
    const value=(0.299*data[i*4]+0.587*data[i*4+1]+0.114*data[i*4+2])*(data[i*4+3]/255);
    light[i]=value;histogram[Math.min(255,Math.round(value))]++;kept++;
  }
  // 2nd and 98th percentile of what is kept.
  let low=0,high=255,seen=0;
  for(let v=0;v<256;v++){seen+=histogram[v];if(seen>=kept*0.02){low=v;break;}}
  seen=0;for(let v=255;v>=0;v--){seen+=histogram[v];if(seen>=kept*0.02){high=v;break;}}
  const span=Math.max(24,high-low);
  for(let i=0;i<n;i++){
    const value=light[i]<0?0:Math.round(255*Math.min(1,Math.max(0,0.05+0.93*(light[i]-low)/span)));
    data[i*4]=data[i*4+1]=data[i*4+2]=value;data[i*4+3]=255;
  }
  return {background:cut?share:0};
}

// Tone controls are applied to a fresh copy of the neutral image on every edit,
// never to yesterday's adjusted pixels. Pure black stays black for the dither.
export function portraitTonePixels(data,{brightness=0,contrast=100}={}){
  const clamp=(value,min,max,fallback)=>Number.isFinite(Number(value))?Math.min(max,Math.max(min,Number(value))):fallback;
  const offset=clamp(brightness,-50,50,0)*2.55,gain=clamp(contrast,50,180,100)/100;
  for(let i=0;i<data.length;i+=4){
    const grey=data[i]===0?0:Math.round(Math.min(255,Math.max(0,(data[i]-128)*gain+128+offset)));
    data[i]=data[i+1]=data[i+2]=grey;
  }
  return data;
}

export function tonePortraitCanvas(source,settings,{createCanvas=()=>document.createElement('canvas')}={}){
  const canvas=createCanvas();canvas.width=source.width;canvas.height=source.height;
  const g=canvas.getContext('2d',{willReadFrequently:true});g.drawImage(source,0,0);
  const pixels=g.getImageData(0,0,canvas.width,canvas.height);portraitTonePixels(pixels.data,settings);g.putImageData(pixels,0,0);
  return canvas;
}

export async function portraitCanvasBlob(canvas){
  const output=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!output||output.size>PORTRAIT_MAX_BYTES)throw Error('IMAGE_TOO_LARGE');
  return output;
}

async function decode(blob){
  if(typeof createImageBitmap==='function'){
    try{return await createImageBitmap(blob,{imageOrientation:'from-image'});}catch{/* Fall through to an <img>: older Safari rejects the options bag. */}
  }
  const url=URL.createObjectURL(blob);
  try{return await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('IMAGE_UNREADABLE'));image.src=url;});}
  finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
}

// File or Blob in, a prepared square canvas and its PNG out.
export async function preparePortrait(blob,{size=PORTRAIT_SIZE,removeBackground=true,createCanvas=()=>document.createElement('canvas')}={}){
  const image=await decode(blob),width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
  if(!width||!height||width>12000||height>12000)throw Error('IMAGE_UNREADABLE');
  const canvas=createCanvas();canvas.width=canvas.height=size;
  const g=canvas.getContext('2d',{willReadFrequently:true}),crop=portraitCrop(width,height);
  g.fillStyle='#000';g.fillRect(0,0,size,size);g.imageSmoothingQuality='high';
  g.drawImage(image,crop.x,crop.y,crop.side,crop.side,0,0,size,size);image.close?.();
  const pixels=g.getImageData(0,0,size,size);preparePortraitPixels(pixels.data,size,{removeBackground});g.putImageData(pixels,0,0);
  const output=await portraitCanvasBlob(canvas);
  return {canvas,blob:output};
}

// The photo sent for redrawing is first made small and re-encoded, which also
// drops where and when it was taken.
export async function shrinkPhoto(blob,{longest=1024,createCanvas=()=>document.createElement('canvas')}={}){
  const image=await decode(blob),width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
  if(!width||!height)throw Error('IMAGE_UNREADABLE');
  const scale=Math.min(1,longest/Math.max(width,height)),canvas=createCanvas();
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const g=canvas.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(image,0,0,canvas.width,canvas.height);image.close?.();
  const output=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
  if(!output)throw Error('IMAGE_UNREADABLE');
  return output;
}
