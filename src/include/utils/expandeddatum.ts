import { Layout, Ptr, Struct, elemAt, newBytes, setArr, zeroArr } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';

export const EOH_HEADER_MAGIC = -1;
export type EOM_get_flat_size_method = (a0: ExpandedObjectHeader) => number;
export type EOM_flatten_into_method = (a0: ExpandedObjectHeader, a1: any, a2: number) => void;

/** Struct of function pointers for an expanded object's methods */
export class ExpandedObjectMethods extends Struct {
  get_flat_size: EOM_get_flat_size_method = null;
  flatten_into: EOM_flatten_into_method = null;
  $copy(s: any): void { this.get_flat_size = s.get_flat_size; this.flatten_into = s.flatten_into; }
  $clear(): void { this.get_flat_size = null; this.flatten_into = null; }
  static at(p: ExpandedObjectMethods, i: number): ExpandedObjectMethods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["get_flat_size", 0, "ptr", 0], ["flatten_into", 8, "ptr", 0]];
}

/**
 * Every expanded object must contain this header; typically the header
 * is embedded in some larger struct that adds type-specific fields.
 *
 * It is presumed that the header object and all subsidiary data are stored
 * in eoh_context, so that the object can be freed by deleting that context,
 * or its storage lifespan can be altered by reparenting the context.
 * (In principle the object could own additional resources, such as malloc'd
 * storage, and use a memory context reset callback to free them upon reset or
 * deletion of eoh_context.)
 *
 * We set up two TOAST pointers within the standard header, one read-write
 * and one read-only.  This allows functions to return either kind of pointer
 * without making an additional allocation, and in particular without worrying
 * whether a separately palloc'd object would have sufficient lifespan.
 * But note that these pointers are just a convenience; a pointer object
 * appearing somewhere else would still be legal.
 *
 * The typedef declaration for this appears in varatt.h.
 */
export class ExpandedObjectHeader extends Struct {
  /** always EOH_HEADER_MAGIC, see below */
  vl_len_: number = 0;
  eoh_methods: ExpandedObjectMethods = null;
  eoh_context: MemoryContextData = null;
  eoh_rw_ptr: Ptr = newBytes(10);
  eoh_ro_ptr: Ptr = newBytes(10);
  $copy(s: any): void { this.vl_len_ = s.vl_len_; this.eoh_methods = s.eoh_methods; this.eoh_context = s.eoh_context; setArr(this.eoh_rw_ptr, s.eoh_rw_ptr, 10); setArr(this.eoh_ro_ptr, s.eoh_ro_ptr, 10); }
  $clear(): void { this.vl_len_ = 0; this.eoh_methods = null; this.eoh_context = null; zeroArr(this.eoh_rw_ptr, "mem", 10, null); zeroArr(this.eoh_ro_ptr, "mem", 10, null); }
  static at(p: ExpandedObjectHeader, i: number): ExpandedObjectHeader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["vl_len_", 0, "i32", 0], ["eoh_methods", 8, "ptr", 0], ["eoh_context", 16, "ptr", 0], ["eoh_rw_ptr", 24, "mem[]", 10], ["eoh_ro_ptr", 34, "mem[]", 10]];
}
