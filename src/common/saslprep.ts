// saslprep.c
//   SASLprep normalization, for SCRAM authentication
//
// The SASLprep algorithm is used to process a user-supplied password into
// canonical form.  For more details, see:
//
// [RFC3454] Preparation of Internationalized Strings ("stringprep"),
//   http://www.ietf.org/rfc/rfc3454.txt
//
// [RFC4013] SASLprep: Stringprep Profile for User Names and Passwords
//   http://www.ietf.org/rfc/rfc4013.txt
//
//
// Portions Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/saslprep.c
import { unicode_normalize } from './unicode_norm.ts';
import { pg_utf8_islegal, pg_utf_mblen_private } from './wchar.ts';
import { SASLPREP_INVALID_UTF8, SASLPREP_OOM, SASLPREP_PROHIBITED, SASLPREP_SUCCESS } from '../include/common/saslprep.ts';
import { UNICODE_NFKC } from '../include/common/unicode_norm.ts';
import { unicode_to_utf8, utf8_to_unicode } from '../include/mb/pg_wchar.inline.ts';
import { MaxAllocSize } from '../include/utils/memutils.ts';
import { Arr, Mem, Ptr, asArr, memOf, newBytes, numberTable, numbers, offOf, ptrTo, scalarBox, subArr, typed } from '../runtime/c.ts';
import { bsearch, strlen } from '../runtime/libc.ts';
import { palloc, pfree } from '../runtime/memory.ts';
import type { pg_saslprep_rc } from '../include/common/saslprep.ts';

// In backend, we will use palloc/pfree.  In frontend, use malloc, and
// return SASLPREP_OOM on out-of-memory.
// Prototypes for local functions
// Stringprep Mapping Tables.
//
// The stringprep specification includes a number of tables of Unicode
// codepoints, used in different parts of the algorithm.  They are below,
// as arrays of codepoint ranges.  Each range is a pair of codepoints,
// for the first and last codepoint included the range (inclusive!).
// C.1.2 Non-ASCII space characters
//
// These are all mapped to the ASCII space character (U+00A0).
export const non_ascii_space_ranges: Arr<number> = new Uint32Array([0xa0, 0xa0, 0x1680, 0x1680, 0x2000, 0x200b, 0x202f, 0x202f, 0x205f, 0x205f, 0x3000, 0x3000]);

// B.1 Commonly mapped to nothing
//
// If any of these appear in the input, they are removed.
export const commonly_mapped_to_nothing_ranges: Arr<number> = new Uint32Array([0xad, 0xad, 0x34f, 0x34f, 0x1806, 0x1806, 0x180b, 0x180d, 0x200b, 0x200d, 0x2060, 0x2060, 0xfe00, 0xfe0f, 0xfeff, 0xfeff]);

// prohibited_output_ranges is a union of all the characters from
// the following tables:
//
// C.1.2 Non-ASCII space characters
// C.2.1 ASCII control characters
// C.2.2 Non-ASCII control characters
// C.3 Private Use characters
// C.4 Non-character code points
// C.5 Surrogate code points
// C.6 Inappropriate for plain text characters
// C.7 Inappropriate for canonical representation characters
// C.7 Change display properties or deprecated characters
// C.8 Tagging characters
//
// These are the tables that are listed as "prohibited output"
// characters in the SASLprep profile.
//
// The comment after each code range indicates which source table
// the code came from.  Note that there is some overlap in the source
// tables, so one code might originate from multiple source tables.
// Adjacent ranges have also been merged together, to save space.
export const prohibited_output_ranges: Arr<number> = new Uint32Array([0x0, 0x1f, 0x7f, 0xa0, 0x340, 0x341, 0x6dd, 0x6dd, 0x70f, 0x70f, 0x1680, 0x1680, 0x180e, 0x180e, 0x2000, 0x200f, 0x2028, 0x202f, 0x205f, 0x2063, 0x206a, 0x206f, 0x2ff0, 0x2ffb, 0x3000, 0x3000, 0xd800, 0xf8ff, 0xfdd0, 0xfdef, 0xfeff, 0xfeff, 0xfff9, 0xffff, 0x1d173, 0x1d17a, 0x1fffe, 0x1ffff, 0x2fffe, 0x2ffff, 0x3fffe, 0x3ffff, 0x4fffe, 0x4ffff, 0x5fffe, 0x5ffff, 0x6fffe, 0x6ffff, 0x7fffe, 0x7ffff, 0x8fffe, 0x8ffff, 0x9fffe, 0x9ffff, 0xafffe, 0xaffff, 0xbfffe, 0xbffff, 0xcfffe, 0xcffff, 0xdfffe, 0xdffff, 0xe0001, 0xe0001, 0xe0020, 0xe007f, 0xefffe, 0xeffff, 0xf0000, 0xfffff, 0x100000, 0x10ffff]);

