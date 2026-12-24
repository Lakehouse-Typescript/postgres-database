// explain_state.c
//   Code for initializing and accessing ExplainState objects
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
// In-core options have hard-coded fields inside ExplainState; e.g. if
// the user writes EXPLAIN (BUFFERS) then ExplainState's "buffers" member
// will be set to true. Extensions can also register options using
// RegisterExtensionExplainOption; so that e.g. EXPLAIN (BICYCLE 'red')
// will invoke a designated handler that knows what the legal values are
// for the BICYCLE option. However, it's not enough for an extension to be
// able to parse new options: it also needs a place to store the results
// of that parsing, and an ExplainState has no 'bicycle' field.
//
// To solve this problem, an ExplainState can contain an array of opaque
// pointers, one per extension. An extension can use GetExplainExtensionId
// to acquire an integer ID to acquire an offset into this array that is
// reserved for its exclusive use, and then use GetExplainExtensionState
// and SetExplainExtensionState to read and write its own private state
// within an ExplainState.
//
// Note that there is no requirement that the name of the option match
// the name of the extension; e.g. a pg_explain_conveyance extension could
// implement options for BICYCLE, MONORAIL, etc.
//
// IDENTIFICATION
//   src/backend/commands/explain_state.c
import { defGetBoolean, defGetString } from './define.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { errcode, errmsg, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { set_GUC_check_errmsg_string } from '../utils/misc/guc.ts';
import { TopMemoryContext, mul_size } from '../utils/mmgr/mcxt.ts';
import { makeStringInfo } from '../../common/stringinfo.ts';
import { EXPLAIN_FORMAT_JSON, EXPLAIN_FORMAT_TEXT, EXPLAIN_FORMAT_XML, EXPLAIN_FORMAT_YAML, EXPLAIN_SERIALIZE_BINARY, EXPLAIN_SERIALIZE_NONE, EXPLAIN_SERIALIZE_TEXT, ExplainState } from '../../include/commands/explain_state.ts';
import { T_Integer, T_String } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { pg_nextpower2_32 } from '../../include/port/pg_bitutils.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Ptr, Struct, allocObjs, elemAt, newArray, reallocArr, reallocOf, samePtr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { errno, set_errno, strcmp, strtol } from '../../runtime/libc.ts';
import type { ExplainOptionGUCCheckHandler, ExplainOptionHandler, explain_validate_options_hook_type } from '../../include/commands/explain_state.ts';
import type { NodeTag } from '../../include/nodes/nodes.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';

