// basebackup_lz4.c
//   Basebackup sink implementing lz4 compression.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_lz4.c
import { bbsink_forward_begin_manifest, bbsink_forward_end_archive, bbsink_forward_end_backup, bbsink_forward_end_manifest } from './basebackup_sink.ts';
import { psprintf } from '../../common/psprintf.ts';
import { bbsink, bbsink_ops } from '../../include/backup/basebackup_sink.ts';
import { bbsink_archive_contents, bbsink_begin_archive, bbsink_begin_backup, bbsink_manifest_contents } from '../../include/backup/basebackup_sink.inline.ts';
import { LZ4F_VERSION, LZ4F_max256KB, LZ4F_preferences_t } from '../../include/lz4frame.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { Layout, Ptr, bare, elemAt, fieldBox, memcpy, sizeof, struct } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { LZ4F_compressBegin, LZ4F_compressBound, LZ4F_compressEnd, LZ4F_compressUpdate, LZ4F_createCompressionContext, LZ4F_freeCompressionContext, LZ4F_getErrorName, LZ4F_isError } from '../../runtime/lz4.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import type { pg_compress_specification } from '../../include/common/compression.ts';
import type { LZ4F_errorCode_t } from '../../include/lz4frame.ts';
import type { Arr } from '../../runtime/c.ts';
import type { LZ4F_cctx } from '../../runtime/lz4.ts';

export class bbsink_lz4 extends bare(bbsink) {
  compresslevel: number = 0;
  ctx$v: LZ4F_cctx = null;
  ctx$p: Arr<LZ4F_cctx> = null;
  get ctx(): LZ4F_cctx { const p = this.ctx$p; return p === null ? this.ctx$v : p[0]; }
  set ctx(v: LZ4F_cctx) { const p = this.ctx$p; if (p === null) this.ctx$v = v; else p[0] = v; }
  get ctx$(): Arr<LZ4F_cctx> { return (this.ctx$p ??= fieldBox(this.ctx$v, "ptr")); }
  prefs: LZ4F_preferences_t = new LZ4F_preferences_t();
  bytes_written: number = 0;
  constructor() { super(); this.bbs_ops$v = null; this.bbs_ops$p = null; this.bbs_buffer = null; this.bbs_buffer_length = 0; this.bbs_next = null; this.bbs_state = null; }
  $copy(s: any): void { super.$copy(s); this.compresslevel = s.compresslevel; this.ctx = s.ctx; this.prefs.$set(s.prefs); this.bytes_written = s.bytes_written; }
  $clear(): void { super.$clear(); this.compresslevel = 0; this.ctx = null; this.prefs.$zero(); this.bytes_written = 0; }
  static at(p: bbsink_lz4, i: number): bbsink_lz4 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["compresslevel", 40, "i32", 0], ["ctx", 48, "ptr", 0], ["prefs", 56, "obj", 0, () => LZ4F_preferences_t], ["bytes_written", 64, "un64", 0]];
}

/** For error reports. */
const $c = 'basebackup_lz4.c';

// Common information for all types of sink.
// Compression level.
// Number of bytes staged in output buffer.
export const bbsink_lz4_ops: bbsink_ops = struct(bbsink_ops, { begin_backup: bbsink_lz4_begin_backup, begin_archive: bbsink_lz4_begin_archive, archive_contents: bbsink_lz4_archive_contents, end_archive: bbsink_lz4_end_archive, begin_manifest: bbsink_forward_begin_manifest, manifest_contents: bbsink_lz4_manifest_contents, end_manifest: bbsink_forward_end_manifest, end_backup: bbsink_forward_end_backup, cleanup: bbsink_lz4_cleanup });

/** Create a new basebackup sink that performs lz4 compression. */
export function bbsink_lz4_new(next: bbsink, compress: pg_compress_specification): bbsink {
  let sink: bbsink_lz4 = null;
  let compresslevel: number = 0;
  compresslevel = compress.level;
  sink = new bbsink_lz4();
  sink.bbs_ops$[0] = bbsink_lz4_ops;
  sink.bbs_next = next;
  sink.compresslevel = compresslevel;
  return sink;
}

/** Begin backup. */
export function bbsink_lz4_begin_backup(sink: bbsink): void {
  const mysink: bbsink_lz4 = sink as any as bbsink_lz4;
  let output_buffer_bound: number = 0;
  const prefs: LZ4F_preferences_t = mysink.prefs;
  // Initialize compressor object.
  prefs.$zero();
  prefs.blockSizeID = LZ4F_max256KB;
  prefs.compressionLevel = mysink.compresslevel;
  // We need our own buffer, because we're going to pass different data to
  // the next sink than what gets passed to us.
  mysink.bbs_buffer = palloc(mysink.bbs_buffer_length);
  // Since LZ4F_compressUpdate() requires the output buffer of size equal or
  // greater than that of LZ4F_compressBound(), make sure we have the next
  // sink's bbs_buffer of length that can accommodate the compressed input
  // buffer.
  output_buffer_bound = LZ4F_compressBound(mysink.bbs_buffer_length, mysink.prefs);
  // The buffer length is expected to be a multiple of BLCKSZ, so round up.
  output_buffer_bound = output_buffer_bound + BLCKSZ - output_buffer_bound % BLCKSZ;
  bbsink_begin_backup(sink.bbs_next, sink.bbs_state, output_buffer_bound | 0);
}

