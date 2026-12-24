import { my_wait_event_info } from '../../backend/utils/activity/wait_event.ts';

/**
 * pgstat_report_wait_start() -
 *
 * Called from places where server process needs to wait.  This is called
 * to report wait event information.  The wait information is stored
 * as 4-bytes where first byte represents the wait event class (type of
 * wait, for different types of wait, refer WaitClass) and the next
 * 3-bytes represent the actual wait event.  Currently 2-bytes are used
 * for wait event which is sufficient for current usage, 1-byte is
 * reserved for future usage.
 *
 * Historically we used to make this reporting conditional on
 * pgstat_track_activities, but the check for that seems to add more cost
 * than it saves.
 *
 * my_wait_event_info initially points to local memory, making it safe to
 * call this before MyProc has been initialized.
 */
export function pgstat_report_wait_start(wait_event_info: number): void {
  my_wait_event_info[0] = wait_event_info;
}

/**
 * pgstat_report_wait_end() -
 *
 * Called to report end of a wait.
 */
export function pgstat_report_wait_end(): void {
  my_wait_event_info[0] = 0;
}