export class ExplainExtensionOption extends Struct {
  option_name: Ptr = null;
  option_handler: ExplainOptionHandler = null;
  guc_check_handler: ExplainOptionGUCCheckHandler = null;
  $copy(s: any): void { this.option_name = s.option_name; this.option_handler = s.option_handler; this.guc_check_handler = s.guc_check_handler; }
  $clear(): void { this.option_name = null; this.option_handler = null; this.guc_check_handler = null; }
  static at(p: ExplainExtensionOption, i: number): ExplainExtensionOption { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["option_name", 0, "ptr", 0], ["option_handler", 8, "ptr", 0], ["guc_check_handler", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'explain_state.c';

// Hook to perform additional EXPLAIN options validation
export let explain_validate_options_hook: explain_validate_options_hook_type = null;
export function set_explain_validate_options_hook(v: explain_validate_options_hook_type): explain_validate_options_hook_type { return (explain_validate_options_hook = v); }

export let ExplainExtensionNameArray: Arr<Ptr> = null;
export function set_ExplainExtensionNameArray(v: Arr<Ptr>): Arr<Ptr> { return (ExplainExtensionNameArray = v); }

export let ExplainExtensionNamesAssigned: number = 0;
export function set_ExplainExtensionNamesAssigned(v: number): number { return (ExplainExtensionNamesAssigned = v); }

export let ExplainExtensionNamesAllocated: number = 0;
export function set_ExplainExtensionNamesAllocated(v: number): number { return (ExplainExtensionNamesAllocated = v); }

export let ExplainExtensionOptionArray: ExplainExtensionOption = null;
export function set_ExplainExtensionOptionArray(v: ExplainExtensionOption): ExplainExtensionOption { return (ExplainExtensionOptionArray = v); }

export let ExplainExtensionOptionsAssigned: number = 0;
export function set_ExplainExtensionOptionsAssigned(v: number): number { return (ExplainExtensionOptionsAssigned = v); }

export let ExplainExtensionOptionsAllocated: number = 0;
export function set_ExplainExtensionOptionsAllocated(v: number): number { return (ExplainExtensionOptionsAllocated = v); }

/** Create a new ExplainState struct initialized with default options. */
export function NewExplainState(): ExplainState {
  const es: ExplainState = new ExplainState();
  // Set default options (most fields can be left as zeroes).
  es.costs = true;
  // Prepare output buffer.
  es.str = makeStringInfo();
  return es;
}

/** Parse a list of EXPLAIN options and update an ExplainState accordingly. */
export function ParseExplainOptionList(es: ExplainState, options: List, pstate: ParseState): void {
  let lc: ListCell = null;
  let timing_set: boolean = false;
  let buffers_set: boolean = false;
  let summary_set: boolean = false;
  // Parse options list.
  for (let lc__state = { l: options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opt: DefElem = lc.ptr_value;
    if (strcmp(opt.defname, $("analyze")) === 0) {
      es.analyze = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("verbose")) === 0) {
      es.verbose = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("costs")) === 0) {
      es.costs = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("buffers")) === 0) {
      buffers_set = true;
      es.buffers = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("wal")) === 0) {
      es.wal = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("settings")) === 0) {
      es.settings = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("generic_plan")) === 0) {
      es.generic = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("timing")) === 0) {
      timing_set = true;
      es.timing = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("summary")) === 0) {
      summary_set = true;
      es.summary = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("memory")) === 0) {
      es.memory = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("serialize")) === 0) {
      if (opt.arg) {
        const p: Ptr = defGetString(opt);
        if (strcmp(p, $("off")) === 0 || strcmp(p, $("none")) === 0) {
          es.serialize = EXPLAIN_SERIALIZE_NONE;
        } else if (strcmp(p, $("text")) === 0) {
          es.serialize = EXPLAIN_SERIALIZE_TEXT;
        } else if (strcmp(p, $("binary")) === 0) {
          es.serialize = EXPLAIN_SERIALIZE_BINARY;
        } else {
          throw ereport(21, $c, 134, 'ParseExplainOptionList')(errcode(50856066), errmsg("unrecognized value for %s option \"%s\": \"%s\"", "EXPLAIN", opt.defname, p), parser_errposition(pstate, opt.location));
        }
      } else {
        // SERIALIZE without an argument is taken as 'text'
        es.serialize = EXPLAIN_SERIALIZE_TEXT;
      }
    } else if (strcmp(opt.defname, $("format")) === 0) {
      const p: Ptr = defGetString(opt);
      if (strcmp(p, $("text")) === 0) {
        es.format = EXPLAIN_FORMAT_TEXT;
      } else if (strcmp(p, $("xml")) === 0) {
        es.format = EXPLAIN_FORMAT_XML;
      } else if (strcmp(p, $("json")) === 0) {
        es.format = EXPLAIN_FORMAT_JSON;
      } else if (strcmp(p, $("yaml")) === 0) {
        es.format = EXPLAIN_FORMAT_YAML;
      } else {
        throw ereport(21, $c, 159, 'ParseExplainOptionList')(errcode(50856066), errmsg("unrecognized value for %s option \"%s\": \"%s\"", "EXPLAIN", opt.defname, p), parser_errposition(pstate, opt.location));
      }
    } else if (strcmp(opt.defname, $("io")) === 0) {
      es.io = defGetBoolean(opt);
    } else if (!ApplyExtensionExplainOption(es, opt, pstate)) {
      throw ereport(21, $c, 168, 'ParseExplainOptionList')(errcode(16801924), errmsg("unrecognized %s option \"%s\"", "EXPLAIN", opt.defname), parser_errposition(pstate, opt.location));
    }
  }
  // check that WAL is used with EXPLAIN ANALYZE
  if (es.wal && !es.analyze) {
    throw ereport(21, $c, 177, 'ParseExplainOptionList')(errcode(50856066), errmsg("EXPLAIN option %s requires ANALYZE", "WAL"));
  }
  // if the timing was not set explicitly, set default value
  es.timing = timing_set ? es.timing : es.analyze;
  // if the buffers was not set explicitly, set default value
  es.buffers = buffers_set ? es.buffers : es.analyze;
  // check that timing is used with EXPLAIN ANALYZE
  if (es.timing && !es.analyze) {
    throw ereport(21, $c, 189, 'ParseExplainOptionList')(errcode(50856066), errmsg("EXPLAIN option %s requires ANALYZE", "TIMING"));
  }
  // check that IO is used with EXPLAIN ANALYZE
  if (es.io && !es.analyze) {
    throw ereport(21, $c, 195, 'ParseExplainOptionList')(errcode(50856066), errmsg("EXPLAIN option %s requires ANALYZE", "IO"));
  }
  // check that serialize is used with EXPLAIN ANALYZE
  if (es.serialize !== EXPLAIN_SERIALIZE_NONE && !es.analyze) {
    throw ereport(21, $c, 201, 'ParseExplainOptionList')(errcode(50856066), errmsg("EXPLAIN option %s requires ANALYZE", "SERIALIZE"));
  }
  // check that GENERIC_PLAN is not used with EXPLAIN ANALYZE
  if (es.generic && es.analyze) {
    throw ereport(21, $c, 207, 'ParseExplainOptionList')(errcode(50856066), errmsg("%s options %s and %s cannot be used together", "EXPLAIN", "ANALYZE", "GENERIC_PLAN"));
  }
  // if the summary was not set explicitly, set default value
  es.summary = summary_set ? es.summary : es.analyze;
  // plugin specific option validation
  if (explain_validate_options_hook) {
    explain_validate_options_hook(es, options, pstate);
  }
}

