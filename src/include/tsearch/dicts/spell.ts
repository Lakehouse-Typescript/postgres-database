import { Regis } from './regis.ts';
import { Arr, Layout, Ptr, Struct, elemAt, fieldBox } from '../../../runtime/c.ts';
import type { MemoryContextData } from '../../nodes/memnodes.ts';
import type { pg_regex_t } from '../../regex/regex.ts';

export const FF_PREFIX = 0;
export const FLAGNUM_MAXSIZE = 65536;
export const FF_COMPOUNDFLAGMASK = 15;
export const FF_COMPOUNDONLY = 1;
export const FF_SUFFIX = 1;
export const FF_COMPOUNDPERMITFLAG = 16;
export const FF_COMPOUNDFLAG = 14;
export const FF_COMPOUNDBEGIN = 2;
export const FF_COMPOUNDLAST = 8;
export const FF_COMPOUNDMIDDLE = 4;
export const FF_COMPOUNDFORBIDFLAG = 32;
export const FF_CROSSPRODUCT = 64;
export const ANHRDSZ = 8;

/** Type of encoding affix flags in Hunspell dictionaries */

export const FM_CHAR: number = 0;
export const FM_LONG: number = 1;
export const FM_NUM: number = 2;
export type FlagMode = number;

export class SPNodeData extends Struct {
  val: number = 0;
  isword: number = 0;
  compoundflag: number = 0;
  affix: number = 0;
  node: SPNode = null;
  $copy(s: any): void { this.val = s.val; this.isword = s.isword; this.compoundflag = s.compoundflag; this.affix = s.affix; this.node = s.node; }
  $clear(): void { this.val = 0; this.isword = 0; this.compoundflag = 0; this.affix = 0; this.node = null; }
  static at(p: SPNodeData, i: number): SPNodeData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["val", 0, "u32", 0], ["isword", 1, "u32", 0], ["compoundflag", 1.125, "u32", 0], ["affix", 1.625, "u32", 0], ["node", 8, "ptr", 0]];
}

export class SPNode extends Struct {
  length: number = 0;
  data: SPNodeData[] = null;
  $copy(s: any): void { this.length = s.length; }
  $clear(): void { this.length = 0; }
  static at(p: SPNode, i: number): SPNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["length", 0, "u32", 0], ["data", 8, "obj[]", -1, () => SPNodeData]];
}

/** Represents an entry in a words list. */
export class SPELL extends Struct {
  p: spell_struct_p = new spell_struct_p();
  word: Ptr = null;
  $copy(s: any): void { this.p.$set(s.p); }
  $clear(): void { this.p.$zero(); }
  static at(p: SPELL, i: number): SPELL { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["p", 0, "obj", 0, () => spell_struct_p], ["word", 8, "mem[]", -1]];
}

/** Represents an entry in a words list. */
export class spell_struct_p extends Struct {
  flag: Ptr = null;
  $d: spell_struct_p_d = undefined;
  get d(): spell_struct_p_d { return (this.$d ??= new spell_struct_p_d()); }
  set d(v: spell_struct_p_d) { this.d.$set(v); }
  $copy(s: any): void { this.flag = s.flag; if (s.$d !== undefined) this.d.$set(s.$d); }
  $clear(): void { this.flag = null; this.$d = undefined; }
  static at(p: spell_struct_p, i: number): spell_struct_p { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["flag", 0, "ptr", 0], ["d", 0, "lazy", 0]];
}

/** d is used in mkSPNode() */
export class spell_struct_p_d extends Struct {
  affix: number = 0;
  len: number = 0;
  $copy(s: any): void { this.affix = s.affix; this.len = s.len; }
  $clear(): void { this.affix = 0; this.len = 0; }
  static at(p: spell_struct_p_d, i: number): spell_struct_p_d { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["affix", 0, "i32", 0], ["len", 4, "i32", 0]];
}

