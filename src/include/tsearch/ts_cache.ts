import { FmgrInfo } from '../fmgr.ts';
import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * All TS*CacheEntry structs must share this common header
 * (see InvalidateTSCacheCallBack)
 */
export class TSAnyCacheEntry extends Struct {
  objId: Oid = 0;
  isvalid: boolean = false;
  $copy(s: any): void { this.objId = s.objId; this.isvalid = s.isvalid; }
  $clear(): void { this.objId = 0; this.isvalid = false; }
  static at(p: TSAnyCacheEntry, i: number): TSAnyCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["objId", 0, "u32", 0], ["isvalid", 4, "bool", 0]];
}

export class TSParserCacheEntry extends Struct {
  /** OID of the parser */
  prsId: Oid = 0;
  isvalid: boolean = false;
  startOid: Oid = 0;
  tokenOid: Oid = 0;
  endOid: Oid = 0;
  headlineOid: Oid = 0;
  lextypeOid: Oid = 0;
  prsstart: FmgrInfo = new FmgrInfo();
  prstoken: FmgrInfo = new FmgrInfo();
  prsend: FmgrInfo = new FmgrInfo();
  prsheadline: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.prsId = s.prsId; this.isvalid = s.isvalid; this.startOid = s.startOid; this.tokenOid = s.tokenOid; this.endOid = s.endOid; this.headlineOid = s.headlineOid; this.lextypeOid = s.lextypeOid; this.prsstart.$set(s.prsstart); this.prstoken.$set(s.prstoken); this.prsend.$set(s.prsend); this.prsheadline.$set(s.prsheadline); }
  $clear(): void { this.prsId = 0; this.isvalid = false; this.startOid = 0; this.tokenOid = 0; this.endOid = 0; this.headlineOid = 0; this.lextypeOid = 0; this.prsstart.$zero(); this.prstoken.$zero(); this.prsend.$zero(); this.prsheadline.$zero(); }
  static at(p: TSParserCacheEntry, i: number): TSParserCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["prsId", 0, "u32", 0], ["isvalid", 4, "bool", 0], ["startOid", 8, "u32", 0], ["tokenOid", 12, "u32", 0], ["endOid", 16, "u32", 0], ["headlineOid", 20, "u32", 0], ["lextypeOid", 24, "u32", 0], ["prsstart", 32, "obj", 0, () => FmgrInfo], ["prstoken", 80, "obj", 0, () => FmgrInfo], ["prsend", 128, "obj", 0, () => FmgrInfo], ["prsheadline", 176, "obj", 0, () => FmgrInfo]];
}

export class TSDictionaryCacheEntry extends Struct {
  dictId: Oid = 0;
  isvalid: boolean = false;
  lexizeOid: Oid = 0;
  lexize: FmgrInfo = new FmgrInfo();
  /** memory context to store private data */
  dictCtx: MemoryContextData = null;
  dictData: any = null;
  $copy(s: any): void { this.dictId = s.dictId; this.isvalid = s.isvalid; this.lexizeOid = s.lexizeOid; this.lexize.$set(s.lexize); this.dictCtx = s.dictCtx; this.dictData = s.dictData; }
  $clear(): void { this.dictId = 0; this.isvalid = false; this.lexizeOid = 0; this.lexize.$zero(); this.dictCtx = null; this.dictData = null; }
  static at(p: TSDictionaryCacheEntry, i: number): TSDictionaryCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["dictId", 0, "u32", 0], ["isvalid", 4, "bool", 0], ["lexizeOid", 8, "u32", 0], ["lexize", 16, "obj", 0, () => FmgrInfo], ["dictCtx", 64, "ptr", 0], ["dictData", 72, "ptr", 0]];
}

export class ListDictionary extends Struct {
  len: number = 0;
  dictIds: Arr<Oid> = null;
  $copy(s: any): void { this.len = s.len; this.dictIds = s.dictIds; }
  $clear(): void { this.len = 0; this.dictIds = null; }
  static at(p: ListDictionary, i: number): ListDictionary { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i32", 0], ["dictIds", 8, "ptr", 0]];
}

export class TSConfigCacheEntry extends Struct {
  cfgId: Oid = 0;
  isvalid: boolean = false;
  prsId: Oid = 0;
  lenmap: number = 0;
  map: ListDictionary = null;
  $copy(s: any): void { this.cfgId = s.cfgId; this.isvalid = s.isvalid; this.prsId = s.prsId; this.lenmap = s.lenmap; this.map = s.map; }
  $clear(): void { this.cfgId = 0; this.isvalid = false; this.prsId = 0; this.lenmap = 0; this.map = null; }
  static at(p: TSConfigCacheEntry, i: number): TSConfigCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cfgId", 0, "u32", 0], ["isvalid", 4, "bool", 0], ["prsId", 8, "u32", 0], ["lenmap", 12, "i32", 0], ["map", 16, "ptr", 0]];
}
