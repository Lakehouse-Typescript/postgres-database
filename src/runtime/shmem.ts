// The shared memory segment, and dynamic segments, which are cut out of its
// second half so that a pointer in shared memory is always one number.
import { SetConfigOption } from '../backend/utils/misc/guc.ts';
import { PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT } from '../include/utils/guc.ts';
import { waitlsn_cmp } from '../backend/access/transam/xlogwait.ts';
import { onLoad, setSharedMem, sharedFunctions } from './c.ts';
import { Mem, Ptr, type Arr } from './c.ts';
import { host, ERRNO } from './host.ts';
import { set_errno } from './libc.ts';
import { ereport } from './error.ts';
import { errmsg, errcode_for_file_access } from '../backend/utils/error/elog.ts';
import { shareable, pathOf } from './io.ts';
import { SpinLockAcquire, SpinLockRelease, getpid, useSemaphores } from './process.ts';
import { PGSemaphoreData } from './semaphore.ts';
import { PGShmemHeader } from '../include/storage/pg_shmem.ts';
import { DataDir } from '../backend/utils/init/globals.ts';
import { ShmemRequestStructWithOpts } from '../backend/storage/ipc/shmem.ts';
import { struct, $ } from './c.ts';
import { dsm_set_control_handle } from '../backend/storage/ipc/dsm.ts';
import { ShmemStructOpts } from '../include/storage/shmem.ts';

/** Position 0 has to stay unused: it means "no pointer". */
const START = 4096;
export let segment: Mem = null as any;
let dsmStart = 0, dsmSize = 0;
export function useSegment(buf: ArrayBufferLike): void { segment = new Mem(buf, true); setSharedMem(segment); const h = new PGShmemHeader(segment, START); dsmStart = START + Math.ceil(h.totalsize / 4096) * 4096; dsmSize = buf.byteLength - dsmStart; }

export let UsedShmemSegID = 0;
export function set_UsedShmemSegID(v: number): number { return (UsedShmemSegID = v); }
export let UsedShmemSegAddr: any = null;
export function set_UsedShmemSegAddr(v: any): any { return (UsedShmemSegAddr = v); }

/** Room for dynamic segments. Memory nobody has touched costs nothing. */
export let dynamicSpace = 512 * 1024 * 1024;
export function setDynamicSpace(n: number): void { dynamicSpace = n; }
export function PGSharedMemoryCreate(size: number, shim: Arr<PGShmemHeader>): PGShmemHeader {
  const total = START + Math.ceil(size / 4096) * 4096 + dynamicSpace; const buf = shareable(total); segment = new Mem(buf, true); setSharedMem(segment); const h = new PGShmemHeader(segment, START);
  h.magic = 679834894; h.creatorPID = getpid(); h.dsm_control = 0; h.totalsize = size; h.content_offset = 128; const s = host.fs.stat(pathOf(DataDir ?? '.')); if (typeof s !== 'number') { h.device = s.dev; h.inode = s.ino; }
  SetConfigOption($('huge_pages_status'), $('off'), PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
  useSegment(buf); shim[0] = h; UsedShmemSegAddr = h; UsedShmemSegID = h.inode; host.post({ segment: buf }); return h;
}
export function PGSharedMemoryReAttach(): void { UsedShmemSegAddr = new PGShmemHeader(segment, START); dsm_set_control_handle(UsedShmemSegAddr.dsm_control); }
export function PGSharedMemoryNoReAttach(): void { UsedShmemSegAddr = null; UsedShmemSegID = 0; }
export function PGSharedMemoryDetach(): void { UsedShmemSegAddr = null; }
export function PGSharedMemoryIsInUse(_id1: number, _id2: number): boolean { return false; }
export function GetHugePageSize(size: Arr<number>, flags: Arr<number>): void { if (size) size[0] = 0; if (flags) flags[0] = 0; }
export function check_huge_page_size(newval: any, _extra: any, _source: number): boolean { return newval[0] === 0; }
export function PGSemaphoreShmemRequest(n: number): void { const at = { get 0() { return null; }, set 0(p: any) { useSemaphores(new PGSemaphoreData(p.$m, p.$o)); } }; ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $('Semaphores'), size: n * PGSemaphoreData.$size, ptr: at })); }

// ---------------------------------------------------------------- dynamic segments

// The first page of the space is the list of segments: a lock, a high-water
// mark and rows of { handle, start, size } in pages.
const ROWS = 340, PAGE = 4096;
const row = (i: number): number => dsmStart + 16 + i * 12;
class LockAt { $m: Mem; $o: number; constructor(m: Mem, o: number) { this.$m = m; this.$o = o; } }
function report(level: number, ...parts: any[]): void { if (level >= 21) throw ereport(level)!(...parts); ereport(level)?.(...parts); }
const missing = (level: number, h: number): void => { set_errno(ERRNO.ENOENT); report(level, errcode_for_file_access(), errmsg('could not open shared memory segment "%s": %m', `/PostgreSQL.${h >>> 0}`)); };
const full = (level: number, size: number): void => { set_errno(ERRNO.ENOSPC); report(level, errcode_for_file_access(), errmsg('could not resize shared memory segment to %zu bytes: %m', size)); };
const CREATE = 0, ATTACH = 1, DETACH = 2, DESTROY = 3;
export function dsm_impl_op(op: number, handle: number, size: number, _priv: Arr<any>, address: Arr<any>, mapped: Arr<number>, elevel: number): boolean {
  if (op === DETACH) { address[0] = null; mapped[0] = 0; return true; } const m = segment, h = handle | 0; const lock = new LockAt(m, dsmStart); SpinLockAcquire(lock);
  try {
    let free = -1, mine = -1; const used: [number, number][] = []; for (let i = 0; i < ROWS; i++) { const k = m.getI32(row(i)); if (k === 0) { if (free < 0) free = i; } else { if (k === h) mine = i; used.push([m.getI32(row(i) + 4), m.getI32(row(i) + 8)]); } }
    if (op === DESTROY) { if (mine >= 0) m.setI32(row(mine), 0); address[0] = null; mapped[0] = 0; return true; }
    if (op === ATTACH) { if (mine < 0) { missing(elevel, h); return false; } address[0] = new Ptr(m, dsmStart + m.getI32(row(mine) + 4) * PAGE); mapped[0] = m.getI32(row(mine) + 8) * PAGE; return true; }
    if (op !== CREATE || mine >= 0 || free < 0 || h === 0) return false;
    const pages = Math.max(1, Math.ceil(size / PAGE)), end = Math.floor(dsmSize / PAGE); used.sort((a, b) => a[0] - b[0]); let at = 1; for (const [s, n] of used) { if (s - at >= pages) break; at = s + n; } if (at + pages > end) { full(elevel, size); return false; }
    const high = m.getI32(dsmStart + 4); if (at < high) m.u8.fill(0, dsmStart + at * PAGE, dsmStart + Math.min(high, at + pages) * PAGE); m.setI32(dsmStart + 4, Math.max(high, at + pages));
    m.setI32(row(free) + 4, at); m.setI32(row(free) + 8, pages); m.setI32(row(free), h); address[0] = new Ptr(m, dsmStart + at * PAGE); mapped[0] = size; return true;
  } finally { SpinLockRelease(lock); }
}
export function dsm_impl_pin_segment(_handle: number, _priv: any, _out: any): void {}
export function dsm_impl_unpin_segment(_handle: number, _priv: any): void {}

onLoad(() => { sharedFunctions.push(waitlsn_cmp); });
