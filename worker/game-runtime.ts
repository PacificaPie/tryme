import {WorkerEntrypoint} from 'cloudflare:workers';
import {createGameRuntime} from '../lib/funtrack/game-runtime-worker.mjs';

type RuntimeEnv={BUCKET:R2Bucket;APP_ORIGIN:string;GAME_CONTENT_DOMAIN:string;GAME_CONTENT_DOMAIN_APPROVED:string;GAME_TICKET_SECRET:string;GAME_NETWORK_ORIGINS:string;FUNTRACK_GAME_RUNTIME_ENABLED:string;GAME_ASSET_RATE_LIMIT:{limit(input:{key:string}):Promise<{success:boolean}>}};
// Public HTTP can only read a signed artifact. The launch method is reachable
// only through Cloudflare service-binding RPC; HTTP has no mint/upload route.
export default class GameRuntime extends WorkerEntrypoint<RuntimeEnv>{
  private runtime(){return createGameRuntime({env:()=>this.env,bucket:()=>this.env.BUCKET});}
  launch(input:{key:string;workId:string;versionId:string;parentOrigin:string;actorId:string}){return this.runtime().launch(input);}
  fetch(request:Request){return this.runtime().fetch(request);}
}
