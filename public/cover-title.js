// The client adds the real title to a text-free background. Games use a heavier, higher-contrast treatment.
// The layout leaves the lower-left to the title, and the cover prompts ask the model to keep that area quiet.
export const TITLE_LAYOUT=Object.freeze({width:1280,height:800,left:72,bottom:64,maxWidth:1136,maxSize:88,minSize:56,step:4,lineHeight:1.18,shadeStart:0.55,shade:0.55});
export const GAME_TITLE_LAYOUT=Object.freeze({...TITLE_LAYOUT,maxSize:112,maxWidth:960,shadeStart:.47,shade:.79,weight:900});
export const PHONE_TITLE_LAYOUT=Object.freeze({...GAME_TITLE_LAYOUT,width:1152,height:1536,maxWidth:1008,maxSize:104,bottom:100});
export const TITLE_FONT='-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif';

// measure(text,size) → width in pixels. Returns the font size and at most two lines; a cut second line ends in "…".
export function fitTitle(name,measure,layout=TITLE_LAYOUT){
  const text=String(name||'').replace(/\s+/g,' ').trim(),{maxWidth:max,minSize:size}=layout;
  if(!text)return {size:layout.maxSize,lines:[]};
  for(let next=layout.maxSize;next>=size;next-=layout.step)if(measure(text,next)<=max)return {size:next,lines:[text]};
  // Names with spaces break between words; others (Chinese, Japanese) between characters.
  const words=text.includes(' '),sep=words?' ':'';
  let rest=words?text.split(' '):[...text];
  const fits=parts=>measure(parts.join(sep),size)<=max;
  const take=()=>{
    const line=[];
    while(rest.length&&fits([...line,rest[0]])){line.push(rest.shift());}
    if(!line.length){const chars=[...rest.shift()];while(chars.length&&measure(line.join('')+chars[0],size)<=max)line.push(chars.shift());rest.unshift(chars.join(''));return line.join('');}
    return line.join(sep);
  };
  const first=take();let second=rest.length?take():'';
  if(rest.length&&rest.some(Boolean)){
    let parts=words&&second.includes(' ')?second.split(' '):[...second];
    while(parts.length&&measure(parts.join(words&&parts.length>1?' ':'')+'…',size)>max)parts.pop();
    if(words&&parts.length>1)second=parts.join(' ');else second=parts.join('');
    second=second.trimEnd()+'…';
  }
  return {size,lines:second?[first,second]:[first]};
}

// background: the picture the model drew. Returns a JPEG File, passed through `fit` (the page's cover size limit).
export async function composeCover(background,name,{decode=source=>createImageBitmap(source),createCanvas=(width,height)=>Object.assign(document.createElement('canvas'),{width,height}),fit=async file=>file,layout=TITLE_LAYOUT}={}){
  const {width:W,height:H}=layout,image=await decode(background);
  try{
    const canvas=createCanvas(W,H),ctx=canvas.getContext('2d');
    // Cover the canvas: scale to the larger ratio and take the middle.
    const scale=Math.max(W/image.width,H/image.height),sw=W/scale,sh=H/scale;
    ctx.drawImage(image,(image.width-sw)/2,(image.height-sh)/2,sw,sh,0,0,W,H);
    const top=H*layout.shadeStart,gradient=ctx.createLinearGradient(0,top,0,H);
    gradient.addColorStop(0,'rgba(0,0,0,0)');gradient.addColorStop(1,`rgba(0,0,0,${layout.shade})`);
    ctx.fillStyle=gradient;ctx.fillRect(0,top,W,H-top);
    const font=size=>`${layout.weight||700} ${size}px ${TITLE_FONT}`;
    const {size,lines}=fitTitle(name,(text,size)=>{ctx.font=font(size);return ctx.measureText(text).width;},layout);
    if(lines.length){
      ctx.font=font(size);ctx.fillStyle='#fff';ctx.textBaseline='alphabetic';
      lines.forEach((line,index)=>ctx.fillText(line,layout.left,H-layout.bottom-(lines.length-1-index)*size*layout.lineHeight));
    }
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
    if(!blob)throw Error('AI_BAD_OUTPUT');
    return fit(new File([blob],'ai-cover.jpg',{type:'image/jpeg'}));
  }finally{image.close?.();}
}
