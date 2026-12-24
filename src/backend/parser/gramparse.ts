import { core_YYSTYPE, core_yy_extra_type } from '../../include/parser/scanner.ts';
import { Layout, Ptr, bare, elemAt } from '../../runtime/c.ts';
import type { List } from '../../include/nodes/pg_list.ts';

/**
 * The YY_EXTRA data that a flex scanner allows us to pass around.  Private
 * state needed for raw parsing/lexing goes here.
 */
export class base_yy_extra_type extends bare(core_yy_extra_type) {
  /** is lookahead info valid? */
  have_lookahead: boolean = false;
  /** one-token lookahead */
  lookahead_token: number = 0;
  /** yylval for lookahead token */
  lookahead_yylval: core_YYSTYPE = new core_YYSTYPE();
  /** yylloc for lookahead token */
  lookahead_yylloc: number = 0;
  /** end of current token */
  lookahead_end: Ptr = null;
  /** to be put back at *lookahead_end */
  lookahead_hold_char: number = 0;
  /** final parse result is delivered here */
  parsetree: List = null;
  constructor() { super(); this.scanbuf = null; this.scanbuflen = 0; this.keywordlist = null; this.keyword_tokens = null; this.backslash_quote = 0; this.literalbuf = null; this.literallen = 0; this.literalalloc = 0; this.state_before_str_stop = 0; this.xcdepth = 0; this.dolqstart = null; this.save_yylloc = 0; this.utf16_first_part = 0; this.saw_non_ascii = false; }
  $copy(s: any): void { super.$copy(s); this.have_lookahead = s.have_lookahead; this.lookahead_token = s.lookahead_token; this.lookahead_yylval.$set(s.lookahead_yylval); this.lookahead_yylloc = s.lookahead_yylloc; this.lookahead_end = s.lookahead_end; this.lookahead_hold_char = s.lookahead_hold_char; this.parsetree = s.parsetree; }
  $clear(): void { super.$clear(); this.have_lookahead = false; this.lookahead_token = 0; this.lookahead_yylval.$zero(); this.lookahead_yylloc = 0; this.lookahead_end = null; this.lookahead_hold_char = 0; this.parsetree = null; }
  static at(p: base_yy_extra_type, i: number): base_yy_extra_type { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["have_lookahead", 88, "bool", 0], ["lookahead_token", 92, "i32", 0], ["lookahead_yylval", 96, "obj", 0, () => core_YYSTYPE], ["lookahead_yylloc", 104, "i32", 0], ["lookahead_end", 112, "ptr", 0], ["lookahead_hold_char", 120, "i8", 0], ["parsetree", 128, "ptr", 0]];
}