/**
 * Map the name of an EXPLAIN extension to an integer ID.
 *
 * Within the lifetime of a particular backend, the same name will be mapped
 * to the same ID every time. IDs are not stable across backends. Use the ID
 * that you get from this function to call GetExplainExtensionState and
 * SetExplainExtensionState.
 *
 * extension_name is assumed to be a constant string or allocated in storage
 * that will never be freed.
 */
export function GetExplainExtensionId(extension_name: Ptr): number {
  // Search for an existing extension by this name; if found, return ID.
  for (let i: number = 0; i < ExplainExtensionNamesAssigned; ++i) {
    if (strcmp(ExplainExtensionNameArray[i], extension_name) === 0) {
      return i;
    }
  }
  // If there is no array yet, create one.
  if (ExplainExtensionNameArray === null) {
    ExplainExtensionNamesAllocated = 16;
    ExplainExtensionNameArray = newArray(ExplainExtensionNamesAllocated, null);
  }
  // If there's an array but it's currently full, expand it.
  if (ExplainExtensionNamesAssigned >= ExplainExtensionNamesAllocated) {
    const i: number = pg_nextpower2_32(ExplainExtensionNamesAssigned + 1 >>> 0) | 0;
    ExplainExtensionNameArray = reallocArr(ExplainExtensionNameArray, "ptr", i * 8);
    ExplainExtensionNamesAllocated = i;
  }
  // Assign and return new ID.
  ExplainExtensionNameArray[ExplainExtensionNamesAssigned] = extension_name;
  return ExplainExtensionNamesAssigned++;
}