// C.2.1
// C.1.2, C.2.1, C.2.2
// C.8
// C.2.2
// C.2.2
// C.1.2
// C.2.2
// C.1.2, C.2.2, C.8
// C.1.2, C.2.2, C.8
// C.1.2, C.2.2
// C.2.2, C.8
// C.7
// C.1.2
// C.3, C.5
// C.4
// C.2.2
// C.2.2, C.4, C.6
// C.2.2
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.4
// C.9
// C.9
// C.4
// C.3, C.4
// C.3, C.4
// A.1 Unassigned code points in Unicode 3.2
export const unassigned_codepoint_ranges: Arr<number> = numberTable("u32", 792, "kkCAsCsD8LEgIgCkK8BkCNBJBQgBAIA0CA0FAgFgBgRAgJA8EEMUkCgE8EEgBAgFAMUoCAgDAsBoBwDQY4CI0BJBAsDQ8CkB8REgCA8BA8DIwDwGsG4pBQA4GEsCEYIoD8BQAkBEME8CAgBAJAUEIAgBEMEQgBINAAYE4CYIEcNAE8CAgBAMAMAMEIAYNAEQoBUAIYgCsBQAgBAIAQA8CAgBAMAYEsBAQAQEI4BIQsBgCQAkBEME8CAgBAMEUEkBIMEQcNBAQMwBgCMAcIQAUIMAIAMIMIQIkBAQMYIQAUgBI4B1BAQAkBAQAgDAsBAYMgBAQAUYMgBNAsBkCMAkBAQAgDAsBAYMgBAQAUYMYIANAsBkCMAkBAQAgDAkCMcEQAUgBIcNAsBkCMAsCIkDAoBAIEgBJAMcAIAkBkCQsBsHM4DwEMAIEMAIEIVAAgBAQAIAIEMA4BAQEYAIAcEsBEMkEkJAsEUwDMkBA0EAgCEI8FsEAYAMAgBIVAsD0I8EkBoFEIMsLQ0IQsKUgBAgIAIAUEgBAIAUEgFAIAUEgEAIAUEgBAIAUEgBAgBAgDAgEAIAUEgBAgFAwCU0DoE4KsB8uCgB4DIoK5BAAgBoBgDgB0CsB4BAQAMsB4LIsB0CgCAsBUkLcsF0qF0TMsLU8CEcE8EEcEkBAIAIAIAgEE4GAgCA8BEcAwCEQAoBAwKMIZAUkBEwDgCsC0DwDwCwHEgCYoGsBgoCgGgFgDwBwCgUA0iBEMA4MEsB4OUAUE0DAwEAIAUJAAgBE0GIkDA8BgC0DMkiD8vDsDAoLsB8akD0BMkIA8KEgNQkFM8LAkF8G4FI0EwBwFI4JMgGAgPMwMEgEA82ZkJ80xCkL4xEIgHgnH00rBsL8liBEwHwSgBsBYQsDAYAIAMAMA0NgE4tB8BkIE8Gc4FIkC8BUsBgDEsBAwCAUMYAgREIA8XIcEcEcEQIgBAgBkBgB8_CgEAUsBwDwW8EE8Ek2rG8ekBgFI0WkkC4KAgJAMEIEMEUA0BAIAUAMAoIAUEkBAgBA0DAUAYAJAgBAsqBMskBMsG0_nBo7mFglxC8jC87FM0__HM0__HM0__HM0__HM0__HM0__HM0__HM0__HM0__HM0__HM0__HMAI0DkM0v_H");

