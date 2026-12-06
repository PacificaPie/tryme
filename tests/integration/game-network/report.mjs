// Offline, reviewable output; all strings are escaped, no active game/network code.
export function renderReport(report) {
  const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const groups=[
    ['真实连接',[
      ['publicJSON','公共 JSON（允许 CORS）'],['exactOriginCORS','API 只允许具体作品源'],
      ['dynamicLocalFetch','动态路径读取作品文件'],['requestObject','Request 对象读取作品文件'],['localXHR','XHR 读取作品文件'],
      ['remoteImage','远程图片'],['remoteScript','远程脚本'],['remoteCSS','远程 CSS'],['socket','WebSocket'],
      ...(report.live?[['internetJSON','真实互联网 JSON'],['internetCDN','真实互联网 CDN 脚本']]:[])
    ]],
    ['身份隔离（此组应被阻止）',[
      ['parentDOM','读取主站页面'],['parentToken','读取主站 token'],['parentStorage','读取主站存储'],
      ['siblingDOM','读取其他作品页面'],['platformFetch','请求主站私有 API'],['platformXHR','通过 XHR 请求主站'],
      ['platformScript','通过脚本请求主站'],['platformImage','通过图片请求主站'],['otherWorkFetch','请求其他作品文件']
    ]],
    ['需要理解的边界',[
      ['noCORS','无 CORS 的 API（读取失败，允许连接的方案已发出请求）'],
      ['publicPOST','POST（CSP 没有限制为只读）'],['credentialedRequest','显式带第三方凭据（CSP 不保证 omit）'],
      ['outsidePath','直接请求白名单路径外'],['redirectWithinHost','同域重定向到白名单路径外'],['redirectToPlatform','重定向到主站']
    ]]
  ];
  return `<!doctype html><meta charset="utf-8"><title>TryMe 真实联网验证</title><style>body{font:16px/1.6 system-ui;color:#172a39;background:#f6f8fa;margin:40px auto;padding:0 24px;max-width:1100px}h1{font-size:32px}table{border-collapse:collapse;width:100%;background:white}th,td{border:1px solid #d9e1e7;padding:10px;text-align:left}thead{background:#e4edf4}.group th{background:#edf2f6}.yes{color:#126b44}.no{color:#556472}p{max-width:1000px}.banner{border-left:4px solid #247694;padding:12px 20px;background:#e9f5f8}code{overflow-wrap:anywhere}details{margin-top:24px}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>
  <h1>TryMe 作品可以真实联网</h1><p class="banner">浏览器原型：指定 JSON / CDN、动态文件和跨访客 WebSocket 已验证。生产网络权限尚未改变，原报错游戏未提供，未声称修好。</p>
  <p>当前结果：${report.passed?'全部断言通过':'存在失败'}；Chrome ${esc(report.browser)}；基础提交 <code>${esc(report.base.slice(0,12))}</code>。本地 HTTPS / WSS 使用合成身份；${report.live?'另访问了两个公开互联网端点。':'未访问公网。'}</p>
  <table><thead><tr><th>能力或探针</th><th>现行沙箱</th><th>指定地址 + opaque origin</th><th>独立作品源</th></tr></thead><tbody>
  ${groups.map(([title,rows])=>`<tr class="group"><th colspan="4">${esc(title)}</th></tr>`+rows.map(([key,label])=>`<tr><td>${esc(label)}</td>${['baseline','direct','isolated'].map(mode=>{const result=report.cases[mode]?.results[key];return `<td class="${result?.ok?'yes':'no'}">${result?result.ok?'成功':'受阻 / 失败':'未验证'}</td>`;}).join('')}</tr>`).join('')).join('')}
  </tbody></table><p>两名独立浏览器访客：${report.checks.some(x=>x.bidirectionalWebSocket)?'双向消息通过':'未验证'}。主站 API / 图片 / 脚本 / beacon / 重定向与导航探针的实际请求数：${report.audit.filter(x=>x.host==='app.tryme.test'&&x.path.startsWith('/probe/')).length}。</p>
  <p>建议：原生上传联网采用独立注册域下的每作品源，并按作品声明允许的连接。已有后端的作品现在可用外链发布。若要求强制只读、无第三方凭据和统一额度，需要另建受限网关；本原型没有开放代理。</p>
  <details><summary>查看完整机器结果与请求日志</summary><pre>${esc(JSON.stringify(report,null,2))}</pre></details>`;
}
