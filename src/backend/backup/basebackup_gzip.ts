// basebackup_gzip.c
//   Basebackup sink implementing gzip compression.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_gzip.c
import { bbsink_forward_begin_manifest, bbsink_forward_end_archive, bbsink_forward_end_backup, bbsink_forward_end_manifest } from './basebackup_sink.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { psprintf } from '../../common/psprintf.ts';
import { bbsink, bbsink_ops } from '../../include/backup/basebackup_sink.ts';
import { bbsink_archive_contents, bbsink_begin_archive, bbsink_begin_backup, bbsink_manifest_contents } from '../../include/backup/basebackup_sink.inline.ts';
import { Z_DEFAULT_STRATEGY, Z_DEFLATED, Z_FINISH, Z_NO_FLUSH, Z_OK, Z_STREAM_ERROR, z_stream } from '../../include/zlib.ts';
import { Layout, Ptr, bare, elemAt, memcpy, sizeof, struct } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { deflate, deflateEnd, deflateInit2 } from '../../runtime/zlib.ts';
import type { pg_compress_specification } from '../../include/common/compression.ts';

export class bbsink_gzip extends bare(bbsink) {
  compresslevel: number = 0;
  zstream: z_stream = new z_stream();
  bytes_written: number = 0;
  zstream_initialized: boolean = false;
  constructor() { super(); this.bbs_ops$v = null; this.bbs_ops$p = null; this.bbs_buffer = null; this.bbs_buffer_length = 0; this.bbs_next = null; this.bbs_state = null; }
  $copy(s: any): void { super.$copy(s); this.compresslevel = s.compresslevel; this.zstream.$set(s.zstream); this.bytes_written = s.bytes_written; this.zstream_initialized = s.zstream_initialized; }
  $clear(): void { super.$clear(); this.compresslevel = 0; this.zstream.$zero(); this.bytes_written = 0; this.zstream_initialized = false; }
  static at(p: bbsink_gzip, i: number): bbsink_gzip { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["compresslevel", 40, "i32", 0], ["zstream", 48, "obj", 0, () => z_stream], ["bytes_written", 120, "un64", 0], ["zstream_initialized", 128, "bool", 0]];
}

/** For error reports. */
const $c = 'basebackup_gzip.c';

// Common information for all types of sink.
// Compression level.
// Compressed data stream.
// Number of bytes staged in output buffer.
// Has the zstream been initialized?
export const bbsink_gzip_ops: bbsink_ops = struct(bbsink_ops, { begin_backup: bbsink_gzip_begin_backup, begin_archive: bbsink_gzip_begin_archive, archive_contents: bbsink_gzip_archive_contents, end_archive: bbsink_gzip_end_archive, begin_manifest: bbsink_forward_begin_manifest, manifest_contents: bbsink_gzip_manifest_contents, end_manifest: bbsink_forward_end_manifest, end_backup: bbsink_forward_end_backup, cleanup: bbsink_gzip_cleanup });

/** Create a new basebackup sink that performs gzip compression. */
export function bbsink_gzip_new(next: bbsink, compress: pg_compress_specification): bbsink {
  let sink: bbsink_gzip = null;
  let compresslevel: number = 0;
  compresslevel = compress.level;
  sink = new bbsink_gzip();
  sink.bbs_ops$[0] = bbsink_gzip_ops;
  sink.bbs_next = next;
  sink.compresslevel = compresslevel;
  return sink;
}

/** Begin backup. */
export function bbsink_gzip_begin_backup(sink: bbsink): void {
  // We need our own buffer, because we're going to pass different data to
  // the next sink than what gets passed to us.
  sink.bbs_buffer = palloc(sink.bbs_buffer_length);
  // Since deflate() doesn't require the output buffer to be of any
  // particular size, we can just make it the same size as the input buffer.
  bbsink_begin_backup(sink.bbs_next, sink.bbs_state, sink.bbs_buffer_length | 0);
}

/** Prepare to compress the next archive. */
export function bbsink_gzip_begin_archive(sink: bbsink, archive_name: Ptr): void {
  const mysink: bbsink_gzip = sink as any as bbsink_gzip;
  let gz_archive_name: Ptr = null;
  const zs: z_stream = mysink.zstream;
  // Initialize compressor object.
  zs.$zero();
  zs.zalloc = gzip_palloc;
  zs.zfree = gzip_pfree;
  zs.next_out = sink.bbs_next.bbs_buffer;
  zs.avail_out = sink.bbs_next.bbs_buffer_length >>> 0;
  // We need to use deflateInit2() rather than deflateInit() here so that we
  // can request a gzip header rather than a zlib header. Otherwise, we want
  // to supply the same values that would have been used by default if we
  // had just called deflateInit().
  //
  // Per the documentation for deflateInit2, the third argument must be
  // Z_DEFLATED; the fourth argument is the number of "window bits", by
  // default 15, but adding 16 gets you a gzip header rather than a zlib
  // header; the fifth argument controls memory usage, and 8 is the default;
  // and likewise Z_DEFAULT_STRATEGY is the default for the sixth argument.
  if (deflateInit2(zs, mysink.compresslevel, Z_DEFLATED, 31, 8, Z_DEFAULT_STRATEGY) !== Z_OK) {
    throw ereport(21, $c, 145, 'bbsink_gzip_begin_archive')(errcode(2600), errmsg("could not initialize compression library"));
  }
  mysink.zstream_initialized = true;
  // Add ".gz" to the archive name. Note that the pg_basebackup -z produces
  // archives named ".tar.gz" rather than ".tgz", so we match that here.
  gz_archive_name = psprintf("%s.gz", archive_name);
  bbsink_begin_archive(sink.bbs_next, gz_archive_name);
  pfree(gz_archive_name);
}

