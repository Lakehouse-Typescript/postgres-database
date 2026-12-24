// parse_manifest.c
//   Parse a backup manifest in JSON format.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/common/parse_manifest.c
import { pg_checksum_parse_type } from './checksum_helper.ts';
import { pg_cryptohash_create, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from './cryptohash.ts';
import { freeJsonLexContext, json_errdetail, makeJsonLexContextCstringLen, makeJsonLexContextIncremental, pg_parse_json, pg_parse_json_incremental } from './jsonapi.ts';
import { CHECKSUM_TYPE_NONE } from '../include/common/checksum_helper.ts';
import { PG_SHA256 } from '../include/common/cryptohash.ts';
import { JSON_INCOMPLETE, JSON_SUCCESS, JsonLexContext, JsonSemAction } from '../include/common/jsonapi.ts';
import { PG_SHA256_DIGEST_LENGTH } from '../include/common/sha2.ts';
import { PG_UTF8 } from '../include/mb/pg_wchar.ts';
import { $, Arr, Layout, Ptr, Struct, bare, elemAt, memcmp, newBytes, sizeof } from '../runtime/c.ts';
import { strcmp, strlen, strtol, strtoll, strtoul, strtoull } from '../runtime/libc.ts';
import { palloc, pfree } from '../runtime/memory.ts';
import { sscanf } from '../runtime/printf.ts';
import { abort } from '../runtime/process.ts';
import type { pg_cryptohash_ctx } from './cryptohash.ts';
import type { TimeLineID, XLogRecPtr } from '../include/access/xlogdefs.ts';
import type { pg_checksum_type } from '../include/common/checksum_helper.ts';
import type { JsonParseErrorType, JsonTokenType } from '../include/common/jsonapi.ts';
import type { JsonManifestParseContext } from '../include/common/parse_manifest.ts';

/** Semantic states for JSON manifest parsing. */

export const JM_EXPECT_TOPLEVEL_START: number = 0;
export const JM_EXPECT_TOPLEVEL_END: number = 1;
export const JM_EXPECT_TOPLEVEL_FIELD: number = 2;
export const JM_EXPECT_VERSION_VALUE: number = 3;
export const JM_EXPECT_SYSTEM_IDENTIFIER_VALUE: number = 4;
export const JM_EXPECT_FILES_START: number = 5;
export const JM_EXPECT_FILES_NEXT: number = 6;
export const JM_EXPECT_THIS_FILE_FIELD: number = 7;
export const JM_EXPECT_THIS_FILE_VALUE: number = 8;
export const JM_EXPECT_WAL_RANGES_START: number = 9;
export const JM_EXPECT_WAL_RANGES_NEXT: number = 10;
export const JM_EXPECT_THIS_WAL_RANGE_FIELD: number = 11;
export const JM_EXPECT_THIS_WAL_RANGE_VALUE: number = 12;
export const JM_EXPECT_MANIFEST_CHECKSUM_VALUE: number = 13;
export const JM_EXPECT_EOF: number = 14;

/** Possible fields for one file as described by the manifest. */

export const JMFF_PATH: number = 0;
export const JMFF_ENCODED_PATH: number = 1;
export const JMFF_SIZE: number = 2;
export const JMFF_LAST_MODIFIED: number = 3;
export const JMFF_CHECKSUM_ALGORITHM: number = 4;
export const JMFF_CHECKSUM: number = 5;

/** Possible fields for one file as described by the manifest. */

export const JMWRF_TIMELINE: number = 0;
export const JMWRF_START_LSN: number = 1;
export const JMWRF_END_LSN: number = 2;

export type JsonManifestSemanticState = number;

export type JsonManifestFileField = number;

export type JsonManifestWALRangeField = number;

/** Internal state used while decoding the JSON-format backup manifest. */
export class JsonManifestParseState extends Struct {
  context: JsonManifestParseContext = null;
  state: number = 0;
  file_field: number = 0;
  pathname: Ptr = null;
  encoded_pathname: Ptr = null;
  size: Ptr = null;
  algorithm: Ptr = null;
  checksum_algorithm: pg_checksum_type = 0;
  checksum: Ptr = null;
  wal_range_field: number = 0;
  timeline: Ptr = null;
  start_lsn: Ptr = null;
  end_lsn: Ptr = null;
  saw_version_field: boolean = false;
  manifest_version: Ptr = null;
  manifest_system_identifier: Ptr = null;
  manifest_checksum: Ptr = null;
  $copy(s: any): void { this.context = s.context; this.state = s.state; this.file_field = s.file_field; this.pathname = s.pathname; this.encoded_pathname = s.encoded_pathname; this.size = s.size; this.algorithm = s.algorithm; this.checksum_algorithm = s.checksum_algorithm; this.checksum = s.checksum; this.wal_range_field = s.wal_range_field; this.timeline = s.timeline; this.start_lsn = s.start_lsn; this.end_lsn = s.end_lsn; this.saw_version_field = s.saw_version_field; this.manifest_version = s.manifest_version; this.manifest_system_identifier = s.manifest_system_identifier; this.manifest_checksum = s.manifest_checksum; }
  $clear(): void { this.context = null; this.state = 0; this.file_field = 0; this.pathname = null; this.encoded_pathname = null; this.size = null; this.algorithm = null; this.checksum_algorithm = 0; this.checksum = null; this.wal_range_field = 0; this.timeline = null; this.start_lsn = null; this.end_lsn = null; this.saw_version_field = false; this.manifest_version = null; this.manifest_system_identifier = null; this.manifest_checksum = null; }
  static at(p: JsonManifestParseState, i: number): JsonManifestParseState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["context", 0, "ptr", 0], ["state", 8, "e32", 0], ["file_field", 12, "e32", 0], ["pathname", 16, "ptr", 0], ["encoded_pathname", 24, "ptr", 0], ["size", 32, "ptr", 0], ["algorithm", 40, "ptr", 0], ["checksum_algorithm", 48, "e32", 0], ["checksum", 56, "ptr", 0], ["wal_range_field", 64, "e32", 0], ["timeline", 72, "ptr", 0], ["start_lsn", 80, "ptr", 0], ["end_lsn", 88, "ptr", 0], ["saw_version_field", 96, "bool", 0], ["manifest_version", 104, "ptr", 0], ["manifest_system_identifier", 112, "ptr", 0], ["manifest_checksum", 120, "ptr", 0]];
}

