import {registerMessages} from './i18n.js';

// File bodies (up to 16 MiB plus a 4 MiB cover) need a transfer budget,
// separate from shorter metadata requests. No automatic publication replay.
export const UPLOAD_REQUEST_TIMEOUT_MS=300000;
registerMessages({
 '上传等待超时，请重试；请保留源文件和封面。':'Upload timed out. Retry and keep your source file and cover.',
 '请求已取消。':'Request cancelled.',
 '登录已过期，请重新登录后继续；请保留源文件和封面。':'Your session expired. Sign in again to continue, and keep your source file and cover.',
});

export function transportError(error,signal){
 const reason=signal?.aborted?signal.reason:error;
 const timeout=reason?.name==='TimeoutError',cancelled=!timeout&&(signal?.aborted||reason?.name==='AbortError');
 return Object.assign(new Error(timeout?'上传等待超时，请重试；请保留源文件和封面。':cancelled?'请求已取消。':'连接暂时中断，请重试。'),{
  status:0,code:timeout?'REQUEST_TIMEOUT':cancelled?'REQUEST_CANCELLED':'NETWORK',cause:error,
 });
}

export async function withRequestDeadline(run,{signal,timeoutMs=40000,timers=globalThis}={}){
 const controller=new AbortController(),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
 const timer=timers.setTimeout(()=>controller.abort(new DOMException('Request timed out','TimeoutError')),timeoutMs);
 try{return await run(combined);}catch(error){if(combined.aborted)throw transportError(error,combined);throw error;}
 finally{timers.clearTimeout(timer);}
}
