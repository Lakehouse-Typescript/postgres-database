import { HeapTupleData } from '../access/htup.ts';
import { ScanKeyData } from '../access/skey.ts';
import { dlist_node, slist_head, slist_node } from '../lib/ilist.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocArray, elemAt, newArray, owned, setArr, zeroArr } from '../../runtime/c.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { dlist_head } from '../lib/ilist.ts';
import type { Oid } from '../postgres_ext.ts';

export const CL_MAGIC = 1383485699;
export const CT_MAGIC = 1462113538;
export type CCHashFN = (a0: Datum) => number;
export type CCFastEqualFN = (a0: Datum, a1: Datum) => boolean;

export class CatCache extends Struct {
  /** cache identifier --- see syscache.h */
  id: number = 0;
  /** # of hash buckets in this cache */
  cc_nbuckets: number = 0;
  /** tuple descriptor (copied from reldesc) */
  cc_tupdesc: TupleDescData = null;
  /** hash buckets */
  cc_bucket: dlist_head = null;
  /** hash function for each key */
  cc_hashfunc: Arr<CCHashFN> = newArray(4, null);
  cc_fastequal: Arr<CCFastEqualFN> = newArray(4, null);
  /** AttrNumber of each key */
  cc_keyno: Arr<number> = new Int32Array(4);
  /** # of keys (1..CATCACHE_MAXKEYS) */
  cc_nkeys: number = 0;
  /** # of tuples currently in this cache */
  cc_ntup: number = 0;
  /** # of CatCLists currently in this cache */
  cc_nlist: number = 0;
  /** # of CatCList hash buckets in this cache */
  cc_nlbuckets: number = 0;
  /** hash buckets for CatCLists */
  cc_lbucket: dlist_head = null;
  /** name of relation the tuples come from */
  cc_relname: Ptr = null;
  /** OID of relation the tuples come from */
  cc_reloid: Oid = 0;
  /** OID of index matching cache keys */
  cc_indexoid: Oid = 0;
  /** is relation shared across databases? */
  cc_relisshared: boolean = false;
  /** list link */
  cc_next: slist_node = owned(new slist_node(), this);
  cc_skey: ScanKeyData[] = allocArray(ScanKeyData, 4);
  $copy(s: any): void { this.id = s.id; this.cc_nbuckets = s.cc_nbuckets; this.cc_tupdesc = s.cc_tupdesc; this.cc_bucket = s.cc_bucket; setArr(this.cc_hashfunc, s.cc_hashfunc, 4); setArr(this.cc_fastequal, s.cc_fastequal, 4); setArr(this.cc_keyno, s.cc_keyno, 4); this.cc_nkeys = s.cc_nkeys; this.cc_ntup = s.cc_ntup; this.cc_nlist = s.cc_nlist; this.cc_nlbuckets = s.cc_nlbuckets; this.cc_lbucket = s.cc_lbucket; this.cc_relname = s.cc_relname; this.cc_reloid = s.cc_reloid; this.cc_indexoid = s.cc_indexoid; this.cc_relisshared = s.cc_relisshared; this.cc_next.$set(s.cc_next); setArr(this.cc_skey, s.cc_skey, 4); }
  $clear(): void { this.id = 0; this.cc_nbuckets = 0; this.cc_tupdesc = null; this.cc_bucket = null; zeroArr(this.cc_hashfunc, "ptr", 4, null); zeroArr(this.cc_fastequal, "ptr", 4, null); zeroArr(this.cc_keyno, "i32", 4, null); this.cc_nkeys = 0; this.cc_ntup = 0; this.cc_nlist = 0; this.cc_nlbuckets = 0; this.cc_lbucket = null; this.cc_relname = null; this.cc_reloid = 0; this.cc_indexoid = 0; this.cc_relisshared = false; this.cc_next.$zero(); zeroArr(this.cc_skey, "obj", 4, null); }
  static at(p: CatCache, i: number): CatCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 448;
  static $layout: Layout = [["id", 0, "i32", 0], ["cc_nbuckets", 4, "i32", 0], ["cc_tupdesc", 8, "ptr", 0], ["cc_bucket", 16, "ptr", 0], ["cc_hashfunc", 24, "ptr[]", 4], ["cc_fastequal", 56, "ptr[]", 4], ["cc_keyno", 88, "i32[]", 4], ["cc_nkeys", 104, "i32", 0], ["cc_ntup", 108, "i32", 0], ["cc_nlist", 112, "i32", 0], ["cc_nlbuckets", 116, "i32", 0], ["cc_lbucket", 120, "ptr", 0], ["cc_relname", 128, "ptr", 0], ["cc_reloid", 136, "u32", 0], ["cc_indexoid", 140, "u32", 0], ["cc_relisshared", 144, "bool", 0], ["cc_next", 152, "obj", 0, () => slist_node], ["cc_skey", 160, "obj[]", 4, () => ScanKeyData]];
}