/** typedef appears in parse_manifest.h */
export class JsonManifestParseIncrementalState extends bare(JsonLexContext) {
  sem: JsonSemAction = new JsonSemAction();
  manifest_ctx: pg_cryptohash_ctx = null;
  constructor() { super(); this.input = null; this.input_length = 0; this.input_encoding = 0; this.token_start = null; this.token_terminator = null; this.prev_token_terminator = null; this.incremental = false; this.token_type = 0; this.lex_level = 0; this.flags = 0; this.line_number = 0; this.line_start = null; this.pstack = null; this.inc_state = null; this.need_escapes = false; this.strval = null; this.errormsg = null; }
  $copy(s: any): void { super.$copy(s); this.sem.$set(s.sem); this.manifest_ctx = s.manifest_ctx; }
  $clear(): void { super.$clear(); this.sem.$zero(); this.manifest_ctx = null; }
  static at(p: JsonManifestParseIncrementalState, i: number): JsonManifestParseIncrementalState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 208;
  static $layout: Layout = [["sem", 120, "obj", 0, () => JsonSemAction], ["manifest_ctx", 200, "ptr", 0]];
}

// Semantic states for JSON manifest parsing.

// Possible fields for one file as described by the manifest.

// Possible fields for one file as described by the manifest.

// Internal state used while decoding the JSON-format backup manifest.

// These fields are used for parsing objects in the list of files.

// These fields are used for parsing objects in the list of WAL ranges.

// Miscellaneous other stuff.

// typedef appears in parse_manifest.h

/** Set up for incremental parsing of the manifest. */
export function json_parse_manifest_incremental_init(context: JsonManifestParseContext): JsonManifestParseIncrementalState {
  let incstate: JsonManifestParseIncrementalState = null;
  let parse: JsonManifestParseState = null;
  let manifest_ctx: pg_cryptohash_ctx = null;
  incstate = new JsonManifestParseIncrementalState();
  parse = new JsonManifestParseState();
  parse.context = context;
  parse.state = JM_EXPECT_TOPLEVEL_START;
  parse.saw_version_field = false;
  makeJsonLexContextIncremental(incstate, PG_UTF8, true);
  incstate.sem.semstate = parse;
  incstate.sem.object_start = json_manifest_object_start;
  incstate.sem.object_end = json_manifest_object_end;
  incstate.sem.array_start = json_manifest_array_start;
  incstate.sem.array_end = json_manifest_array_end;
  incstate.sem.object_field_start = json_manifest_object_field_start;
  incstate.sem.object_field_end = null;
  incstate.sem.array_element_start = null;
  incstate.sem.array_element_end = null;
  incstate.sem.scalar = json_manifest_scalar;
  manifest_ctx = pg_cryptohash_create(PG_SHA256);
  if (manifest_ctx === null) {
    context.error_cb(context, "out of memory");
  }
  if (pg_cryptohash_init(manifest_ctx) < 0) {
    context.error_cb(context, "could not initialize checksum of manifest");
  }
  incstate.manifest_ctx = manifest_ctx;
  return incstate;
}

