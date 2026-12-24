// percentrepl.c
//   Common routines to replace percent placeholders in strings
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/percentrepl.c
import { errcode, errdetail, errmsg } from '../backend/utils/error/elog.ts';
import { appendStringInfoChar, appendStringInfoString, initStringInfo } from './stringinfo.ts';
import { StringInfoData } from '../include/lib/stringinfo.ts';
import { $, Mem, Ptr, VaList, memOf, offOf, ptrTo } from '../runtime/c.ts';
import { ereport } from '../runtime/error.ts';

/** For error reports. */
const $c = 'percentrepl.c';

/**
 * replace_percent_placeholders
 *
 * Replace percent-letter placeholders in input string with the supplied
 * values.  For example, to replace %f with foo and %b with bar, call
 *
 * replace_percent_placeholders(instr, "param_name", "bf", bar, foo);
 *
 * The return value is palloc'd.
 *
 * "%%" is replaced by a single "%".
 *
 * This throws an error for an unsupported placeholder or a "%" at the end of
 * the input string.
 *
 * A value may be NULL.  If the corresponding placeholder is found in the
 * input string, it will be treated as if an unsupported placeholder was used.
 * This allows callers to share a "letters" specification but vary the
 * actually supported placeholders at run time.
 *
 * This functions is meant for cases where all the values are readily
 * available or cheap to compute and most invocations will use most values
 * (for example for archive_command).  Also, it requires that all values are
 * strings.  It won't be a good match for things like log prefixes or prompts
 * that use a mix of data types and any invocation will only use a few of the
 * possible values.
 *
 * param_name is the name of the underlying GUC parameter, for error
 * reporting.  At the moment, this function is only used for GUC parameters.
 * If other kinds of uses were added, the error reporting would need to be
 * revised.
 */
export function replace_percent_placeholders(instr: Ptr, param_name: Ptr, letters: Ptr | string, ...$args: any[]): Ptr {
  const result = new StringInfoData();
  initStringInfo(result);
  for (let sp$: Mem = memOf(instr), sp = offOf(instr); sp$.i8[sp]; ptrTo(sp$, sp++)) {
    if (sp$.i8[sp] === 37 /* '%' */) {
      if (sp$.i8[sp + 1] === 37 /* '%' */) {
        // Convert %% to a single %
        sp++;
        appendStringInfoChar(result, sp$.i8[sp]);
      } else if (sp$.i8[sp + 1] === 0 /* \x0 */) {
        // Incomplete escape sequence, expected a character afterward
        throw ereport(21, $c, 83, 'replace_percent_placeholders')(errcode(50856066), errmsg("invalid value for parameter \"%s\": \"%s\"", param_name, instr), errdetail("String ends unexpectedly after escape character \"%%\"."));
      } else {
        // Look up placeholder character
        let found: boolean = false;
        let ap: VaList = null;
        sp++;
        ap = new VaList($args);
        const names = typeof letters === 'string' ? $(letters) : letters;
        for (let lp$: Mem = memOf(names), lp = offOf(names); lp$.i8[lp]; ptrTo(lp$, lp++)) {
          const val: Ptr = ap.next();
          if (sp$.i8[sp] === lp$.i8[lp]) {
            if (val) {
              appendStringInfoString(result, val);
              found = true;
            }
            // If val is NULL, we will report an error.
            break;
          }
        }
        void 0;
        if (!found) {
          // Unknown placeholder
          throw ereport(21, $c, 122, 'replace_percent_placeholders')(errcode(50856066), errmsg("invalid value for parameter \"%s\": \"%s\"", param_name, instr), errdetail("String contains unexpected placeholder \"%%%c\".", sp$.i8[sp]));
        }
      }
    } else {
      appendStringInfoChar(result, sp$.i8[sp]);
    }
  }
  return result.data;
}
