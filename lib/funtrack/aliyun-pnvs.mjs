// Aliyun PNVS RPC 2017-05-25. Keep signing inside the Worker. Never forward
// the browser's URL, headers, callback or free-form parameters to this API.
const host = 'dypnsapi.aliyuncs.com';
const bytes = text => new TextEncoder().encode(text);
const hex = data => Array.from(new Uint8Array(data), value => value.toString(16).padStart(2, '0')).join('');
export const sha256 = async text => hex(await crypto.subtle.digest('SHA-256', bytes(text)));
export async function keyedDigest(secret, text) {
  const key = await crypto.subtle.importKey('raw', bytes(secret), {name:'HMAC',hash:'SHA-256'}, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, bytes(text)));
}
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => '%'+c.charCodeAt(0).toString(16).toUpperCase());

// Official RPC parameters are in the query even on POST. Disable redirects,
// suppress transport error details and never log the outbound request.
async function rpc(config, action, params, transport) {
  const query = Object.keys(params).sort().map(k=>encode(k)+'='+encode(params[k])).join('&');
  const payload = await sha256('');
  const headers = {
    host,
    'x-acs-action': action,
    'x-acs-content-sha256': payload,
    'x-acs-date': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    'x-acs-signature-nonce': crypto.randomUUID(),
    'x-acs-version': '2017-05-25',
  };
  const names = Object.keys(headers).sort();
  const signed = names.join(';');
  const canonical = names.map(k=>k+':'+headers[k]+'\n').join('');
  const request = ['POST', '/', query, canonical, signed, payload].join('\n');
  const signature = await keyedDigest(config.secret, 'ACS3-HMAC-SHA256\n'+await sha256(request));
  const authorization = 'ACS3-HMAC-SHA256 Credential='+config.id+',SignedHeaders='+signed+',Signature='+signature;
  // The URL sets Host. Do not set a forbidden Host header on Worker fetch.
  delete headers.host;
  try {
    const response = await transport('https://'+host+'/?'+query, {
      method:'POST', headers:{...headers, authorization}, redirect:'manual',
      signal:AbortSignal.timeout(8000),
    });
    if (response.status>=300 && response.status<400) return null;
    const data = await response.json();
    if (data.Code==='FREQUENCY_FAIL' || response.status===429) return {limited:true};
    if (!response.ok || data.Code!=='OK' || data.Success!==true) return null;
    if (data.Model?.OutId && data.Model.OutId!==params.OutId) return null;
    return {ok:true, verified:data.Model?.VerifyResult==='PASS'};
  } catch { return null; }
}

export function createPnvs(config, transport = fetch) {
  const base = (phone, id) => ({PhoneNumber:phone, CountryCode:'86', OutId:id});
  return {
    send(phone, id, binding) {
      return rpc(config, 'SendSmsVerifyCode', {
        ...base(phone,id), SignName:config.sign, TemplateCode:binding?'100004':'100001',
        TemplateParam:JSON.stringify({code:'##code##',min:'5'}),
        CodeLength:6, CodeType:1, ValidTime:300, DuplicatePolicy:1, Interval:60,
        AutoRetry:0, ReturnVerifyCode:false,
      },transport);
    },
    verify(phone, id, code) {
      return rpc(config, 'CheckSmsVerifyCode', {...base(phone,id),VerifyCode:code},transport);
    },
  };
}
