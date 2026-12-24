import { Arr, Layout, Struct, copyNested, elemAt, newArrays, zeroArr } from '../../runtime/c.ts';

export const MAX_CASE_EXPANSION = 3;
export const PG_U_FINAL_SIGMA = 1;
export const CaseLower: number = 0;
export const CaseTitle: number = 1;
export const CaseUpper: number = 2;
export const CaseFold: number = 3;
export const NCaseKind: number = 4;
export type CaseKind = number;

export class pg_special_case extends Struct {
  conditions: number = 0;
  map: Arr<Arr<number>> = newArrays(4, () => new Uint32Array(3));
  $copy(s: any): void { this.conditions = s.conditions; copyNested(this.map, s.map); }
  $clear(): void { this.conditions = 0; zeroArr(this.map, "arr", 4, null); }
  static at(p: pg_special_case, i: number): pg_special_case { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 52;
  static $layout: Layout = [["conditions", 0, "i16", 0], ["map", 4, "arr[]", 4, () => [[4,3], "u32"]]];
}