/** Free an incremental state object and its contents. */
export function json_parse_manifest_incremental_shutdown(incstate: JsonManifestParseIncrementalState): void {
  pfree(incstate.sem.semstate);
  freeJsonLexContext(incstate);
  // incstate->manifest_ctx has already been freed
  pfree(incstate);
}

/**
 * parse the manifest in pieces.
 *
 * The caller must ensure that the final piece contains the final lines
 * with the complete checksum.
 */
export function json_parse_manifest_incremental_chunk(incstate: JsonManifestParseIncrementalState, chunk: Ptr, size: number, is_last: boolean): void {
  let res: JsonParseErrorType = 0;
  let expected: JsonParseErrorType = 0;
  const parse: JsonManifestParseState = incstate.sem.semstate;
  const context: JsonManifestParseContext = parse.context;
  res = pg_parse_json_incremental(incstate, incstate.sem, chunk, size, is_last);
  expected = (is_last ? JSON_SUCCESS : JSON_INCOMPLETE) >>> 0;
  if (res !== expected) {
    json_manifest_parse_failure(context, json_errdetail(res, incstate));
  }
  if (is_last && parse.state !== JM_EXPECT_EOF) {
    json_manifest_parse_failure(context, $("manifest ended unexpectedly"));
  }
  if (!is_last) {
    if (pg_cryptohash_update(incstate.manifest_ctx, chunk, size) < 0) {
      context.error_cb(context, "could not update checksum of manifest");
    }
  } else {
    verify_manifest_checksum(parse, chunk, size, incstate.manifest_ctx);
  }
}

/**
 * Main entrypoint to parse a JSON-format backup manifest.
 *
 * Caller should set up the parsing context and then invoke this function.
 * For each file whose information is extracted from the manifest,
 * context->per_file_cb is invoked.  In case of trouble, context->error_cb is
 * invoked and is expected not to return.
 */
export function json_parse_manifest(context: JsonManifestParseContext, buffer: Ptr, size: number): void {
  let lex: JsonLexContext = null;
  let json_error: JsonParseErrorType = 0;
  const parse = new JsonManifestParseState();
  // Set up our private parsing context.
  parse.context = context;
  parse.state = JM_EXPECT_TOPLEVEL_START;
  parse.saw_version_field = false;
  // Create a JSON lexing context.
  lex = makeJsonLexContextCstringLen(null, buffer, size, PG_UTF8, true);
  const sem = new JsonSemAction();
  // Set up semantic actions.
  sem.semstate = parse;
  sem.object_start = json_manifest_object_start;
  sem.object_end = json_manifest_object_end;
  sem.array_start = json_manifest_array_start;
  sem.array_end = json_manifest_array_end;
  sem.object_field_start = json_manifest_object_field_start;
  sem.object_field_end = null;
  sem.array_element_start = null;
  sem.array_element_end = null;
  sem.scalar = json_manifest_scalar;
  // Run the actual JSON parser.
  json_error = pg_parse_json(lex, sem);
  if (json_error !== JSON_SUCCESS) {
    json_manifest_parse_failure(context, json_errdetail(json_error, lex));
  }
  if (parse.state !== JM_EXPECT_EOF) {
    json_manifest_parse_failure(context, $("manifest ended unexpectedly"));
  }
  // Verify the manifest checksum.
  verify_manifest_checksum(parse, buffer, size, null);
  freeJsonLexContext(lex);
}

/**
 * Invoked at the start of each object in the JSON document.
 *
 * The document as a whole is expected to be an object; each file and each
 * WAL range is also expected to be an object. If we're anywhere else in the
 * document, it's an error.
 */
