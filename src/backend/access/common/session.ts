// session.c
//   Encapsulation of user session.
//
// This is intended to contain data that needs to be shared between backends
// performing work for a client session.  In particular such a session is
// shared between the leader and worker processes for parallel queries.  At
// some later point it might also become useful infrastructure for separating
// backends from client connections, e.g. for the purpose of pooling.
//
// Currently this infrastructure is used to share:
// - typemod registry for ephemeral row-types, i.e. BlessTupleDesc etc.
//
// Portions Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// src/backend/access/common/session.c
import { dsm_attach, dsm_create, dsm_detach, dsm_pin_mapping, dsm_segment_address, dsm_segment_handle } from '../../storage/ipc/dsm.ts';
import { shm_toc_allocate, shm_toc_attach, shm_toc_create, shm_toc_estimate, shm_toc_insert, shm_toc_lookup } from '../../storage/ipc/shm_toc.ts';
import { SharedRecordTypmodRegistry, SharedRecordTypmodRegistryAttach, SharedRecordTypmodRegistryEstimate, SharedRecordTypmodRegistryInit } from '../../utils/cache/typcache.ts';
import { dsa_attach_in_place, dsa_create_in_place_ext, dsa_detach, dsa_pin_mapping } from '../../utils/mmgr/dsa.ts';
import { TopMemoryContext, add_size } from '../../utils/mmgr/mcxt.ts';
import { Session } from '../../../include/access/session.ts';
import { DSM_CREATE_NULL_IF_MAXSEGMENTS } from '../../../include/storage/dsm.ts';
import { DSM_HANDLE_INVALID } from '../../../include/storage/dsm_impl.ts';
import { LWTRANCHE_PER_SESSION_DSA } from '../../../include/storage/lwlock.ts';
import { shm_toc_estimator } from '../../../include/storage/shm_toc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { alignDown } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { shm_toc } from '../../storage/ipc/shm_toc.ts';
import type { dsa_area } from '../../utils/mmgr/dsa.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { dsm_handle } from '../../../include/storage/dsm_impl.ts';

export const SESSION_MAGIC = 2880502729;
export const SESSION_DSA_SIZE = 196608;
export const SESSION_KEY_DSA = 18446744073709486081n;
export const SESSION_KEY_RECORD_TYPMOD_REGISTRY = 18446744073709486082n;

/** For error reports. */
const $c = 'session.c';

// Magic number for per-session DSM TOC.
// We want to create a DSA area to store shared state that has the same
// lifetime as a session.  So far, it's only used to hold the shared record
// type registry.  We don't want it to have to create any DSM segments just
// yet in common cases, so we'll give it enough space to hold a very small
// SharedRecordTypmodRegistry.
// Magic numbers for state sharing in the per-session DSM area.
// This backend's current session.
export let CurrentSession: Session = null;
export function set_CurrentSession(v: Session): Session { return (CurrentSession = v); }

/** Set up CurrentSession to point to an empty Session object. */
export function InitializeSession(): void {
  CurrentSession = new Session();
}

/**
 * Initialize the per-session DSM segment if it isn't already initialized, and
 * return its handle so that worker processes can attach to it.
 *
 * Unlike the per-context DSM segment, this segment and its contents are
 * reused for future parallel queries.
 *
 * Return DSM_HANDLE_INVALID if a segment can't be allocated due to lack of
 * resources.
 */
