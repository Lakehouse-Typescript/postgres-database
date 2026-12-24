// dsm_impl.c
//   manage dynamic shared memory segments
//
// This file provides low-level APIs for creating and destroying shared
// memory segments using several different possible techniques.  We refer
// to these segments as dynamic because they can be created, altered, and
// destroyed at any point during the server life cycle.  This is unlike
// the main shared memory segment, of which there is always exactly one
// and which is always mapped at a fixed address in every PostgreSQL
// background process.
//
// Because not all systems provide the same primitives in this area, nor
// do all primitives behave the same way on all systems, we provide
// several implementations of this facility.  Many systems implement
// POSIX shared memory (shm_open etc.), which is well-suited to our needs
// in this area, with the exception that shared memory identifiers live
// in a flat system-wide namespace, raising the uncomfortable prospect of
// name collisions with other processes (including other copies of
// PostgreSQL) running on the same system.  Some systems only support
// the older System V shared memory interface (shmget etc.) which is
// also usable; however, the default allocation limits are often quite
// small, and the namespace is even more restricted.
//
// We also provide an mmap-based shared memory implementation.  This may
// be useful on systems that provide shared memory via a special-purpose
// filesystem; by opting for this implementation, the user can even
// control precisely where their shared memory segments are placed.  It
// can also be used as a fallback for systems where shm_open and shmget
// are not available or can't be used for some reason.  Of course,
// mapping a file residing on an actual spinning disk is a fairly poor
// approximation for shared memory because writeback may hurt performance
// substantially, but there should be few systems where we must make do
// with such poor tools.
//
// As ever, Windows requires its own implementation.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/ipc/dsm_impl.c
import { DEFAULT_DYNAMIC_SHARED_MEMORY_TYPE, DSM_IMPL_MMAP, DSM_IMPL_POSIX, DSM_IMPL_SYSV } from '../../../include/storage/dsm_impl.ts';
import { config_enum_entry } from '../../../include/utils/guc.ts';
import { $, structArray } from '../../../runtime/c.ts';

export const ZBUFFER_SIZE = 8192;
export const dynamic_shared_memory_options: config_enum_entry[] = structArray(config_enum_entry, 4, [{ name: $("posix"), val: DSM_IMPL_POSIX, hidden: false }, { name: $("sysv"), val: DSM_IMPL_SYSV, hidden: false }, { name: $("mmap"), val: DSM_IMPL_MMAP, hidden: false }, { name: null, val: 0, hidden: false }]);

// Implementation selector.
export let dynamic_shared_memory_type: number = DEFAULT_DYNAMIC_SHARED_MEMORY_TYPE;
export function set_dynamic_shared_memory_type(v: number): number { return (dynamic_shared_memory_type = v); }

// Amount of space reserved for DSM segments in the main area.
export let min_dynamic_shared_memory: number = 0;
export function set_min_dynamic_shared_memory(v: number): number { return (min_dynamic_shared_memory = v); }