/** Represents an entry in an affix list. */
export class AFFIX extends Struct {
  flag: Ptr = null;
  type: number = 0;
  flagflags: number = 0;
  issimple: number = 0;
  isregis: number = 0;
  replen: number = 0;
  find: Ptr = null;
  repl: Ptr = null;
  reg: aff_struct_reg = new aff_struct_reg();
  $copy(s: any): void { this.flag = s.flag; this.type = s.type; this.flagflags = s.flagflags; this.issimple = s.issimple; this.isregis = s.isregis; this.replen = s.replen; this.find = s.find; this.repl = s.repl; this.reg.$set(s.reg); }
  $clear(): void { this.flag = null; this.type = 0; this.flagflags = 0; this.issimple = 0; this.isregis = 0; this.replen = 0; this.find = null; this.repl = null; this.reg.$zero(); }
  static at(p: AFFIX, i: number): AFFIX { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["flag", 0, "ptr", 0], ["type", 8, "u32", 0], ["flagflags", 8.125, "u32", 0], ["issimple", 9, "u32", 0], ["isregis", 9.125, "u32", 0], ["replen", 9.25, "u32", 0], ["find", 16, "ptr", 0], ["repl", 24, "ptr", 0], ["reg", 32, "obj", 0, () => aff_struct_reg]];
}

export class aff_struct_reg extends Struct {
  pregex$v: pg_regex_t = null;
  pregex$p: Arr<pg_regex_t> = null;
  get pregex(): pg_regex_t { const p = this.pregex$p; return p === null ? this.pregex$v : p[0]; }
  set pregex(v: pg_regex_t) { const p = this.pregex$p; if (p === null) this.pregex$v = v; else p[0] = v; }
  get pregex$(): Arr<pg_regex_t> { return (this.pregex$p ??= fieldBox(this.pregex$v, "ptr")); }
  $regis: Regis = undefined;
  get regis(): Regis { return (this.$regis ??= new Regis()); }
  set regis(v: Regis) { this.regis.$set(v); }
  $copy(s: any): void { this.pregex = s.pregex; if (s.$regis !== undefined) this.regis.$set(s.$regis); }
  $clear(): void { this.pregex = null; this.$regis = undefined; }
  static at(p: aff_struct_reg, i: number): aff_struct_reg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["pregex", 0, "ptr", 0], ["regis", 0, "lazy", 0]];
}

export class AffixNodeData extends Struct {
  val: number = 0;
  naff: number = 0;
  aff: Arr<AFFIX> = null;
  node: AffixNode = null;
  $copy(s: any): void { this.val = s.val; this.naff = s.naff; this.aff = s.aff; this.node = s.node; }
  $clear(): void { this.val = 0; this.naff = 0; this.aff = null; this.node = null; }
  static at(p: AffixNodeData, i: number): AffixNodeData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["val", 0, "u32", 0], ["naff", 1, "u32", 0], ["aff", 8, "ptr", 0], ["node", 16, "ptr", 0]];
}

export class AffixNode extends Struct {
  isvoid: number = 0;
  length: number = 0;
  data: AffixNodeData[] = null;
  $copy(s: any): void { this.isvoid = s.isvoid; this.length = s.length; }
  $clear(): void { this.isvoid = 0; this.length = 0; }
  static at(p: AffixNode, i: number): AffixNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["isvoid", 0, "u32", 0], ["length", 0.125, "u32", 0], ["data", 8, "obj[]", -1, () => AffixNodeData]];
}

export class CMPDAffix extends Struct {
  affix: Ptr = null;
  len: number = 0;
  issuffix: boolean = false;
  $copy(s: any): void { this.affix = s.affix; this.len = s.len; this.issuffix = s.issuffix; }
  $clear(): void { this.affix = null; this.len = 0; this.issuffix = false; }
  static at(p: CMPDAffix, i: number): CMPDAffix { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["affix", 0, "ptr", 0], ["len", 8, "i32", 0], ["issuffix", 12, "bool", 0]];
}

/**
 * Structure to store Hunspell options. Flag representation depends on flag
 * type. These flags are about support of compound words.
 */
export class CompoundAffixFlag extends Struct {
  flag: CompoundAffixFlag_flag = new CompoundAffixFlag_flag();
  flagMode: FlagMode = 0;
  value: number = 0;
  $copy(s: any): void { this.flag.$set(s.flag); this.flagMode = s.flagMode; this.value = s.value; }
  $clear(): void { this.flag.$zero(); this.flagMode = 0; this.value = 0; }
  static at(p: CompoundAffixFlag, i: number): CompoundAffixFlag { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["flag", 0, "obj", 0, () => CompoundAffixFlag_flag], ["flagMode", 8, "e32", 0], ["value", 12, "u32", 0]];
}

