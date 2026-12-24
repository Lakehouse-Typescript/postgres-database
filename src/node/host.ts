// What a server process gets from Node.js.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import type { Host } from '../runtime/host.ts';
import { newProcessTable } from '../runtime/shared.ts';
import { NodeFiles } from './files.ts';
import { libcVersion, systemLocale } from './locales.ts';
import { deflate, zstd } from './packing.ts';
import { nodeTls } from './tls.ts';

function writeAll(fd: number, b: Uint8Array): void { for (let at = 0; at < b.length; ) { try { at += fs.writeSync(fd, b, at); } catch (e: any) { if (e.code !== 'EAGAIN') return; } } }
/** Standard input, one block at a time. */
function readInput(): Uint8Array | null { const b = new Uint8Array(65536); for (;;) { try { const n = fs.readSync(0, b, 0, b.length, null); return n > 0 ? b.subarray(0, n) : null; } catch (e: any) { if (e.code === 'EOF') return null; if (e.code !== 'EAGAIN') throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); } } }

export function nodeHost(over: Partial<Host> & Pick<Host, 'program'>): Host {
  const user = os.userInfo();
  const host: Host = {
    fs: new NodeFiles(), env: new Map(Object.entries(process.env) as [string, string][]), cwd: process.cwd(), user: user.username, uid: user.uid,
    random: (b) => { crypto.randomFillSync(b); }, print: writeAll, input: readInput,
    run(command, input, captured) { const r = spawnSync('/bin/sh', ['-c', command], { cwd: host.cwd, env: Object.fromEntries(host.env), input: input ?? undefined, stdio: [input ? 'pipe' : 'inherit', captured ? 'pipe' : 'inherit', 'inherit'], maxBuffer: 2 ** 31 }); return { status: r.signal ? os.constants.signals[r.signal] : (r.status ?? 127) << 8, output: r.stdout ? new Uint8Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length) : new Uint8Array(0) }; },
    tls: nodeTls, locale: systemLocale, libcVersion, intlVersion: process.versions.icu, deflate, zstd, cpu: () => process.cpuUsage(), alive: (pid) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e.code === 'EPERM'; } }, post: () => {}, procs: newProcessTable(false), slot: 1, alone: true, ...over,
  };
  return host;
}
