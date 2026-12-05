// The card's dot matrix, for the rest of the site.
//
// The portrait on a creator card (lit-city/portrait-face.js) is bone dots on ink, decided by a 4x4 ordered
// matrix. This module applies the same rule to any field of brightness, so what lights up elsewhere on the
// site (the banner's ground, the halo round a work, the city at the foot of the front page) is made of the
// same dots. Everything here is arithmetic on arrays: one value per cell, cells in rows from the top left.
// Nothing touches the document, so it can be tested as it is; feed-dots.js puts it on the page.

export const MATRIX=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
export const BONE=[0xEC,0xE9,0xE2];
// Near-black is ground and gets no dot at all, as on the card.
const FLOOR=0.035;
export const isLit=(l,x,y)=>l>=FLOOR&&l>(MATRIX[(y&3)*4+(x&3)]+0.5)/16;
// With a half tone between ground and dot (tones 2): 0 no dot, 1 a dim dot, 2 a full one. Up to half brightness
// more and more cells get a dim dot; from there every cell has one and more and more of them are full. A picture
// keeps its greys this way; with one tone (the card's portrait) a cell is either full or empty.
export function toneAt(l,x,y,tones=1){
  if(tones<2)return isLit(l,x,y)?2:0;
  if(l<FLOOR)return 0;
  const edge=(MATRIX[(y&3)*4+(x&3)]+0.5)/16,q=Math.min(1,l)*2;
  return q>=1?(q-1>edge?2:1):(q>edge?1:0);
}

// RGBA pixels (cols x rows) to brightness 0..1; a transparent pixel is dark.
export function lumaFromPixels(data,cols,rows){
  const field=new Float32Array(cols*rows);
  for(let i=0;i<cols*rows;i++)field[i]=(0.299*data[i*4]+0.587*data[i*4+1]+0.114*data[i*4+2])/255*(data[i*4+3]/255);
  return field;
}

// A box blur of `radius` cells, twice over (once each way). At the edges it averages what is there.
export function soften(field,cols,rows,radius){
  if(!(radius>0))return field;
  const pass=(source,across)=>{
    const out=new Float32Array(cols*rows);
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      let sum=0,n=0;
      for(let k=-radius;k<=radius;k++){const xx=across?x+k:x,yy=across?y:y+k;if(xx>=0&&yy>=0&&xx<cols&&yy<rows){sum+=source[yy*cols+xx];n++;}}
      out[y*cols+x]=sum/n;
    }
    return out;
  };
  return pass(pass(field,true),false);
}

// Brightness to dots: RGBA for a cols x rows image, one pixel per cell, lit cells in `color`.
//   gain, lift   shape the brightness first (l * gain + lift, never past full)
//   tones, dim   2 adds the half tone (see toneAt), drawn at `dim` of the full dot's alpha
//   light        {x, y, radius, strength, gain}, in cells: brightens what is around a point and nothing beyond
//                its radius. strength is added; gain multiplies what is there, so a picture shows up under it
//   hidden       one byte per cell; a hidden cell is never lit (the picture is in front of it)
// `out` can be reused between frames; cells that go dark are cleared.
export function plate(field,cols,rows,{color=BONE,alpha=255,gain=1,lift=0,light=null,hidden=null,tones=1,dim=0.4}={},out=new Uint8ClampedArray(cols*rows*4)){
  const lamp=light&&(light.strength>0||light.gain>0)&&light.radius>0?{strength:0,...light}:null;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const j=y*cols+x,at=j*4;
    let l=hidden&&hidden[j]?0:field[j]*gain+lift;
    if(lamp&&!(hidden&&hidden[j])){const d=Math.hypot(x+0.5-lamp.x,y+0.5-lamp.y);if(d<lamp.radius){const k=1-d/lamp.radius;l=l*(1+(lamp.gain||0)*k*k)+lamp.strength*k*k;}}
    const tone=toneAt(Math.min(1,l),x,y,tones);
    if(tone){out[at]=color[0];out[at+1]=color[1];out[at+2]=color[2];out[at+3]=tone===2?alpha:Math.round(alpha*dim);}
    else out[at]=out[at+1]=out[at+2]=out[at+3]=0;
  }
  return out;
}

// A light left on: the brightening plate() does around a pointer, written into a copy of the field, so it stays
// when the pointer has gone. Nothing changes beyond the light's radius, and nothing goes past full.
export function bake(field,cols,rows,{x,y,radius,strength=0,gain=0}){
  const out=field.slice();
  if(!(radius>0))return out;
  for(let yy=Math.max(0,Math.floor(y-radius));yy<=Math.min(rows-1,Math.ceil(y+radius));yy++)for(let xx=Math.max(0,Math.floor(x-radius));xx<=Math.min(cols-1,Math.ceil(x+radius));xx++){
    const d=Math.hypot(xx+0.5-x,yy+0.5-y);if(d>=radius)continue;
    const k=1-d/radius,j=yy*cols+xx;out[j]=Math.min(1,out[j]*(1+gain*k*k)+strength*k*k);
  }
  return out;
}