// D.1 Characters with bidirectional property "R" or "AL"
export const RandALCat_codepoint_ranges: Arr<number> = new Uint32Array([0x5be, 0x5be, 0x5c0, 0x5c0, 0x5c3, 0x5c3, 0x5d0, 0x5ea, 0x5f0, 0x5f4, 0x61b, 0x61b, 0x61f, 0x61f, 0x621, 0x63a, 0x640, 0x64a, 0x66d, 0x66f, 0x671, 0x6d5, 0x6dd, 0x6dd, 0x6e5, 0x6e6, 0x6fa, 0x6fe, 0x700, 0x70d, 0x710, 0x710, 0x712, 0x72c, 0x780, 0x7a5, 0x7b1, 0x7b1, 0x200f, 0x200f, 0xfb1d, 0xfb1d, 0xfb1f, 0xfb28, 0xfb2a, 0xfb36, 0xfb38, 0xfb3c, 0xfb3e, 0xfb3e, 0xfb40, 0xfb41, 0xfb43, 0xfb44, 0xfb46, 0xfbb1, 0xfbd3, 0xfd3d, 0xfd50, 0xfd8f, 0xfd92, 0xfdc7, 0xfdf0, 0xfdfc, 0xfe70, 0xfe74, 0xfe76, 0xfefc]);

// D.2 Characters with bidirectional property "L"
export const LCat_codepoint_ranges: Arr<number> = numberTable("u32", 720, "kIkDckDgGAsBAUAY4CI4DIglBIkC0D0LMgBMY8BE8BQoBAwRAwBAJBAIsCIsFI0EsBoQgBwII0EMEc8BoE0EMYI4EIAovDAIwGQMkBMQAgBkBMwBoCEIcMEM0CIYIAQMUIcEMEsBAUEJAUsBMYsBVAEM0CIYIEIEIEUIkDMIAgBkBMI8BAIYIAJB0CIYIEIRAMkBAIEQAgCAYkBsCEIcMEM0CIYIENAQEIAcEMEsBAUEJAUoBsCAIUQJAMQEIAIEQEQIQcJAUEIEQJBsBAgCsB8BJAcJB4CIkBIQgBMwDEUkBsCEIcJB4CIkBIQUAIQMEIEoBEgBAIEUkBsCEIcJB4CI8BUIYJBsBAkBEUkBsCEIkCQ8CIgBIAMYkBIdAsCI0B8FIE0BYkBwB4EEIAMEIAMAcMIYJBAIAMEIMIEoBAMQIAoBkBMEsE8CMoDIAIAYkBIkE0CAYANAsGcIUMAkGkEIQIEIAUAcAgB8CkJ0EsBgFMAUkLYsIYkKcYI4HIAINAYIAINA4EIAINA4DIAINAYIAINAYIYI4CI4DIAINAYI4EIoCcsDwEwK0B0uCsBkDYgKgCwBIM8BkCQEoBkC8BwBJAgC4GgBcIEwBYIAQkB8EkBc8KkBgFgrFsTUkLc0CMUM0EMUMcIAIAIAI4DMwGIYIAQJAYQNAVAwBYJAYoCAsMA4BAsQAUAMkBIARAcAIAIAIMJBYQIYQ8CsEs2BwIsDA8gB0JwjLIoDhBAQMQU0KcJAkLIMY8EU0LI8EkHwFQsE0DsDQkGgCsBU4FI4OUoMM4DI02ZsJ00xCsLwxEwuHs0rB0L0liBMoH4SY0BQohEkDckDwBgLQUMUMUMIwkD4DIM0BoD4W0EM0Es2rG0esB4EQwHQgBkCEgB0DU8FskCwKI4IIEMAMENAIsBIAIMIEIgIINAcIYIsDIMIQIAQYIkqBUkkB8moB46mFolxC0jCs8lgD0__HM0__H");

// End of stringprep tables

