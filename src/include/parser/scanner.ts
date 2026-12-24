import { ErrorContextCallback } from '../utils/elog.ts';
import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { ScanKeywordList } from '../common/kwlookup.ts';

/**
 * The scanner returns extra data about scanned tokens in this union type.
 * Note that this is a subset of the fields used in YYSTYPE of the bison
 * parsers built atop the scanner.
 */
export class core_YYSTYPE extends Struct {
  /** Every member is the same storage. */
  $v: any = null;
  /** for integer literals */
  get ival(): number { return this.$v ?? 0; }
  set ival(v: number) { this.$v = v; }
  /** for identifiers and non-integer literals */
  get str(): Ptr { return this.$v; }
  set str(v: Ptr) { this.$v = v; }
  /** canonical spelling of keywords */
  get keyword(): Ptr { return this.$v; }
  set keyword(v: Ptr) { this.$v = v; }
  $copy(s: any): void { this.$v = s.$v; }
  $clear(): void { this.$v = null; }
  static at(p: core_YYSTYPE, i: number): core_YYSTYPE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["$v", 0, "ptr", 0]];
}

/**
 * The YY_EXTRA data that a flex scanner allows us to pass around.
 * Private state needed by the core scanner goes here.  Note that the actual
 * yy_extra struct may be larger and have this as its first component, thus
 * allowing the calling parser to keep some fields of its own in YY_EXTRA.
 */
export class core_yy_extra_type extends Struct {
  scanbuf: Ptr = null;
  scanbuflen: number = 0;
  keywordlist: ScanKeywordList = null;
  keyword_tokens: Arr<number> = null;
  backslash_quote: number = 0;
  /** palloc'd expandable buffer */
  literalbuf: Ptr = null;
  /** actual current string length */
  literallen: number = 0;
  /** current allocated buffer size */
  literalalloc: number = 0;
  /** start cond. before end quote */
  state_before_str_stop: number = 0;
  /** depth of nesting in slash-star comments */
  xcdepth: number = 0;
  /** current $foo$ quote start string */
  dolqstart: Ptr = null;
  /** one-element stack for PUSH_YYLLOC() */
  save_yylloc: number = 0;
  utf16_first_part: number = 0;
  saw_non_ascii: boolean = false;
  $copy(s: any): void { this.scanbuf = s.scanbuf; this.scanbuflen = s.scanbuflen; this.keywordlist = s.keywordlist; this.keyword_tokens = s.keyword_tokens; this.backslash_quote = s.backslash_quote; this.literalbuf = s.literalbuf; this.literallen = s.literallen; this.literalalloc = s.literalalloc; this.state_before_str_stop = s.state_before_str_stop; this.xcdepth = s.xcdepth; this.dolqstart = s.dolqstart; this.save_yylloc = s.save_yylloc; this.utf16_first_part = s.utf16_first_part; this.saw_non_ascii = s.saw_non_ascii; }
  $clear(): void { this.scanbuf = null; this.scanbuflen = 0; this.keywordlist = null; this.keyword_tokens = null; this.backslash_quote = 0; this.literalbuf = null; this.literallen = 0; this.literalalloc = 0; this.state_before_str_stop = 0; this.xcdepth = 0; this.dolqstart = null; this.save_yylloc = 0; this.utf16_first_part = 0; this.saw_non_ascii = false; }
  static at(p: core_yy_extra_type, i: number): core_yy_extra_type { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["scanbuf", 0, "ptr", 0], ["scanbuflen", 8, "un64", 0], ["keywordlist", 16, "ptr", 0], ["keyword_tokens", 24, "ptr", 0], ["backslash_quote", 32, "i32", 0], ["literalbuf", 40, "ptr", 0], ["literallen", 48, "i32", 0], ["literalalloc", 52, "i32", 0], ["state_before_str_stop", 56, "i32", 0], ["xcdepth", 60, "i32", 0], ["dolqstart", 64, "ptr", 0], ["save_yylloc", 72, "i32", 0], ["utf16_first_part", 76, "i32", 0], ["saw_non_ascii", 80, "bool", 0]];
}

/** Support for scanner_errposition_callback function */
export class ScannerCallbackState extends Struct {
  yyscanner: any = null;
  location: number = 0;
  errcallback: ErrorContextCallback = new ErrorContextCallback();
  $copy(s: any): void { this.yyscanner = s.yyscanner; this.location = s.location; this.errcallback.$set(s.errcallback); }
  $clear(): void { this.yyscanner = null; this.location = 0; this.errcallback.$zero(); }
  static at(p: ScannerCallbackState, i: number): ScannerCallbackState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["yyscanner", 0, "ptr", 0], ["location", 8, "i32", 0], ["errcallback", 16, "obj", 0, () => ErrorContextCallback]];
}