export function json_manifest_object_start(state_: any): JsonParseErrorType {
  const parse: JsonManifestParseState = state_;
  switch (parse.state) {
    case JM_EXPECT_TOPLEVEL_START:
      parse.state = JM_EXPECT_TOPLEVEL_FIELD;
      break;
    case JM_EXPECT_FILES_NEXT:
      parse.state = JM_EXPECT_THIS_FILE_FIELD;
      parse.pathname = null;
      parse.encoded_pathname = null;
      parse.size = null;
      parse.algorithm = null;
      parse.checksum = null;
      break;
    case JM_EXPECT_WAL_RANGES_NEXT:
      parse.state = JM_EXPECT_THIS_WAL_RANGE_FIELD;
      parse.timeline = null;
      parse.start_lsn = null;
      parse.end_lsn = null;
      break;
    default:
      json_manifest_parse_failure(parse.context, $("unexpected object start"));
      break;
  }
  return JSON_SUCCESS;
}

/**
 * Invoked at the end of each object in the JSON document.
 *
 * The possible cases here are the same as for json_manifest_object_start.
 * There's nothing special to do at the end of the document, but when we
 * reach the end of an object representing a particular file or WAL range,
 * we must call json_manifest_finalize_file() to save the associated details.
 */
export function json_manifest_object_end(state_: any): JsonParseErrorType {
  const parse: JsonManifestParseState = state_;
  switch (parse.state) {
    case JM_EXPECT_TOPLEVEL_END:
      parse.state = JM_EXPECT_EOF;
      break;
    case JM_EXPECT_THIS_FILE_FIELD:
      json_manifest_finalize_file(parse);
      parse.state = JM_EXPECT_FILES_NEXT;
      break;
    case JM_EXPECT_THIS_WAL_RANGE_FIELD:
      json_manifest_finalize_wal_range(parse);
      parse.state = JM_EXPECT_WAL_RANGES_NEXT;
      break;
    default:
      json_manifest_parse_failure(parse.context, $("unexpected object end"));
      break;
  }
  return JSON_SUCCESS;
}

/**
 * Invoked at the start of each array in the JSON document.
 *
 * Within the toplevel object, the value associated with the "Files" key
 * should be an array. Similarly for the "WAL-Ranges" key. No other arrays
 * are expected.
 */
export function json_manifest_array_start(state_: any): JsonParseErrorType {
  const parse: JsonManifestParseState = state_;
  switch (parse.state) {
    case JM_EXPECT_FILES_START:
      parse.state = JM_EXPECT_FILES_NEXT;
      break;
    case JM_EXPECT_WAL_RANGES_START:
      parse.state = JM_EXPECT_WAL_RANGES_NEXT;
      break;
    default:
      json_manifest_parse_failure(parse.context, $("unexpected array start"));
      break;
  }
  return JSON_SUCCESS;
}

/**
 * Invoked at the end of each array in the JSON document.
 *
 * The cases here are analogous to those in json_manifest_array_start.
 */
export function json_manifest_array_end(state_: any): JsonParseErrorType {
  const parse: JsonManifestParseState = state_;
  switch (parse.state) {
    case JM_EXPECT_FILES_NEXT:
    case JM_EXPECT_WAL_RANGES_NEXT:
      parse.state = JM_EXPECT_TOPLEVEL_FIELD;
      break;
    default:
      json_manifest_parse_failure(parse.context, $("unexpected array end"));
      break;
  }
  return JSON_SUCCESS;
}

