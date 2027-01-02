import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Backend } from '../client/client.ts';
import { RemoteBackend, type Port } from '../embed/pipe.ts';
import { holdLock, type Place } from './embedded.ts';
import { workerArgs } from './load.ts';

export async function openInWorker(place: Place, onLog?: (line: string) => void): Promise<Backend> {
  const worker = new Worker(path.join(place.dist, 'worker-node.mjs'), {
    execArgv: workerArgs(),
    resourceLimits: { stackSizeMb: 64, maxOldGenerationSizeMb: 8192 },
  });
  const port: Port = {
    post(message, transfer) { worker.postMessage(message, transfer ?? []); },
    listen(receive, failed) {
      worker.on('message', message => {
        if (message.log !== undefined) onLog?.(message.log);
        else receive(message);
      });
      worker.on('error', failed);
      worker.on('exit', () => failed(new Error('the database is closed')));
    },
    end() { void worker.terminate(); },
  };
  const backend = await RemoteBackend.open(port, { ...place, log: onLog !== undefined });
  if (place.dataDir !== null) worker.on('exit', holdLock(place.dataDir));
  return backend;
}
