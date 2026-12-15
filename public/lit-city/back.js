// A printed reverse on the same physical slab. The geometry/UV orientation is
// adapted from opening/card/world.js; all content comes from the cleaned author.
// On the ink paper every new card uses, this side is the portrait face: the
// side a card opens on.
import {drawPortraitFace,faceProfile,initialPortrait,qrRows} from './portrait-face.js';
export function wrapText(ctx, text, width, maxLines) {
  const lines=[];let line='';
  for(const char of Array.from(text||'')) {
    if(char==='\n'||(line&&ctx.measureText(line+char).width>width)) {
      lines.push(line);line='';
      if(lines.length===maxLines){let last=lines.pop();while(last&&ctx.measureText(last+'…').width>width)last=Array.from(last).slice(0,-1).join('');lines.push(last+'…');return lines;}
      if(char==='\n')continue;
    }
    line+=char;
  }
  if(line)lines.push(line);
  return lines;
}
export function createCardBack(core, group, author, wake) {
  const T=core.T,C=window.SP.CFG,{w,d,r,th}=C.CARD;
  const portraitFace=!['ivory','cobalt'].includes(author.backStyle);
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=Math.round(2048*d/w);
  const texture=new T.CanvasTexture(canvas);texture.minFilter=T.LinearMipmapLinearFilter;texture.anisotropy=Math.min(8,core.renderer.capabilities.getMaxAnisotropy());
  const uniforms={tMap:{value:texture},uHalf:{value:new T.Vector2(w/2,d/2)},uR:{value:r},uSheen:{value:.5},uPortrait:{value:portraitFace}};
  const geometry=new T.BufferGeometry(),y=-th-.003;
  geometry.setAttribute('position',new T.Float32BufferAttribute([-w/2,y,-d/2,w/2,y,-d/2,w/2,y,d/2,-w/2,y,d/2],3));
  // Winding faces down; printed left points toward -x when flipped around z.
  geometry.setAttribute('uv',new T.Float32BufferAttribute([1,1,0,1,0,0,1,0],2));geometry.setIndex([0,1,2,0,2,3]);
  const material=new T.ShaderMaterial({uniforms,extensions:{derivatives:true},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:`uniform sampler2D tMap;uniform vec2 uHalf;uniform float uR;uniform float uSheen;uniform bool uPortrait;varying vec2 vUv;
      void main(){vec2 p=(vUv-.5)*uHalf*2.;vec2 q=abs(p)-(uHalf-uR);float sd=length(max(q,0.))+min(max(q.x,q.y),0.)-uR;if(sd>0.)discard;
      vec3 col=texture2D(tMap,vUv).rgb;float b=vUv.x*.92+vUv.y*.38-uSheen;
      vec3 sheen=vec3(.8,.84,.92);
      if(uPortrait){
        // Satin stock and cool edge light from the landing card. Leave
        // headroom for the highlight without changing bloom on the works face.
        col=col*.89+sheen*(.075*exp(-b*b/.022)+.035*exp(-b*b/.26));
        col+=vec3(.84,.90,.98)*.045*exp(sd/.11);
      }else{
        col+=sheen*(.018*exp(-b*b/.022)+.008*exp(-b*b/.26));
      }
      gl_FragColor=vec4(col,1.);}`});
  const mesh=new T.Mesh(geometry,material);mesh.name='creator-card-back';group.add(mesh);
  // A soft shadow behind the printed face. The works side never sees this plane.
  let shadow;
  if(portraitFace){
    shadow=new T.Mesh(new T.PlaneGeometry(w*1.4,d*1.6),new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.BackSide,
      vertexShader:'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      uniforms:{uHalf:uniforms.uHalf,uRes:core.shared.uRes},
      fragmentShader:`uniform vec2 uHalf,uRes;varying vec2 p;
        void main(){
          vec2 q=max(abs(p)-uHalf*.84,0.);
          vec2 margin=.5-abs(gl_FragCoord.xy/uRes-.5);
          float fade=smoothstep(0.,.065,min(margin.x,margin.y));
          gl_FragColor=vec4(0.,0.,0.,.62*fade*exp(-dot(q,q)*.84));
        }`
    }));
    shadow.rotation.x=-Math.PI/2;shadow.position.set(0,.36,.22);group.add(shadow);
  }
  let disposed=false,avatar=null,compact=null,websiteBox=null;
  // Cards saved with ivory or cobalt paper keep the text back they were made with.
  const face=portraitFace?faceProfile(author,author.english===true):null,qr=portraitFace?qrRows(author.profileUrl):null;
  let figure=null;
  // Ink is the one dark paper new cards use; ivory and cobalt are kept for cards saved with them.
  const palettes={ivory:['#ebe6dc','#29282a','#735b37','#67635d'],cobalt:['#15264b','#eef2fa','#bfcee8','#b6c1d8'],ink:['#10151b','#e9e6de','#e6c98e','#b7b8bd']};
  function draw() {
    if(portraitFace){websiteBox=null;drawPortraitFace(canvas,face,{portrait:figure,qr,compact:!!compact});texture.needsUpdate=true;wake();return;}
    const g=canvas.getContext('2d'),[paper,ink,accent,muted]=palettes[author.backStyle]||palettes.ink;
    g.setTransform(canvas.width/1280,0,0,canvas.height/810,0,0);g.fillStyle=paper;g.fillRect(0,0,1280,810);
    g.fillStyle=ink;g.globalAlpha=.10;for(let x=40;x<1280;x+=24)for(let yy=36;yy<810;yy+=24)g.fillRect(x,yy,1.5,1.5);g.globalAlpha=1;
    g.textBaseline='alphabetic';g.textAlign='left';g.fillStyle=accent;g.font='500 24px ui-monospace,Menlo,monospace';g.fillText('TRYME / CREATOR',64,81);
    g.fillStyle=ink;g.globalAlpha=.22;g.fillRect(64,109,1152,1.5);g.fillRect(64,694,1152,1.5);g.globalAlpha=1;
    const sans='"PingFang SC","Hiragino Sans GB",system-ui,sans-serif';
    let nameSize=compact?90:102;g.font='600 '+nameSize+'px '+sans;
    while(nameSize>64&&wrapText(g,author.name,1010,3).length>2){nameSize-=4;g.font='600 '+nameSize+'px '+sans;}
    const names=wrapText(g,author.name,1010,2);g.fillStyle=ink;
    names.forEach((line,i)=>g.fillText(line,64,235+i*(nameSize+12)));
    if(avatar?.complete&&avatar.naturalWidth){g.save();g.beginPath();g.arc(1162,204,48,0,Math.PI*2);g.clip();const size=Math.min(avatar.naturalWidth,avatar.naturalHeight);g.drawImage(avatar,(avatar.naturalWidth-size)/2,(avatar.naturalHeight-size)/2,size,size,1114,156,96,96);g.restore();}
    let yy=235+Math.max(0,names.length-1)*(nameSize+12)+72;
    g.fillStyle=accent;g.font='500 '+(compact?42:38)+'px '+sans;
    const headlines=wrapText(g,author.headline,1152,2);headlines.forEach(line=>{g.fillText(line,64,yy);yy+=54;});
    if(headlines.length)yy+=12;
    g.fillStyle=muted;g.font='400 '+(compact?37:32)+'px '+sans;
    const lineHeight=compact?49:44,bioLines=Math.max(1,Math.floor((658-yy)/lineHeight)+1);
    wrapText(g,author.bio,1152,bioLines).forEach(line=>{g.fillText(line,64,yy);yy+=lineHeight;});
    g.fillStyle=muted;g.font='400 '+(compact?32:28)+'px '+sans;
    const domain=author.website?new URL(author.website).hostname+' ↗':'',domainWidth=Math.min(560,g.measureText(domain).width);
    const footerWidth=domain?Math.max(420,1088-domainWidth):1152;
    wrapText(g,author.signature,footerWidth,1).forEach(line=>g.fillText(line,64,758));
    websiteBox=null;
    if(domain){const label=wrapText(g,domain,560,1)[0],width=g.measureText(label).width;g.fillStyle=accent;g.fillText(label,1216-width,758);g.globalAlpha=.45;g.fillRect(1216-width,768,width,1.5);g.globalAlpha=1;websiteBox={x:1216-width-18,y:711,w:width+36,h:78};}
    texture.needsUpdate=true;wake();
  }
  function resize(){const next=core.size().w<600;if(next!==compact){compact=next;draw();}}
  resize();
  if(portraitFace){
    // The creator's portrait, else their avatar, else the first character of the name: always a dotted figure.
    const sources=[author.portraitUrl,author.avatarUrl].filter(Boolean),initial=()=>{figure=initialPortrait(author.name);draw();};
    const next=()=>{const source=sources.shift();if(!source){avatar=null;initial();return;}avatar=new Image();avatar.onload=()=>{if(disposed)return;figure=avatar;draw();};avatar.onerror=()=>{if(!disposed)next();};avatar.src=source;};
    next();
  }else if(author.avatarUrl){avatar=new Image();avatar.onload=()=>{if(!disposed)draw();};avatar.onerror=()=>{avatar=null;};avatar.src=author.avatarUrl;}
  document.fonts?.ready.then(()=>{if(!disposed)draw();});
  return {mesh,resize,update(angle,light){
      uniforms.uSheen.value=portraitFace ? 1.30*light+2.2*Math.sin(angle) : .55+.35*Math.cos(angle);
    },
    websiteHit(ray){if(!websiteBox||ray.direction.y<=0)return false;const t=(y-ray.origin.y)/ray.direction.y;if(t<0)return false;const px=(.5-(ray.origin.x+t*ray.direction.x)/w)*1280,py=(.5+(ray.origin.z+t*ray.direction.z)/d)*810;return px>=websiteBox.x&&px<=websiteBox.x+websiteBox.w&&py>=websiteBox.y&&py<=websiteBox.y+websiteBox.h;},
    dispose(){disposed=true;if(avatar){avatar.onload=avatar.onerror=null;avatar.src='';}
      if(shadow){group.remove(shadow);shadow.geometry.dispose();shadow.material.dispose();}
      group.remove(mesh);geometry.dispose();material.dispose();texture.dispose();}
  };
}