/** Invoked at the start of each object field in the JSON document. */
export function json_manifest_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const parse: JsonManifestParseState = state_;
  switch (parse.state) {
    case JM_EXPECT_TOPLEVEL_FIELD:
      // Inside toplevel object. The version indicator should always be
      // the first field.
      if (!parse.saw_version_field) {
        if (strcmp(fname, $("PostgreSQL-Backup-Manifest-Version")) !== 0) {
          json_manifest_parse_failure(parse.context, $("expected version indicator"));
        }
        parse.state = JM_EXPECT_VERSION_VALUE;
        parse.saw_version_field = true;
        break;
      }
      // Is this the system identifier?
      if (strcmp(fname, $("System-Identifier")) === 0) {
        parse.state = JM_EXPECT_SYSTEM_IDENTIFIER_VALUE;
        break;
      }
      // Is this the list of files?
      if (strcmp(fname, $("Files")) === 0) {
        parse.state = JM_EXPECT_FILES_START;
        break;
      }
      // Is this the list of WAL ranges?
      if (strcmp(fname, $("WAL-Ranges")) === 0) {
        parse.state = JM_EXPECT_WAL_RANGES_START;
        break;
      }
      // Is this the manifest checksum?
      if (strcmp(fname, $("Manifest-Checksum")) === 0) {
        parse.state = JM_EXPECT_MANIFEST_CHECKSUM_VALUE;
        break;
      }
      // It's not a field we recognize.
      json_manifest_parse_failure(parse.context, $("unrecognized top-level field"));
      break;
    case JM_EXPECT_THIS_FILE_FIELD:
      // Inside object for one file; which key have we got?
      if (strcmp(fname, $("Path")) === 0) {
        parse.file_field = JMFF_PATH;
      } else if (strcmp(fname, $("Encoded-Path")) === 0) {
        parse.file_field = JMFF_ENCODED_PATH;
      } else if (strcmp(fname, $("Size")) === 0) {
        parse.file_field = JMFF_SIZE;
      } else if (strcmp(fname, $("Last-Modified")) === 0) {
        parse.file_field = JMFF_LAST_MODIFIED;
      } else if (strcmp(fname, $("Checksum-Algorithm")) === 0) {
        parse.file_field = JMFF_CHECKSUM_ALGORITHM;
      } else if (strcmp(fname, $("Checksum")) === 0) {
        parse.file_field = JMFF_CHECKSUM;
      } else {
        json_manifest_parse_failure(parse.context, $("unexpected file field"));
      }
      parse.state = JM_EXPECT_THIS_FILE_VALUE;
      break;
    case JM_EXPECT_THIS_WAL_RANGE_FIELD:
      // Inside object for one file; which key have we got?
      if (strcmp(fname, $("Timeline")) === 0) {
        parse.wal_range_field = JMWRF_TIMELINE;
      } else if (strcmp(fname, $("Start-LSN")) === 0) {
        parse.wal_range_field = JMWRF_START_LSN;
      } else if (strcmp(fname, $("End-LSN")) === 0) {
        parse.wal_range_field = JMWRF_END_LSN;
      } else {
        json_manifest_parse_failure(parse.context, $("unexpected WAL range field"));
      }
      parse.state = JM_EXPECT_THIS_WAL_RANGE_VALUE;
      break;
    default:
      json_manifest_parse_failure(parse.context, $("unexpected object field"));
      break;
  }
  pfree(fname);
  return JSON_SUCCESS;
}

/**
 * Invoked at the start of each scalar in the JSON document.
 *
 * Object field names don't reach this code; those are handled by
 * json_manifest_object_field_start. When we're inside of the object for
 * a particular file or WAL range, that function will have noticed the name
 * of the field, and we'll get the corresponding value here. When we're in
 * the toplevel object, the parse state itself tells us which field this is.
 *
 * In all cases except for PostgreSQL-Backup-Manifest-Version, which we
 * can just check on the spot, the goal here is just to save the value in
 * the parse state for later use. We don't actually do anything until we
 * reach either the end of the object representing this file, or the end
 * of the manifest, as the case may be.
 */
export function json_manifest_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const parse: JsonManifestParseState = state_;
  switch (parse.state) {
    case JM_EXPECT_VERSION_VALUE:
      parse.manifest_version = token;
      json_manifest_finalize_version(parse);
      parse.state = JM_EXPECT_TOPLEVEL_FIELD;
      break;
    case JM_EXPECT_SYSTEM_IDENTIFIER_VALUE:
      parse.manifest_system_identifier = token;
      json_manifest_finalize_system_identifier(parse);
      parse.state = JM_EXPECT_TOPLEVEL_FIELD;
      break;
    case JM_EXPECT_THIS_FILE_VALUE:
      switch (parse.file_field) {
        case JMFF_PATH:
          parse.pathname = token;
          break;
        case JMFF_ENCODED_PATH:
          parse.encoded_pathname = token;
          break;
        case JMFF_SIZE:
          parse.size = token;
          break;
        case JMFF_LAST_MODIFIED:
          pfree(token); // unused
          break;
        case JMFF_CHECKSUM_ALGORITHM:
          parse.algorithm = token;
          break;
        case JMFF_CHECKSUM:
          parse.checksum = token;
          break;
      }
      parse.state = JM_EXPECT_THIS_FILE_FIELD;
      break;
    case JM_EXPECT_THIS_WAL_RANGE_VALUE:
      switch (parse.wal_range_field) {
        case JMWRF_TIMELINE:
          parse.timeline = token;
          break;
        case JMWRF_START_LSN:
          parse.start_lsn = token;
          break;
        case JMWRF_END_LSN:
          parse.end_lsn = token;
          break;
      }
      parse.state = JM_EXPECT_THIS_WAL_RANGE_FIELD;
      break;
    case JM_EXPECT_MANIFEST_CHECKSUM_VALUE:
      parse.state = JM_EXPECT_TOPLEVEL_END;
      parse.manifest_checksum = token;
      break;
    default:
      json_manifest_parse_failure(parse.context, $("unexpected scalar"));
      break;
  }
  return JSON_SUCCESS;
}

