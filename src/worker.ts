// Import this file in a worker of the browser to run a database there.
import { openHere } from './browser.ts';
import { serve } from './embed/pipe.ts';

const here = globalThis as any;
serve({ post: (m, move) => here.postMessage(m, move ?? []), listen: (f) => { here.onmessage = (e: MessageEvent) => f(e.data); } }, (o) => openHere(o, o.log ? (line) => here.postMessage({ log: line }) : undefined));