/**
 * Get extension-specific state from an ExplainState.
 *
 * See comments for SetExplainExtensionState, below.
 */
export function GetExplainExtensionState(es: ExplainState, extension_id: number): any {
  if (extension_id >= es.extension_state_allocated) {
    return null;
  }
  return es.extension_state[extension_id];
}

/**
 * Store extension-specific state into an ExplainState.
 *
 * To use this function, first obtain an integer extension_id using
 * GetExplainExtensionId. Then use this function to store an opaque pointer
 * in the ExplainState. Later, you can retrieve the opaque pointer using
 * GetExplainExtensionState.
 */
export function SetExplainExtensionState(es: ExplainState, extension_id: number, opaque: any): void {
  // If there is no array yet, create one.
  if (es.extension_state === null) {
    es.extension_state_allocated = (16 > pg_nextpower2_32(extension_id + 1 >>> 0) ? 16 : pg_nextpower2_32(extension_id + 1 >>> 0)) | 0;
    es.extension_state = newArray(es.extension_state_allocated, null);
  }
  // If there's an array but it's currently full, expand it.
  if (extension_id >= es.extension_state_allocated) {
    let i: number = 0;
    i = pg_nextpower2_32(extension_id + 1 >>> 0) | 0;
    es.extension_state = reallocArr(es.extension_state, "ptr", mul_size(8, i));
    es.extension_state_allocated = i;
  }
  es.extension_state[extension_id] = opaque;
}

/**
 * Register a new EXPLAIN option.
 *
 * option_name is assumed to be a constant string or allocated in storage
 * that will never be freed.
 *
 * When option_name is used as an EXPLAIN option, handler will be called and
 * should update the ExplainState passed to it. See comments at top of file
 * for a more detailed explanation.
 *
 * guc_check_handler is a function that can be safely called from a
 * GUC check hook to validate a proposed value for a custom EXPLAIN option.
 * Boolean-valued options can pass GUCCheckBooleanExplainOption. See the
 * comments for GUCCheckBooleanExplainOption for further information on
 * how a guc_check_handler should behave.
 */
export function RegisterExtensionExplainOption(option_name: Ptr, handler: ExplainOptionHandler, guc_check_handler: ExplainOptionGUCCheckHandler): void {
  let exopt: ExplainExtensionOption = null;
  // Search for an existing option by this name; if found, update handler.
  for (let i: number = 0; i < ExplainExtensionOptionsAssigned; ++i) {
    if (strcmp(ExplainExtensionOption.at(ExplainExtensionOptionArray, i).option_name, option_name) === 0) {
      exopt = ExplainExtensionOption.at(ExplainExtensionOptionArray, i);
      exopt.option_handler = handler;
      exopt.guc_check_handler = guc_check_handler;
      return;
    }
  }
  // If there is no array yet, create one.
  if (ExplainExtensionOptionArray === null) {
    ExplainExtensionOptionsAllocated = 16;
    ExplainExtensionOptionArray = allocObjs(ExplainExtensionOption, ExplainExtensionOptionsAllocated);
  }
  // If there's an array but it's currently full, expand it.
  if (ExplainExtensionOptionsAssigned >= ExplainExtensionOptionsAllocated) {
    const i: number = pg_nextpower2_32(ExplainExtensionOptionsAssigned + 1 >>> 0) | 0;
    ExplainExtensionOptionArray = reallocOf(ExplainExtensionOptionArray, ExplainExtensionOption, i * ExplainExtensionOption.$size);
    ExplainExtensionOptionsAllocated = i;
  }
  // Assign and return new ID.
  exopt = ExplainExtensionOption.at(ExplainExtensionOptionArray, ExplainExtensionOptionsAssigned++);
  exopt.option_name = option_name;
  exopt.option_handler = handler;
  exopt.guc_check_handler = guc_check_handler;
}

