// Preloaded in the benchmark process and its database worker. Both contribute
// to the same counters, even when a query finishes before the event loop yields.
import { channel } from 'node:diagnostics_channel';
import { getEnvironmentData, isMainThread, setEnvironmentData } from 'node:worker_threads';

const key = 'postgres-database.compile.benchmark';
if (isMainThread) setEnvironmentData(key, new SharedArrayBuffer(8));
const counts = new Int32Array(getEnvironmentData(key));
channel('postgres-database.compile').subscribe(({ hit }) => {
  Atomics.add(counts, hit ? 1 : 0, 1);
});

export function sample() {
  return { compiled: Atomics.load(counts, 0), reused: Atomics.load(counts, 1) };
}