export function GetSessionDsmHandle(): dsm_handle {
  let toc: shm_toc = null;
  let seg: dsm_segment = null;
  let typmod_registry_size: number = 0;
  let size: number = 0;
  let dsa_space: any = null;
  let typmod_registry_space: any = null;
  let dsa: dsa_area = null;
  let old_context: MemoryContextData = null;
  // If we have already created a session-scope DSM segment in this backend,
  // return its handle.  The same segment will be used for the rest of this
  // backend's lifetime.
  if (CurrentSession.segment !== null) {
    return dsm_segment_handle(CurrentSession.segment);
  }
  // Otherwise, prepare to set one up.
  old_context = MemoryContextSwitchTo(TopMemoryContext);
  const estimator = shm_toc_estimator.alloc();
  estimator.space_for_chunks = 0, estimator.number_of_keys = 0;
  // Estimate space for the per-session DSA area.
  estimator.number_of_keys = add_size(estimator.number_of_keys, 1);
  estimator.space_for_chunks = add_size(estimator.space_for_chunks, 196608);
  // Estimate space for the per-session record typmod registry.
  typmod_registry_size = SharedRecordTypmodRegistryEstimate();
  estimator.number_of_keys = add_size(estimator.number_of_keys, 1);
  estimator.space_for_chunks = add_size(estimator.space_for_chunks, alignDown(typmod_registry_size + 31, 32));
  // Set up segment and TOC.
  size = shm_toc_estimate(estimator);
  seg = dsm_create(size, DSM_CREATE_NULL_IF_MAXSEGMENTS);
  if (seg === null) {
    MemoryContextSwitchTo(old_context);
    return DSM_HANDLE_INVALID;
  }
  toc = shm_toc_create(2880502729n, dsm_segment_address(seg), size);
  // Create per-session DSA area.
  dsa_space = shm_toc_allocate(toc, SESSION_DSA_SIZE);
  dsa = dsa_create_in_place_ext(dsa_space, 0x30000, LWTRANCHE_PER_SESSION_DSA, seg, 1048576, 134217728);
  shm_toc_insert(toc, SESSION_KEY_DSA, dsa_space);
  // Create session-scoped shared record typmod registry.
  typmod_registry_space = shm_toc_allocate(toc, typmod_registry_size);
  SharedRecordTypmodRegistryInit(SharedRecordTypmodRegistry.of(typmod_registry_space), seg, dsa);
  shm_toc_insert(toc, SESSION_KEY_RECORD_TYPMOD_REGISTRY, typmod_registry_space);
  // If we got this far, we can pin the shared memory so it stays mapped for
  // the rest of this backend's life.  If we don't make it this far, cleanup
  // callbacks for anything we installed above (ie currently
  // SharedRecordTypmodRegistry) will run when the DSM segment is detached
  // by CurrentResourceOwner so we aren't left with a broken CurrentSession.
  dsm_pin_mapping(seg);
  dsa_pin_mapping(dsa);
  // Make segment and area available via CurrentSession.
  CurrentSession.segment = seg;
  CurrentSession.area = dsa;
  MemoryContextSwitchTo(old_context);
  return dsm_segment_handle(seg);
}

/** Attach to a per-session DSM segment provided by a parallel leader. */
export function AttachSession(handle: dsm_handle): void {
  let seg: dsm_segment = null;
  let toc: shm_toc = null;
  let dsa_space: any = null;
  let typmod_registry_space: any = null;
  let dsa: dsa_area = null;
  let old_context: MemoryContextData = null;
  old_context = MemoryContextSwitchTo(TopMemoryContext);
  // Attach to the DSM segment.
  seg = dsm_attach(handle);
  if (seg === null) {
    throw elog(21, $c, 169, 'AttachSession')("could not attach to per-session DSM segment");
  }
  toc = shm_toc_attach(2880502729n, dsm_segment_address(seg));
  // Attach to the DSA area.
  dsa_space = shm_toc_lookup(toc, SESSION_KEY_DSA, false);
  dsa = dsa_attach_in_place(dsa_space, seg);
  // Make them available via the current session.
  CurrentSession.segment = seg;
  CurrentSession.area = dsa;
  // Attach to the shared record typmod registry.
  typmod_registry_space = shm_toc_lookup(toc, SESSION_KEY_RECORD_TYPMOD_REGISTRY, false);
  SharedRecordTypmodRegistryAttach(SharedRecordTypmodRegistry.of(typmod_registry_space));
  // Remain attached until end of backend or DetachSession().
  dsm_pin_mapping(seg);
  dsa_pin_mapping(dsa);
  MemoryContextSwitchTo(old_context);
}

/**
 * Detach from the current session DSM segment.  It's not strictly necessary
 * to do this explicitly since we'll detach automatically at backend exit, but
 * if we ever reuse parallel workers it will become important for workers to
 * detach from one session before attaching to another.  Note that this runs
 * detach hooks.
 */
export function DetachSession(): void {
  // Runs detach hooks.
  dsm_detach(CurrentSession.segment);
  CurrentSession.segment = null;
  dsa_detach(CurrentSession.area);
  CurrentSession.area = null;
}
