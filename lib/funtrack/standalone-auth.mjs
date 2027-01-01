import {smsConfig, smsSession, smsAuth} from './sms-auth.mjs';
import {publicCardReadRoute} from './public-sharing-routes.mjs';
import {avatarReadRoute} from './avatar-rules.mjs';
import {publicFeedReadRoute} from './public-feed-routes.mjs';
import {guestPlayRoute,guestGameRoute} from './guest-play-routes.mjs';

// The standalone Worker is the only caller of this adapter. Sites keeps its own
// trusted Dispatch boundary; requests from the public internet never inherit it.
const SIGN_IN_PATH = '/auth/sign-in.html';
const SIGN_OUT_PATH = '/auth/sign-out.html';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const CONFIGURATION_MESSAGE = '登录暂不可用，请稍后再试或联系站点管理员。';

function problem(code, message, status = 503) {
  return { code, message, status };
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: {
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  } });
}

function failure(error, clerkHeaders) {
  return withCookies(json({ error: { code: error.code, message: error.message } }, error.status), clerkHeaders);
}

function withCookies(response, clerkHeaders) {
  if (!clerkHeaders?.has('set-cookie')) return response;
  const headers = new Headers(response.headers);
  // Both workerd and current Node expose getSetCookie; never split on commas
  // because an individual cookie's Expires attribute can contain one.
  const cookies = clerkHeaders.getSetCookie?.() ?? [clerkHeaders.get('set-cookie')];
  for (const cookie of cookies) if (cookie) headers.append('Set-Cookie', cookie);
  headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function frontendOrigin(publishableKey) {
  const match = /^pk_(live|test)_([A-Za-z0-9_+/-]+={0,2})$/.exec(publishableKey);
  if (!match) return null;
  try {
    const encoded = match[2].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '='));
    if (!decoded.endsWith('$')) return null;
    const hostname = decoded.slice(0, -1);
    if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(hostname) || !hostname.includes('.')) return null;
    const url = new URL(`https://${hostname}`);
    return url.hostname === hostname ? url.origin : null;
  } catch { return null; }
}

export function standaloneAuthConfig(env = {}) {
  const originValue = typeof env.APP_ORIGIN === 'string' ? env.APP_ORIGIN : '';
  const publishableKey = typeof env.CLERK_PUBLISHABLE_KEY === 'string' ? env.CLERK_PUBLISHABLE_KEY : '';
  const secretKey = typeof env.CLERK_SECRET_KEY === 'string' ? env.CLERK_SECRET_KEY : '';
  const testMode = env.CLERK_TEST_MODE === '1';
  let origin;
  try {
    const url = new URL(originValue);
    if (originValue !== url.origin || !['http:', 'https:'].includes(url.protocol) ||
        (url.protocol !== 'https:' && !LOOPBACK.has(url.hostname))) throw new Error('origin');
    origin = url.origin;
  } catch {
    return { configured: false, environment: testMode ? 'test' : 'production', error: problem('AUTH_NOT_CONFIGURED', CONFIGURATION_MESSAGE) };
  }
  const keyMode = /^pk_(live|test)_/.exec(publishableKey)?.[1];
  const secretMode = /^sk_(live|test)_[A-Za-z0-9_-]+$/.exec(secretKey)?.[1];
  const clerkOrigin = frontendOrigin(publishableKey);
  const environment = testMode || keyMode === 'test' ? 'test' : 'production';
  if (!clerkOrigin || !secretMode || keyMode !== secretMode) {
    return { configured: false, environment, error: problem('AUTH_NOT_CONFIGURED', CONFIGURATION_MESSAGE) };
  }
  if (keyMode === 'test' && !testMode && !LOOPBACK.has(new URL(origin).hostname)) {
    return { configured: false, environment, error: problem('AUTH_NOT_CONFIGURED', CONFIGURATION_MESSAGE) };
  }
  return { configured: true, origin, publishableKey, secretKey, clerkOrigin, environment };
}

function publicConfig(config) {
  return {
    provider: 'clerk', configured: config.configured,
    publishableKey: config.configured ? config.publishableKey : null,
    signInPath: SIGN_IN_PATH, signOutPath: SIGN_OUT_PATH,
    environment: config.environment,
    ...(config.error ? { error: { code: config.error.code, message: config.error.message } } : {}),
  };
}

