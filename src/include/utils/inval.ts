import { Datum } from '../../runtime/c.ts';
import type { SysCacheIdentifier } from '../catalog/syscache_ids.ts';
import type { Oid } from '../postgres_ext.ts';

export const DEFAULT_DEBUG_DISCARD_CACHES = 0;
export const MIN_DEBUG_DISCARD_CACHES = 0;
export const MAX_DEBUG_DISCARD_CACHES = 0;
export type SyscacheCallbackFunction = (a0: Datum, a1: SysCacheIdentifier, a2: number) => void;
export type RelcacheCallbackFunction = (a0: Datum, a1: Oid) => void;
export type RelSyncCallbackFunction = (a0: Datum, a1: Oid) => void;