/** Is the given Unicode codepoint in the given table of ranges? */
export function codepoint_range_cmp(a: any, b: any): number {
  const key: Arr<number> = asArr(a, "u32");
  const range: Arr<number> = asArr(b, "u32");
  if (key[0] < range[0]) {
    return -1; // less than lower bound
  }
  if (key[0] > range[1]) {
    return 1; // greater than upper bound
  }
  return 0; // within range
}

export function is_code_in_table(code_in: number, map: Arr<number>, mapsize: number): boolean {
  const code = scalarBox("u32", code_in);
  if (code[0] < map[0] || code[0] > map[mapsize - 1]) {
    return false;
  }
  if (bsearch(typed(code, "u32"), typed(map, "u32"), Math.trunc(mapsize / 2), 8, codepoint_range_cmp)) {
    return true;
  } else {
    return false;
  }
}

/**
 * Calculate the length in characters of a null-terminated UTF-8 string.
 *
 * Returns -1 if the input is not valid UTF-8.
 */
export function pg_utf8_string_len(source: Ptr): number {
  let p$: Mem = memOf(source), p = offOf(source);
  let l: number = 0;
  let num_chars: number = 0;
  let len: number = strlen(source);
  while (len) {
    l = pg_utf_mblen_private(ptrTo(p$, p));
    if (len < l || !pg_utf8_islegal(ptrTo(p$, p), l)) {
      return -1;
    }
    p += l;
    len -= l;
    num_chars++;
  }
  return num_chars;
}

/**
 * pg_saslprep - Normalize a password with SASLprep.
 *
 * SASLprep requires the input to be in UTF-8 encoding, but PostgreSQL
 * supports many encodings, so we don't blindly assume that.  pg_saslprep
 * will check if the input looks like valid UTF-8, and returns
 * SASLPREP_INVALID_UTF8 if not.
 *
 * If the string contains prohibited characters (or more precisely, if the
 * output string would contain prohibited characters after normalization),
 * returns SASLPREP_PROHIBITED.
 *
 * On success, returns SASLPREP_SUCCESS, and the normalized string in
 * *output.
 *
 * In frontend, the normalized string is malloc'd, and the caller is
 * responsible for freeing it.  If an allocation fails, returns
 * SASLPREP_OOM.  In backend, the normalized string is palloc'd instead,
 * and a failed allocation leads to ereport(ERROR).
 */