export class CatCTup extends Struct {
  /** member for CatCache.cc_bucket[] dlist */
  cache_elem: dlist_node = owned(new dlist_node(), this);
  /** for identifying CatCTup entries */
  ct_magic: number = 0;
  /** hash value for this tuple's keys */
  hash_value: number = 0;
  keys: Arr<Datum> = newArray<Datum>(4, 0);
  /** number of active references */
  refcount: number = 0;
  /** dead but not yet removed? */
  dead: boolean = false;
  /** negative cache entry? */
  negative: boolean = false;
  /** tuple management header */
  tuple: HeapTupleData = owned(new HeapTupleData(), this);
  /** containing CatCList, or NULL if none */
  c_list: CatCList = null;
  /** link to owning catcache */
  my_cache: CatCache = null;
  $copy(s: any): void { this.cache_elem.$set(s.cache_elem); this.ct_magic = s.ct_magic; this.hash_value = s.hash_value; setArr(this.keys, s.keys, 4); this.refcount = s.refcount; this.dead = s.dead; this.negative = s.negative; this.tuple.$set(s.tuple); this.c_list = s.c_list; this.my_cache = s.my_cache; }
  $clear(): void { this.cache_elem.$zero(); this.ct_magic = 0; this.hash_value = 0; zeroArr(this.keys, "datum", 4, null); this.refcount = 0; this.dead = false; this.negative = false; this.tuple.$zero(); this.c_list = null; this.my_cache = null; }
  static at(p: CatCTup, i: number): CatCTup { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["cache_elem", 0, "obj", 0, () => dlist_node], ["ct_magic", 16, "i32", 0], ["hash_value", 20, "u32", 0], ["keys", 24, "datum[]", 4], ["refcount", 56, "i32", 0], ["dead", 60, "bool", 0], ["negative", 61, "bool", 0], ["tuple", 64, "obj", 0, () => HeapTupleData], ["c_list", 88, "ptr", 0], ["my_cache", 96, "ptr", 0]];
}

/**
 * A CatCList describes the result of a partial search, ie, a search using
 * only the first K key columns of an N-key cache.  We store the keys used
 * into the keys attribute to represent the stored key set.  The CatCList
 * object contains links to cache entries for all the table rows satisfying
 * the partial key.  (Note: none of these will be negative cache entries.)
 *
 * A list marked "dead" must not be returned by subsequent searches.
 * However, it won't be physically deleted from the cache until its
 * refcount goes to zero.  (A list should be marked dead if any of its
 * member entries are dead.)
 *
 * If "ordered" is true then the member tuples appear in the order of the
 * cache's underlying index.  This will be true in normal operation, but
 * might not be true during bootstrap or recovery operations. (namespace.c
 * is able to save some cycles when it is true.)
 */
export class CatCList extends Struct {
  /** member for CatCache.cc_lbucket[] dlist */
  cache_elem: dlist_node = owned(new dlist_node(), this);
  /** for identifying CatCList entries */
  cl_magic: number = 0;
  /** hash value for lookup keys */
  hash_value: number = 0;
  keys: Arr<Datum> = newArray<Datum>(4, 0);
  /** number of active references */
  refcount: number = 0;
  /** dead but not yet removed? */
  dead: boolean = false;
  /** members listed in index order? */
  ordered: boolean = false;
  /** number of lookup keys specified */
  nkeys: number = 0;
  /** number of member tuples */
  n_members: number = 0;
  /** link to owning catcache */
  my_cache: CatCache = null;
  /** members */
  members: Arr<CatCTup> = null;
  $copy(s: any): void { this.cache_elem.$set(s.cache_elem); this.cl_magic = s.cl_magic; this.hash_value = s.hash_value; setArr(this.keys, s.keys, 4); this.refcount = s.refcount; this.dead = s.dead; this.ordered = s.ordered; this.nkeys = s.nkeys; this.n_members = s.n_members; this.my_cache = s.my_cache; }
  $clear(): void { this.cache_elem.$zero(); this.cl_magic = 0; this.hash_value = 0; zeroArr(this.keys, "datum", 4, null); this.refcount = 0; this.dead = false; this.ordered = false; this.nkeys = 0; this.n_members = 0; this.my_cache = null; }
  static at(p: CatCList, i: number): CatCList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["cache_elem", 0, "obj", 0, () => dlist_node], ["cl_magic", 16, "i32", 0], ["hash_value", 20, "u32", 0], ["keys", 24, "datum[]", 4], ["refcount", 56, "i32", 0], ["dead", 60, "bool", 0], ["ordered", 61, "bool", 0], ["nkeys", 62, "i16", 0], ["n_members", 64, "i32", 0], ["my_cache", 72, "ptr", 0], ["members", 80, "ptr[]", -1]];
}

export class CatCacheHeader extends Struct {
  /** head of list of CatCache structs */
  ch_caches: slist_head = new slist_head();
  /** # of tuples in all caches */
  ch_ntup: number = 0;
  $copy(s: any): void { this.ch_caches.$set(s.ch_caches); this.ch_ntup = s.ch_ntup; }
  $clear(): void { this.ch_caches.$zero(); this.ch_ntup = 0; }
  static at(p: CatCacheHeader, i: number): CatCacheHeader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ch_caches", 0, "obj", 0, () => slist_head], ["ch_ntup", 8, "i32", 0]];
}