/**
 * Do additional parsing and sanity-checking of the manifest version, and invoke
 * the callback so that the caller can gets that detail and take actions
 * accordingly.  This happens for each manifest when the corresponding JSON
 * object is completely parsed.
 */
export function json_manifest_finalize_version(parse: JsonManifestParseState): void {
  const context: JsonManifestParseContext = parse.context;
  let version: number = 0;
  const ep = [null] as Arr<Ptr>;
  // Parse version.
  version = Number(BigInt.asIntN(32, strtoll(parse.manifest_version, ep, 10)));
  if (ep[0].$i8(0)) {
    json_manifest_parse_failure(parse.context, $("manifest version not an integer"));
  }
  if (version !== 1 && version !== 2) {
    json_manifest_parse_failure(parse.context, $("unexpected manifest version"));
  }
  // Invoke the callback for version
  context.version_cb(context, version);
}

/**
 * Do additional parsing and sanity-checking of the system identifier, and
 * invoke the callback so that the caller can gets that detail and take actions
 * accordingly.
 */
export function json_manifest_finalize_system_identifier(parse: JsonManifestParseState): void {
  const context: JsonManifestParseContext = parse.context;
  let system_identifier: bigint = 0n;
  const ep = [null] as Arr<Ptr>;
  // Parse system identifier.
  system_identifier = strtoull(parse.manifest_system_identifier, ep, 10);
  if (ep[0].$i8(0)) {
    json_manifest_parse_failure(parse.context, $("system identifier in manifest not an integer"));
  }
  // Invoke the callback for system identifier
  context.system_identifier_cb(context, system_identifier);
}

/**
 * Do additional parsing and sanity-checking of the details gathered for one
 * file, and invoke the per-file callback so that the caller gets those
 * details. This happens for each file when the corresponding JSON object is
 * completely parsed.
 */
export function json_manifest_finalize_file(parse: JsonManifestParseState): void {
  const context: JsonManifestParseContext = parse.context;
  let size: bigint = 0n;
  const ep = [null] as Arr<Ptr>;
  let checksum_string_length: number = 0;
  const checksum_type = [0];
  let checksum_length: number = 0;
  let checksum_payload: Ptr = null;
  // Pathname and size are required.
  if (parse.pathname === null && parse.encoded_pathname === null) {
    json_manifest_parse_failure(parse.context, $("missing path name"));
  }
  if (parse.pathname !== null && parse.encoded_pathname !== null) {
    json_manifest_parse_failure(parse.context, $("both path name and encoded path name"));
  }
  if (parse.size === null) {
    json_manifest_parse_failure(parse.context, $("missing size"));
  }
  if (parse.algorithm === null && parse.checksum !== null) {
    json_manifest_parse_failure(parse.context, $("checksum without algorithm"));
  }
  // Decode encoded pathname, if that's what we have.
  if (parse.encoded_pathname !== null) {
    const encoded_length: number = strlen(parse.encoded_pathname) | 0;
    const raw_length: number = Math.trunc(encoded_length / 2);
    parse.pathname = palloc(raw_length + 1);
    if (encoded_length % 2 !== 0 || !hexdecode_string(parse.pathname, parse.encoded_pathname, raw_length)) {
      json_manifest_parse_failure(parse.context, $("could not decode file name"));
    }
    parse.pathname.$put(raw_length, 0 /* \x0 */);
    pfree(parse.encoded_pathname);
    parse.encoded_pathname = null;
  }
  // Parse size.
  size = strtoull(parse.size, ep, 10);
  if (ep[0].$i8(0)) {
    json_manifest_parse_failure(parse.context, $("file size is not an integer"));
  }
  // Parse the checksum algorithm, if it's present.
  if (parse.algorithm === null) {
    checksum_type[0] = CHECKSUM_TYPE_NONE;
  } else if (!pg_checksum_parse_type(parse.algorithm, checksum_type)) {
    context.error_cb(context, "unrecognized checksum algorithm: \"%s\"", parse.algorithm);
  }
  // Parse the checksum payload, if it's present.
  checksum_string_length = (parse.checksum === null ? 0 : strlen(parse.checksum)) | 0;
  if (checksum_string_length === 0) {
    checksum_length = 0;
    checksum_payload = null;
  } else {
    checksum_length = Math.trunc(checksum_string_length / 2);
    checksum_payload = palloc(checksum_length);
    if (checksum_string_length % 2 !== 0 || !hexdecode_string(checksum_payload, parse.checksum, checksum_length)) {
      context.error_cb(context, "invalid checksum for file \"%s\": \"%s\"", parse.pathname, parse.checksum);
    }
  }
  // Invoke the callback with the details we've gathered.
  context.per_file_cb(context, parse.pathname, size, checksum_type[0], checksum_length, checksum_payload);
  // Free memory we no longer need.
  if (parse.size !== null) {
    pfree(parse.size);
    parse.size = null;
  }
  if (parse.algorithm !== null) {
    pfree(parse.algorithm);
    parse.algorithm = null;
  }
  if (parse.checksum !== null) {
    pfree(parse.checksum);
    parse.checksum = null;
  }
}