/**
 * Apply an EXPLAIN option registered by an extension.
 *
 * If no extension has registered the named option, returns false. Otherwise,
 * calls the appropriate handler function and then returns true.
 */
export function ApplyExtensionExplainOption(es: ExplainState, opt: DefElem, pstate: ParseState): boolean {
  for (let i: number = 0; i < ExplainExtensionOptionsAssigned; ++i) {
    if (strcmp(ExplainExtensionOption.at(ExplainExtensionOptionArray, i).option_name, opt.defname) === 0) {
      ExplainExtensionOption.at(ExplainExtensionOptionArray, i).option_handler(es, opt, pstate);
      return true;
    }
  }
  return false;
}

/**
 * Determine whether an EXPLAIN extension option will be accepted without
 * error. Returns true if so, and false if not. See the comments for
 * GUCCheckBooleanExplainOption for more details.
 *
 * The caller need not know that the option_name is valid; this function
 * will indicate that the option is unrecognized if that is the case.
 */
export function GUCCheckExplainExtensionOption(option_name: Ptr, option_value: Ptr, option_type: NodeTag): boolean {
  for (let i: number = 0; i < ExplainExtensionOptionsAssigned; i++) {
    const exopt: ExplainExtensionOption = ExplainExtensionOption.at(ExplainExtensionOptionArray, i);
    if (strcmp(exopt.option_name, option_name) === 0) {
      return exopt.guc_check_handler(option_name, option_value, option_type);
    }
  }
  // Unrecognized option name.
  pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("unrecognized %s option \"%s\"", "EXPLAIN", option_name));
  return false;
}

/**
 * guc_check_handler for Boolean-valued EXPLAIN extension options.
 *
 * After receiving a "true" value from this or any other GUC check handler
 * for an EXPLAIN extension option, the caller is entitled to assume that
 * a suitably constructed DefElem passed to the main option handler will
 * not cause an error. To construct this DefElem, the caller should set
 * the DefElem's defname to option_name. If option_value is NULL, arg
 * should be NULL. Otherwise, arg should be of the type given by
 * option_type, with option_value as the associated value. The only option
 * types that should be passed are T_String, T_Float, and T_Integer; in
 * the last case, the caller will need to perform a string-to-integer
 * conversion.
 *
 * A guc_check_handler should not throw an error, and should not allocate
 * memory.  If it returns false to indicate that the option_value is not
 * acceptable, it may use GUC_check_errmsg(), GUC_check_errdetail(), etc.
 * to clarify the nature of the problem.
 *
 * Since we're concerned with Boolean options here, the logic below must
 * exactly match the semantics of defGetBoolean.
 */
export function GUCCheckBooleanExplainOption(option_name: Ptr, option_value: Ptr, option_type: NodeTag): boolean {
  let valid: boolean = false;
  if (option_value === null) {
    // defGetBoolean treats no argument as valid
    valid = true;
  } else if (option_type === T_String) {
    // defGetBoolean accepts exactly these string values
    if (pg_strcasecmp(option_value, $("true")) === 0 || pg_strcasecmp(option_value, $("false")) === 0 || pg_strcasecmp(option_value, $("on")) === 0 || pg_strcasecmp(option_value, $("off")) === 0) {
      valid = true;
    }
  } else if (option_type === T_Integer) {
    let value: number = 0;
    const end = [null] as Arr<Ptr>;
    // defGetBoolean accepts only 0 and 1, but those can be spelled in
    // various ways (e.g. 01, 0x01).
    set_errno(0);
    value = strtol(option_value, end, 0);
    if (errno === 0 && end[0].$i8(0) === 0 /* \x0 */ && !samePtr(end[0], option_value) && value === (value | 0) && (value === 0 || value === 1)) {
      valid = true;
    }
  }
  if (!valid) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("%s option \"%s\" requires a Boolean value", "EXPLAIN", option_name));
    return false;
  }
  return true;
}
