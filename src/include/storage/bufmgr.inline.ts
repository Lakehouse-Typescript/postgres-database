import { BufferBlocks } from '../../backend/storage/buffer/buf_init.ts';
import { LockBufferInternal, UnlockBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { LocalBufferBlockPointers } from '../../backend/storage/buffer/localbuf.ts';
import { BLCKSZ } from '../pg_config.ts';
import { InvalidBuffer } from './buf.ts';
import { BUFFER_LOCK_UNLOCK } from './bufmgr.ts';
import { Ptr } from '../../runtime/c.ts';
import type { Buffer } from './buf.ts';
import type { BufferLockMode } from './bufmgr.ts';

/**
 * Handling BUFFER_LOCK_UNLOCK in bufmgr.c leads to sufficiently worse branch
 * prediction to impact performance. Therefore handle that switch here, where
 * most of the time `mode` will be a constant and thus can be optimized out by
 * the compiler.
 */
export function LockBuffer(buffer: Buffer, mode: BufferLockMode): void {
  if (mode === BUFFER_LOCK_UNLOCK) {
    UnlockBuffer(buffer);
  } else {
    LockBufferInternal(buffer, mode);
  }
}

/**
 * BufferIsValid
 *   True iff the given buffer number is valid (either as a shared
 *   or local buffer).
 *
 * Note: For a long time this was defined the same as BufferIsPinned,
 * that is it would say False if you didn't hold a pin on the buffer.
 * I believe this was bogus and served only to mask logic errors.
 * Code should always know whether it has a buffer reference,
 * independently of the pin state.
 *
 * Note: For a further long time this was not quite the inverse of the
 * BufferIsInvalid() macro, in that it also did sanity checks to verify
 * that the buffer number was in range.  Most likely, this macro was
 * originally intended only to be used in assertions, but its use has
 * since expanded quite a bit, and the overhead of making those checks
 * even in non-assert-enabled builds can be significant.  Thus, we've
 * now demoted the range checks to assertions within the macro itself.
 */
export function BufferIsValid(bufnum: Buffer): boolean {
  return bufnum !== InvalidBuffer;
}

/**
 * BufferGetBlock
 *   Returns a reference to a disk page image associated with a buffer.
 *
 * Note:
 *   Assumes buffer is valid.
 */
export function BufferGetBlock(buffer: Buffer): any {
  if (buffer < 0) {
    return LocalBufferBlockPointers[-buffer - 1];
  } else {
    return BufferBlocks.$add((buffer - 1) * BLCKSZ);
  }
}

/** XXX should dig out of buffer descriptor */
export function BufferGetPageSize(buffer: Buffer): number {
  return BLCKSZ;
}

/**
 * BufferGetPage
 *   Returns the page associated with a buffer.
 */
export function BufferGetPage(buffer: Buffer): Ptr {
  return BufferGetBlock(buffer);
}
