import { OAUTHDEBUG_CALL_COUNT, OAUTHDEBUG_LEGACY_UNSAFE, OAUTHDEBUG_PLUGIN_ERRORS, OAUTHDEBUG_UNSAFE_DOS_ENDPOINT, OAUTHDEBUG_UNSAFE_HTTP, OAUTHDEBUG_UNSAFE_MASK, OAUTHDEBUG_UNSAFE_TRACE } from './oauth-debug.ts';
import { $, Arr, Mem, Ptr, memOf, offOf, ptrTo } from '../../runtime/c.ts';
import { free, strcmp, strdup, strncmp, strtok_r } from '../../runtime/libc.ts';
import { pg_fprintf, stderr } from '../../runtime/stdio.ts';
import { getenv } from '../../runtime/sys.ts';

/**
 * Parses the PGOAUTHDEBUG environment variable and returns debug flags.
 *
 * Supported formats:
 *   PGOAUTHDEBUG=UNSAFE              - legacy format, enables all features
 *   PGOAUTHDEBUG=option1,option2     - enable safe features only
 *   PGOAUTHDEBUG=UNSAFE:opt1,opt2    - enable unsafe and/or safe features
 *
 * Prints a warning and skips the invalid option if:
 * - An unrecognized option is specified
 * - An unsafe option is specified without the UNSAFE: prefix
 *
 * XXX The parsing, and any warnings, will happen each time the function is
 * called, so consider caching the result in cases where that might get
 * annoying. But don't try to cache inside this function, unless you also have a
 * plan for getting libpq and libpq-oauth to share that cache safely... probably
 * not worth the effort for a debugging aid?
 */
export function oauth_parse_debug_flags(): number {
  let $tmp: Ptr;
  let flags: number = 0;
  let env$: Mem = memOf($tmp = getenv($("PGOAUTHDEBUG"))), env = offOf($tmp);
  let options_str: Ptr = null;
  let option: Ptr = null;
  const saveptr = [null] as Arr<Ptr>;
  let unsafe_allowed: boolean = false;
  if (env$ === null || env$.i8[env] === 0 /* \x0 */) {
    return flags;
  }
  if (strcmp(ptrTo(env$, env), $("UNSAFE")) === 0) {
    return OAUTHDEBUG_LEGACY_UNSAFE;
  }
  if (strncmp(ptrTo(env$, env), $("UNSAFE:"), 7) === 0) {
    unsafe_allowed = true;
    env += 7;
  }
  options_str = strdup(ptrTo(env$, env));
  if (options_str === null) {
    return flags;
  }
  option = strtok_r(options_str, $(","), saveptr);
  while (option !== null) {
    let flag: number = 0;
    if (strcmp(option, $("http")) === 0) {
      flag = OAUTHDEBUG_UNSAFE_HTTP;
    } else if (strcmp(option, $("trace")) === 0) {
      flag = OAUTHDEBUG_UNSAFE_TRACE;
    } else if (strcmp(option, $("dos-endpoint")) === 0) {
      flag = OAUTHDEBUG_UNSAFE_DOS_ENDPOINT;
    } else if (strcmp(option, $("call-count")) === 0) {
      flag = OAUTHDEBUG_CALL_COUNT;
    } else if (strcmp(option, $("plugin-errors")) === 0) {
      flag = OAUTHDEBUG_PLUGIN_ERRORS;
    } else {
      pg_fprintf(stderr, "WARNING: unrecognized PGOAUTHDEBUG option \"%s\" (ignored)\n", option);
    }
    if (!unsafe_allowed && (flag & OAUTHDEBUG_UNSAFE_MASK) !== 0) {
      flag = 0;
      pg_fprintf(stderr, "WARNING: PGOAUTHDEBUG option \"%s\" is unsafe (ignored)\n", option);
    }
    flags = (flags | flag) >>> 0;
    option = strtok_r(null, $(","), saveptr);
  }
  free(options_str);
  return flags;
}
