import {guideHTML} from '../../lib/funtrack/publish-guide.mjs';

// A static, public resource. Does not read bindings, a login, query parameters or work data.
export function GET() {
  return new Response(guideHTML, {headers:{
    'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'public, max-age=300',
    'Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"
  }});
}
export function HEAD() { return new Response(null,{headers:GET().headers}); }