/**
 * Structure to store Hunspell options. Flag representation depends on flag
 * type. These flags are about support of compound words.
 */
export class CompoundAffixFlag_flag extends Struct {
  s: Ptr = null;
  i: number = 0;
  $copy(s: any): void { this.s = s.s; this.i = s.i; }
  $clear(): void { this.s = null; this.i = 0; }
  static at(p: CompoundAffixFlag_flag, i: number): CompoundAffixFlag_flag { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["s", 0, "ptr", 0], ["i", 0, "u32", 0]];
}

export class IspellDict extends Struct {
  maffixes: number = 0;
  naffixes: number = 0;
  Affix: AFFIX = null;
  Suffix: AffixNode = null;
  Prefix: AffixNode = null;
  Dictionary: SPNode = null;
  AffixData: Arr<Ptr> = null;
  lenAffixData: number = 0;
  nAffixData: number = 0;
  useFlagAliases: boolean = false;
  CompoundAffix: CMPDAffix = null;
  usecompound: boolean = false;
  flagMode: FlagMode = 0;
  CompoundAffixFlags: CompoundAffixFlag = null;
  nCompoundAffixFlag: number = 0;
  mCompoundAffixFlag: number = 0;
  /** temp context for construction */
  buildCxt: MemoryContextData = null;
  Spell: Arr<SPELL> = null;
  /** number of valid entries in Spell array */
  nspell: number = 0;
  /** allocated length of Spell array */
  mspell: number = 0;
  /** first free address (always maxaligned) */
  firstfree: Ptr = null;
  /** free space remaining at firstfree */
  avail: number = 0;
  $copy(s: any): void { this.maffixes = s.maffixes; this.naffixes = s.naffixes; this.Affix = s.Affix; this.Suffix = s.Suffix; this.Prefix = s.Prefix; this.Dictionary = s.Dictionary; this.AffixData = s.AffixData; this.lenAffixData = s.lenAffixData; this.nAffixData = s.nAffixData; this.useFlagAliases = s.useFlagAliases; this.CompoundAffix = s.CompoundAffix; this.usecompound = s.usecompound; this.flagMode = s.flagMode; this.CompoundAffixFlags = s.CompoundAffixFlags; this.nCompoundAffixFlag = s.nCompoundAffixFlag; this.mCompoundAffixFlag = s.mCompoundAffixFlag; this.buildCxt = s.buildCxt; this.Spell = s.Spell; this.nspell = s.nspell; this.mspell = s.mspell; this.firstfree = s.firstfree; this.avail = s.avail; }
  $clear(): void { this.maffixes = 0; this.naffixes = 0; this.Affix = null; this.Suffix = null; this.Prefix = null; this.Dictionary = null; this.AffixData = null; this.lenAffixData = 0; this.nAffixData = 0; this.useFlagAliases = false; this.CompoundAffix = null; this.usecompound = false; this.flagMode = 0; this.CompoundAffixFlags = null; this.nCompoundAffixFlag = 0; this.mCompoundAffixFlag = 0; this.buildCxt = null; this.Spell = null; this.nspell = 0; this.mspell = 0; this.firstfree = null; this.avail = 0; }
  static at(p: IspellDict, i: number): IspellDict { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["maffixes", 0, "i32", 0], ["naffixes", 4, "i32", 0], ["Affix", 8, "ptr", 0], ["Suffix", 16, "ptr", 0], ["Prefix", 24, "ptr", 0], ["Dictionary", 32, "ptr", 0], ["AffixData", 40, "ptr", 0], ["lenAffixData", 48, "i32", 0], ["nAffixData", 52, "i32", 0], ["useFlagAliases", 56, "bool", 0], ["CompoundAffix", 64, "ptr", 0], ["usecompound", 72, "bool", 0], ["flagMode", 76, "e32", 0], ["CompoundAffixFlags", 80, "ptr", 0], ["nCompoundAffixFlag", 88, "i32", 0], ["mCompoundAffixFlag", 92, "i32", 0], ["buildCxt", 96, "ptr", 0], ["Spell", 104, "ptr", 0], ["nspell", 112, "i32", 0], ["mspell", 116, "i32", 0], ["firstfree", 120, "ptr", 0], ["avail", 128, "un64", 0]];
}
