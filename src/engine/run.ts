// How the program that surrounds the engine uses it: give it a host, then run
// the server's main function, a server process, or an embedded session.
import { setHost, host, type Host } from '../runtime/host.ts';
import { STATUS, PROC_COLS, blockSignals, processEnded } from '../runtime/process.ts';
import { ProcExit, setShowInternalErrors, setTraceErrors } from '../runtime/error.ts';
import { finishLoading, utf8 } from '../runtime/c.ts';
import { useSegment } from '../runtime/shmem.ts';
import { setBirth, type Birth } from '../runtime/launch.ts';
import { adoptPipe, adoptSocket, fds } from '../runtime/io.ts';
import type { Channel } from '../runtime/shared.ts';
import { main } from '../backend/main/main.ts';
import '../modules.ts';

/** Which process of a server to be. */
export interface Role { slot: number; args: string[]; segment: ArrayBufferLike | null; birth: Birth | null; channel: Channel | null; save?: boolean }
export interface BootOptions { showErrors?: boolean; traceErrors?: boolean }

/** The first call to a fresh engine. */
export function boot(h: Host, o: BootOptions = {}): void { finishLoading(); setHost(h); setShowInternalErrors(o.showErrors ?? false); setTraceErrors(o.traceErrors ?? false); }

/** Run the program with these arguments; returns its exit code. */
export function runMain(args: string[]): number {
  const argv: any[] = ['postgres', ...args].map((s) => utf8(s)); argv.push(null);
  try { main(argv.length - 1, argv); return 0; } catch (e) { if (e instanceof ProcExit) return e.code; throw e; }
}
/** Be one process of a server, until it ends. */
export function play(role: Role): void {
  host.slot = role.slot; if (role.segment) useSegment(role.segment);
  if (role.birth) { blockSignals(); setBirth(role.birth); host.cwd = role.birth.cwd; host.env = new Map(role.birth.env); for (const [i, p] of role.birth.pipes) fds[i] = adoptPipe(p); for (const [i, path] of role.birth.files) fds[i] = { kind: 'file', h: host.fs.open(path, 0o2001, 0), refs: 1, path, pos: 0, append: true }; if (role.channel) fds[client(role.birth)] = adoptSocket(role.channel); }
  let status = 6; try { const code = runMain(role.args); status = host.procs[role.slot * PROC_COLS + STATUS] || code << 8; host.post({ exit: code }); } finally { processEnded(host.procs, role.slot, status); }
}
/** The descriptor number of the client's socket is the one it had in the postmaster. */
const client = (b: Birth): number => new DataView(b.client!.buffer, b.client!.byteOffset).getInt32(0, true);

/** What the operating system does for a process that ends. */
export function closeFiles(): void { for (const h of new Set(fds.flatMap((f) => (f?.kind === 'file' ? [f.h] : [])))) host.fs.close(h); fds.length = 0; }
