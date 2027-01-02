import {registerMessages} from './i18n.js';
// Shared list wording (加载更多, 重试, {count} 件作品, 去发现作品…) stays owned by
// discovery-messages.js and creator-social.messages.js; only new keys live here.
registerMessages({
  '还没有收藏游戏':'No games saved yet','在游戏详情页点书签，就能在这里找到它。':'Tap the bookmark on a game to find it here.',
  '1 款游戏':'1 game','{count} 款游戏':'{count} games',
  '已加入收藏':'Added to favorites','已取消收藏':'Removed from favorites','撤销':'Undo','已撤销':'Undone',
  '收藏':'Favorite','取消收藏':'Unfavorite','我的收藏':'My favorites',
  '已收藏，可在头像菜单的“我的收藏”里找到。':'Saved. Find it under My favorites in the account menu.','已取消收藏。':'Removed from favorites.','已收藏':'Saved',
  '暂时没能保存收藏，请重试。':'Couldn’t update your favorites. Please retry.','收藏太频繁，请稍后重试':'Too many new favorites. Try again shortly.',
  '登录已失效，请重新登录后再收藏。':'Your session has expired. Sign in again to favorite this work.',
  '登录账号已变化，请刷新页面后再收藏。':'Your account has changed. Reload the page before changing favorites.',
  '正在加载收藏…':'Loading favorites…','暂时没能加载收藏':'Could not load favorites','还没有收藏的作品':'No favorites yet',
  '在作品页点一下收藏，以后就能在这里找到它。':'Favorite a work on its page and it will be kept here for next time.',
  '收藏的作品暂时无法查看':'Your favorites are unavailable right now',
  '另有 1 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。':'1 more favorite was archived by its creator. It returns here if restored.',
  '另有 {count} 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。':'{count} more favorites were archived by their creators. They return here if restored.',
  '收藏分页游标无效，请重新加载':'This list has changed. Reload and try again.',
});
