import { Layout, Ptr, Struct, bare, elemAt } from '../../runtime/c.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { Oid } from '../postgres_ext.ts';

export const ENR_NAMED_TUPLESTORE: number = 0;
export type EphemeralNameRelationType = number;

/**
 * Some ephemeral named relations must match some relation (e.g., trigger
 * transition tables), so to properly handle cached plans and DDL, we should
 * carry the OID of that relation.  In other cases an ENR might be independent
 * of any relation which is stored in the system catalogs, so we need to be
 * able to directly store the TupleDesc.  We never need both.
 */
export class EphemeralNamedRelationMetadataData extends Struct {
  /** name used to identify the relation */
  name: Ptr = null;
  /** oid of relation to get tupdesc */
  reliddesc: Oid = 0;
  /** description of result rows */
  tupdesc: TupleDescData = null;
  /** to identify type of relation */
  enrtype: EphemeralNameRelationType = 0;
  /** estimated number of tuples */
  enrtuples: number = 0;
  $copy(s: any): void { this.name = s.name; this.reliddesc = s.reliddesc; this.tupdesc = s.tupdesc; this.enrtype = s.enrtype; this.enrtuples = s.enrtuples; }
  $clear(): void { this.name = null; this.reliddesc = 0; this.tupdesc = null; this.enrtype = 0; this.enrtuples = 0; }
  static at(p: EphemeralNamedRelationMetadataData, i: number): EphemeralNamedRelationMetadataData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["name", 0, "ptr", 0], ["reliddesc", 8, "u32", 0], ["tupdesc", 16, "ptr", 0], ["enrtype", 24, "e32", 0], ["enrtuples", 32, "f64", 0]];
}

/**
 * Ephemeral Named Relation data; used for parsing named relations not in the
 * catalog, like transition tables in AFTER triggers.
 */
export class EphemeralNamedRelationData extends bare(EphemeralNamedRelationMetadataData) {
  /** structure for execution-time access to data */
  reldata: any = null;
  constructor() { super(); this.name = null; this.reliddesc = 0; this.tupdesc = null; this.enrtype = 0; this.enrtuples = 0; }
  $copy(s: any): void { super.$copy(s); this.reldata = s.reldata; }
  $clear(): void { super.$clear(); this.reldata = null; }
  static at(p: EphemeralNamedRelationData, i: number): EphemeralNamedRelationData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["reldata", 40, "ptr", 0]];
}
