import { authHeaders, getClerk } from '../auth-client.js';
import { getLocale } from '../i18n.js';

const say=(zh,en)=>getLocale()==='en'?en:zh;
export function loginMethods(method,returnTo){
  const tab=(key,label)=>`<a href="?method=${key}&amp;return_to=${encodeURIComponent(returnTo)}" ${method===key?'aria-current="page"':''}>${label}</a>`;
  return `<nav class="sms-methods" aria-label="${say('登录方式','Sign-in method')}">
    ${tab('sms',say('手机号登录','Phone'))}${tab('email',say('邮箱及其他方式','Email & more'))}</nav>`;
}
const errors={
  SMS_PHONE_INVALID:['请输入 11 位中国内地手机号。','Enter an 11-digit mainland China number.'],
  SMS_LIMITED:['请求过于频繁，请稍后再试。','Too many requests. Please try again later.'],
  SMS_CODE_INVALID:['验证码错误或已过期，请检查后重试。','Incorrect or expired code. Check the code and try again.'],
  SMS_ALREADY_BOUND:['手机号或账号已绑定，不能重复绑定。','This phone or account is already linked.'],
  SMS_REAUTH:['为保护账号，请退出并重新登录后，在 10 分钟内完成操作。','Sign out and sign back in, then try again within 10 minutes.'],
  SMS_LINK_RESTRICTED:['此账号请继续使用原登录方式。','Please use your original sign-in method for this account.'],
  AUTH_SESSION_CHANGED:['账号已切换，请刷新页面。','Account changed. Refresh the page.'],
  SMS_CLERK:['暂时无法登录原账号，请使用邮箱登录。','Could not sign in to your existing account. Please use email.'],
};
async function request(action,data,owner){
  const headers={'Content-Type':'application/json','X-Funtrack-CSRF':'1'};
  if(owner)Object.assign(headers,await authHeaders(owner),{'X-Funtrack-Expected-User':owner});
  const response=await fetch('/api/auth/sms/'+(owner?'bind/':'')+action,{
    method:'POST',credentials:'same-origin',redirect:'error',headers,body:JSON.stringify(data),
    signal:AbortSignal.timeout(15000),
  });
  const payload=await response.json();
  if(!response.ok)throw new Error(payload.error?.code);
  return payload;
}
async function activateLinked(ticket){
  const clerk=getClerk();
  if(!clerk||clerk.session)throw new Error('SMS_CLERK');
  try{
    const attempt=await clerk.client.signIn.create({strategy:'ticket',ticket});
    if(attempt.status!=='complete'||!attempt.createdSessionId)throw new Error();
    await clerk.setActive({session:attempt.createdSessionId});
  }catch{throw new Error('SMS_CLERK');}
}