// Where a picture's edge breaks up into cells: 1 where the picture shows, 0 where the ground does. Nothing of
// the picture before column `from`, all of it after `width` more columns, and the matrix deciding in between.
// The cells that give way first are the ones the dots light first, so where the picture is going it turns
// into its own dots rather than into holes. The first few give way over a longer stretch than the last, so
// the picture's side of the edge starts as a scatter of cells, not as a column of them.
//   light   {x, y, radius, strength}, in cells: around a point the picture gives way too, most at the point
//           itself (strength 1 would be all of it) and not at all beyond the radius
export function dissolve(cols,rows,{from=0,width=0,light=null}={},shown=new Uint8Array(cols*rows)){
  const lamp=light&&light.strength>0&&light.radius>0?light:null;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    let t=width>0?Math.min(1,(x+0.5-from)/width):x>=from?1:0;
    if(t>0&&t<1)t=1-(1-t)*(1-t);
    if(lamp&&t>0){const d=Math.hypot(x+0.5-lamp.x,y+0.5-lamp.y);if(d<lamp.radius){const k=1-d/lamp.radius;t-=lamp.strength*k*k;}}
    shown[y*cols+x]=t>=1||(t>0&&t>1-(MATRIX[(y&3)*4+(x&3)]+0.5)/16)?1:0;
  }
  return shown;
}

// The ground of a banner whose picture stands at the right: the picture's own brightness where it stands (from
// column `at`), and to its left the same picture mirrored, further out of focus and fainter the further it is
// from the picture's edge. `picture` is pw x ph cells of brightness; the result is cols x rows.
//   near, far   how bright the mirrored picture is right at the edge and at the far left
export function echoField(picture,pw,ph,cols,rows,{at=0,top=0,near=0.9,far=0.2}={}){
  const x0=Math.round(at),y0=Math.round(top),whole=new Float32Array(cols*rows);
  for(let y=0;y<rows;y++){
    const py=y-y0;if(py<0||py>=ph)continue;
    for(let x=0;x<cols;x++){const px=x>=x0?x-x0:x0-1-x;if(px<pw)whole[y*cols+x]=picture[py*pw+px];}
  }
  if(x0<=0)return whole;
  const soft=soften(whole,cols,rows,4),softer=soften(whole,cols,rows,11),field=whole.slice(),edge=Math.min(x0,cols);
  for(let y=0;y<rows;y++)for(let x=0;x<edge;x++){
    const j=y*cols+x,d=x0-x,a=Math.min(1,d/8),b=Math.min(1,Math.max(0,(d-8)/44));
    const blurred=soft[j]+(softer[j]-soft[j])*b;
    field[j]=(whole[j]+(blurred-whole[j])*a)*(far+(near-far)*Math.pow(1-Math.min(1,d/x0),1.4));
  }
  return field;
}

// The light a card throws around itself: nothing under the card (a rounded box, in cells), `strength` right at
// its edge, thinning to nothing `reach` cells out.
export function haloField(cols,rows,{box,reach,strength=0.6,power=1.6}){
  const field=new Float32Array(cols*rows),cx=box.x+box.w/2,cy=box.y+box.h/2,r=Math.min(box.r||0,box.w/2,box.h/2);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const qx=Math.abs(x+0.5-cx)-(box.w/2-r),qy=Math.abs(y+0.5-cy)-(box.h/2-r);
    const d=Math.hypot(Math.max(qx,0),Math.max(qy,0))+Math.min(Math.max(qx,qy),0)-r;
    if(d>0&&d<reach)field[y*cols+x]=strength*Math.pow(1-d/reach,power);
  }
  return field;
}

// A picture's own colour, for the ring a work lights up with: its strongest hue by how much of the picture
// carries it (not its loudest pixel), at a lightness that shows on the ground it is drawn on (the default is for
// ink; on paper it has to be darker). Black, white and greys have none.
export function accentFromPixels(data,{lightness=0.66}={}){
  const BINS=12,weight=new Float64Array(BINS),cos=new Float64Array(BINS),sin=new Float64Array(BINS),sat=new Float64Array(BINS);
  let seen=0,total=0;
  for(let i=0;i+3<data.length;i+=4){
    if(data[i+3]<32)continue;
    seen++;
    const r=data[i],g=data[i+1],b=data[i+2],max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
    if(!d)continue;
    const s=d/max,v=max/255;
    if(s<0.08||v<0.06)continue;
    const hue=((max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4)*60+360)%360,w=s*(0.35+0.65*v),bin=Math.min(BINS-1,Math.floor(hue/(360/BINS))),a=hue*Math.PI/180;
    weight[bin]+=w;cos[bin]+=w*Math.cos(a);sin[bin]+=w*Math.sin(a);sat[bin]+=w*s;total+=w;
  }
  if(!seen||total/seen<0.03)return null;
  let best=0;for(let k=1;k<BINS;k++)if(weight[k]>weight[best])best=k;
  // The winning hue with its two neighbours, averaged round the circle, so a red is one red on both sides of 0.
  let x=0,y=0,w=0,s=0;for(const k of [(best+BINS-1)%BINS,best,(best+1)%BINS]){x+=cos[k];y+=sin[k];w+=weight[k];s+=sat[k];}
  const hue=(Math.atan2(y,x)*180/Math.PI+360)%360,saturation=Math.min(0.85,Math.max(0.5,s/w*1.15));
  const c=(1-Math.abs(2*lightness-1))*saturation,h=hue/60,m=lightness-c/2,z=c*(1-Math.abs(h%2-1));
  const [r,g,b]=h<1?[c,z,0]:h<2?[z,c,0]:h<3?[0,c,z]:h<4?[0,z,c]:h<5?[z,0,c]:[c,0,z];
  return [Math.round((r+m)*255),Math.round((g+m)*255),Math.round((b+m)*255)];
}

// The card's dust: small bone squares of varying faintness, from the card's own generator, so the same seed
// always gives the same specks.
export function dust(width,height,{count=140,seed=11}={}){
  let s=(seed>>>0)||1;const r=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
  return Array.from({length:count},()=>{const size=r()<0.10?4:r()<0.42?3:2,alpha=0.14+0.62*r()*r();return {x:Math.floor(r()*width),y:Math.floor(r()*height),size,alpha};});
}
