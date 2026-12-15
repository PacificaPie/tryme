// The legacy top eight in each category were five by views, then three by likes.
export const HOME_AREAS = Object.freeze({featured:5, game:8, website:8});
export const HOME_TITLE = Object.freeze({zh:'本周精选', en:'This Week’s Picks'});
export const HOME_RULES = Object.freeze({views:'浏览量', likes:'点赞量', newest:'最新发布'});

export function defaultHomepage() {
  return {
    title:{...HOME_TITLE},
    ...Object.fromEntries(Object.entries(HOME_AREAS).map(([area, count]) => [area,
      Array.from({length:count}, (_, i) => ({rule:area==='featured'||i>=5?'likes':'views'}))
    ]))
  };
}

export function pinState(pin, at) {
  if (!pin) return 'auto';
  if (pin.start && pin.start > at) return 'scheduled';
  if (pin.end && pin.end <= at) return 'expired';
  return 'active';
}