export function mountSms(root,{owner,returnTo}){
  const title=owner?say('绑定手机号','Link a phone number'):say('手机验证码登录','Sign in by phone');
  root.innerHTML=`<section class="auth-panel sms-panel">
    <h1>${title}</h1>
    <p>${owner?say('绑定后可用手机号登录当前账号，保留已有作品和名片。','Use your number to sign in to this account and keep your work and cards.'):
     say('新号码验证后自动注册。已有账号请先用原方式登录，再从账号菜单绑定手机号。','An unlinked number creates a new account. Already have work here? Sign in as usual first and link your phone from the account menu.')}</p>
    <form>
      <label for="sms-phone">${say('中国内地手机号','Mainland China number')}</label>
      <div class="sms-phone"><span>+86</span><input id="sms-phone" required type="tel" inputmode="tel" autocomplete="tel-national" maxlength="20" placeholder="${say('请输入手机号','11-digit number')}"></div>
      <div data-otp hidden>
        <label for="sms-code">${say('短信验证码','Verification code')}</label>
        <div class="sms-code"><input id="sms-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="${say('6 位数字','6 digits')}">
          <button type="button" data-resend></button></div>
      </div>
      <div role="status" class="sms-status"></div>
      <p class="auth-error" id="sms-field-error" role="alert"></p>
      <button class="auth-button" type="submit"></button>
      <button type="button" data-edit hidden>${say('更换手机号','Change number')}</button>
      <p class="sms-notice">${say('验证码由阿里云发送并核验。请阅读','Alibaba Cloud sends and verifies your code. Review our ')}<a href="/privacy.html" target="_blank" rel="noopener">${say('隐私政策','Privacy Policy')}</a>${say('和',' and ')}<a href="/terms.html" target="_blank" rel="noopener">${say('服务条款','Terms')}</a>${say('。','.')}</p>
    </form>
    <div class="sms-linked" hidden><p>${say('该账号已绑定手机号，可使用短信验证码登录。','A phone is linked to this account.')}</p>
      <button class="auth-button secondary" data-remove>${say('解除绑定','Unlink phone')}</button></div>
    <p class="auth-error" role="alert"></p>
  </section>`;
  const q=s=>root.querySelector(s);
  const phone=q('#sms-phone'),code=q('#sms-code'),form=q('form'),otp=q('[data-otp]');
  const submit=q('[type=submit]'),resend=q('[data-resend]'),edit=q('[data-edit]'),message=q('.sms-status');
  const error=q('.sms-panel > .auth-error'),fieldError=q('#sms-field-error'),remove=q('[data-remove]');
  function clearError(){
    error.textContent=fieldError.textContent='';
    for(const field of [phone,code]){
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }
  form.addEventListener('input',clearError);
  let busy=false,id=null,until=0,timer;
  function update(){
    const seconds=Math.max(0,Math.ceil((until-Date.now())/1000));
    if(!seconds)clearInterval(timer);
    otp.hidden=edit.hidden=!id;code.required=!!id;
    phone.readOnly=!!id||busy;code.readOnly=busy;edit.disabled=remove.disabled=busy;
    resend.disabled=busy||seconds>0;
    resend.textContent=seconds?say(seconds+' 秒后重发','Resend in '+seconds+'s'):say('重新发送','Resend');
    submit.disabled=busy;
    submit.textContent=busy?say('请稍候…','Please wait…'):!id?say('获取验证码','Send code'):
      owner?say('验证并绑定','Verify and link'):say('验证并登录','Verify and sign in');
  }
  async function run(fn){
    if(busy)return;
    clearError();busy=true;update();
    try{await fn();}
    catch(e){
      const field=e.message==='SMS_PHONE_INVALID'?phone:e.message==='SMS_CODE_INVALID'?code:null;
      const text=say(...(errors[e.message]||['短信认证暂不可用，请稍后重试或使用邮箱登录。','Phone verification is unavailable. Try again later or use email.']));
      message.textContent='';
      if(field){
        fieldError.textContent=text;
        field.setAttribute('aria-invalid','true');
        field.setAttribute('aria-describedby',fieldError.id);
        field.focus();
        field.select();
      }else error.textContent=text;
    }
    finally{busy=false;update();}
  }
  const number=()=>phone.value.replace(/[\s-]/g,'').replace(/^\+86/,'');
  async function send(){
    if(!/^1[3-9]\d{9}$/.test(number()))throw new Error('SMS_PHONE_INVALID');
    const sent=await request('send',{phone:number()},owner);
    if(!sent.id)throw new Error();
    id=sent.id;code.value='';until=Date.now()+sent.retryAfter*1000;
    clearInterval(timer);timer=setInterval(update,1000);
    message.textContent=say('验证码已发送，5 分钟内有效。','Code sent. It expires in 5 minutes.');
    update();code.focus();
  }
  form.onsubmit=event=>{
    event.preventDefault();
    void run(async()=>{
      if(!id)return send();
      const checked=await request('check',{phone:number(),id,code:code.value},owner);
      if(checked.ticket)await activateLinked(checked.ticket);
      else if(!checked.ok)throw new Error();
      if(!owner){
        const me=await fetch('/api/me',{credentials:'same-origin',headers:await authHeadersAfterLogin(),cache:'no-store',redirect:'error'});
        if(!me.ok)throw new Error();
      }
      location.replace(returnTo);
    });
  };
  // The phone-only session is in an HttpOnly cookie. A linked account
  // continues through Clerk, with the same token path as the email UI.
  async function authHeadersAfterLogin(){return getClerk()?.session?authHeaders():{};}
  resend.onclick=()=>run(send);
  edit.onclick=()=>{clearInterval(timer);until=0;id=null;clearError();message.textContent=code.value='';update();phone.focus();};
  remove.onclick=()=>{
    if(!confirm(say('解除绑定后，需用原来的邮箱或第三方方式登录。确认解除？','Unlink this phone and use your original sign-in method instead?')))return;
    void run(async()=>{await request('remove',{},owner);location.replace(returnTo);});
  };
  update();
  if(owner){
    form.hidden=true;
    void run(async()=>{
      const {linked}=await request('status',{},owner);
      if(linked)q('h1').textContent=say('管理手机号','Manage phone');
      q('.sms-linked').hidden=!linked;form.hidden=linked;
    });
  }
  return ()=>clearInterval(timer);
}
