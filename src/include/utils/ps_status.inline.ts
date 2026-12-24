import { set_ps_display_with_len } from '../../backend/utils/misc/ps_status.ts';
import { Ptr } from '../../runtime/c.ts';
import { strlen } from '../../runtime/libc.ts';

/**
 * set_ps_display
 *   inlined to allow strlen to be evaluated during compilation when
 *   passing string constants.
 */
export function set_ps_display(activity: Ptr): void {
  set_ps_display_with_len(activity, strlen(activity));
}
