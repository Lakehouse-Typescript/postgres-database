// contrib/hstore/hstore_compat.c
//
// Notes on old/new hstore format disambiguation.
//
// There are three formats to consider:
// 1) old contrib/hstore (referred to as hstore-old)
// 2) prerelease pgfoundry hstore
// 3) new contrib/hstore
//
// (2) and (3) are identical except for the HS_FLAG_NEWVERSION
// bit, which is set in (3) but not (2).
//
// Values that are already in format (3), or which are
// unambiguously in format (2), are handled by the first
// "return immediately" test in hstoreUpgrade().
//
// To stress a point: we ONLY get here with possibly-ambiguous
// values if we're doing some sort of in-place migration from an
// old prerelease pgfoundry hstore-new; and we explicitly don't
// support that without fixing up any potentially padded values
// first. Most of the code here is serious overkill, but the
// performance penalty isn't serious (especially compared to the
// palloc() that we have to do anyway) and the belt-and-braces
// validity checks provide some reassurance. (If for some reason
// we get a value that would have worked on the old code, but
// which would be botched by the conversion code, the validity
// checks will fail it first so we get an error rather than bad
// data.)
//
// Note also that empty hstores are the same in (2) and (3), so
// there are some special-case paths for them.
//
// We tell the difference between formats (2) and (3) as follows (but
// note that there are some edge cases where we can't tell; see
// comments in hstoreUpgrade):
//
// First, since there must be at least one entry, we look at
// how the bits line up. The new format looks like:
//
// 10kkkkkkkkkkkkkkkkkkkkkkkkkkkkkk  (k..k = keylen)
// 0nvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv  (v..v = keylen+vallen)
//
// The old format looks like one of these, depending on endianness
// and bitfield layout: (k..k = keylen, v..v = vallen, p..p = pos,
// n = isnull)
//
// kkkkkkkkkkkkkkkkvvvvvvvvvvvvvvvv
// nppppppppppppppppppppppppppppppp
//
// kkkkkkkkkkkkkkkkvvvvvvvvvvvvvvvv
// pppppppppppppppppppppppppppppppn
//
// vvvvvvvvvvvvvvvvkkkkkkkkkkkkkkkk
// nppppppppppppppppppppppppppppppp
//
// vvvvvvvvvvvvvvvvkkkkkkkkkkkkkkkk
// pppppppppppppppppppppppppppppppn   (usual i386 format)
//
// If the entry is in old format, for the first entry "pos" must be 0.
// We can obviously see that either keylen or vallen must be >32768
// for there to be any ambiguity (which is why lengths less than that
// are fasttracked in hstore.h) Since "pos"==0, the "v" field in the
// new-format interpretation can only be 0 or 1, which constrains all
// but three bits of the old-format's k and v fields. But in addition
// to all of this, the data length implied by the keylen and vallen
// must fit in the varlena size. So the only ambiguous edge case for
// hstores with only one entry occurs between a new-format entry with
// an excess (~32k) of padding, and an old-format entry. But we know
// which format to use in that case based on how we were compiled, so
// no actual data corruption can occur.
//
// If there is more than one entry, the requirement that keys do not
// decrease in length, and that positions increase contiguously, and
// that the end of the data not be beyond the end of the varlena
// itself, disambiguates in almost all other cases. There is a small
// set of ambiguous cases which could occur if the old-format value
// has a large excess of padding and just the right pattern of key
// sizes, but these are also handled based on how we were compiled.
//
// The otherwise undocumented function hstore_version_diag is provided
// for testing purposes.
import { pg_detoast_datum, pg_detoast_datum_copy } from '../../backend/utils/fmgr/fmgr.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { Datum, Mem, Ptr, View, allocator, asView, reserve, reserved, samePtr, struct } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum, SET_VARSIZE, VARSIZE } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { HENTRY_ISFIRST, HENTRY_ISNULL, HENTRY_POSMASK, HEntry, HS_FLAG_NEWVERSION, HStore } from './hstore.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/**
 * This is the structure used for entries in the old contrib/hstore
 * implementation. Notice that this is the same size as the new entry
 * (two 32-bit words per key/value pair) and that the header is the
 * same, so the old and new versions of ARRPTR, STRPTR, CALCDATASIZE
 * etc. are compatible.
 *
 * If the above statement isn't true on some bizarre platform, we're
 * a bit hosed.
 */