function withoutUntrustedIdentity(request) {
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) {
    if (name.startsWith('oai-authenticated-') || name.startsWith('x-clerk-') ||
        name === 'forwarded' || name.startsWith('x-forwarded-')) headers.delete(name);
  }
  return new Request(request, { headers });
}

function isProtected(pathname) {
  return /^\/(?:api|game|media)(?:\/|$)/.test(pathname);
}

function handshakeResponse(request, state, config) {
  const location = state.headers?.get('location');
  if (!location && state.status !== 'handshake') return null;
  // API fetches must obtain a refreshed token from ClerkJS. Redirecting an API
  // upload to FAPI could forward its body, and never establishes user identity.
  if (request.method !== 'GET' || new URL(request.url).pathname.startsWith('/api/')) {
    return failure(problem('AUTH_SESSION_REFRESH_REQUIRED', '登录会话需要刷新，请重新登录后重试。', 401), state.headers);
  }
  try {
    const target = new URL(location);
    if (!location || ![config.origin, config.clerkOrigin].includes(target.origin) || target.username || target.password) throw new Error('redirect');
    const headers = new Headers({ Location: target.href, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });
    return withCookies(new Response(null, { status: 307, headers }), state.headers);
  } catch {
    return failure(problem('AUTH_UNAVAILABLE', '登录验证暂不可用，请稍后重试。'), state.headers);
  }
}

function verifiedProfile(profile, subject) {
  if (!profile || profile.id !== subject || profile.banned || profile.locked || profile.deprovisioned) {
    return { error: problem('AUTH_REQUIRED', '请先登录后继续。', 401) };
  }
  const addresses = Array.isArray(profile.emailAddresses) ? profile.emailAddresses : [];
  const verified = addresses.filter(item => item?.verification?.status === 'verified' &&
    typeof item.emailAddress === 'string' && /^[^\s@]+@[^\s@]+$/.test(item.emailAddress) &&
    item.emailAddress.length <= 320 && !/[^\x20-\x7e]/.test(item.emailAddress));
  const address = verified.find(item => item.id === profile.primaryEmailAddressId) ?? verified[0];
  if (!address) return { error: problem('EMAIL_VERIFICATION_REQUIRED', '请先验证邮箱，再使用创作功能。', 403) };
  const fullName = [profile.firstName, profile.lastName].filter(part => typeof part === 'string' && part.trim()).join(' ').trim();
  const name = (fullName || (typeof profile.username === 'string' ? profile.username.trim() : '') || '创作者').slice(0, 80);
  return { id: `clerk:${subject}`, email: address.emailAddress, name, createdAt: profile.createdAt };
}

