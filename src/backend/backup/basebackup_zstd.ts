// basebackup_zstd.c
//   Basebackup sink implementing zstd compression.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_zstd.c
import { bbsink_forward_begin_manifest, bbsink_forward_end_archive, bbsink_forward_end_backup, bbsink_forward_end_manifest } from './basebackup_sink.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { psprintf } from '../../common/psprintf.ts';
import { bbsink, bbsink_ops } from '../../include/backup/basebackup_sink.ts';
import { bbsink_archive_contents, bbsink_begin_archive, bbsink_begin_backup, bbsink_manifest_contents } from '../../include/backup/basebackup_sink.inline.ts';
import { PG_COMPRESSION_OPTION_LONG_DISTANCE, PG_COMPRESSION_OPTION_WORKERS } from '../../include/common/compression.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { ZSTD_c_compressionLevel, ZSTD_c_enableLongDistanceMatching, ZSTD_c_nbWorkers, ZSTD_e_continue, ZSTD_e_end, ZSTD_inBuffer, ZSTD_outBuffer, ZSTD_reset_session_only } from '../../include/zstd.ts';
import { Layout, Ptr, bare, elemAt, memcpy, sizeof, struct } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { ZSTD_CCtx_reset, ZSTD_CCtx_setParameter, ZSTD_compressBound, ZSTD_compressStream2, ZSTD_createCCtx, ZSTD_freeCCtx, ZSTD_getErrorName, ZSTD_isError } from '../../runtime/zstd.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { pg_compress_specification } from '../../include/common/compression.ts';
import type { ZSTD_CCtx } from '../../runtime/zstd.ts';

export class bbsink_zstd extends bare(bbsink) {
  compress: pg_compress_specification = null;
  cctx: ZSTD_CCtx = null;
  zstd_outBuf: ZSTD_outBuffer = new ZSTD_outBuffer();
  constructor() { super(); this.bbs_ops$v = null; this.bbs_ops$p = null; this.bbs_buffer = null; this.bbs_buffer_length = 0; this.bbs_next = null; this.bbs_state = null; }
  $copy(s: any): void { super.$copy(s); this.compress = s.compress; this.cctx = s.cctx; this.zstd_outBuf.$set(s.zstd_outBuf); }
  $clear(): void { super.$clear(); this.compress = null; this.cctx = null; this.zstd_outBuf.$zero(); }
  static at(p: bbsink_zstd, i: number): bbsink_zstd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["compress", 40, "ptr", 0], ["cctx", 48, "ptr", 0], ["zstd_outBuf", 56, "obj", 0, () => ZSTD_outBuffer]];
}

/** For error reports. */
const $c = 'basebackup_zstd.c';

// Common information for all types of sink.
// Compression options
export const bbsink_zstd_ops: bbsink_ops = struct(bbsink_ops, { begin_backup: bbsink_zstd_begin_backup, begin_archive: bbsink_zstd_begin_archive, archive_contents: bbsink_zstd_archive_contents, end_archive: bbsink_zstd_end_archive, begin_manifest: bbsink_forward_begin_manifest, manifest_contents: bbsink_zstd_manifest_contents, end_manifest: bbsink_forward_end_manifest, end_backup: bbsink_zstd_end_backup, cleanup: bbsink_zstd_cleanup });

/** Create a new basebackup sink that performs zstd compression. */
export function bbsink_zstd_new(next: bbsink, compress: pg_compress_specification): bbsink {
  let sink: bbsink_zstd = null;
  sink = new bbsink_zstd();
  sink.bbs_ops$[0] = bbsink_zstd_ops;
  sink.bbs_next = next;
  sink.compress = compress;
  return sink;
}

