// buf_init.c
//   buffer manager initialization routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/buffer/buf_init.c
import { pgaio_wref_clear } from '../aio/aio.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { ConditionVariableInit } from '../lmgr/condition_variable.ts';
import { NBuffers } from '../../utils/init/globals.ts';
import { BufferDescPadded, CkptSortItem } from '../../../include/storage/buf_internals.ts';
import { BufferDescriptorGetIOCV, ClearBufferTag, GetBufferDescriptor } from '../../../include/storage/buf_internals.inline.ts';
import { ConditionVariableMinimallyPadded } from '../../../include/storage/condition_variable.ts';
import { proclist_init } from '../../../include/storage/proclist.inline.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { pg_atomic_init_u64 } from '../../../runtime/atomics.ts';
import { $, Ptr, globalRef, struct, viewRef } from '../../../runtime/c.ts';
import type { BufferDesc } from '../../../include/storage/buf_internals.ts';

export let BufferDescriptors: BufferDescPadded = null;
export function set_BufferDescriptors(v: BufferDescPadded): BufferDescPadded { return (BufferDescriptors = v); }

export let BufferBlocks: Ptr = null;
export function set_BufferBlocks(v: Ptr): Ptr { return (BufferBlocks = v); }

export let BufferIOCVArray: ConditionVariableMinimallyPadded = null;
export function set_BufferIOCVArray(v: ConditionVariableMinimallyPadded): ConditionVariableMinimallyPadded { return (BufferIOCVArray = v); }

export let CkptBufferIds: CkptSortItem = null;
export function set_CkptBufferIds(v: CkptSortItem): CkptSortItem { return (CkptBufferIds = v); }

export const BufferManagerShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: BufferManagerShmemRequest, init_fn: BufferManagerShmemInit });

// Data Structures:
//   buffers live in a freelist and a lookup data structure.
//
//
// Buffer Lookup:
//   Two important notes.  First, the buffer has to be
//   available for lookup BEFORE an IO begins.  Otherwise
//   a second process trying to read the buffer will
//   allocate its own copy and the buffer pool will
//   become inconsistent.
//
// Buffer Replacement:
//   see freelist.c.  A buffer cannot be replaced while in
//   use either by data manager or during IO.
//
//
// Synchronization/Locking:
//
// IO_IN_PROGRESS -- this is a flag in the buffer descriptor.
//   It must be set when an IO is initiated and cleared at
//   the end of the IO.  It is there to make sure that one
//   process doesn't start to use a buffer while another is
//   faulting it in.  see WaitIO and related routines.
//
// refcount --  Counts the number of processes holding pins on a buffer.
//   A buffer is pinned during IO and immediately after a BufferAlloc().
//   Pins must be released before end of transaction.  For efficiency the
//   shared refcount isn't increased if an individual backend pins a buffer
//   multiple times. Check the PrivateRefCount infrastructure in bufmgr.c.

/** Register shared memory area for the buffer pool. */
export function BufferManagerShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Buffer Descriptors"), size: NBuffers * BufferDescPadded.$size, alignment: 128, ptr: viewRef(globalRef(() => BufferDescriptors, (v) => { BufferDescriptors = v; }, "ptr"), BufferDescPadded) }));
  // Align descriptors to a cacheline boundary.
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Buffer Blocks"), size: NBuffers * 8192, alignment: 4096, ptr: globalRef(() => BufferBlocks, (v) => { BufferBlocks = v; }, "ptr") }));
  // Align buffer pool on IO page size boundary.
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Buffer IO Condition Variables"), size: NBuffers * ConditionVariableMinimallyPadded.$size, alignment: 128, ptr: viewRef(globalRef(() => BufferIOCVArray, (v) => { BufferIOCVArray = v; }, "ptr"), ConditionVariableMinimallyPadded) }));
  // Align descriptors to a cacheline boundary.
  // The array used to sort to-be-checkpointed buffer ids is located in
  // shared memory, to avoid having to allocate significant amounts of
  // memory at runtime. As that'd be in the middle of a checkpoint, or when
  // the checkpointer is restarted, memory allocation failures would be
  // painful.
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Checkpoint BufferIds"), size: NBuffers * CkptSortItem.$size, ptr: viewRef(globalRef(() => CkptBufferIds, (v) => { CkptBufferIds = v; }, "ptr"), CkptSortItem) }));
}

/**
 * Initialize shared buffer pool
 *
 * This is called once during shared-memory initialization (either in the
 * postmaster, or in a standalone backend).
 */
export function BufferManagerShmemInit(arg: any): void {
  // Initialize all the buffer headers.
  for (let i: number = 0; i < NBuffers; i++) {
    const buf: BufferDesc = GetBufferDescriptor(i >>> 0);
    ClearBufferTag(buf);
    pg_atomic_init_u64(buf.state, 0n);
    buf.wait_backend_pgprocno = -1;
    buf.buf_id = i;
    pgaio_wref_clear(buf.io_wref);
    proclist_init(buf.lock_waiters);
    ConditionVariableInit(BufferDescriptorGetIOCV(buf));
  }
}
