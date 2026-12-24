import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export const MAX_KILOBYTES = 2147483647;
export const GUC_UNIT_KB = 16777216;
export const GUC_UNIT_MS = 268435456;
export const GUC_RUNTIME_COMPUTED = 16384;
export const GUC_LIST_QUOTE = 2;
export const GUC_UNIT_BYTE = 83886080;
export const GUC_UNIT_MB = 67108864;
export const GUC_UNIT_BLOCKS = 33554432;
export const GUC_UNIT_XBLOCKS = 50331648;
export const GUC_UNIT_S = 536870912;
export const GUC_UNIT_MIN = 805306368;
export const GUC_QUALIFIER_SEPARATOR = 46;
export const GUC_NO_SHOW_ALL = 4;
export const GUC_NOT_IN_SAMPLE = 128;
export const GUC_CUSTOM_PLACEHOLDER = 512;
export const GUC_NO_RESET_ALL = 16;
export const GUC_REPORT = 64;
export const GUC_UNIT_MEMORY = 251658240;
export const GUC_UNIT = 2130706432;
export const GUC_IS_NAME = 2048;
export const GUC_ALLOW_IN_PARALLEL = 32768;
export const GUC_NOT_WHILE_SEC_REST = 4096;
export const GUC_NO_RESET = 8;
export const GUC_DISALLOW_IN_FILE = 256;
export const GUC_DISALLOW_IN_AUTO_FILE = 8192;
export const GUC_EXPLAIN = 32;
export const GUC_LIST_INPUT = 1;
export const GUC_SUPERUSER_ONLY = 1024;

/**
 * The following type records the source of the current setting.  A
 * new setting can only take effect if the previous setting had the
 * same or lower level.  (E.g, changing the config file doesn't
 * override the postmaster command line.)  Tracking the source allows us
 * to process sources in any convenient order without affecting results.
 * Sources <= PGC_S_OVERRIDE will set the default used by RESET, as well
 * as the current value.
 *
 * PGC_S_INTERACTIVE isn't actually a source value, but is the
 * dividing line between "interactive" and "non-interactive" sources for
 * error reporting purposes.
 *
 * PGC_S_TEST is used when testing values to be used later.  For example,
 * ALTER DATABASE/ROLE tests proposed per-database or per-user defaults this
 * way, and CREATE FUNCTION tests proposed function SET clauses this way.
 * This is an interactive case, but it needs its own source value because
 * some assign hooks need to make different validity checks in this case.
 * In particular, references to nonexistent database objects generally
 * shouldn't throw hard errors in this case, at most NOTICEs, since the
 * objects might exist by the time the setting is used for real.
 *
 * When setting the value of a non-compile-time-constant PGC_INTERNAL option,
 * source == PGC_S_DYNAMIC_DEFAULT should typically be used so that the value
 * will show as "default" in pg_settings.  If there is a specific reason not
 * to want that, use source == PGC_S_OVERRIDE.
 *
 * NB: see GucSource_Names in guc_tables.c if you change this.
 */

export const PGC_S_DEFAULT: number = 0;
export const PGC_S_DYNAMIC_DEFAULT: number = 1;
export const PGC_S_ENV_VAR: number = 2;
export const PGC_S_FILE: number = 3;
export const PGC_S_ARGV: number = 4;
export const PGC_S_GLOBAL: number = 5;
export const PGC_S_DATABASE: number = 6;
export const PGC_S_USER: number = 7;
export const PGC_S_DATABASE_USER: number = 8;
export const PGC_S_CLIENT: number = 9;
export const PGC_S_OVERRIDE: number = 10;
export const PGC_S_INTERACTIVE: number = 11;
export const PGC_S_TEST: number = 12;
export const PGC_S_SESSION: number = 13;

/**
 * Certain options can only be set at certain times. The rules are
 * like this:
 *
 * INTERNAL options cannot be set by the user at all, but only through
 * internal processes ("server_version" is an example).  These are GUC
 * variables only so they can be shown by SHOW, etc.
 *
 * POSTMASTER options can only be set when the postmaster starts,
 * either from the configuration file or the command line.
 *
 * SIGHUP options can only be set at postmaster startup or by changing
 * the configuration file and sending the HUP signal to the postmaster
 * or a backend process. (Notice that the signal receipt will not be
 * evaluated immediately. The postmaster and the backend check it at a
 * certain point in their main loop. It's safer to wait than to read a
 * file asynchronously.)
 *
 * BACKEND and SU_BACKEND options can only be set at postmaster startup,
 * from the configuration file, or by client request in the connection
 * startup packet (e.g., from libpq's PGOPTIONS variable).  SU_BACKEND
 * options can be set from the startup packet only when the user is a
 * superuser.  Furthermore, an already-started backend will ignore changes
 * to such an option in the configuration file.  The idea is that these
 * options are fixed for a given backend once it's started, but they can
 * vary across backends.
 *
 * SUSET options can be set at postmaster startup, with the SIGHUP
 * mechanism, or from the startup packet or SQL if you're a superuser.
 *
 * USERSET options can be set by anyone any time.
 */

