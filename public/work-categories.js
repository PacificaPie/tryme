// Product categories are independent of the upload/hosting source.
// The ids are stored in D1 (CHECK constraint, migration 0017) and inside saved card snapshots, so they
// stay as they are; only the names people see changed: 个人网站 → 网站灵感, 其他 → 可交互趣味作品.
// `short` names the Feed tabs, rows and back link; forms and work pages keep the full label.
export const WORK_CATEGORIES = Object.freeze([
  {id:'website',label:'网站灵感',short:'网站灵感'},
  {id:'game',label:'游戏',short:'游戏'},
  {id:'other',label:'可交互趣味作品',short:'趣味互动'},
]);
export const isWorkCategory = value => WORK_CATEGORIES.some(category=>category.id===value);
export const workCategoryLabel = value => WORK_CATEGORIES.find(category=>category.id===value)?.label || '可交互趣味作品';
