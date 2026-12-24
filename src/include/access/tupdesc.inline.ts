import { CompactAttribute } from './tupdesc.ts';
import { FormData_pg_attribute } from '../catalog/pg_attribute.ts';
import { rawOf } from '../../runtime/c.ts';
import type { TupleDescData } from './tupdesc.ts';

/** Accessor for the i'th FormData_pg_attribute element of tupdesc. */
export function TupleDescAttr(tupdesc: TupleDescData, i: number): FormData_pg_attribute {
  const attrs: FormData_pg_attribute = FormData_pg_attribute.from(rawOf(tupdesc), 32 /* compact_attrs */ + tupdesc.natts * CompactAttribute.$size);
  return FormData_pg_attribute.at(attrs, i);
}

/** Accessor for the i'th CompactAttribute element of tupdesc. */
export function TupleDescCompactAttr(tupdesc: TupleDescData, i: number): CompactAttribute {
  const cattr: CompactAttribute = tupdesc.compact_attrs[i];
  return cattr;
}