/**
 * Do additional parsing and sanity-checking of the details gathered for one
 * WAL range, and invoke the per-WAL-range callback so that the caller gets
 * those details. This happens for each WAL range when the corresponding JSON
 * object is completely parsed.
 */
export function json_manifest_finalize_wal_range(parse: JsonManifestParseState): void {
  const context: JsonManifestParseContext = parse.context;
  let tli: TimeLineID = 0;
  const start_lsn = [0];
  const end_lsn = [0];
  const ep = [null] as Arr<Ptr>;
  // Make sure all fields are present.
  if (parse.timeline === null) {
    json_manifest_parse_failure(parse.context, $("missing timeline"));
  }
  if (parse.start_lsn === null) {
    json_manifest_parse_failure(parse.context, $("missing start LSN"));
  }
  if (parse.end_lsn === null) {
    json_manifest_parse_failure(parse.context, $("missing end LSN"));
  }
  // Parse timeline.
  tli = strtoul(parse.timeline, ep, 10) >>> 0;
  if (ep[0].$i8(0)) {
    json_manifest_parse_failure(parse.context, $("timeline is not an integer"));
  }
  if (!parse_xlogrecptr(start_lsn, parse.start_lsn)) {
    json_manifest_parse_failure(parse.context, $("could not parse start LSN"));
  }
  if (!parse_xlogrecptr(end_lsn, parse.end_lsn)) {
    json_manifest_parse_failure(parse.context, $("could not parse end LSN"));
  }
  // Invoke the callback with the details we've gathered.
  context.per_wal_range_cb(context, tli, start_lsn[0], end_lsn[0]);
  // Free memory we no longer need.
  if (parse.timeline !== null) {
    pfree(parse.timeline);
    parse.timeline = null;
  }
  if (parse.start_lsn !== null) {
    pfree(parse.start_lsn);
    parse.start_lsn = null;
  }
  if (parse.end_lsn !== null) {
    pfree(parse.end_lsn);
    parse.end_lsn = null;
  }
}

/**
 * Verify that the manifest checksum is correct.
 *
 * The last line of the manifest file is excluded from the manifest checksum,
 * because the last line is expected to contain the checksum that covers
 * the rest of the file.
 *
 * For an incremental parse, this will just be called on the last chunk of the
 * manifest, and the cryptohash context passed in. For a non-incremental
 * parse incr_ctx will be NULL.
 */
