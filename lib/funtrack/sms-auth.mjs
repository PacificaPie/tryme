import { createPnvs, keyedDigest, sha256 } from './aliyun-pnvs.mjs';

const COOKIE='__Host-tryme_sms';
const minute=60000, hour=60*minute, day=24*hour;
const sessionLifetime=7*day;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const result=(body,status=200,cookie)=>Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
  ...(cookie?{'Set-Cookie':cookie}:{})
}});
const error=(code,status)=>result({error:{code}},status);
const unavailable=()=>error('SMS_UNAVAILABLE',503);
const limited=()=>error('SMS_LIMITED',429);
const invalid=()=>error('SMS_CODE_INVALID',400);
const setCookie=(value,seconds)=>COOKIE+'='+value+'; Path=/; Max-Age='+seconds+'; HttpOnly; Secure; SameSite=Lax';
const tokenFrom=request=>{
  const value=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  return /^[a-f0-9]{64}$/.test(value||'')?value:null;
};
export function smsConfig(env){
  const {TRYME_SMS_KEY_ID:id,TRYME_SMS_KEY_SECRET:secret,TRYME_SMS_SIGN:sign,TRYME_SMS_PEPPER:pepper}=env;
  const daily=Number(env.TRYME_SMS_DAY_LIMIT??100);
  if(env.TRYME_SMS_ENABLED!=='1'||!env.DB||!id||!secret||!sign?.trim()||!(pepper?.length>=32)||
      !Number.isSafeInteger(daily)||daily<1||daily>10000)return null;
  return {id,secret,sign,pepper,daily};
}
export async function smsSession(req,db){
  const token=tokenFrom(req);
  if(!token)return null;
  const row=await db.prepare(`SELECT a.owner_id,a.created_at FROM ft_sms_sessions s
    JOIN ft_sms_accounts a ON a.owner_id=s.owner_id WHERE s.token_hash=? AND s.expires_at>?`)
    .bind(await sha256(token),Date.now()).first();
  // Only phone-only accounts use this cookie. Linked accounts always use Clerk.
  if(!row?.owner_id.startsWith('sms:')||!uuid.test(row.owner_id.slice(4)))return null;
  return {id:row.owner_id,name:'创作者',createdAt:row.created_at};
}

async function body(request){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')||!request.body)return null;
  const reader=request.body.getReader(),decoder=new TextDecoder();
  let size=0,text='';
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>1024){void reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }catch{return null;}
}

function canUseLinkedAccount(env,owner,profile){
  const restricted=String(env.FUNTRACK_ADMIN_IDS||'').split(/[\s,]+/);
  return !restricted.includes(owner) && !profile.twoFactorEnabled && !profile.banned && !profile.locked && !profile.deprovisioned;
}

