// Starting a child of the postmaster: the state the child needs travels in a
// message, and pointers into shared memory as their positions.
import { Ptr, asObj, asView, copyAs, newBytes, type Arr } from './c.ts';
import { host } from './host.ts';
import { fds } from './io.ts';
import { segment } from './shmem.ts';
import { newProcess, getpid } from './process.ts';
import { BackendParameters, save_backend_variables, restore_backend_variables } from '../backend/postmaster/launch_backend.ts';
import { palloc } from './memory.ts';
import { PROC_HDR, PGPROC } from '../include/storage/proc.ts';
import { PMSignalData } from '../backend/storage/ipc/pmsignal.ts';
import { ProcSignalHeader } from '../backend/storage/ipc/procsignal.ts';
import { InjectionPointsCtl } from '../backend/utils/misc/injection_point.ts';
import { PGShmemHeader } from '../include/storage/pg_shmem.ts';
import { BackendStartupData } from '../include/tcop/backend_startup.ts';
import { SysloggerStartupData } from '../backend/postmaster/syslogger.ts';
import { BackgroundWorker } from '../include/postmaster/bgworker.ts';
import { B_ARCHIVER, B_AUTOVAC_LAUNCHER, B_BACKEND, B_BG_WORKER, B_BG_WRITER, B_CHECKPOINTER, B_DEAD_END_BACKEND, B_IO_WORKER, B_LOGGER, B_STARTUP, B_WAL_RECEIVER, B_WAL_SUMMARIZER, B_WAL_WRITER } from '../include/miscadmin.ts';
import { be_tls_send } from '../backend/libpq/be-secure-openssl.ts';
import { setParcel, takeParcel, type TlsParcel } from './openssl.ts';
import type { ClientSocket } from '../include/libpq/libpq-be.ts';

/** Pointers into shared memory, and what they point at. */
const shared = (): Record<string, any> => ({ UsedShmemSegAddr: PGShmemHeader, ActiveInjectionPoints: InjectionPointsCtl, ProcGlobal: PROC_HDR, AuxiliaryProcs: PGPROC, PreparedXactProcs: PGPROC, PMSignalState: PMSignalData, ProcSignal: ProcSignalHeader });
export interface Birth { pid: number; slot: number; kind: number; params: Record<string, any>; startup: Uint8Array | null; pipes: [number, any][]; files: [number, string][]; socket: number; client: Uint8Array | null; cwd: string; env: [string, string][]; tls: TlsParcel | null; /** One of the background processes, which need little of the engine. */ light: boolean }

const LIGHT = [B_ARCHIVER, B_AUTOVAC_LAUNCHER, B_BG_WRITER, B_CHECKPOINTER, B_DEAD_END_BACKEND, B_IO_WORKER, B_LOGGER, B_STARTUP, B_WAL_RECEIVER, B_WAL_SUMMARIZER, B_WAL_WRITER];
const isLight = (kind: number, startup: any): boolean => LIGHT.includes(kind) || (kind === B_BG_WORKER && String((startup as BackgroundWorker).bgw_function_name) === 'ApplyLauncherMain');

/** The new process id, or -1. */
export function internal_forkexec(kind: number, childSlot: number, startup: any, startupLen: number, client: ClientSocket): number {
  const p = new BackendParameters(); if (!save_backend_variables(p, childSlot, client, null, 0)) return -1; const params: Record<string, any> = {}, CLASSES = shared();
  for (const [name, , code] of BackendParameters.$layout) { const v = (p as any)[name]; if (name === 'startup_data' || name === 'client_sock') continue; if (name in CLASSES) params[name] = v === null ? null : { at: (v as Ptr).$o }; else if (v instanceof Ptr) params[name] = v.$bytes(1024).slice(); else if (code.endsWith('[]')) params[name] = Array.from(v as any); else params[name] = v; }
  let bytes: Uint8Array | null = null; if (startupLen > 0) { const b = newBytes(startupLen); copyAs(b, 'mem', startup, 'any', startupLen); bytes = b.$bytes(startupLen).slice(); }
  const sock = client ? fds[client.sock] : undefined; let clientBytes: Uint8Array | null = null; if (client) { const b = newBytes(144); copyAs(b, 'mem', client, 'obj', 144); clientBytes = b.$bytes(144).slice(); }
  const pipes: [number, any][] = []; fds.forEach((f, i) => { if (f?.kind === 'pipe') pipes.push([i, { end: f.end, buf: f.buf, owner: f.owner, ownerSlot: f.ownerSlot }]); });
  const files: [number, string][] = []; if (kind === B_LOGGER) fds.forEach((f, i) => { if (f?.kind === 'file' && f.append) files.push([i, f.path]); });
  let tls: TlsParcel | null = null; if (kind === B_BACKEND || kind === B_DEAD_END_BACKEND) { be_tls_send(); tls = takeParcel(); }
  const { pid, slot } = newProcess(getpid()); if (pid < 0) return -1;
  const birth: Birth = { pid, slot, kind, params, startup: bytes, pipes, files, socket: sock?.kind === 'socket' && sock.ch ? sock.ch.id : 0, client: clientBytes, cwd: host.cwd, env: [...host.env], tls, light: isLight(kind, startup) }; host.post({ spawn: birth }); return pid;
}

export let birth: Birth = null as any;
export function setBirth(b: Birth): void { birth = b; setParcel(b.tls); }
export function read_backend_variables(_id: Ptr, startup: Arr<any>, startupLen: Arr<number>): void {
  const p = new BackendParameters() as any, CLASSES = shared();
  for (const k in birth.params) { const v = birth.params[k]; if (k in CLASSES) p[k] = v === null ? null : new CLASSES[k](segment, v.at); else if (p[k] instanceof Ptr) p[k].$m.u8.set(v, p[k].$o); else if (Array.isArray(v)) for (let i = 0; i < v.length; i++) p[k][i] = v[i]; else p[k] = v; }
  if (birth.client) { const b = newBytes(144); b.$m.u8.set(birth.client, b.$o); copyAs(p.client_sock, 'obj', b, 'mem', 144); p.inh_sock = p.client_sock.sock; } else { p.client_sock.sock = -1; p.inh_sock = -1; }
  startupLen[0] = birth.startup?.length ?? 0; startup[0] = null; if (birth.startup) { const b = palloc(birth.startup.length) as Ptr; b.$m.u8.set(birth.startup, b.$o); startup[0] = birth.kind === B_BG_WORKER ? asView(BackgroundWorker, b) : asObj(birth.kind === B_LOGGER ? SysloggerStartupData : BackendStartupData, b); }
  restore_backend_variables(p);
}
