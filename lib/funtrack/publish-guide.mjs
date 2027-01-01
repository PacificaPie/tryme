const url='https://trymecard.com/publish-games';
const name='如何把用 AI 编程做的网页游戏发布到 TryMe';
const description='为 Vibe Coding 创作者准备的发布指南。选择单文件 HTML、文件夹、公开 GitHub 仓库或游戏链接，检查触屏操作和资源路径，发布后用访客视角试玩。';
export const guideHTML=`<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name} · TryMe</title><meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article"><meta property="og:title" content="${name}">
<meta property="og:description" content="${description}"><meta property="og:url" content="${url}">
<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@type':'WebPage',name,url,description,inLanguage:'zh-CN',publisher:{'@type':'Organization',name:'TryMe',url:'https://trymecard.com/'}})}</script>
<link rel="stylesheet" href="/legal.css"><link rel="stylesheet" href="/publish-guide.css">
<script type="module" src="/publish-guide.js"></script></head>
<body class="information-page">
<header class="information-header"><a class="information-brand" href="/site.html#/feed">TryMe</a><a href="/site.html#/feed">发现游戏 ↗</a></header>
<main class="information-main">
<p class="information-meta">创作者指南　/　Vibe Coding</p>
<h1>${name}</h1>
<p>${description}</p>
<p>TryMe 是网页游戏的发布与试玩平台。你可以让 AI 编程工具帮你准备文件，在 TryMe 登录后亲自检查、确认发布，再把试玩链接或创作者名片发给朋友。</p>
<nav><a href="#files">选择文件</a>　<a href="#prompt">复制检查提示词</a>　<a href="#test">发布与验收</a></nav>
<h2 id="files">我应该上传什么？</h2>
<dl>
<dt>只有一个 HTML 文件</dt><dd>先断网打开，确认脚本、样式、图片和音效都在文件内。普通托管作品运行在受限的浏览器环境中。文件大小上限以发布页提示为准。</dd>
<dt>有多个文件</dt><dd>选择构建后的静态文件夹，例如 dist。优先让 index.html 位于根目录，用固定的相对路径引用资源。检查动态拼接的文件名，打包时可能找不到它们。</dd>
<dt>代码在 GitHub</dt><dd>选择公开仓库导入，核对构建结果和入口。仓库首页地址不能当成可玩的游戏链接。</dd>
<dt>已有可访问的游戏网址</dt><dd>填写部署后的 HTTPS 链接。若目标站点不允许嵌入，玩家可以跳转到外站。TryMe 无法据此确认站外游戏是否开玩。</dd>
</dl>
<h2 id="prompt">给编程助手的发布前检查提示词</h2>
<p>可选。复制到你自己的编程工具，结合项目调整。无需提供账号、密钥或上传凭据。</p>
<section class="prompt"><p id="instructions">请检查当前网页游戏，准备一份供我在 TryMe 手动发布的候选版本。保留玩法和原始素材。先找出入口、资源路径和服务端依赖。能离线运行时，给出自包含 HTML 或含 index.html 的静态目录。需要后端时说明原因，保留现有部署方式。检查产物是否含私钥、访问令牌或个人资料，发现问题先停止并提示我。分别测试键鼠和触屏下的开始、核心操作、失败与重开，列出没有验证的设备。最后给出文件位置、大小、一句写明目标与操作的介绍，以及最符合实际的一种主玩法，拿不准就留空。不要代替我上传或发布。</p>
<button hidden type="button">复制提示词</button><span role="status"></span></section>
<h2 id="test">怎样确认别人真的能玩？</h2>
<ol><li>登录后选择来源，确认作品类型为游戏，检查名称与一句话介绍。主玩法可留空，AI 建议可以修改或清除。</li>
<li>按实测选择电脑、手机或两者。只在电脑上缩小浏览器无法验证触屏。检查封面裁切和文字，按发布页提示完成确认。</li>
<li>复制作品链接，在未登录的窗口打开。检查首屏、首次操作和重开。再用手机测试横竖屏与返回，确保左上角的退出按钮不会遮挡游戏控件，记录失败的设备和步骤。访客进度不会保存到账号。</li></ol>
<p>公开游戏有机会进入推荐。创作者可以关闭公开展示，原有链接和名片仍可能可用。请只发布有权公开的内容，勿上传秘密或私人文件。</p>
<a class="start" href="/site.html?utm_source=guide#/publish?category=game">去发布游戏 ↗</a>
</main>
<footer class="information-footer"><a href="/about.html">关于 TryMe</a><a href="/privacy.html">隐私政策</a><a href="/terms.html">服务条款</a></footer>
</body></html>`;