export async function smsAuth({request,env,config,action,clerk,identity,transport}){
  const db=env.DB;
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  if(request.method!=='POST')return error('METHOD_NOT_ALLOWED',405);
  if(request.headers.get('Origin')!==env.APP_ORIGIN || request.headers.get('X-Funtrack-CSRF')!=='1')
    return error('CSRF_REJECTED',403);
  const now=Date.now();
  if(action==='logout'){
    const token=tokenFrom(request);
    if(token){
      const expected=request.headers.get('X-Funtrack-Expected-User');
      const current=await smsSession(request,db);
      if(expected&&current&&current.id!==expected)return error('AUTH_SESSION_CHANGED',409);
      await sql('DELETE FROM ft_sms_sessions WHERE token_hash=?',await sha256(token)).run();
    }
    return result({ok:true},200,setCookie('',0));
  }
  if(!config)return unavailable();
  const binding=action.startsWith('bind/');
  const owner=identity?.user.id||'';
  if(binding){
    if(!owner||request.headers.get('X-Funtrack-Expected-User')!==owner)return error('AUTH_SESSION_CHANGED',409);
    if(!canUseLinkedAccount(env,owner,identity.profile))return error('SMS_LINK_RESTRICTED',403);
    const bound=await sql('SELECT 1 FROM ft_sms_accounts WHERE owner_id=?',owner).first();
    if(action==='bind/status')return result({linked:!!bound});
    // Adding a login method requires a recent verified Clerk session.
    const session=await clerk.sessions.getSession(identity.sessionId);
    if(session.userId!==identity.profile.id||session.status!=='active'||!Number.isSafeInteger(session.createdAt)||
       now-session.createdAt>10*minute||session.createdAt>now+minute)return error('SMS_REAUTH',403);
    if(action==='bind/remove'){
      await sql("DELETE FROM ft_sms_accounts WHERE owner_id=? AND owner_id LIKE 'clerk:%'",owner).run();
      return result({ok:true});
    }
    if(bound)return error('SMS_ALREADY_BOUND',409);
  }
  if(!['send','check','bind/send','bind/check'].includes(action))return error('NOT_FOUND',404);
  const data=await body(request);
  const phone=typeof data?.phone==='string'?data.phone.trim().replace(/^\+86/,''):'';
  if(!/^1[3-9]\d{9}$/.test(phone))return error('SMS_PHONE_INVALID',400);
  // A mistyped index key on one deployment must not create duplicate users.
  const keyTag=await keyedDigest(config.pepper,'tryme:sms:index:v1');
  const existing=await sql('SELECT key_tag FROM ft_sms_index_key WHERE id=1').first();
  if(!existing){
    await sql('INSERT OR IGNORE INTO ft_sms_index_key(id,key_tag) VALUES(1,?)',keyTag).run();
  }
  if((existing||await sql('SELECT key_tag FROM ft_sms_index_key WHERE id=1').first())?.key_tag!==keyTag)return unavailable();
  const phoneTag=await keyedDigest(config.pepper,'phone:+86'+phone);
  const provider=createPnvs(config,transport);
  if(action==='send'||action==='bind/send'){
    const network=await keyedDigest(config.pepper,'ip:'+(request.headers.get('CF-Connecting-IP')||'unknown'));
    const id=crypto.randomUUID();
    // Reserve in one write, even for failed or ambiguous provider calls. The
    // limits span both domains, sign-in and linking, and concurrent Workers.
    const reserved=await sql(`INSERT INTO ft_sms_requests(id,phone_tag,network_tag,bind_owner,sent_at,state)
      SELECT ?,?,?,?,?,'pending'
      WHERE NOT EXISTS(SELECT 1 FROM ft_sms_requests WHERE phone_tag=? AND sent_at>?)
        AND (SELECT count(*) FROM ft_sms_requests WHERE phone_tag=? AND sent_at>?)<8
        AND (SELECT count(*) FROM ft_sms_requests WHERE network_tag=? AND sent_at>?)<20
        AND (SELECT count(*) FROM ft_sms_requests WHERE sent_at>?)<?
      RETURNING id`,id,phoneTag,network,owner,now,phoneTag,now-minute,phoneTag,now-day,network,now-hour,now-day,config.daily).first();
    if(!reserved)return limited();
    const sent=await provider.send(phone,id,binding);
    if(sent?.limited)return limited();
    if(!sent?.ok)return unavailable();
    await sql("UPDATE ft_sms_requests SET state='ready' WHERE id=?",id).run();
    return result({id,retryAfter:60});
  }
  if(typeof data.id!=='string'||!uuid.test(data.id)||typeof data.code!=='string'||!/^\d{6}$/.test(data.code))return invalid();
  // Check the latest challenge for this exact number, action and principal.
  const current=`id=? AND phone_tag=? AND bind_owner=? AND state='ready' AND sent_at>?
    AND NOT EXISTS(SELECT 1 FROM ft_sms_requests newer WHERE newer.phone_tag=ft_sms_requests.phone_tag
      AND newer.sent_at>ft_sms_requests.sent_at)`;
  const attempt=await sql(`UPDATE ft_sms_requests SET attempts=attempts+1 WHERE ${current}
    AND attempts<5 RETURNING id`,data.id,phoneTag,owner,now-5*minute).first();
  if(!attempt)return invalid();
  const checked=await provider.verify(phone,data.id,data.code);
  if(checked?.limited)return limited();
  if(!checked?.ok)return unavailable();
  if(!checked.verified)return invalid();
  const consumed=await sql(`UPDATE ft_sms_requests SET state='spent' WHERE ${current} RETURNING id`,
    data.id,phoneTag,owner,Date.now()-5*minute).first();
  if(!consumed)return invalid();
  if(binding){
    const linked=await sql('INSERT OR IGNORE INTO ft_sms_accounts(phone_tag,owner_id,created_at) VALUES(?,?,?) RETURNING owner_id',phoneTag,owner,now).first();
    return linked?result({ok:true}):error('SMS_ALREADY_BOUND',409);
  }
  // No email matching or takeover of an existing owner. The only way to add
  // a phone to a Clerk account is the authenticated bind operation above.
  const [,read]=await db.batch([
    sql('INSERT OR IGNORE INTO ft_sms_accounts(phone_tag,owner_id,created_at) VALUES(?,?,?)',phoneTag,'sms:'+crypto.randomUUID(),now),
    sql('SELECT owner_id FROM ft_sms_accounts WHERE phone_tag=?',phoneTag),
  ]);
  const account=read.results[0]?.owner_id;
  if(account?.startsWith('clerk:')){
    const userId=account.slice(6);
    const profile=await clerk.users.getUser(userId);
    if(profile.id!==userId||!canUseLinkedAccount(env,account,profile)||
       !profile.emailAddresses?.some(item=>item.verification?.status==='verified'))return error('SMS_LINK_RESTRICTED',403);
    const stillBound=await sql('SELECT 1 FROM ft_sms_accounts WHERE phone_tag=? AND owner_id=?',phoneTag,account).first();
    if(!stillBound)return invalid();
    const ticket=await clerk.signInTokens.createSignInToken({userId,expiresInSeconds:60});
    return ticket?.token?result({ticket:ticket.token}):unavailable();
  }
  if(!account?.startsWith('sms:'))return unavailable();
  const token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
  await sql('INSERT INTO ft_sms_sessions(token_hash,owner_id,expires_at) VALUES(?,?,?)',
    await sha256(token),account,now+sessionLifetime).run();
  return result({ok:true},200,setCookie(token,sessionLifetime/1000));
}
export async function cleanupSms(db){
  const now=Date.now();
  await db.batch([
    db.prepare('DELETE FROM ft_sms_requests WHERE sent_at<=?').bind(now-day),
    db.prepare('DELETE FROM ft_sms_sessions WHERE expires_at<=?').bind(now),
  ]);
}
