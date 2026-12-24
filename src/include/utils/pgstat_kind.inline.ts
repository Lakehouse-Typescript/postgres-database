import { PGSTAT_KIND_BUILTIN_MAX, PGSTAT_KIND_BUILTIN_MIN, PGSTAT_KIND_CUSTOM_MAX, PGSTAT_KIND_CUSTOM_MIN } from './pgstat_kind.ts';

export function pgstat_is_kind_builtin(kind: number): boolean {
  return kind >= PGSTAT_KIND_BUILTIN_MIN && kind <= PGSTAT_KIND_BUILTIN_MAX;
}

export function pgstat_is_kind_custom(kind: number): boolean {
  return kind >= PGSTAT_KIND_CUSTOM_MIN && kind <= PGSTAT_KIND_CUSTOM_MAX;
}