/** Begin backup. */
export function bbsink_zstd_begin_backup(sink: bbsink): void {
  const mysink: bbsink_zstd = sink as any as bbsink_zstd;
  let output_buffer_bound: number = 0;
  let ret: number = 0;
  const compress: pg_compress_specification = mysink.compress;
  mysink.cctx = ZSTD_createCCtx();
  if (mysink.cctx === null) {
    throw elog(21, $c, 97, 'bbsink_zstd_begin_backup')("could not create zstd compression context");
  }
  ret = ZSTD_CCtx_setParameter(mysink.cctx, ZSTD_c_compressionLevel, compress.level);
  if (ZSTD_isError(ret)) {
    throw elog(21, $c, 102, 'bbsink_zstd_begin_backup')("could not set zstd compression level to %d: %s", compress.level, ZSTD_getErrorName(ret));
  }
  if ((compress.options & PG_COMPRESSION_OPTION_WORKERS) !== 0) {
    // On older versions of libzstd, this option does not exist, and
    // trying to set it will fail. Similarly for newer versions if they
    // are compiled without threading support.
    ret = ZSTD_CCtx_setParameter(mysink.cctx, ZSTD_c_nbWorkers, compress.workers);
    if (ZSTD_isError(ret)) {
      throw ereport(21, $c, 115, 'bbsink_zstd_begin_backup')(errcode(50856066), errmsg("could not set compression worker count to %d: %s", compress.workers, ZSTD_getErrorName(ret)));
    }
  }
  if ((compress.options & PG_COMPRESSION_OPTION_LONG_DISTANCE) !== 0) {
    ret = ZSTD_CCtx_setParameter(mysink.cctx, ZSTD_c_enableLongDistanceMatching, +compress.long_distance);
    if (ZSTD_isError(ret)) {
      throw ereport(21, $c, 127, 'bbsink_zstd_begin_backup')(errcode(50856066), errmsg("could not enable long-distance mode: %s", ZSTD_getErrorName(ret)));
    }
  }
  // We need our own buffer, because we're going to pass different data to
  // the next sink than what gets passed to us.
  mysink.bbs_buffer = palloc(mysink.bbs_buffer_length);
  // Make sure that the next sink's bbs_buffer is big enough to accommodate
  // the compressed input buffer.
  output_buffer_bound = ZSTD_compressBound(mysink.bbs_buffer_length);
  // The buffer length is expected to be a multiple of BLCKSZ, so round up.
  output_buffer_bound = output_buffer_bound + BLCKSZ - output_buffer_bound % BLCKSZ;
  bbsink_begin_backup(sink.bbs_next, sink.bbs_state, output_buffer_bound | 0);
}

/** Prepare to compress the next archive. */
export function bbsink_zstd_begin_archive(sink: bbsink, archive_name: Ptr): void {
  const mysink: bbsink_zstd = sink as any as bbsink_zstd;
  let zstd_archive_name: Ptr = null;
  // At the start of each archive we reset the state to start a new
  // compression operation. The parameters are sticky and they will stick
  // around as we are resetting with option ZSTD_reset_session_only.
  ZSTD_CCtx_reset(mysink.cctx, ZSTD_reset_session_only);
  mysink.zstd_outBuf.dst = mysink.bbs_next.bbs_buffer;
  mysink.zstd_outBuf.size = mysink.bbs_next.bbs_buffer_length;
  mysink.zstd_outBuf.pos = 0;
  // Add ".zst" to the archive name.
  zstd_archive_name = psprintf("%s.zst", archive_name);
  bbsink_begin_archive(sink.bbs_next, zstd_archive_name);
  pfree(zstd_archive_name);
}

/**
 * Compress the input data to the output buffer until we run out of input
 * data. Each time the output buffer falls below the compression bound for
 * the input buffer, invoke the archive_contents() method for the next sink.
 *
 * Note that since we're compressing the input, it may very commonly happen
 * that we consume all the input data without filling the output buffer. In
 * that case, the compressed representation of the current input data won't
 * actually be sent to the next bbsink until a later call to this function,
 * or perhaps even not until bbsink_zstd_end_archive() is invoked.
 */