export function pg_saslprep(input: Ptr, output: Arr<Ptr>): pg_saslprep_rc {
  let input_chars: Arr<number> = null;
  let output_chars: Arr<number> = null;
  let input_size: number = 0;
  let result: Ptr = null;
  let result_size: number = 0;
  let count: number = 0;
  let i: number = 0;
  let contains_RandALCat: boolean = false;
  let p$: Mem = null, p = 0;
  let outp$: Mem = null, outp = 0;
  let wp$: Arr<number> = null, wp = 0;
  oom: {
    prohibited: {
      input_chars = null;
      output_chars = null;
      // Ensure we return *output as NULL on failure
      output[0] = null;
      // Convert the input from UTF-8 to an array of Unicode codepoints.
      //
      // This also checks that the input is a legal UTF-8 string.
      input_size = pg_utf8_string_len(input);
      if (input_size < 0) {
        return 4294967294;
      }
      if (input_size >= Math.trunc(MaxAllocSize / 4)) {
        break oom;
      }
      input_chars = numbers(Uint32Array, input_size + 1);
      if (input_chars === null) {
        break oom;
      }
      p$ = memOf(input), p = offOf(input);
      for (i = 0; i < input_size; i++) {
        input_chars[i] = utf8_to_unicode(ptrTo(p$, p));
        p += pg_utf_mblen_private(ptrTo(p$, p));
      }
      input_chars[i] = 0 /* \x0 */;
      // The steps below correspond to the steps listed in [RFC3454], Section
      // "2. Preparation Overview"
      // 1) Map -- For each character in the input, check if it has a mapping
      // and, if so, replace it with its mapping.
      count = 0;
      for (i = 0; i < input_size; i++) {
        const code: number = input_chars[i];
        if (is_code_in_table(code, non_ascii_space_ranges, 12)) {
          input_chars[count++] = 0x20;
        } else if (is_code_in_table(code, commonly_mapped_to_nothing_ranges, 16)) {
          // map to nothing
        } else {
          input_chars[count++] = code;
        }
      }
      input_chars[count] = 0 /* \x0 */;
      input_size = count;
      if (input_size === 0) {
        break prohibited;
      }
      // don't allow empty password
      // 2) Normalize -- Normalize the result of step 1 using Unicode
      // normalization.
      output_chars = unicode_normalize(UNICODE_NFKC, input_chars);
      if (output_chars === null) {
        break oom;
      }
      // 3) Prohibit -- Check for any characters that are not allowed in the
      // output.  If any are found, return an error.
      for (i = 0; i < input_size; i++) {
        const code: number = input_chars[i];
        if (is_code_in_table(code, prohibited_output_ranges, 72)) {
          break prohibited;
        }
        if (is_code_in_table(code, unassigned_codepoint_ranges, 792)) {
          break prohibited;
        }
      }
      // 4) Check bidi -- Possibly check for right-to-left characters, and if
      // any are found, make sure that the whole string satisfies the
      // requirements for bidirectional strings.  If the string does not satisfy
      // the requirements for bidirectional strings, return an error.
      //
      // [RFC3454], Section "6. Bidirectional Characters" explains in more
      // detail what that means:
      //
      // "In any profile that specifies bidirectional character handling, all
      // three of the following requirements MUST be met:
      //
      // 1) The characters in section 5.8 MUST be prohibited.
      //
      // 2) If a string contains any RandALCat character, the string MUST NOT
      // contain any LCat character.
      //
      // 3) If a string contains any RandALCat character, a RandALCat character
      // MUST be the first character of the string, and a RandALCat character
      // MUST be the last character of the string."
      contains_RandALCat = false;
      for (i = 0; i < input_size; i++) {
        const code: number = input_chars[i];
        if (is_code_in_table(code, RandALCat_codepoint_ranges, 68)) {
          contains_RandALCat = true;
          break;
        }
      }
      if (contains_RandALCat) {
        const first: number = input_chars[0];
        const last: number = input_chars[input_size - 1];
        for (i = 0; i < input_size; i++) {
          const code: number = input_chars[i];
          if (is_code_in_table(code, LCat_codepoint_ranges, 720)) {
            break prohibited;
          }
        }
        if (!is_code_in_table(first, RandALCat_codepoint_ranges, 68) || !is_code_in_table(last, RandALCat_codepoint_ranges, 68)) {
          break prohibited;
        }
      }
      // Finally, convert the result back to UTF-8.
      result_size = 0;
      for (wp$ = output_chars, wp = 0; wp$[wp]; subArr(wp$, wp++)) {
        const buf = newBytes(4);
        unicode_to_utf8(wp$[wp], buf);
        result_size += pg_utf_mblen_private(buf);
      }
      result = palloc(result_size + 1);
      if (result === null) {
        break oom;
      }
      // There are no error exits below here, so the error exit paths don't need
      // to worry about possibly freeing "result".
      outp$ = memOf(result), outp = offOf(result);
      for (wp$ = output_chars, wp = 0; wp$[wp]; subArr(wp$, wp++)) {
        unicode_to_utf8(wp$[wp], ptrTo(outp$, outp));
        outp += pg_utf_mblen_private(ptrTo(outp$, outp));
      }
      outp$.u8[outp] = 0 /* \x0 */;
      pfree(typed(input_chars, "u32"));
      pfree(typed(output_chars, "u32"));
      output[0] = result;
      return SASLPREP_SUCCESS;
    }
    if (input_chars) {
      pfree(typed(input_chars, "u32"));
    }
    if (output_chars) {
      pfree(typed(output_chars, "u32"));
    }
    return 4294967293;
  }
  if (input_chars) {
    pfree(typed(input_chars, "u32"));
  }
  if (output_chars) {
    pfree(typed(output_chars, "u32"));
  }
  return 4294967295;
}