export class HOldEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get keylen(): number { return this.$m.getU16(this.$o); }
  set keylen(v: number) { this.$m.setU16(this.$o, v); }
  get vallen(): number { return this.$m.getU16(this.$o + 2); }
  set vallen(v: number) { this.$m.setU16(this.$o + 2, v); }
  get valisnull(): number { return (this.$m.getU32(this.$o + 4) >>> 0) & 1; }
  set valisnull(v: number) { this.$m.setU32(this.$o + 4, (this.$m.getU32(this.$o + 4) & 4294967294) | ((v & 1) << 0)); }
  get pos(): number { return (this.$m.getU32(this.$o + 4) >>> 1) & 2147483647; }
  set pos(v: number) { this.$m.setU32(this.$o + 4, (this.$m.getU32(this.$o + 4) & 1) | ((v & 2147483647) << 1)); }
  static of(p: any): HOldEntry { return p === null || p.constructor === HOldEntry ? p : p.$m !== undefined ? new HOldEntry(p.$m, p.$o) : asView(HOldEntry, p); }
  static at(p: Ptr, i: number): HOldEntry { return new HOldEntry(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): HOldEntry { return new HOldEntry(p.$m, p.$o + n); }
  static alloc(n: number = 8): HOldEntry { const o = reserve(n); return new HOldEntry(reserved, o); }
  static palloc(n: number = 8): HOldEntry { const o = allocator.take(allocator.current(), n); return new HOldEntry(reserved, o); }
  static $size = 8;
}

/** For error reports. */
const $c = 'hstore_compat.c';

// This is the structure used for entries in the old contrib/hstore
// implementation. Notice that this is the same size as the new entry
// (two 32-bit words per key/value pair) and that the header is the
// same, so the old and new versions of ARRPTR, STRPTR, CALCDATASIZE
// etc. are compatible.
//
// If the above statement isn't true on some bizarre platform, we're
// a bit hosed.

/**
 * Validity test for a new-format hstore.
 * 0 = not valid
 * 1 = valid but with "slop" in the length
 * 2 = exactly valid
 */
export function hstoreValidNewFormat(hs: HStore): number {
  const count: number = hs.size_ & 0xfffffff | 0;
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  const buflen: number = (count ? HEntry.at(entries, 2 * count - 1).entry & 0x3fffffff : 0) | 0;
  const vsize: number = count * 2 * HEntry.$size + HStore.$size + buflen | 0;
  let i: number = 0;
  if ((hs.size_ & HS_FLAG_NEWVERSION) >>> 0) {
    return 2;
  }
  if (count === 0) {
    return 2;
  }
  if (!((entries.entry & 0x80000000) >>> 0 !== 0)) {
    return 0;
  }
  if (vsize > VARSIZE(hs)) {
    return 0;
  }
  // entry position must be nondecreasing
  for (i = 1; i < 2 * count; ++i) {
    if ((HEntry.at(entries, i).entry & 0x80000000) >>> 0 !== 0 || (HEntry.at(entries, i).entry & 0x3fffffff) < (HEntry.at(entries, i - 1).entry & 0x3fffffff)) {
      return 0;
    }
  }
  // key length must be nondecreasing and keys must not be null
  for (i = 1; i < count; ++i) {
    if (((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) < ((HEntry.at(entries, 2 * (i - 1)).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * (i - 1)).entry & 0x3fffffff : ((HEntry.at(entries, 2 * (i - 1)).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * (i - 1)), -1).entry & 0x3fffffff)) >>> 0)) {
      return 0;
    }
    if ((HEntry.at(entries, 2 * i).entry & 0x40000000) !== 0) {
      return 0;
    }
  }
  if (vsize !== VARSIZE(hs)) {
    return 1;
  }
  return 2;
}

