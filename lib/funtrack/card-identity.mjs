import {cardSnapshot} from './rules.mjs';
import {safeAvatarURL} from './avatar-rules.mjs';
import {cardFaceFields,creatorStats} from './creator-card-face.mjs';

// A saved card freezes its design and selected works, but identifies the
// current person. A present profile is authoritative even for cleared fields.
export function cardWithProfile(snapshot,profile){
  const card=cardSnapshot(snapshot);
  if(!profile)return card;
  const name=profile.name??'',avatarUrl=safeAvatarURL(profile.avatar_url);
  return {...card,name,bio:profile.bio??'',headline:profile.headline??'',website:profile.website??'',avatarUrl,...cardFaceFields(profile),
    works:Array.isArray(card.works)?card.works.map(work=>work&&(work.authorId??card.authorId)===card.authorId?{...work,authorName:name,authorAvatarUrl:avatarUrl}:work):card.works};
}

// One opened card also carries the creator's live numbers for its portrait face.
// A read that only needs the card's own content (a cover, the page shell) asks for none.
export async function cardIdentity(db,snapshot,authorId=snapshot.authorId,{stats:withStats=true}={}){
  const [profile,stats]=await Promise.all([
    db.prepare('SELECT * FROM ft_profiles WHERE id=?').bind(authorId).first(),
    withStats?creatorStats(db,authorId):null,
  ]);
  const card=cardWithProfile({...snapshot,authorId},profile);
  return stats?{...card,stats}:card;
}

// Directory reads are bounded batches rather than a profile query per card.
// Lists show covers, not the portrait face, so they carry no live numbers.
export async function cardRowIdentities(db,rows){
  const ids=[...new Set(rows.map(row=>row.author_id))],profiles=[];
  for(let at=0;at<ids.length;at+=80){
    const batch=ids.slice(at,at+80);
    const result=await db.prepare(`SELECT * FROM ft_profiles WHERE id IN (${batch.map(()=>'?').join(',')})`).bind(...batch).all();
    profiles.push(...result.results);
  }
  const byId=new Map(profiles.map(profile=>[profile.id,profile]));
  return rows.map(row=>cardWithProfile({...JSON.parse(row.snapshot_json),id:row.id,authorId:row.author_id},byId.get(row.author_id)));
}
