// What a signed-out visitor may do with a work: open its page, play or browse it, and have that
// counted. Everything else about a work (its save, likes, comments, publishing) still needs an account.
// This is the whole anonymous play boundary, shared by the standalone Worker and the API router like
// the two read allowlists beside it (public-sharing-routes.mjs, public-feed-routes.mjs).
const ID='([A-Za-z0-9_-]{8,128})';
const WORK=new RegExp(`^/api/public/works/${ID}$`),EMBED=new RegExp(`^/api/public/works/${ID}/embed$`);
const SESSION_EVENTS=new RegExp(`^/api/public/sessions/${ID}/events$`),GAME=new RegExp(`^/game/${ID}$`);

export function guestPlayRoute(request){
  const path=new URL(request.url).pathname;
  if(['GET','HEAD'].includes(request.method)){
    const work=WORK.exec(path);if(work)return {kind:'work',workId:work[1]};
    const embed=EMBED.exec(path);return embed?{kind:'embed',workId:embed[1]}:null;
  }
  if(request.method!=='POST')return null;
  if(path==='/api/public/sessions')return {kind:'session'};
  if(path==='/api/public/events')return {kind:'event'};
  const events=SESSION_EVENTS.exec(path);return events?{kind:'sessionEvents',sessionId:events[1]}:null;
}

// The game document keeps its path for everyone: the entry in front of the .cn site rewrites only
// /game/. A visitor's page asks for it by name, with ?guest=1, and gets the document with no save,
// whoever is asking. Without that mark the route is exactly what it always was: an account's, with
// the account's save. A signed-in player can therefore never be handed the saveless document by a
// sign-in that failed to be recognised, and then save over their own progress.
export function guestGameRoute(request){
  if(request.method!=='GET')return null;
  const url=new URL(request.url),game=GAME.exec(url.pathname);
  return game&&url.searchParams.get('guest')==='1'?{versionId:game[1]}:null;
}

// A visitor has no account, so what they do is kept under an id their own browser made up. It only has
// to tell one browser's plays from another's; it proves nothing and is never trusted as an identity.
// The prefix keeps guests apart from every account id, so any count can leave them out again.
export const GUEST_HEADER='x-funtrack-guest';
export const GUEST_PREFIX='guest:';
export function guestActor(headers){
  const value=headers.get(GUEST_HEADER)||'';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)?{id:GUEST_PREFIX+value,guest:true}:null;
}