/**
 * Compress the input data to the output buffer until we run out of input
 * data. Each time the output buffer fills up, invoke the archive_contents()
 * method for then next sink.
 *
 * Note that since we're compressing the input, it may very commonly happen
 * that we consume all the input data without filling the output buffer. In
 * that case, the compressed representation of the current input data won't
 * actually be sent to the next bbsink until a later call to this function,
 * or perhaps even not until bbsink_gzip_end_archive() is invoked.
 */
export function bbsink_gzip_archive_contents(sink: bbsink, len: number): void {
  const mysink: bbsink_gzip = sink as any as bbsink_gzip;
  const zs: z_stream = mysink.zstream;
  // Compress data from input buffer.
  zs.next_in = mysink.bbs_buffer;
  zs.avail_in = len >>> 0;
  while (zs.avail_in > 0) {
    let res: number = 0;
    // Write output data into unused portion of output buffer.
    zs.next_out = mysink.bbs_next.bbs_buffer.$add(mysink.bytes_written);
    zs.avail_out = mysink.bbs_next.bbs_buffer_length - mysink.bytes_written >>> 0;
    // Try to compress. Note that this will update zs->next_in and
    // zs->avail_in according to how much input data was consumed, and
    // zs->next_out and zs->avail_out according to how many output bytes
    // were produced.
    //
    // According to the zlib documentation, Z_STREAM_ERROR should only
    // occur if we've made a programming error, or if say there's been a
    // memory clobber; we use elog() rather than Assert() here out of an
    // abundance of caution.
    res = deflate(zs, Z_NO_FLUSH);
    if (res === Z_STREAM_ERROR) {
      throw elog(21, $c, 205, 'bbsink_gzip_archive_contents')("could not compress data: %s", zs.msg);
    }
    // Update our notion of how many bytes we've written.
    mysink.bytes_written = mysink.bbs_next.bbs_buffer_length - zs.avail_out;
    // If the output buffer is full, it's time for the next sink to
    // process the contents.
    if (mysink.bytes_written >= mysink.bbs_next.bbs_buffer_length) {
      bbsink_archive_contents(sink.bbs_next, mysink.bytes_written);
      mysink.bytes_written = 0;
    }
  }
}

/**
 * There might be some data inside zlib's internal buffers; we need to get
 * that flushed out and forwarded to the successor sink as archive content.
 *
 * Then we can end processing for this archive.
 */
export function bbsink_gzip_end_archive(sink: bbsink): void {
  const mysink: bbsink_gzip = sink as any as bbsink_gzip;
  const zs: z_stream = mysink.zstream;
  // There is no more data available.
  zs.next_in = mysink.bbs_buffer;
  zs.avail_in = 0;
  while (true) {
    let res: number = 0;
    // Write output data into unused portion of output buffer.
    zs.next_out = mysink.bbs_next.bbs_buffer.$add(mysink.bytes_written);
    zs.avail_out = mysink.bbs_next.bbs_buffer_length - mysink.bytes_written >>> 0;
    // As bbsink_gzip_archive_contents, but pass Z_FINISH since there is
    // no more input.
    res = deflate(zs, Z_FINISH);
    if (res === Z_STREAM_ERROR) {
      throw elog(21, $c, 256, 'bbsink_gzip_end_archive')("could not compress data: %s", zs.msg);
    }
    // Update our notion of how many bytes we've written.
    mysink.bytes_written = mysink.bbs_next.bbs_buffer_length - zs.avail_out;
    // Apparently we had no data in the output buffer and deflate() was
    // not able to add any. We must be done.
    if (mysink.bytes_written === 0) {
      break;
    }
    // Send whatever accumulated output bytes we have.
    bbsink_archive_contents(sink.bbs_next, mysink.bytes_written);
    mysink.bytes_written = 0;
  }
  // Release the compression resources.
  deflateEnd(zs);
  mysink.zstream_initialized = false;
  // Must also pass on the information that this archive has ended.
  bbsink_forward_end_archive(sink);
}

/**
 * Manifest contents are not compressed, but we do need to copy them into
 * the successor sink's buffer, because we have our own.
 */
export function bbsink_gzip_manifest_contents(sink: bbsink, len: number): void {
  memcpy(sink.bbs_next.bbs_buffer, sink.bbs_buffer, len);
  bbsink_manifest_contents(sink.bbs_next, len);
}

/**
 * Wrapper function to adjust the signature of palloc to match what libz
 * expects.
 */
export function gzip_palloc(opaque: any, items: number, size: number): any {
  return palloc(Math.imul(items, size) >>> 0);
}

/**
 * Wrapper function to adjust the signature of pfree to match what libz
 * expects.
 */
export function gzip_pfree(opaque: any, address: any): void {
  pfree(address);
}

/**
 * In case the backup fails, make sure we free the compression context by
 * calling deflateEnd() if needed to avoid a resource leak.
 */
export function bbsink_gzip_cleanup(sink: bbsink): void {
  const mysink: bbsink_gzip = sink as any as bbsink_gzip;
  if (mysink.zstream_initialized) {
    deflateEnd(mysink.zstream);
    mysink.zstream_initialized = false;
  }
}