export function bbsink_zstd_archive_contents(sink: bbsink, len: number): void {
  const mysink: bbsink_zstd = sink as any as bbsink_zstd;
  const inBuf = new ZSTD_inBuffer();
  inBuf.src = mysink.bbs_buffer;
  inBuf.size = len;
  while (inBuf.pos < inBuf.size) {
    let yet_to_flush: number = 0;
    const max_needed: number = ZSTD_compressBound(inBuf.size - inBuf.pos);
    // If the out buffer is not left with enough space, send the output
    // buffer to the next sink, and reset it.
    if (mysink.zstd_outBuf.size - mysink.zstd_outBuf.pos < max_needed) {
      bbsink_archive_contents(mysink.bbs_next, mysink.zstd_outBuf.pos);
      mysink.zstd_outBuf.dst = mysink.bbs_next.bbs_buffer;
      mysink.zstd_outBuf.size = mysink.bbs_next.bbs_buffer_length;
      mysink.zstd_outBuf.pos = 0;
    }
    yet_to_flush = ZSTD_compressStream2(mysink.cctx, mysink.zstd_outBuf, inBuf, ZSTD_e_continue);
    if (ZSTD_isError(yet_to_flush)) {
      throw elog(21, $c, 221, 'bbsink_zstd_archive_contents')("could not compress data: %s", ZSTD_getErrorName(yet_to_flush));
    }
  }
}

/**
 * There might be some data inside zstd's internal buffers; we need to get that
 * flushed out, also end the zstd frame and then get that forwarded to the
 * successor sink as archive content.
 *
 * Then we can end processing for this archive.
 */
export function bbsink_zstd_end_archive(sink: bbsink): void {
  const mysink: bbsink_zstd = sink as any as bbsink_zstd;
  let yet_to_flush: number = 0;
  do {
    const max_needed: number = ZSTD_compressBound(0);
    // If the out buffer is not left with enough space, send the output
    // buffer to the next sink, and reset it.
    if (mysink.zstd_outBuf.size - mysink.zstd_outBuf.pos < max_needed) {
      bbsink_archive_contents(mysink.bbs_next, mysink.zstd_outBuf.pos);
      mysink.zstd_outBuf.dst = mysink.bbs_next.bbs_buffer;
      mysink.zstd_outBuf.size = mysink.bbs_next.bbs_buffer_length;
      mysink.zstd_outBuf.pos = 0;
    }
    const in_ = new ZSTD_inBuffer();
    yet_to_flush = ZSTD_compressStream2(mysink.cctx, mysink.zstd_outBuf, in_, ZSTD_e_end);
    if (ZSTD_isError(yet_to_flush)) {
      throw elog(21, $c, 264, 'bbsink_zstd_end_archive')("could not compress data: %s", ZSTD_getErrorName(yet_to_flush));
    }
  } while (yet_to_flush > 0);
  // Make sure to pass any remaining bytes to the next sink.
  if (mysink.zstd_outBuf.pos > 0) {
    bbsink_archive_contents(mysink.bbs_next, mysink.zstd_outBuf.pos);
  }
  // Pass on the information that this archive has ended.
  bbsink_forward_end_archive(sink);
}

/** Free the resources and context. */
export function bbsink_zstd_end_backup(sink: bbsink, endptr: XLogRecPtr, endtli: TimeLineID): void {
  const mysink: bbsink_zstd = sink as any as bbsink_zstd;
  // Release the context.
  if (mysink.cctx) {
    ZSTD_freeCCtx(mysink.cctx);
    mysink.cctx = null;
  }
  bbsink_forward_end_backup(sink, endptr, endtli);
}

/**
 * Manifest contents are not compressed, but we do need to copy them into
 * the successor sink's buffer, because we have our own.
 */
export function bbsink_zstd_manifest_contents(sink: bbsink, len: number): void {
  memcpy(sink.bbs_next.bbs_buffer, sink.bbs_buffer, len);
  bbsink_manifest_contents(sink.bbs_next, len);
}

/**
 * In case the backup fails, make sure we free any compression context that
 * got allocated, so that we don't leak memory.
 */
export function bbsink_zstd_cleanup(sink: bbsink): void {
  const mysink: bbsink_zstd = sink as any as bbsink_zstd;
  // Release the context if not already released.
  if (mysink.cctx) {
    ZSTD_freeCCtx(mysink.cctx);
    mysink.cctx = null;
  }
}
