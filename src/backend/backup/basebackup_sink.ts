// basebackup_sink.c
//   Default implementations for bbsink (basebackup sink) callbacks.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// src/backend/backup/basebackup_sink.c
import { bbsink_archive_contents, bbsink_begin_archive, bbsink_begin_backup, bbsink_begin_manifest, bbsink_cleanup, bbsink_end_archive, bbsink_end_backup, bbsink_end_manifest, bbsink_manifest_contents } from '../../include/backup/basebackup_sink.inline.ts';
import { Ptr } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { bbsink } from '../../include/backup/basebackup_sink.ts';

/**
 * Forward begin_backup callback.
 *
 * Only use this implementation if you want the bbsink you're implementing to
 * share a buffer with the successor bbsink.
 */
export function bbsink_forward_begin_backup(sink: bbsink): void {
  bbsink_begin_backup(sink.bbs_next, sink.bbs_state, sink.bbs_buffer_length | 0);
  sink.bbs_buffer = sink.bbs_next.bbs_buffer;
}

/** Forward begin_archive callback. */
export function bbsink_forward_begin_archive(sink: bbsink, archive_name: Ptr): void {
  bbsink_begin_archive(sink.bbs_next, archive_name);
}

/**
 * Forward archive_contents callback.
 *
 * Code that wants to use this should initialize its own bbs_buffer and
 * bbs_buffer_length fields to the values from the successor sink. In cases
 * where the buffer isn't shared, the data needs to be copied before forwarding
 * the callback. We don't do try to do that here, because there's really no
 * reason to have separately allocated buffers containing the same identical
 * data.
 */
export function bbsink_forward_archive_contents(sink: bbsink, len: number): void {
  bbsink_archive_contents(sink.bbs_next, len);
}

/** Forward end_archive callback. */
export function bbsink_forward_end_archive(sink: bbsink): void {
  bbsink_end_archive(sink.bbs_next);
}

/** Forward begin_manifest callback. */
export function bbsink_forward_begin_manifest(sink: bbsink): void {
  bbsink_begin_manifest(sink.bbs_next);
}

/**
 * Forward manifest_contents callback.
 *
 * As with the archive_contents callback, it's expected that the buffer is
 * shared.
 */
export function bbsink_forward_manifest_contents(sink: bbsink, len: number): void {
  bbsink_manifest_contents(sink.bbs_next, len);
}

/** Forward end_manifest callback. */
export function bbsink_forward_end_manifest(sink: bbsink): void {
  bbsink_end_manifest(sink.bbs_next);
}

/** Forward end_backup callback. */
export function bbsink_forward_end_backup(sink: bbsink, endptr: XLogRecPtr, endtli: TimeLineID): void {
  bbsink_end_backup(sink.bbs_next, endptr, endtli);
}

/** Forward cleanup callback. */
export function bbsink_forward_cleanup(sink: bbsink): void {
  bbsink_cleanup(sink.bbs_next);
}
