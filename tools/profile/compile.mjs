// Run after npm run build. Each combination gets a fresh process and database.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const cases = [
  ['lookup', 'select value from samples where id = 42', 127],
  ['early exit', 'select value from samples where id % 2 = 0 order by id limit 1', 7],
  ['scan', 'select sum(value) as value from samples where id % 2 = 0', 1875100000],
  ['expression', 'select sum((id % 10) * 2 + 1) as value from samples', 500000],
];
const ms = n => Number(n.toFixed(3));

async function measure(worker) {
  const { sample } = await import('./compile-counts.mjs');
  const { Postgres } = await import('../../dist/index.mjs');
  const db = await Postgres.open('memory://', { worker });
  try {
    await db.exec(`
      create table samples(id int primary key, value int);
      insert into samples select x, x * 3 + 1 from generate_series(1,50000) t(x);
      analyze samples;
    `);
    const results = [];
    for (const [name, sql, expected] of cases) {
      const before = sample();
      const times = [];
      let delay = 0;
      for (let i = 0; i < 10; i++) {
        // A timer scheduled alongside a query observes stalls on the host.
        const start = performance.now();
        const timer = new Promise(resolve => setTimeout(() => resolve(performance.now() - start), 0));
        const result = await db.query(sql);
        times.push(performance.now() - start);
        delay = Math.max(delay, await timer);
        assert.equal(Number(result.rows[0].value), expected, name);
      }
      const after = sample();
      const warm = times.slice(1).sort((a, b) => a - b);
      results.push({
        threshold: Number(process.env.POSTGRES_COMPILE_AFTER), mode: worker ? 'worker' : 'main', query: name,
        firstMs: ms(times[0]), warmMedianMs: ms(warm[4]), maxTimerMs: ms(delay),
        rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
        compiled: after.compiled - before.compiled, reused: after.reused - before.reused,
      });
    }
    return results;
  } finally {
    await db.close();
  }
}

if (process.argv[2] === '--measure') {
  process.stdout.write(JSON.stringify(await measure(process.argv[3] === 'worker')));
} else {
  const rows = [];
  for (const threshold of [0, 1, 1000]) {
    for (const mode of ['main', 'worker']) {
      const text = execFileSync(process.execPath, [
        '--import', new URL('./compile-counts.mjs', import.meta.url).href,
        fileURLToPath(import.meta.url), '--measure', mode,
      ], { encoding: 'utf8', env: { ...process.env, POSTGRES_COMPILE_AFTER: String(threshold) } });
      const group = JSON.parse(text);
      const events = group.reduce((n, row) => n + row.compiled + row.reused, 0);
      assert.equal(events > 0, threshold > 0, 'Check that the current build includes compilation counters');
      rows.push(...group);
    }
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows));
  else console.table(rows);
}