/**
 * Validity test for an old-format hstore.
 * 0 = not valid
 * 1 = valid but with "slop" in the length
 * 2 = exactly valid
 */
export function hstoreValidOldFormat(hs: HStore): number {
  const count: number = hs.size_ | 0;
  const entries: HOldEntry = HOldEntry.of(HEntry.of(HStore.at(hs, 1)));
  let vsize: number = 0;
  let lastpos: number = 0;
  let i: number = 0;
  if ((hs.size_ & HS_FLAG_NEWVERSION) >>> 0) {
    return 0;
  }
  if (count === 0) {
    return 2;
  }
  if (count > 0xfffffff) {
    return 0;
  }
  if (count * 2 * HEntry.$size + HStore.$size + 0 > VARSIZE(hs)) {
    return 0;
  }
  if ((entries.pos | 0) !== 0) {
    return 0;
  }
  // key length must be nondecreasing
  for (i = 1; i < count; ++i) {
    if (HOldEntry.at(entries, i).keylen < HOldEntry.at(entries, i - 1).keylen) {
      return 0;
    }
  }
  // entry position must be strictly increasing, except for the first entry
  // (which can be ""=>"" and thus zero-length); and all entries must be
  // properly contiguous
  for (i = 0; i < count; ++i) {
    if ((HOldEntry.at(entries, i).pos | 0) !== lastpos) {
      return 0;
    }
    lastpos += HOldEntry.at(entries, i).keylen + (HOldEntry.at(entries, i).valisnull | 0 ? 0 : HOldEntry.at(entries, i).vallen);
  }
  vsize = count * 2 * HEntry.$size + HStore.$size + lastpos | 0;
  if (vsize > VARSIZE(hs)) {
    return 0;
  }
  if (vsize !== VARSIZE(hs)) {
    return 1;
  }
  return 2;
}

