import {fail} from './rules.mjs';
import {safeAvatarURL} from './avatar-rules.mjs';
import {DISCOVERY_ELIGIBLE,DISCOVERY_JOIN} from './discovery-service.mjs';

// What the portrait face of the default card needs beyond the profile text:
// the account's public code (the QR), the creator number, and three live numbers.
export const PUBLIC_CODE=/^[0-9a-f]{10}$/;
export const LATIN_NAME_MAX=24;

export function publicProfilePath(code){return typeof code==='string'&&PUBLIC_CODE.test(code)?'/u/'+code:'';}

// Letters, digits and the few marks a romanised name uses. Shown in capitals.
export function latinName(value){
  if(typeof value!=='string')fail(422,'INVALID_LATIN_NAME','请填写英文名或拼音');
  // Phones type a curly apostrophe; it is the same mark.
  const text=value.normalize('NFKC').replace(/[\u2018\u2019\u02bc]/g,"'").trim().replace(/\s+/g,' ');
  if(text.length>LATIN_NAME_MAX)fail(422,'INVALID_LATIN_NAME',`英文名或拼音须在 ${LATIN_NAME_MAX} 个字符以内`);
  if(text&&!/^[A-Za-z0-9][A-Za-z0-9 .'·-]*$/.test(text))fail(422,'INVALID_LATIN_NAME','英文名或拼音只能使用字母、数字、空格和 . \' -');
  return text;
}

// A portrait is an image the account uploaded; an illustration preset is not one.
export function safePortraitURL(value){const url=safeAvatarURL(value);return url.startsWith('/api/public/avatars/')?url:'';}

const yearMonth=value=>{const match=/^(\d{4})-(\d{2})/.exec(typeof value==='string'?value:'');return match?match[1]+'.'+match[2]:'';};

// From a ft_profiles row. Missing columns (code deployed ahead of migration 0026) read as empty.
export function cardFaceFields(profile){
  return {
    latin:typeof profile?.latin_name==='string'?profile.latin_name:'',
    serial:Number.isInteger(profile?.serial)&&profile.serial>0?profile.serial:null,
    since:yearMonth(profile?.joined_at),
    portraitUrl:safePortraitURL(profile?.portrait_url),
    profileUrl:publicProfilePath(profile?.public_code),
  };
}

const count=value=>Number.isFinite(Number(value))&&Number(value)>0?Math.floor(Number(value)):0;

// The card's three numbers, and the data page's (it prints the same ones, from here).
//   works    listed, not archived
//   viewers  people who have looked at this creator's works: distinct signed-in accounts that opened any
//            of their work pages. The data page's 访问人数, over all time.
//   plays    times one of the works was opened to be played or browsed: a play session on a hosted work, an
//            outbound click on a linked one. The data page's 打开试玩 + 外链点击, over all time.
// The creator's own visits are part of both, as on the data page by default. Both are counters kept by
// triggers (migration 0035), so the totals are current at every read and no read scans the event log.
export async function creatorStats(db,authorId){
  try{
    const row=await db.prepare(`SELECT
      (SELECT COUNT(*) FROM ft_works w${DISCOVERY_JOIN} WHERE w.author_id=? AND ${DISCOVERY_ELIGIBLE}) AS works,
      COALESCE((SELECT viewers FROM ft_creator_stats WHERE owner_id=?),0) AS viewers,
      COALESCE((SELECT opens FROM ft_creator_stats WHERE owner_id=?),0) AS plays`)
      .bind(authorId,authorId,authorId).first();
    return {works:count(row?.works),viewers:count(row?.viewers),plays:count(row?.plays)};
  }catch(error){
    // The numbers are decoration: a card must still open before the migration has run.
    if(/no such (table|column)/i.test(String(error?.message)))return null;
    throw error;
  }
}

export function publicStats(value){
  if(!value||typeof value!=='object')return null;
  return {works:count(value.works),viewers:count(value.viewers),plays:count(value.plays)};
}
