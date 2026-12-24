import type { XLogReaderState } from './xlogreader.ts';

/** Check if XLogNextRecord() has any more queued records or an error to return. */
export function XLogReaderHasQueuedRecordOrError(state_: XLogReaderState): boolean {
  return state_.decode_queue_head !== null || state_.errormsg_deferred;
}
