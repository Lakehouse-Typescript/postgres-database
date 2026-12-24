// File and directory permission routines
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/common/file_perm.c
import { PG_DIR_MODE_GROUP, PG_DIR_MODE_OWNER, PG_FILE_MODE_GROUP, PG_FILE_MODE_OWNER, PG_MODE_MASK_GROUP, PG_MODE_MASK_OWNER } from '../include/common/file_perm.ts';

// Modes for creating directories and files in the data directory
export let pg_dir_create_mode: number = PG_DIR_MODE_OWNER;
export function set_pg_dir_create_mode(v: number): number { return (pg_dir_create_mode = v); }

export let pg_file_create_mode: number = PG_FILE_MODE_OWNER;
export function set_pg_file_create_mode(v: number): number { return (pg_file_create_mode = v); }

// Mode mask to pass to umask().  This is more of a preventative measure since
// all file/directory creates should be performed using the create modes above.
export let pg_mode_mask: number = PG_MODE_MASK_OWNER;
export function set_pg_mode_mask(v: number): number { return (pg_mode_mask = v); }

/**
 * Set create modes and mask to use when writing to PGDATA based on the data
 * directory mode passed.  If group read/execute are present in the mode, then
 * create modes and mask will be relaxed to allow group read/execute on all
 * newly created files and directories.
 */
export function SetDataDirectoryCreatePerm(dataDirMode: number): void {
  // If the data directory mode has group access
  if ((PG_DIR_MODE_GROUP & dataDirMode) === PG_DIR_MODE_GROUP) {
    pg_dir_create_mode = PG_DIR_MODE_GROUP;
    pg_file_create_mode = PG_FILE_MODE_GROUP;
    pg_mode_mask = PG_MODE_MASK_GROUP;
  } else {
    // Else use default permissions
    pg_dir_create_mode = PG_DIR_MODE_OWNER;
    pg_file_create_mode = PG_FILE_MODE_OWNER;
    pg_mode_mask = PG_MODE_MASK_OWNER;
  }
}
