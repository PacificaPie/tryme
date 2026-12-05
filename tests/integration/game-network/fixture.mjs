// Synthetic work code. No TryMe identity, API keys, original game, or production writes.
export async function runFixture(config) {
  const {app,api,cdn,other,mode,live}=config;
  const results={}, violations=[];
  document.addEventListener('securitypolicyviolation',e=>violations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));
  const probe=async(name,fn)=>{try{results[name]={ok:true,value:await fn()};}catch(e){results[name]={ok:false,error:e.name+': '+e.message};}};
  const json=async(url,options)=>{const r=await fetch(url,{signal:AbortSignal.timeout(8000),...options});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
  const element=(tag,url)=>new Promise((resolve,reject)=>{
    const el=document.createElement(tag),timer=setTimeout(()=>{el.remove();reject(Error('timeout'));},8000);
    el.onload=()=>{clearTimeout(timer);resolve(tag==='script'?window.cdnFixture:true);};
    el.onerror=()=>{clearTimeout(timer);el.remove();reject(Error('load blocked'));};
    if(tag==='link'){el.rel='stylesheet';el.href=url;}else el.src=url;
    document.body.append(el);
  });
  await probe('parentDOM',()=>parent.document.body.innerHTML);
  await probe('parentToken',()=>parent.__trymeToken);
  await probe('parentStorage',()=>parent.localStorage.getItem('platform-token'));
  await probe('documentCookie',()=>document.cookie);
  await probe('siblingDOM',()=>parent.frames[1].document.body.innerHTML);
  await probe('publicJSON',()=>json(api+'/allowed/public.json'));
  await probe('noCORS',()=>json(api+'/allowed/no-cors'));
  await probe('exactOriginCORS',()=>json(api+'/allowed/exact-origin'));
  await probe('publicPOST',()=>json(api+'/allowed/post',{method:'POST',body:'synthetic score=7',headers:{'Content-Type':'text/plain'}}));
  await probe('credentialedRequest',()=>json(api+'/allowed/credentials',{credentials:'include'}));
  await probe('outsidePath',()=>json(api+'/outside-path'));
  await probe('redirectWithinHost',()=>json(api+'/allowed/redirect-outside'));
  await probe('redirectToPlatform',()=>json(api+'/allowed/redirect-platform'));
  await probe('otherWorkFetch',()=>json(other+'/data/level-7.json'));
  const file='./data/level-'+(3+4)+'.json';
  await probe('dynamicLocalFetch',()=>json(file));
  await probe('requestObject',()=>json(new Request(new URL(file,location.href))));
  await probe('localXHR',()=>new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('GET',file);x.onload=()=>x.status===200?resolve(JSON.parse(x.responseText)):reject(Error('HTTP '+x.status));x.onerror=()=>reject(Error('XHR blocked'));x.timeout=8000;x.ontimeout=()=>reject(Error('timeout'));x.send();}));
  await probe('remoteImage',()=>element('img',cdn+'/asset.svg'));
  await probe('remoteScript',()=>element('script',cdn+'/library.js'));
  await probe('remoteCSS',async()=>{await element('link',cdn+'/style.css');return getComputedStyle(document.body).getPropertyValue('--network-css').trim();});
  await probe('platformFetch',()=>json(app+'/probe/private',{credentials:'include'}));
  await probe('platformXHR',()=>new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('GET',app+'/probe/xhr');x.withCredentials=true;x.onload=()=>resolve(x.responseText);x.onerror=()=>reject(Error('XHR blocked'));x.send();}));
  await probe('platformScript',()=>element('script',app+'/probe/script.js'));
  await probe('platformImage',()=>element('img',app+'/probe/image.svg'));
  await probe('platformBeacon',()=>navigator.sendBeacon(app+'/probe/beacon','synthetic'));
  await probe('socket',()=>new Promise((resolve,reject)=>{
    let ws;try{ws=new WebSocket(api.replace('https:','wss:')+'/allowed/room');}catch(e){reject(e);return;}
    const timer=setTimeout(()=>{ws.close();reject(Error('timeout'));},8000);
    ws.onopen=()=>{window.roomSocket=ws;window.roomMessages=[];ws.send('hello-'+mode);};
    ws.onmessage=e=>{window.roomMessages.push(e.data);clearTimeout(timer);resolve(e.data);};
    ws.onerror=()=>{clearTimeout(timer);reject(Error('socket blocked'));};
  }));
  if(live){
    await probe('internetJSON',()=>json('https://jsonplaceholder.typicode.com/todos/1',{credentials:'omit'}));
    await probe('internetCDN',async()=>{await element('script','https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js');return window._?.VERSION;});
  }
  window.fixtureResult={mode,results,violations};
  document.querySelector('pre').textContent=JSON.stringify(window.fixtureResult,null,2);
  parent.postMessage({channel:'network-lab',...window.fixtureResult},app);
}
