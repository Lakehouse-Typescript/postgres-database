// Run after building. Optionally pass an earlier build's dist/index.mjs for comparison.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Postgres } from '../dist/index.mjs';

const builds = [Postgres];
if (process.argv[2]) builds.unshift((await import(pathToFileURL(resolve(process.argv[2])))).Postgres);
const cases = [
  ['filter', 'select count(*) from bench where grp < 5'],
  ['range', 'select count(*) from bench where id between 10000 and 34999'],
  ['short IN', 'select count(*) from bench where grp in (1, 17, 43, 98)'],
  ['long IN', 'select count(*) from bench where grp in (1, 7, 17, 21, 32, 43, 45, 52, 68, 79, 80, 98)'],
  ['NOT IN', 'select count(*) from bench where grp not in (1, 17, 43, 98)'],
  ['aggregate', 'select sum(grp) from bench'],
  ['filter and sum', 'select sum(id) from bench where grp < 50'],
  ['group', 'select grp, sum(id) from bench group by grp order by grp'],
  ['distinct', 'select distinct grp from bench order by grp'],
  ['bigint group', 'select 9007199254740993 + grp, count(*) from bench group by 1 order by 1'],
  ['date group', "select date '2026-01-01' + grp, sum(id) from bench group by 1 order by 1"],
  ['many groups', 'select count(*) from (select id % 5000 from bench group by 1) g'],
  ['text', "select count(*) from bench where label = 'item-123'"],
  ['same length', "select count(*) from bench where label = 'item-12345'"],
  ['text inequality', "select count(*) from mixed where tag <> 'group-10'"],
  ['integer after text', 'select count(*) from mixed where id < 5000'],
  ['text then sum', "select sum(id) from mixed where tag = 'group-10'"],
];
const median = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
// The embedded engine runs on this thread. CPU time excludes waits for other processes.
const cpu = () => {
  const usage = process.threadCpuUsage?.();
  return usage && (usage.user + usage.system) / 1000;
};
const sessions = [];
try {
  for (const build of builds) {
    const db = await build.open();
    sessions.push(db);
    await db.exec(`create table bench as
      select i as id, i % 100 as grp, 'item-' || i as label from generate_series(1, 50000) i;
      analyze bench;
      create table mixed as select 'group-' || grp as tag, id from bench;
      analyze mixed`);
  }
  for (const [name, sql] of cases) {
    const expected = (await sessions[0].query(sql)).rows;
    const samples = sessions.map(() => ({ elapsed: [], cpu: [] }));
    // Alternate order so one build doesn't always run first.
    for (let round = 0; round < 16; round++) {
      for (let i = 0; i < sessions.length; i++) {
        const k = round % 2 ? sessions.length - i - 1 : i;
        const before = cpu(), start = performance.now();
        const { rows } = await sessions[k].query(sql);
        const elapsed = performance.now() - start;
        if (round >= 5) {
          samples[k].elapsed.push(elapsed);
          if (before !== undefined) samples[k].cpu.push(cpu() - before);
        }
        assert.deepEqual(rows, expected);
      }
    }
    console.log(name, samples.map(({ elapsed, cpu }) =>
      median(elapsed).toFixed(2) + ' ms' + (cpu.length ? ` (${median(cpu).toFixed(2)} ms CPU)` : '')).join(' -> '));
  }
} finally {
  for (const db of sessions) await db.close();
}
