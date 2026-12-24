import { Ptr } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from '../access/xlogdefs.ts';
import type { bbsink, bbsink_state } from './basebackup_sink.ts';

/** Begin a backup. */
export function bbsink_begin_backup(sink: bbsink, state_: bbsink_state, buffer_length: number): void {
  sink.bbs_state = state_;
  sink.bbs_buffer_length = buffer_length;
  sink.bbs_ops.begin_backup(sink);
}

/** Begin an archive. */
export function bbsink_begin_archive(sink: bbsink, archive_name: Ptr): void {
  sink.bbs_ops.begin_archive(sink, archive_name);
}

/** Process some of the contents of an archive. */
export function bbsink_archive_contents(sink: bbsink, len: number): void {
  sink.bbs_ops.archive_contents(sink, len);
}

/** Finish an archive. */
export function bbsink_end_archive(sink: bbsink): void {
  sink.bbs_ops.end_archive(sink);
}

/** Begin the backup manifest. */
export function bbsink_begin_manifest(sink: bbsink): void {
  sink.bbs_ops.begin_manifest(sink);
}

/** Process some of the manifest contents. */
export function bbsink_manifest_contents(sink: bbsink, len: number): void {
  sink.bbs_ops.manifest_contents(sink, len);
}

/** Finish the backup manifest. */
export function bbsink_end_manifest(sink: bbsink): void {
  sink.bbs_ops.end_manifest(sink);
}

/** Finish a backup. */
export function bbsink_end_backup(sink: bbsink, endptr: XLogRecPtr, endtli: TimeLineID): void {
  sink.bbs_ops.end_backup(sink, endptr, endtli);
}

/** Release resources before destruction. */
export function bbsink_cleanup(sink: bbsink): void {
  sink.bbs_ops.cleanup(sink);
}