/** Prepare to compress the next archive. */
export function bbsink_lz4_begin_archive(sink: bbsink, archive_name: Ptr): void {
  const mysink: bbsink_lz4 = sink as any as bbsink_lz4;
  let lz4_archive_name: Ptr = null;
  let ctxError: LZ4F_errorCode_t = 0;
  let headerSize: number = 0;
  ctxError = LZ4F_createCompressionContext(mysink.ctx$, LZ4F_VERSION);
  if (LZ4F_isError(ctxError)) {
    throw elog(21, $c, 141, 'bbsink_lz4_begin_archive')("could not create lz4 compression context: %s", LZ4F_getErrorName(ctxError));
  }
  // First of all write the frame header to destination buffer.
  headerSize = LZ4F_compressBegin(mysink.ctx, mysink.bbs_next.bbs_buffer, mysink.bbs_next.bbs_buffer_length, mysink.prefs);
  if (LZ4F_isError(headerSize)) {
    throw elog(21, $c, 151, 'bbsink_lz4_begin_archive')("could not write lz4 header: %s", LZ4F_getErrorName(headerSize));
  }
  // We need to write the compressed data after the header in the output
  // buffer. So, make sure to update the notion of bytes written to output
  // buffer.
  mysink.bytes_written += headerSize;
  // Add ".lz4" to the archive name.
  lz4_archive_name = psprintf("%s.lz4", archive_name);
  bbsink_begin_archive(sink.bbs_next, lz4_archive_name);
  pfree(lz4_archive_name);
}

/**
 * Compress the input data to the output buffer until we run out of input
 * data. Each time the output buffer falls below the compression bound for
 * the input buffer, invoke the archive_contents() method for then next sink.
 *
 * Note that since we're compressing the input, it may very commonly happen
 * that we consume all the input data without filling the output buffer. In
 * that case, the compressed representation of the current input data won't
 * actually be sent to the next bbsink until a later call to this function,
 * or perhaps even not until bbsink_lz4_end_archive() is invoked.
 */
export function bbsink_lz4_archive_contents(sink: bbsink, avail_in: number): void {
  const mysink: bbsink_lz4 = sink as any as bbsink_lz4;
  let compressedSize: number = 0;
  let avail_in_bound: number = 0;
  avail_in_bound = LZ4F_compressBound(avail_in, mysink.prefs);
  // If the number of available bytes has fallen below the value computed by
  // LZ4F_compressBound(), ask the next sink to process the data so that we
  // can empty the buffer.
  if (mysink.bbs_next.bbs_buffer_length - mysink.bytes_written < avail_in_bound) {
    bbsink_archive_contents(sink.bbs_next, mysink.bytes_written);
    mysink.bytes_written = 0;
  }
  // Compress the input buffer and write it into the output buffer.
  compressedSize = LZ4F_compressUpdate(mysink.ctx, mysink.bbs_next.bbs_buffer.$add(mysink.bytes_written), mysink.bbs_next.bbs_buffer_length - mysink.bytes_written, mysink.bbs_buffer, avail_in, null);
  if (LZ4F_isError(compressedSize)) {
    throw elog(21, $c, 211, 'bbsink_lz4_archive_contents')("could not compress data: %s", LZ4F_getErrorName(compressedSize));
  }
  // Update our notion of how many bytes we've written into output buffer.
  mysink.bytes_written += compressedSize;
}

/**
 * There might be some data inside lz4's internal buffers; we need to get
 * that flushed out and also finalize the lz4 frame and then get that forwarded
 * to the successor sink as archive content.
 *
 * Then we can end processing for this archive.
 */
export function bbsink_lz4_end_archive(sink: bbsink): void {
  const mysink: bbsink_lz4 = sink as any as bbsink_lz4;
  let compressedSize: number = 0;
  let lz4_footer_bound: number = 0;
  lz4_footer_bound = LZ4F_compressBound(0, mysink.prefs);
  if (mysink.bbs_next.bbs_buffer_length - mysink.bytes_written < lz4_footer_bound) {
    bbsink_archive_contents(sink.bbs_next, mysink.bytes_written);
    mysink.bytes_written = 0;
  }
  compressedSize = LZ4F_compressEnd(mysink.ctx, mysink.bbs_next.bbs_buffer.$add(mysink.bytes_written), mysink.bbs_next.bbs_buffer_length - mysink.bytes_written, null);
  if (LZ4F_isError(compressedSize)) {
    throw elog(21, $c, 251, 'bbsink_lz4_end_archive')("could not end lz4 compression: %s", LZ4F_getErrorName(compressedSize));
  }
  // Update our notion of how many bytes we've written.
  mysink.bytes_written += compressedSize;
  // Send whatever accumulated output bytes we have.
  bbsink_archive_contents(sink.bbs_next, mysink.bytes_written);
  mysink.bytes_written = 0;
  // Release the resources.
  LZ4F_freeCompressionContext(mysink.ctx);
  mysink.ctx = null;
  // Pass on the information that this archive has ended.
  bbsink_forward_end_archive(sink);
}

/**
 * Manifest contents are not compressed, but we do need to copy them into
 * the successor sink's buffer, because we have our own.
 */
export function bbsink_lz4_manifest_contents(sink: bbsink, len: number): void {
  memcpy(sink.bbs_next.bbs_buffer, sink.bbs_buffer, len);
  bbsink_manifest_contents(sink.bbs_next, len);
}

/**
 * In case the backup fails, make sure we free the compression context by
 * calling LZ4F_freeCompressionContext() if needed to avoid memory leak.
 */
export function bbsink_lz4_cleanup(sink: bbsink): void {
  const mysink: bbsink_lz4 = sink as any as bbsink_lz4;
  if (mysink.ctx) {
    LZ4F_freeCompressionContext(mysink.ctx);
    mysink.ctx = null;
  }
}
