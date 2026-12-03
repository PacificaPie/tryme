// Read-only capacity report. Uses the operator's existing Wrangler login (or
// CLOUDFLARE_API_TOKEN in CI); never exports raw events or changes the database.
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readStandaloneConfig,standaloneRoot} from './standalone-config.mjs';

export const CAPACITY_SQL=`SELECT 'ft_events' table_name,COUNT(*) rows,MIN(received_at) oldest,MAX(received_at) newest FROM ft_events
UNION ALL SELECT 'ft_feed_impressions',COUNT(*),MIN(received_at),MAX(received_at) FROM ft_feed_impressions
UNION ALL SELECT 'ft_play_sessions',COUNT(*),MIN(created_at),MAX(created_at) FROM ft_play_sessions;
SELECT substr(received_at,1,10) utc_day,COUNT(*) rows FROM ft_events WHERE received_at>=strftime('%Y-%m-%dT00:00:00.000Z','now','-6 days') GROUP BY utc_day ORDER BY utc_day;
SELECT event_type,COUNT(*) rows FROM ft_events GROUP BY event_type ORDER BY rows DESC;`;

export function capacityReport(info,query){
  if(!Number.isFinite(info.database_size)||info.database_size<0)throw Error('D1 did not return a database size');
  if(!Array.isArray(query)||query.length!==3||query.some(item=>item.success!==true||!Array.isArray(item.results)))throw Error('D1 capacity query failed');
  return {checkedAt:new Date().toISOString(),database:info.name,databaseBytes:info.database_size,region:info.running_in_region,
    last24Hours:Object.fromEntries(Object.entries(info).filter(([key])=>key.endsWith('_24h'))),tables:query[0].results,
    eventsByUtcDay:query[1].results,eventsByType:query[2].results,
    tableSizeNote:'D1 does not expose dbstat. This report gives exact live database bytes and row counts, not inferred per-table bytes.'};
}

async function main(){
  const args=process.argv.slice(2),options={config:'wrangler.standalone.production.jsonc',output:'.preview/database-capacity.json'};
  for(let at=0;at<args.length;at+=2){
    const key=args[at]?.slice(2);if(!['config','output'].includes(key)||!args[at+1])throw Error('Usage: node scripts/database-capacity.mjs [--config file] [--output file]');
    options[key]=args[at+1];
  }
  process.chdir(standaloneRoot);
  const config=readStandaloneConfig(options.config),binding=config.d1_databases?.find(item=>item.binding==='DB');
  if(!binding?.database_name)throw Error('The selected configuration has no DB binding');
  const run=command=>{
    const output=execFileSync(process.execPath,['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js',...command,'--config',options.config,'--json'],
      {encoding:'utf8',timeout:60000,maxBuffer:2*1024*1024,stdio:['ignore','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
    return JSON.parse(output);
  };
  const report=capacityReport(run(['d1','info',binding.database_name]),run(['d1','execute','DB','--remote','--command',CAPACITY_SQL]));
  await mkdir(path.dirname(options.output),{recursive:true});await writeFile(options.output,JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify(report,null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
