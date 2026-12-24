import { compute_query_id, query_id_enabled } from '../../backend/nodes/queryjumblefuncs.ts';
import { COMPUTE_QUERY_ID_OFF, COMPUTE_QUERY_ID_ON } from './queryjumble.ts';

/**
 * Returns whether query identifier computation has been enabled, either
 * directly in the GUC or by a module when the setting is 'auto'.
 */
export function IsQueryIdEnabled(): boolean {
  if (compute_query_id === COMPUTE_QUERY_ID_OFF) {
    return false;
  }
  if (compute_query_id === COMPUTE_QUERY_ID_ON) {
    return true;
  }
  return query_id_enabled;
}