export const PGC_INTERNAL: number = 0;
export const PGC_POSTMASTER: number = 1;
export const PGC_SIGHUP: number = 2;
export const PGC_SU_BACKEND: number = 3;
export const PGC_BACKEND: number = 4;
export const PGC_SUSET: number = 5;
export const PGC_USERSET: number = 6;

/** Miscellaneous */

export const GUC_ACTION_SET: number = 0;
export const GUC_ACTION_LOCAL: number = 1;
export const GUC_ACTION_SAVE: number = 2;
export type GucSource = number;
export type GucContext = number;
export type GucAction = number;
export type GucBoolCheckHook = (a0: Arr<boolean>, a1: Arr<any>, a2: GucSource) => boolean;
export type GucBoolAssignHook = (a0: boolean, a1: any) => void;
export type GucShowHook = () => Ptr;
export type GucIntCheckHook = (a0: Arr<number>, a1: Arr<any>, a2: GucSource) => boolean;
export type GucIntAssignHook = (a0: number, a1: any) => void;
export type GucRealCheckHook = (a0: Arr<number>, a1: Arr<any>, a2: GucSource) => boolean;
export type GucRealAssignHook = (a0: number, a1: any) => void;
export type GucStringCheckHook = (a0: Arr<Ptr>, a1: Arr<any>, a2: GucSource) => boolean;
export type GucStringAssignHook = (a0: Ptr, a1: any) => void;
export type GucEnumCheckHook = (a0: Arr<number>, a1: Arr<any>, a2: GucSource) => boolean;
export type GucEnumAssignHook = (a0: number, a1: any) => void;

/**
 * Parsing the configuration file(s) will return a list of name-value pairs
 * with source location info.  We also abuse this data structure to carry
 * error reports about the config files.  An entry reporting an error will
 * have errmsg != NULL, and might have NULLs for name, value, and/or filename.
 *
 * If "ignore" is true, don't attempt to apply the item (it might be an error
 * report, or an item we determined to be duplicate).  "applied" is set true
 * if we successfully applied, or could have applied, the setting.
 */
export class ConfigVariable extends Struct {
  name: Ptr = null;
  value: Ptr = null;
  errmsg: Ptr = null;
  filename: Ptr = null;
  sourceline: number = 0;
  ignore: boolean = false;
  applied: boolean = false;
  next: ConfigVariable = null;
  $copy(s: any): void { this.name = s.name; this.value = s.value; this.errmsg = s.errmsg; this.filename = s.filename; this.sourceline = s.sourceline; this.ignore = s.ignore; this.applied = s.applied; this.next = s.next; }
  $clear(): void { this.name = null; this.value = null; this.errmsg = null; this.filename = null; this.sourceline = 0; this.ignore = false; this.applied = false; this.next = null; }
  static at(p: ConfigVariable, i: number): ConfigVariable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["name", 0, "ptr", 0], ["value", 8, "ptr", 0], ["errmsg", 16, "ptr", 0], ["filename", 24, "ptr", 0], ["sourceline", 32, "i32", 0], ["ignore", 36, "bool", 0], ["applied", 37, "bool", 0], ["next", 40, "ptr", 0]];
}

/**
 * The possible values of an enum variable are specified by an array of
 * name-value pairs.  The "hidden" flag means the value is accepted but
 * won't be displayed when guc.c is asked for a list of acceptable values.
 */
export class config_enum_entry extends Struct {
  name: Ptr = null;
  val: number = 0;
  hidden: boolean = false;
  $copy(s: any): void { this.name = s.name; this.val = s.val; this.hidden = s.hidden; }
  $clear(): void { this.name = null; this.val = 0; this.hidden = false; }
  static at(p: config_enum_entry, i: number): config_enum_entry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["val", 8, "i32", 0], ["hidden", 12, "bool", 0]];
}
