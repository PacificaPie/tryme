// Runs inside the creator's work (an opaque, sandboxed frame) and shoots its current frame as a cover.
// `agent` and `isBlankPixels` are sent as source text, so they use only their parameters and globals.
// The agent runs before the work, which may reassign or shadow any global name (`var parent=…`), so it pins what it needs first.
export const CAPTURE_SIZE={width:1200,height:750};
// A shot is judged on this many samples: fine enough that the strokes of plain text still count.
export const BLANK_SAMPLE={width:128,height:80};
// Nearly one colour everywhere: a page that has not drawn yet, or a WebGL buffer read after it was cleared.
// Blank when at least 99.5% of samples are within 6 levels of the first. Measured: text pages differ in 0.7–1%, so they are kept.
export function isBlankPixels(data){
  const n=data.length>>2;if(!n)return true;
  let same=0;
  for(let i=0;i<data.length;i+=4){let k=0;while(k<4&&data[i+k]-data[k]<=6&&data[k]-data[i+k]<=6)k++;if(k===4)same++;}
  return same>=n*0.995;
}
function agent(isBlank,size,blank){
  'use strict';
  function pin(f){return typeof f==='function'?f.bind(window):f;}
  var P=window.parent,later=pin(window.setTimeout),stop=pin(window.clearTimeout),style=pin(window.getComputedStyle),Pic=window.Image,XS=window.XMLSerializer,assign=Object.assign,enc=window.encodeURIComponent,map=Array.prototype.map,Q=window.Map;
  var W=size.width,H=size.height,raf=window.requestAnimationFrame,queue=new Q(),running=null,nextId=0,scheduled=false,pending=[],timer=null;
  var report=typeof window.reportError==='function'?window.reportError.bind(window):function(e){later(function(){throw e;});};
  // The work's frame callbacks run through one native frame, so a shot can follow them in the same turn,
  // while a WebGL canvas without preserveDrawingBuffer still holds what they drew.
  function frame(t){
    scheduled=false;running=queue;queue=new Q();
    running.forEach(function(cb){try{cb(t);}catch(e){report(e);}});
    running=null;if(pending.length)shoot();
  }
  function schedule(){if(!scheduled&&typeof raf==='function'){scheduled=true;raf.call(window,frame);}}
  if(typeof raf==='function'){
    window.requestAnimationFrame=function(cb){if(typeof cb!=='function')throw new TypeError('requestAnimationFrame needs a function');var id=++nextId;queue.set(id,cb);schedule();return id;};
    window.cancelAnimationFrame=function(id){queue.delete(id);if(running)running.delete(id);};
  }
  window.addEventListener('message',function(e){
    var d=e.data;if(P===window||e.source!==P||!d||d.type!=='tryme-capture'||typeof d.id!=='string')return;
    pending.push(d.id);schedule();if(timer===null)timer=later(shoot,300);
  });
  function blankOf(c){var s=document.createElement('canvas'),w=blank.width,h=blank.height;s.width=w;s.height=h;var x=s.getContext('2d');x.drawImage(c,0,0,w,h);return isBlank(x.getImageData(0,0,w,h).data);}
  function paint(el){var c=el?style(el).backgroundColor:'';return c&&!/^transparent$|^rgba\(.*,\s*0(\.0*)?\)$/.test(c)?c:'';}
  function sheet(){var c=document.createElement('canvas');c.width=W;c.height=H;return c;}
  function shoot(){
    var ids=pending;pending=[];if(timer!==null){stop(timer);timer=null;}if(!ids.length)return;
    function answer(m){ids.forEach(function(id){P.postMessage(assign({type:'tryme-capture-result',id:id},m),'*');});}
    try{
      var root=document.documentElement,bg=paint(document.body)||paint(root)||'#fff',comp=sheet(),cx=comp.getContext('2d'),drawn=0,i;
      var clone=root.cloneNode(true),cc=clone.querySelectorAll('canvas'),ci=clone.querySelectorAll('img'),cs=clone.querySelectorAll('style');
      var oc=root.querySelectorAll('canvas'),oi=root.querySelectorAll('img'),os=root.querySelectorAll('style');
      cx.fillStyle=bg;cx.fillRect(0,0,W,H);
      // Canvases are read now, in this turn. The composite is the fallback when the page picture is refused.
      for(i=0;i<oc.length;i++){
        var c=oc[i],r=c.getBoundingClientRect(),st=style(c),url;
        if(!c.width||!c.height||r.width<1||r.height<1||r.right<=0||r.bottom<=0||r.left>=W||r.top>=H||st.visibility!=='visible'||st.opacity==='0')continue;
        try{url=c.toDataURL();}catch(e){continue;}
        cx.drawImage(c,r.left,r.top,r.width,r.height);drawn++;
        var img=document.createElement('img');for(var j=0;j<st.length;j++)img.style.setProperty(st[j],st.getPropertyValue(st[j]));
        img.setAttribute('src',url);cc[i].parentNode.replaceChild(img,cc[i]);
      }
      for(i=0;i<oi.length;i++){
        var im=oi[i];if(!/^blob:/.test(im.currentSrc||im.src)||!im.complete||!im.naturalWidth)continue;
        try{var t=document.createElement('canvas');t.width=im.naturalWidth;t.height=im.naturalHeight;t.getContext('2d').drawImage(im,0,0);ci[i].setAttribute('src',t.toDataURL());ci[i].removeAttribute('srcset');}catch(e){}
      }
      // Rules added with insertRule live only in the sheet, not in the element's text.
      for(i=0;i<os.length;i++)try{if(!os[i].textContent.trim()&&os[i].sheet&&os[i].sheet.cssRules.length)cs[i].textContent=map.call(os[i].sheet.cssRules,function(x){return x.cssText;}).join('\n');}catch(e){}
      clone.querySelectorAll('script,noscript').forEach(function(n){n.remove();});
      // Inside foreignObject nothing propagates to the canvas, so the root carries the page background over the whole frame.
      var cb=clone.querySelector('body'),rs=style(root);
      if(cb&&document.body&&!paint(root)&&rs.backgroundImage==='none'){var bs=style(document.body);['color','image','position','size','repeat','attachment','origin','clip'].forEach(function(p){clone.style.setProperty('background-'+p,bs.getPropertyValue('background-'+p));});cb.style.setProperty('background','none');}
      clone.style.setProperty('min-height',H+'px');
      var sx=window.scrollX||0,sy=window.scrollY||0;if(sx||sy)clone.style.transform='translate('+(-sx)+'px,'+(-sy)+'px)';
      var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><foreignObject x="0" y="0" width="'+W+'" height="'+H+'">'+new XS().serializeToString(clone)+'</foreignObject></svg>';
      var pic=new Pic(),done=false,guard=null;
      // Safari taints a canvas once it draws a foreignObject picture, so reading it throws: the composite stands in.
      var finish=function(page){
        if(done)return;done=true;stop(guard);
        var tries=page?[page]:[],blank=false;if(drawn)tries.push(comp);
        for(var k=0;k<tries.length;k++)try{if(blankOf(tries[k])){blank=true;continue;}answer({ok:true,dataURL:tries[k].toDataURL('image/png')});return;}catch(e){}
        answer({ok:false,reason:blank?'blank':'error'});
      };
      pic.onload=function(){try{var out=sheet(),o=out.getContext('2d');o.fillStyle=bg;o.fillRect(0,0,W,H);o.drawImage(pic,0,0,W,H);finish(out);}catch(e){finish(null);}};
      pic.onerror=function(){finish(null);};
      pic.src='data:image/svg+xml;charset=utf-8,'+enc(svg);
      guard=later(function(){finish(null);},5000);
    }catch(e){answer({ok:false,reason:'error'});}
  }
}
export const agentSource=size=>'('+agent.toString()+')('+isBlankPixels.toString()+','+JSON.stringify(size)+','+JSON.stringify(BLANK_SAMPLE)+')';
export const CAPTURE_AGENT_SOURCE=agentSource(CAPTURE_SIZE);
