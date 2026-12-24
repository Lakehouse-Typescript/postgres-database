import { MULTIXACT_FLAGBYTES_PER_GROUP, MULTIXACT_MEMBERGROUPS_PER_PAGE, MULTIXACT_MEMBERGROUP_SIZE, MULTIXACT_MEMBERS_PER_MEMBERGROUP, MULTIXACT_MEMBERS_PER_PAGE, MULTIXACT_OFFSETS_PER_PAGE, MXACT_MEMBER_BITS_PER_XACT } from './multixact_internal.ts';
import { SLRU_PAGES_PER_SEGMENT } from '../pg_config_manual.ts';
import type { MultiXactId, MultiXactOffset } from '../c.ts';

export function MultiXactIdToOffsetPage(multi: MultiXactId): bigint {
  return BigInt(Math.trunc(multi / MULTIXACT_OFFSETS_PER_PAGE));
}

export function MultiXactIdToOffsetEntry(multi: MultiXactId): number {
  return multi % MULTIXACT_OFFSETS_PER_PAGE | 0;
}

export function MultiXactIdToOffsetSegment(multi: MultiXactId): bigint {
  return MultiXactIdToOffsetPage(multi) / 32n;
}

/** page in which a member is to be found */
export function MXOffsetToMemberPage(offset: MultiXactOffset): bigint {
  return BigInt(Math.trunc(offset / MULTIXACT_MEMBERS_PER_PAGE));
}

export function MXOffsetToMemberSegment(offset: MultiXactOffset): bigint {
  return MXOffsetToMemberPage(offset) / 32n;
}

/** Location (byte offset within page) of flag word for a given member */
export function MXOffsetToFlagsOffset(offset: MultiXactOffset): number {
  const group_: MultiXactOffset = Math.trunc(offset / MULTIXACT_MEMBERS_PER_MEMBERGROUP);
  const grouponpg: number = group_ % MULTIXACT_MEMBERGROUPS_PER_PAGE | 0;
  const byteoff: number = grouponpg * MULTIXACT_MEMBERGROUP_SIZE | 0;
  return byteoff;
}

export function MXOffsetToFlagsBitShift(offset: MultiXactOffset): number {
  const member_in_group: number = offset % MULTIXACT_MEMBERS_PER_MEMBERGROUP | 0;
  const bshift: number = member_in_group * MXACT_MEMBER_BITS_PER_XACT;
  return bshift;
}

/** Location (byte offset within page) of TransactionId of given member */
export function MXOffsetToMemberOffset(offset: MultiXactOffset): number {
  const member_in_group: number = offset % MULTIXACT_MEMBERS_PER_MEMBERGROUP | 0;
  return MXOffsetToFlagsOffset(offset) + MULTIXACT_FLAGBYTES_PER_GROUP + member_in_group * 4 | 0;
}

/** Storage space consumed by a range of offsets, in bytes */
export function MultiXactOffsetStorageSize(new_offset: MultiXactOffset, old_offset: MultiXactOffset): bigint {
  let size_per_member: bigint = 0n;
  size_per_member = 5n;
  return BigInt.asUintN(64, BigInt(new_offset - old_offset) * size_per_member);
}
