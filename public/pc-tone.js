// A small, local analysis pass. Ignore near-black, white and transparent borders.
// Pool adjacent hues so a large blue background isn't outvoted by small orange highlights.
export function analyze(image){
 const w=64,h=40,c=document.createElement('canvas')
 c.width=w;c.height=h
 const ctx=c.getContext('2d')
 ctx.drawImage(image,0,0,w,h)
 const pixels=ctx.getImageData(0,0,w,h).data
 let mass=0,xSum=0,ySum=0
 const colors=[]
 for(let i=0;i<pixels.length;i+=4){
  const [r,g,b,a]=pixels.subarray(i,i+4)
  const x=((i/4)%w+.5)/w,y=(Math.floor(i/4/w)+.5)/h
  if(a<80)continue
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b),spread=hi-lo
  if(x>.04&&x<.96&&y>.04&&y<.96){
   const delta=j=>Math.abs(r-pixels[j])+Math.abs(g-pixels[j+1])+Math.abs(b-pixels[j+2])
   const weight=Math.min(360,delta(i-4)+delta(i-4*w))+.24*spread
   mass+=weight;xSum+=weight*x;ySum+=weight*y
  }
  if(spread<22||hi<48||lo>218)continue
  const hue=(360+60*(hi===r?(g-b)/spread:hi===g?2+(b-r)/spread:4+(r-g)/spread))%360
  colors.push({x,y,hue,weight:Math.sqrt(spread)*a/255})
 }
 return {colors,fx:mass?xSum/mass:.5,fy:mass?ySum/mass:.5}
}
export function tonesFor(colors,rect){
 const bins=Array(24).fill(0)
 const {left,top,width,height}=rect
 for(const {x,y,hue,weight} of colors){
  const u=left+x*width,v=top+y*height
  if(u<.18||u>1||v<0||v>1)continue
  const k=Math.round(hue/15)%24
  const w=weight*(u<.55?1.6:.8)*Math.min(1,4*v,4*(1-v))
  bins[k]+=w;bins[(k+23)%24]+=w*.62;bins[(k+1)%24]+=w*.62
 }
 const strongest=Math.max(...bins)
 if(strongest<30)return {}
 const base=bins.indexOf(strongest)
 const second=bins.map((n,i)=>({i,n})).filter(({i,n})=>Math.abs(i-base)>3&&Math.abs(i-base)<21&&n>strongest*.105).sort((a,b)=>b.n-a.n)[0]
 const related=second?.i??base
 // Preserve the cooler surround of warm subjects when the art itself contains blue.
 const blueBackdrop=(base<=4||base>=22)&&related>=12&&related<=17
 return {'--profile-hue':(blueBackdrop?related:base)*15,'--profile-shine':(blueBackdrop?base:related)*15}
}