/** hstoreUpgrade: PG_DETOAST_DATUM plus support for conversion of old hstores */
export function hstoreUpgrade(orig: Datum): HStore {
  let hs: HStore = HStore.of(pg_detoast_datum(DatumGetPointer(orig)));
  let valid_new: number = 0;
  let valid_old: number = 0;
  // Return immediately if no conversion needed
  if ((hs.size_ & HS_FLAG_NEWVERSION) >>> 0) {
    return hs;
  }
  // Do we have a writable copy? If not, make one.
  if (samePtr(hs, DatumGetPointer(orig))) {
    hs = HStore.of(pg_detoast_datum_copy(DatumGetPointer(orig)));
  }
  if (hs.size_ === 0 || VARSIZE(hs) < 32768 && (HEntry.of(HStore.at(hs, 1)).entry & 0x80000000) >>> 0 !== 0) {
    hs.size_ = (hs.size_ & 0xfffffff | 0x80000000) >>> 0;
    {
      const bl: number = (hs.size_ & 0xfffffff ? HEntry.at(HEntry.of(HStore.at(hs, 1)), ((Math.imul(2, hs.size_ & 0xfffffff) >>> 0) - 1) >>> 0).entry & 0x3fffffff : 0) | 0;
      SET_VARSIZE(hs, (Math.imul(hs.size_ & 0xfffffff, 2) >>> 0) * HEntry.$size + HStore.$size + bl);
    }
    return hs;
  }
  valid_new = hstoreValidNewFormat(hs);
  valid_old = hstoreValidOldFormat(hs);
  if (valid_old === 0 || hs.size_ === 0) {
    if (valid_new) {
      // force the "new version" flag and the correct varlena length.
      hs.size_ = (hs.size_ & 0xfffffff | 0x80000000) >>> 0;
      {
        const bl: number = (hs.size_ & 0xfffffff ? HEntry.at(HEntry.of(HStore.at(hs, 1)), ((Math.imul(2, hs.size_ & 0xfffffff) >>> 0) - 1) >>> 0).entry & 0x3fffffff : 0) | 0;
        SET_VARSIZE(hs, (Math.imul(hs.size_ & 0xfffffff, 2) >>> 0) * HEntry.$size + HStore.$size + bl);
      }
      return hs;
    } else {
      throw elog(21, $c, 273, 'hstoreUpgrade')("invalid hstore value found");
    }
  }
  // this is the tricky edge case. It is only possible in some quite extreme
  // cases (the hstore must have had a lot of wasted padding space at the
  // end). But the only way a "new" hstore value could get here is if we're
  // upgrading in place from a pre-release version of hstore-new (NOT
  // contrib/hstore), so we work off the following assumptions: 1. If you're
  // moving from old contrib/hstore to hstore-new, you're required to fix up
  // any potential conflicts first, e.g. by running ALTER TABLE ... USING
  // col::text::hstore; on all hstore columns before upgrading. 2. If you're
  // moving from old contrib/hstore to new contrib/hstore, then "new" values
  // are impossible here 3. If you're moving from pre-release hstore-new to
  // hstore-new, then "old" values are impossible here 4. If you're moving
  // from pre-release hstore-new to new contrib/hstore, you're not doing so
  // as an in-place upgrade, so there is no issue So the upshot of all this
  // is that we can treat all the edge cases as "new" if we're being built
  // as hstore-new, and "old" if we're being built as contrib/hstore.
  //
  // XXX the WARNING can probably be downgraded to DEBUG1 once this has been
  // beta-tested. But for now, it would be very useful to know if anyone can
  // actually reach this case in a non-contrived setting.
  if (valid_new) {
    elog(19, $c, 311, 'hstoreUpgrade')?.("ambiguous hstore value resolved as hstore-old");
  }
  {
    // must have an old-style value. Overwrite it in place as a new-style one.
    const count: number = hs.size_ | 0;
    const new_entries: HEntry = HEntry.of(HStore.at(hs, 1));
    const old_entries: HOldEntry = HOldEntry.of(HEntry.of(HStore.at(hs, 1)));
    let i: number = 0;
    for (i = 0; i < count; ++i) {
      const pos: number = HOldEntry.at(old_entries, i).pos;
      const keylen: number = HOldEntry.at(old_entries, i).keylen;
      let vallen: number = HOldEntry.at(old_entries, i).vallen;
      const isnull: boolean = HOldEntry.at(old_entries, i).valisnull !== 0;
      if (isnull) {
        vallen = 0;
      }
      HEntry.at(new_entries, 2 * i).entry = (pos + keylen) >>> 0 & HENTRY_POSMASK;
      HEntry.at(new_entries, 2 * i + 1).entry = ((((pos + keylen) >>> 0) + vallen) >>> 0 & HENTRY_POSMASK | (isnull ? HENTRY_ISNULL : 0) >>> 0) >>> 0;
    }
    if (count) {
      new_entries.entry = (new_entries.entry | HENTRY_ISFIRST) >>> 0;
    }
    hs.size_ = (count >>> 0 | 0x80000000) >>> 0;
    {
      const bl: number = (count ? HEntry.at(HEntry.of(HStore.at(hs, 1)), 2 * count - 1).entry & 0x3fffffff : 0) | 0;
      SET_VARSIZE(hs, count * 2 * HEntry.$size + HStore.$size + bl);
    }
  }
  return hs;
}

let pg_finfo_hstore_version_diag$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_version_diag(): Pg_finfo_record {
  return pg_finfo_hstore_version_diag$my_finfo;
}

export function hstore_version_diag(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = HStore.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const valid_new: number = hstoreValidNewFormat(hs);
  const valid_old: number = hstoreValidOldFormat(hs);
  return Int32GetDatum(valid_old * 10 + valid_new);
}
