import { create_s, lose_s, replace_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { Ptr, allocSome, assignAs } from '../../../runtime/c.ts';
import { pfree } from '../../../runtime/memory.ts';

export const default_SN_env: SN_env = new SN_env();

export function SN_new_env(alloc_size: number): SN_env {
  const z: SN_env = allocSome(SN_env, alloc_size);
  if (z === null) {
    return null;
  }
  assignAs(SN_env, z, default_SN_env);
  z.p = create_s();
  if (z.p === null) {
    SN_delete_env(z);
    return null;
  }
  return z;
}

export function SN_delete_env(z: SN_env): void {
  if (z === null) {
    return;
  }
  if (z.p) {
    lose_s(z.p);
  }
  pfree(z);
}

export function SN_set_current(z: SN_env, size: number, s: Ptr): number {
  const err: number = replace_s(z, 0, z.l, size, s);
  z.c = 0;
  return err;
}
