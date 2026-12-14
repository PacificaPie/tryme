// A gently moving halftone ribbon behind the card. Group by opacity to
// keep draw calls independent of the number of dots.
export function mountField(canvas,motion,signal){
  const ctx=canvas.getContext('2d');
  let w,h,raf,active=false,last=0,pulseAt=-Infinity;
  function paint(now){
    if(!active||document.hidden||signal.aborted||document.body.classList.contains('opening-active'))return;
    if(!motion.matches)raf=requestAnimationFrame(paint);
    if(now-last<65&&!motion.matches)return;
    last=now;
    const t=motion.matches?0:now*.00024;
    ctx.clearRect(0,0,w,h);
    const mobile=w<760;
    const paths=Array.from({length:11},()=>new Path2D());
    const pitch=mobile?5:7;
    // The card lights up the same dots as it turns over. No second canvas.
    const phase=motion.matches?2:(now-pulseAt)/1700;
    for(let x=0;x<w;x+=pitch){
      const u=x/w;
      const strength=mobile ? .8 : Math.min(1,Math.max(0,(u-.18)*3));
      const distance=Math.abs((mobile ? .5 : .74)-u);
      const glow=phase<1?Math.max(0,1-Math.abs(distance-phase*.74)/.16)*Math.sin(phase*Math.PI):0;
      for(let j=-27;j<=27;j++){
        const d=j/27;
        const arc=Math.sin(u*7+d*1.4+t)*.086+Math.sin(u*5-d-t*.59)*.069;
        const y=h*(mobile ? .718+(arc+.09*d)*.66 : .56+arc+.166*d);
        const amp=strength*(1-d*d)*Math.min(1,.53+.47*Math.cos(d*4+u*6-t)+glow*.72);
        const size=.75+1.14*amp;
        paths[Math.floor(amp*10)].rect(x+d*47,y,size,size);
      }
    }
    for(let i=0;i<paths.length;i++){ctx.fillStyle='rgba(247,190,147,'+(.042+.046*i)+')';ctx.fill(paths[i]);}
  }
  function refresh(){cancelAnimationFrame(raf);last=-100;raf=requestAnimationFrame(paint);}
  const size=new ResizeObserver(()=>{
    w=canvas.clientWidth;h=canvas.clientHeight;
    const dpr=Math.min(devicePixelRatio,1.6);
    canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);refresh();
  });
  const visible=new IntersectionObserver(([entry])=>{active=entry.isIntersecting;refresh();});
  size.observe(canvas);visible.observe(canvas);
  document.addEventListener('visibilitychange',refresh,{signal});
  motion.addEventListener('change',refresh,{signal});
  return {
    pulse(){pulseAt=performance.now();},
    refresh,
    dispose(){cancelAnimationFrame(raf);size.disconnect();visible.disconnect();}
  };
}