export function verify_manifest_checksum(parse: JsonManifestParseState, buffer: Ptr, size: number, incr_ctx: pg_cryptohash_ctx): void {
  const context: JsonManifestParseContext = parse.context;
  let i: number = 0;
  let number_of_newlines: number = 0;
  let ultimate_newline: number = 0;
  let penultimate_newline: number = 0;
  let manifest_ctx: pg_cryptohash_ctx = null;
  // Find the last two newlines in the file.
  for (i = 0; i < size; ++i) {
    if (buffer.$m.i8[buffer.$o + i] === 10 /* \xa */) {
      ++number_of_newlines;
      penultimate_newline = ultimate_newline;
      ultimate_newline = i;
    }
  }
  // Make sure that the last newline is right at the end, and that there are
  // at least two lines total. We need this to be true in order for the
  // following code, which computes the manifest checksum, to work properly.
  if (number_of_newlines < 2) {
    json_manifest_parse_failure(parse.context, $("expected at least 2 lines"));
  }
  if (ultimate_newline !== size - 1) {
    json_manifest_parse_failure(parse.context, $("last line not newline-terminated"));
  }
  // Checksum the rest.
  if (incr_ctx === null) {
    manifest_ctx = pg_cryptohash_create(PG_SHA256);
    if (manifest_ctx === null) {
      context.error_cb(context, "out of memory");
    }
    if (pg_cryptohash_init(manifest_ctx) < 0) {
      context.error_cb(context, "could not initialize checksum of manifest");
    }
  } else {
    manifest_ctx = incr_ctx;
  }
  if (pg_cryptohash_update(manifest_ctx, buffer, penultimate_newline + 1) < 0) {
    context.error_cb(context, "could not update checksum of manifest");
  }
  const manifest_checksum_actual = newBytes(32);
  if (pg_cryptohash_final(manifest_ctx, manifest_checksum_actual, 32) < 0) {
    context.error_cb(context, "could not finalize checksum of manifest");
  }
  // Now verify it.
  if (parse.manifest_checksum === null) {
    context.error_cb(parse.context, "manifest has no checksum");
  }
  const manifest_checksum_expected = newBytes(32);
  if (strlen(parse.manifest_checksum) !== PG_SHA256_DIGEST_LENGTH * 2 || !hexdecode_string(manifest_checksum_expected, parse.manifest_checksum, PG_SHA256_DIGEST_LENGTH)) {
    context.error_cb(context, "invalid manifest checksum: \"%s\"", parse.manifest_checksum);
  }
  if (memcmp(manifest_checksum_actual, manifest_checksum_expected, PG_SHA256_DIGEST_LENGTH) !== 0) {
    context.error_cb(context, "manifest checksum mismatch");
  }
  pg_cryptohash_free(manifest_ctx);
}

/**
 * Report a parse error.
 *
 * This is intended to be used for fairly low-level failures that probably
 * shouldn't occur unless somebody has deliberately constructed a bad manifest,
 * or unless the server is generating bad manifests due to some bug. msg should
 * be a short string giving some hint as to what the problem is.
 */
export function json_manifest_parse_failure(context: JsonManifestParseContext, msg: Ptr): never {
  context.error_cb(context, "could not parse backup manifest: %s", msg);
  abort();
  throw new Error('unreachable');
}

/**
 * Convert a character which represents a hexadecimal digit to an integer.
 *
 * Returns -1 if the character is not a hexadecimal digit.
 */
export function hexdecode_char(c: number): number {
  if (c >= 48 /* '0' */ && c <= 57 /* '9' */) {
    return c - 48 /* '0' */;
  }
  if (c >= 97 /* 'a' */ && c <= 102 /* 'f' */) {
    return c - 97 /* 'a' */ + 10;
  }
  if (c >= 65 /* 'A' */ && c <= 70 /* 'F' */) {
    return c - 65 /* 'A' */ + 10;
  }
  return -1;
}

/**
 * Decode a hex string into a byte string, 2 hex chars per byte.
 *
 * Returns false if invalid characters are encountered; otherwise true.
 */
export function hexdecode_string(result: Ptr, input: Ptr, nbytes: number): boolean {
  let i: number = 0;
  for (i = 0; i < nbytes; ++i) {
    const n1: number = hexdecode_char(input.$m.i8[input.$o + i * 2]);
    const n2: number = hexdecode_char(input.$m.i8[input.$o + (i * 2 + 1)]);
    if (n1 < 0 || n2 < 0) {
      return false;
    }
    result.$m.u8[result.$o + i] = n1 * 16 + n2 & 0xff;
  }
  return true;
}

/** Parse an XLogRecPtr expressed using the usual string format. */
export function parse_xlogrecptr(result: Arr<XLogRecPtr>, input: Ptr): boolean {
  const hi = [0];
  const lo = [0];
  if (sscanf(input, "%X/%08X", hi, lo) !== 2) {
    return false;
  }
  result[0] = Number(BigInt.asUintN(64, BigInt(hi[0]) << 32n) | BigInt(lo[0]));
  return true;
}
