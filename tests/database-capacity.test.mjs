import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/router-fixture.mjs';
import {CAPACITY_SQL,capacityReport} from '../scripts/database-capacity.mjs';

test('capacity queries return aggregates without changing any application rows',t=>{
  const f=fixture(t);f.seed();
  const before=f.database.prepare('SELECT total_changes() n').get().n;
  const query=CAPACITY_SQL.split(';').map(sql=>sql.trim()).filter(Boolean).map(sql=>({success:true,results:f.database.prepare(sql).all()}));
  const result=capacityReport({database_size:811008,name:'test',running_in_region:'ENAM',rows_read_24h:12},query);
  assert.equal(f.database.prepare('SELECT total_changes() n').get().n,before);
  assert.equal(result.databaseBytes,811008);assert.equal(result.tables.length,3);assert.equal(result.tables[0].rows,0);
  assert.deepEqual(result.last24Hours,{rows_read_24h:12});assert.match(result.tableSizeNote,/does not expose dbstat/);
});

test('a partial or failed capacity response cannot be reported as zero usage',()=>{
  assert.throws(()=>capacityReport({},[]),/database size/);
  assert.throws(()=>capacityReport({database_size:1},[{success:false}]),/query failed/);
});
