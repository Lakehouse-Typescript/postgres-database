import { COLLPROVIDER_BUILTIN, COLLPROVIDER_ICU, COLLPROVIDER_LIBC } from './pg_collation_d.ts';
import { $, Ptr } from '../../runtime/c.ts';

export function collprovider_name(c: number): Ptr {
  switch (c) {
    case COLLPROVIDER_BUILTIN:
      return $("builtin");
    case COLLPROVIDER_ICU:
      return $("icu");
    case COLLPROVIDER_LIBC:
      return $("libc");
    default:
      return $("???");
  }
}
