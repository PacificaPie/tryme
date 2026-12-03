// How a hosted work is launched on its page, by category.
//
// A website is something to look at: its page opens it straight away in the embedded frame, with only a
// full-screen control. Games and interactive pieces keep the cover and an explicit start, and differ only
// in wording: a game is "played", an interactive piece is "experienced".
//
// The strings are Chinese message keys; callers pass them through t().
const WORDING = Object.freeze({
  game: Object.freeze({start:'开始试玩',loading:'正在加载试玩…',exit:'退出试玩',failed:'试玩暂时未能加载',ended:'本次试玩已结束',again:'再玩一次'}),
  website: Object.freeze({start:'浏览网站',loading:'正在打开网站…',exit:'',failed:'网站暂时未能打开',ended:'浏览已结束',again:'重新打开'}),
  other: Object.freeze({start:'开始体验',loading:'正在加载作品…',exit:'退出体验',failed:'作品暂时未能加载',ended:'本次体验已结束',again:'再来一次'}),
});

// Works published before categories existed are stored as "other", so that is also the fallback here.
export const playWording = category => typeof category === 'string' && Object.hasOwn(WORDING, category) ? WORDING[category] : WORDING.other;

// Only platform-hosted website works open by themselves here. An external-link work is shown in place too, but
// only when its own site allows framing; the work page asks the server and decides that (site-frame.js).
export const opensInline = work => Boolean(work) && work.source === 'html' && work.category === 'website';