/** Dependency injection is for unit tests, never selected by a request/header. */
export function createStandaloneHandler({ fetch: applicationFetch, createClerkClient, smsTransport = globalThis.fetch }) {
  return async function handle(request, env, ctx) {
    const clean = withoutUntrustedIdentity(request);
    const url = new URL(clean.url);
    if (url.pathname === '/api/auth/config') {
      if (clean.method !== 'GET') return json({ error: { code: 'METHOD_NOT_ALLOWED', message: '请使用 GET 查询登录配置。' } }, 405);
      const config=standaloneAuthConfig(env);
      const payload=publicConfig(config);
      if(config.configured && url.origin===config.origin && smsConfig(env)){
        try{
          const account=await smsSession(clean,env.DB);
          return json({...payload,smsEnabled:true,...(account?{smsSubject:account.id}:{})});
        }catch{ /* Preserve email login while storage is unavailable. */ }
      }
      return json(payload);
    }
    // Build runners already have their own constant-time secret authentication, and an Agent upload
    // carries its one-time code. Static assets/sign-in pages stay available even before keys are configured.
    // A signed-out visitor's play routes, and the game document their page asks for by name, carry no
    // identity at all (guest-play-routes.mjs). The plain /game/ and /media/ routes stay below, signed in.
    if (!isProtected(url.pathname) || (url.pathname==='/api/public/reach'&&['GET','POST'].includes(clean.method)) || publicCardReadRoute(clean) || publicFeedReadRoute(clean) || guestPlayRoute(clean) || guestGameRoute(clean) || avatarReadRoute(clean) || url.pathname.startsWith('/api/build-worker/') ||
        (url.pathname === '/api/agent/upload' && clean.method === 'POST')) return applicationFetch(clean, env, ctx);
    const config = standaloneAuthConfig(env);
    if (!config.configured) return failure(config.error);
    if (url.origin !== config.origin) return failure(problem('AUTH_ORIGIN_MISMATCH', '请从配置的站点地址访问。', 403));
    const action=url.pathname.startsWith('/api/auth/sms/')?url.pathname.slice('/api/auth/sms/'.length):null;
    const sms=smsConfig(env);
    const smsFlow=async (clerk,identity)=>{
      try{
        return await smsAuth({request:clean,env,config:sms,action,clerk,identity,transport:smsTransport});
      }catch{return json({error:{code:'SMS_UNAVAILABLE'}},503);}
    };
    if(action==='logout')return smsFlow();
    if(action!==null&&!sms)return json({error:{code:'SMS_UNAVAILABLE'}},503);
    if(sms){
      let phoneUser;
      try{ phoneUser=await smsSession(clean,env.DB); }
      catch{return failure(problem('AUTH_UNAVAILABLE','登录验证暂不可用，请稍后重试。'));}
      if(phoneUser){
        if(action!==null||clean.headers.has('authorization'))return json({error:{code:'AUTH_SESSION_CHANGED'}},409);
        const headers=new Headers(clean.headers);
        headers.set('oai-authenticated-user-id',phoneUser.id);
        headers.set('oai-authenticated-user-phone-verified','1');
        headers.set('oai-authenticated-user-created-at',String(phoneUser.createdAt));
        return applicationFetch(new Request(clean,{headers}),env,ctx);
      }
    }
    let state, client;
    try {
      client = createClerkClient({ publishableKey: config.publishableKey, secretKey: config.secretKey });
      if(action!==null&&!action.startsWith('bind/')){
        if(clean.headers.has('authorization'))return json({error:{code:'AUTH_SESSION_CHANGED'}},409);
        return smsFlow(client);
      }
      state = await client.authenticateRequest(clean, {
        authorizedParties: [config.origin], acceptsToken: 'session_token',
        signInUrl: config.origin + SIGN_IN_PATH,
        signUpUrl: config.origin + SIGN_IN_PATH,
      });
    } catch {
      return failure(problem('AUTH_UNAVAILABLE', '登录验证暂不可用，请稍后重试。'));
    }
    if (!state || typeof state.toAuth !== 'function') return failure(problem('AUTH_UNAVAILABLE', '登录验证暂不可用，请稍后重试。'));
    const handshake = handshakeResponse(clean, state, config);
    if (handshake) return handshake;
    if (state.status !== 'signed-in' || state.isAuthenticated !== true || state.tokenType !== 'session_token') {
      return failure(problem('AUTH_REQUIRED', '请先登录后继续。', 401), state.headers);
    }
    let auth, profile;
    try {
      auth = state.toAuth({ treatPendingAsSignedOut: true });
      if (!auth?.sessionId || typeof auth.userId !== 'string' || !/^user_[A-Za-z0-9_-]{1,230}$/.test(auth.userId)) {
        return failure(problem('AUTH_REQUIRED', '请先登录后继续。', 401), state.headers);
      }
      profile = await client.users.getUser(auth.userId);
    } catch {
      return failure(problem('AUTH_UNAVAILABLE', '登录验证暂不可用，请稍后重试。'), state.headers);
    }
    const user = verifiedProfile(profile, auth.userId);
    if (user.error) return failure(user.error, state.headers);
    if(action!==null)return withCookies(await smsFlow(client,{user,profile,sessionId:auth.sessionId}),state.headers);
    // Only this private, request-scoped clone receives legacy identity headers.
    // Never return them or mutate the original request. Email is not an ID map.
    const headers = new Headers(clean.headers);
    headers.set('oai-authenticated-user-id', user.id);
    headers.set('oai-authenticated-user-email', user.email);
    headers.set('oai-authenticated-user-full-name', encodeURIComponent(user.name));
    headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
    if (Number.isSafeInteger(user.createdAt) && user.createdAt > 0) headers.set('oai-authenticated-user-created-at', String(user.createdAt));
    const response = await applicationFetch(new Request(clean, { headers }), env, ctx);
    return withCookies(response, state.headers);
  };
}
