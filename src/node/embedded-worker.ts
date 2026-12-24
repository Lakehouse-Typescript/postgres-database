// First file of a thread that runs an embedded database.
import { parentPort } from 'node:worker_threads';
import { serve } from '../embed/pipe.ts';
import { openHere } from './embedded.ts';

const port = parentPort!;
serve({ post: (m, move) => port.postMessage(m, (move ?? []) as any[]), listen: (f) => { port.on('message', f); } }, ({ log, ...place }) => openHere(place, log ? (line) => port.postMessage({ log: line }) : undefined));
