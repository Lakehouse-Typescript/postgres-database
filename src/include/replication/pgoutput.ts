import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Arr } from '../../runtime/c.ts';

export class PGOutputData extends Struct {
  context: MemoryContextData = null;
  /** private memory context for cache data */
  cachectx: MemoryContextData = null;
  /** private memory context for publication data */
  pubctx: MemoryContextData = null;
  in_streaming: boolean = false;
  protocol_version: number = 0;
  publication_names$v: List = null;
  publication_names$p: Arr<List> = null;
  get publication_names(): List { const p = this.publication_names$p; return p === null ? this.publication_names$v : p[0]; }
  set publication_names(v: List) { const p = this.publication_names$p; if (p === null) this.publication_names$v = v; else p[0] = v; }
  get publication_names$(): Arr<List> { return (this.publication_names$p ??= fieldBox(this.publication_names$v, "ptr")); }
  publications: List = null;
  binary: boolean = false;
  streaming: number = 0;
  messages: boolean = false;
  two_phase: boolean = false;
  publish_no_origin: boolean = false;
  $copy(s: any): void { this.context = s.context; this.cachectx = s.cachectx; this.pubctx = s.pubctx; this.in_streaming = s.in_streaming; this.protocol_version = s.protocol_version; this.publication_names = s.publication_names; this.publications = s.publications; this.binary = s.binary; this.streaming = s.streaming; this.messages = s.messages; this.two_phase = s.two_phase; this.publish_no_origin = s.publish_no_origin; }
  $clear(): void { this.context = null; this.cachectx = null; this.pubctx = null; this.in_streaming = false; this.protocol_version = 0; this.publication_names = null; this.publications = null; this.binary = false; this.streaming = 0; this.messages = false; this.two_phase = false; this.publish_no_origin = false; }
  static at(p: PGOutputData, i: number): PGOutputData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["context", 0, "ptr", 0], ["cachectx", 8, "ptr", 0], ["pubctx", 16, "ptr", 0], ["in_streaming", 24, "bool", 0], ["protocol_version", 28, "u32", 0], ["publication_names", 32, "ptr", 0], ["publications", 40, "ptr", 0], ["binary", 48, "bool", 0], ["streaming", 49, "i8", 0], ["messages", 50, "bool", 0], ["two_phase", 51, "bool", 0], ["publish_no_origin", 52, "bool", 0]];
}
