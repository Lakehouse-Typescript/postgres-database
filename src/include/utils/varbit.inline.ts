import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { VarBit } from './varbit.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

/**
 * fmgr interface macros
 *
 * BIT and BIT VARYING are toastable varlena types.  They are the same
 * as far as representation goes, so we just have one set of macros.
 */
export function DatumGetVarBitP(X: Datum): VarBit {
  return VarBit.of(pg_detoast_datum(DatumGetPointer(X)));
}

export function VarBitPGetDatum(X: VarBit): Datum {
  return X ?? 0;
}
