// dict_snowball.c
//   Snowball dictionary
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/snowball/dict_snowball.c
import { defGetString } from '../commands/define.ts';
import { SN_set_current } from './libstemmer/api.ts';
import { basque_ISO_8859_1_close_env, basque_ISO_8859_1_create_env, basque_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_basque.ts';
import { catalan_ISO_8859_1_close_env, catalan_ISO_8859_1_create_env, catalan_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_catalan.ts';
import { danish_ISO_8859_1_close_env, danish_ISO_8859_1_create_env, danish_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_danish.ts';
import { dutch_ISO_8859_1_close_env, dutch_ISO_8859_1_create_env, dutch_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_dutch.ts';
import { dutch_porter_ISO_8859_1_close_env, dutch_porter_ISO_8859_1_create_env, dutch_porter_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_dutch_porter.ts';
import { english_ISO_8859_1_close_env, english_ISO_8859_1_create_env, english_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_english.ts';
import { finnish_ISO_8859_1_close_env, finnish_ISO_8859_1_create_env, finnish_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_finnish.ts';
import { french_ISO_8859_1_close_env, french_ISO_8859_1_create_env, french_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_french.ts';
import { german_ISO_8859_1_close_env, german_ISO_8859_1_create_env, german_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_german.ts';
import { indonesian_ISO_8859_1_close_env, indonesian_ISO_8859_1_create_env, indonesian_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_indonesian.ts';
import { irish_ISO_8859_1_close_env, irish_ISO_8859_1_create_env, irish_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_irish.ts';
import { italian_ISO_8859_1_close_env, italian_ISO_8859_1_create_env, italian_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_italian.ts';
import { norwegian_ISO_8859_1_close_env, norwegian_ISO_8859_1_create_env, norwegian_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_norwegian.ts';
import { porter_ISO_8859_1_close_env, porter_ISO_8859_1_create_env, porter_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_porter.ts';
import { portuguese_ISO_8859_1_close_env, portuguese_ISO_8859_1_create_env, portuguese_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_portuguese.ts';
import { spanish_ISO_8859_1_close_env, spanish_ISO_8859_1_create_env, spanish_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_spanish.ts';
import { swedish_ISO_8859_1_close_env, swedish_ISO_8859_1_create_env, swedish_ISO_8859_1_stem } from './libstemmer/stem_ISO_8859_1_swedish.ts';
import { hungarian_ISO_8859_2_close_env, hungarian_ISO_8859_2_create_env, hungarian_ISO_8859_2_stem } from './libstemmer/stem_ISO_8859_2_hungarian.ts';
import { polish_ISO_8859_2_close_env, polish_ISO_8859_2_create_env, polish_ISO_8859_2_stem } from './libstemmer/stem_ISO_8859_2_polish.ts';
import { russian_KOI8_R_close_env, russian_KOI8_R_create_env, russian_KOI8_R_stem } from './libstemmer/stem_KOI8_R_russian.ts';
import { arabic_UTF_8_close_env, arabic_UTF_8_create_env, arabic_UTF_8_stem } from './libstemmer/stem_UTF_8_arabic.ts';
import { armenian_UTF_8_close_env, armenian_UTF_8_create_env, armenian_UTF_8_stem } from './libstemmer/stem_UTF_8_armenian.ts';
import { basque_UTF_8_close_env, basque_UTF_8_create_env, basque_UTF_8_stem } from './libstemmer/stem_UTF_8_basque.ts';
import { catalan_UTF_8_close_env, catalan_UTF_8_create_env, catalan_UTF_8_stem } from './libstemmer/stem_UTF_8_catalan.ts';
import { danish_UTF_8_close_env, danish_UTF_8_create_env, danish_UTF_8_stem } from './libstemmer/stem_UTF_8_danish.ts';
import { dutch_UTF_8_close_env, dutch_UTF_8_create_env, dutch_UTF_8_stem } from './libstemmer/stem_UTF_8_dutch.ts';
import { dutch_porter_UTF_8_close_env, dutch_porter_UTF_8_create_env, dutch_porter_UTF_8_stem } from './libstemmer/stem_UTF_8_dutch_porter.ts';
import { english_UTF_8_close_env, english_UTF_8_create_env, english_UTF_8_stem } from './libstemmer/stem_UTF_8_english.ts';
import { esperanto_UTF_8_close_env, esperanto_UTF_8_create_env, esperanto_UTF_8_stem } from './libstemmer/stem_UTF_8_esperanto.ts';
import { estonian_UTF_8_close_env, estonian_UTF_8_create_env, estonian_UTF_8_stem } from './libstemmer/stem_UTF_8_estonian.ts';
import { finnish_UTF_8_close_env, finnish_UTF_8_create_env, finnish_UTF_8_stem } from './libstemmer/stem_UTF_8_finnish.ts';
import { french_UTF_8_close_env, french_UTF_8_create_env, french_UTF_8_stem } from './libstemmer/stem_UTF_8_french.ts';
import { german_UTF_8_close_env, german_UTF_8_create_env, german_UTF_8_stem } from './libstemmer/stem_UTF_8_german.ts';
import { greek_UTF_8_close_env, greek_UTF_8_create_env, greek_UTF_8_stem } from './libstemmer/stem_UTF_8_greek.ts';
import { hindi_UTF_8_close_env, hindi_UTF_8_create_env, hindi_UTF_8_stem } from './libstemmer/stem_UTF_8_hindi.ts';
import { hungarian_UTF_8_close_env, hungarian_UTF_8_create_env, hungarian_UTF_8_stem } from './libstemmer/stem_UTF_8_hungarian.ts';
import { indonesian_UTF_8_close_env, indonesian_UTF_8_create_env, indonesian_UTF_8_stem } from './libstemmer/stem_UTF_8_indonesian.ts';
import { irish_UTF_8_close_env, irish_UTF_8_create_env, irish_UTF_8_stem } from './libstemmer/stem_UTF_8_irish.ts';
import { italian_UTF_8_close_env, italian_UTF_8_create_env, italian_UTF_8_stem } from './libstemmer/stem_UTF_8_italian.ts';
import { lithuanian_UTF_8_close_env, lithuanian_UTF_8_create_env, lithuanian_UTF_8_stem } from './libstemmer/stem_UTF_8_lithuanian.ts';
import { nepali_UTF_8_close_env, nepali_UTF_8_create_env, nepali_UTF_8_stem } from './libstemmer/stem_UTF_8_nepali.ts';
import { norwegian_UTF_8_close_env, norwegian_UTF_8_create_env, norwegian_UTF_8_stem } from './libstemmer/stem_UTF_8_norwegian.ts';
import { polish_UTF_8_close_env, polish_UTF_8_create_env, polish_UTF_8_stem } from './libstemmer/stem_UTF_8_polish.ts';
import { porter_UTF_8_close_env, porter_UTF_8_create_env, porter_UTF_8_stem } from './libstemmer/stem_UTF_8_porter.ts';
import { portuguese_UTF_8_close_env, portuguese_UTF_8_create_env, portuguese_UTF_8_stem } from './libstemmer/stem_UTF_8_portuguese.ts';
import { romanian_UTF_8_close_env, romanian_UTF_8_create_env, romanian_UTF_8_stem } from './libstemmer/stem_UTF_8_romanian.ts';
import { russian_UTF_8_close_env, russian_UTF_8_create_env, russian_UTF_8_stem } from './libstemmer/stem_UTF_8_russian.ts';
import { serbian_UTF_8_close_env, serbian_UTF_8_create_env, serbian_UTF_8_stem } from './libstemmer/stem_UTF_8_serbian.ts';
import { spanish_UTF_8_close_env, spanish_UTF_8_create_env, spanish_UTF_8_stem } from './libstemmer/stem_UTF_8_spanish.ts';
import { swedish_UTF_8_close_env, swedish_UTF_8_create_env, swedish_UTF_8_stem } from './libstemmer/stem_UTF_8_swedish.ts';
import { tamil_UTF_8_close_env, tamil_UTF_8_create_env, tamil_UTF_8_stem } from './libstemmer/stem_UTF_8_tamil.ts';
import { turkish_UTF_8_close_env, turkish_UTF_8_create_env, turkish_UTF_8_stem } from './libstemmer/stem_UTF_8_turkish.ts';
import { yiddish_UTF_8_close_env, yiddish_UTF_8_create_env, yiddish_UTF_8_stem } from './libstemmer/stem_UTF_8_yiddish.ts';
import { readstoplist, searchstoplist } from '../tsearch/ts_utils.ts';
import { str_tolower } from '../utils/adt/formatting.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetDatabaseEncoding, GetDatabaseEncodingName, pg_any_to_server, pg_server_to_any } from '../utils/mb/mbutils.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { PG_KOI8R, PG_LATIN1, PG_LATIN2, PG_SQL_ASCII, PG_UTF8 } from '../../include/mb/pg_wchar.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { StopList, TSLexeme } from '../../include/tsearch/ts_public.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Datum, Layout, Ptr, Struct, allocObjs, charArray, elemAt, firstOf, memcpy, samePtr, struct, structArray } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp, strlen } from '../../runtime/libc.ts';
import { pfree, repalloc } from '../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { pg_enc } from '../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { SN_env } from '../../include/snowball/libstemmer/api.ts';

/** List of supported modules */
export class stemmer_module extends Struct {
  name: Ptr = null;
  enc: pg_enc = 0;
  create: () => SN_env = null;
  close: (a0: SN_env) => void = null;
  stem: (a0: SN_env) => number = null;
  $copy(s: any): void { this.name = s.name; this.enc = s.enc; this.create = s.create; this.close = s.close; this.stem = s.stem; }
  $clear(): void { this.name = null; this.enc = 0; this.create = null; this.close = null; this.stem = null; }
  static at(p: stemmer_module, i: number): stemmer_module { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["name", 0, "ptr", 0], ["enc", 8, "e32", 0], ["create", 16, "ptr", 0], ["close", 24, "ptr", 0], ["stem", 32, "ptr", 0]];
}

export class DictSnowball extends Struct {
  z: SN_env = null;
  stoplist: StopList = new StopList();
  /** needs recoding before/after call stem */
  needrecode: boolean = false;
  stem: (a0: SN_env) => number = null;
  dictCtx: MemoryContextData = null;
  $copy(s: any): void { this.z = s.z; this.stoplist.$set(s.stoplist); this.needrecode = s.needrecode; this.stem = s.stem; this.dictCtx = s.dictCtx; }
  $clear(): void { this.z = null; this.stoplist.$zero(); this.needrecode = false; this.stem = null; this.dictCtx = null; }
  static at(p: DictSnowball, i: number): DictSnowball { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["z", 0, "ptr", 0], ["stoplist", 8, "obj", 0, () => StopList], ["needrecode", 24, "bool", 0], ["stem", 32, "ptr", 0], ["dictCtx", 40, "ptr", 0]];
}

/** For error reports. */
const $c = 'dict_snowball.c';

// Some platforms define MAXINT and/or MININT, causing conflicts

/** Now we can include the original Snowball snowball_runtime.h */
let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("dict_snowball"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_dsnowball_init$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_dsnowball_init(): Pg_finfo_record {
  return pg_finfo_dsnowball_init$my_finfo;
}

let pg_finfo_dsnowball_lexize$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_dsnowball_lexize(): Pg_finfo_record {
  return pg_finfo_dsnowball_lexize$my_finfo;
}

// List of supported modules
// Args: stemmer name, PG code for encoding, Snowball's name for encoding
export const stemmer_modules: stemmer_module[] = structArray(stemmer_module, 55, [{ name: $("basque"), enc: PG_LATIN1, create: basque_ISO_8859_1_create_env, close: basque_ISO_8859_1_close_env, stem: basque_ISO_8859_1_stem }, { name: $("catalan"), enc: PG_LATIN1, create: catalan_ISO_8859_1_create_env, close: catalan_ISO_8859_1_close_env, stem: catalan_ISO_8859_1_stem }, { name: $("danish"), enc: PG_LATIN1, create: danish_ISO_8859_1_create_env, close: danish_ISO_8859_1_close_env, stem: danish_ISO_8859_1_stem }, { name: $("dutch"), enc: PG_LATIN1, create: dutch_ISO_8859_1_create_env, close: dutch_ISO_8859_1_close_env, stem: dutch_ISO_8859_1_stem }, { name: $("dutch_porter"), enc: PG_LATIN1, create: dutch_porter_ISO_8859_1_create_env, close: dutch_porter_ISO_8859_1_close_env, stem: dutch_porter_ISO_8859_1_stem }, { name: $("english"), enc: PG_LATIN1, create: english_ISO_8859_1_create_env, close: english_ISO_8859_1_close_env, stem: english_ISO_8859_1_stem }, { name: $("finnish"), enc: PG_LATIN1, create: finnish_ISO_8859_1_create_env, close: finnish_ISO_8859_1_close_env, stem: finnish_ISO_8859_1_stem }, { name: $("french"), enc: PG_LATIN1, create: french_ISO_8859_1_create_env, close: french_ISO_8859_1_close_env, stem: french_ISO_8859_1_stem }, { name: $("german"), enc: PG_LATIN1, create: german_ISO_8859_1_create_env, close: german_ISO_8859_1_close_env, stem: german_ISO_8859_1_stem }, { name: $("indonesian"), enc: PG_LATIN1, create: indonesian_ISO_8859_1_create_env, close: indonesian_ISO_8859_1_close_env, stem: indonesian_ISO_8859_1_stem }, { name: $("irish"), enc: PG_LATIN1, create: irish_ISO_8859_1_create_env, close: irish_ISO_8859_1_close_env, stem: irish_ISO_8859_1_stem }, { name: $("italian"), enc: PG_LATIN1, create: italian_ISO_8859_1_create_env, close: italian_ISO_8859_1_close_env, stem: italian_ISO_8859_1_stem }, { name: $("norwegian"), enc: PG_LATIN1, create: norwegian_ISO_8859_1_create_env, close: norwegian_ISO_8859_1_close_env, stem: norwegian_ISO_8859_1_stem }, { name: $("porter"), enc: PG_LATIN1, create: porter_ISO_8859_1_create_env, close: porter_ISO_8859_1_close_env, stem: porter_ISO_8859_1_stem }, { name: $("portuguese"), enc: PG_LATIN1, create: portuguese_ISO_8859_1_create_env, close: portuguese_ISO_8859_1_close_env, stem: portuguese_ISO_8859_1_stem }, { name: $("spanish"), enc: PG_LATIN1, create: spanish_ISO_8859_1_create_env, close: spanish_ISO_8859_1_close_env, stem: spanish_ISO_8859_1_stem }, { name: $("swedish"), enc: PG_LATIN1, create: swedish_ISO_8859_1_create_env, close: swedish_ISO_8859_1_close_env, stem: swedish_ISO_8859_1_stem }, { name: $("hungarian"), enc: PG_LATIN2, create: hungarian_ISO_8859_2_create_env, close: hungarian_ISO_8859_2_close_env, stem: hungarian_ISO_8859_2_stem }, { name: $("polish"), enc: PG_LATIN2, create: polish_ISO_8859_2_create_env, close: polish_ISO_8859_2_close_env, stem: polish_ISO_8859_2_stem }, { name: $("russian"), enc: PG_KOI8R, create: russian_KOI8_R_create_env, close: russian_KOI8_R_close_env, stem: russian_KOI8_R_stem }, { name: $("arabic"), enc: PG_UTF8, create: arabic_UTF_8_create_env, close: arabic_UTF_8_close_env, stem: arabic_UTF_8_stem }, { name: $("armenian"), enc: PG_UTF8, create: armenian_UTF_8_create_env, close: armenian_UTF_8_close_env, stem: armenian_UTF_8_stem }, { name: $("basque"), enc: PG_UTF8, create: basque_UTF_8_create_env, close: basque_UTF_8_close_env, stem: basque_UTF_8_stem }, { name: $("catalan"), enc: PG_UTF8, create: catalan_UTF_8_create_env, close: catalan_UTF_8_close_env, stem: catalan_UTF_8_stem }, { name: $("danish"), enc: PG_UTF8, create: danish_UTF_8_create_env, close: danish_UTF_8_close_env, stem: danish_UTF_8_stem }, { name: $("dutch"), enc: PG_UTF8, create: dutch_UTF_8_create_env, close: dutch_UTF_8_close_env, stem: dutch_UTF_8_stem }, { name: $("dutch_porter"), enc: PG_UTF8, create: dutch_porter_UTF_8_create_env, close: dutch_porter_UTF_8_close_env, stem: dutch_porter_UTF_8_stem }, { name: $("english"), enc: PG_UTF8, create: english_UTF_8_create_env, close: english_UTF_8_close_env, stem: english_UTF_8_stem }, { name: $("esperanto"), enc: PG_UTF8, create: esperanto_UTF_8_create_env, close: esperanto_UTF_8_close_env, stem: esperanto_UTF_8_stem }, { name: $("estonian"), enc: PG_UTF8, create: estonian_UTF_8_create_env, close: estonian_UTF_8_close_env, stem: estonian_UTF_8_stem }, { name: $("finnish"), enc: PG_UTF8, create: finnish_UTF_8_create_env, close: finnish_UTF_8_close_env, stem: finnish_UTF_8_stem }, { name: $("french"), enc: PG_UTF8, create: french_UTF_8_create_env, close: french_UTF_8_close_env, stem: french_UTF_8_stem }, { name: $("german"), enc: PG_UTF8, create: german_UTF_8_create_env, close: german_UTF_8_close_env, stem: german_UTF_8_stem }, { name: $("greek"), enc: PG_UTF8, create: greek_UTF_8_create_env, close: greek_UTF_8_close_env, stem: greek_UTF_8_stem }, { name: $("hindi"), enc: PG_UTF8, create: hindi_UTF_8_create_env, close: hindi_UTF_8_close_env, stem: hindi_UTF_8_stem }, { name: $("hungarian"), enc: PG_UTF8, create: hungarian_UTF_8_create_env, close: hungarian_UTF_8_close_env, stem: hungarian_UTF_8_stem }, { name: $("indonesian"), enc: PG_UTF8, create: indonesian_UTF_8_create_env, close: indonesian_UTF_8_close_env, stem: indonesian_UTF_8_stem }, { name: $("irish"), enc: PG_UTF8, create: irish_UTF_8_create_env, close: irish_UTF_8_close_env, stem: irish_UTF_8_stem }, { name: $("italian"), enc: PG_UTF8, create: italian_UTF_8_create_env, close: italian_UTF_8_close_env, stem: italian_UTF_8_stem }, { name: $("lithuanian"), enc: PG_UTF8, create: lithuanian_UTF_8_create_env, close: lithuanian_UTF_8_close_env, stem: lithuanian_UTF_8_stem }, { name: $("nepali"), enc: PG_UTF8, create: nepali_UTF_8_create_env, close: nepali_UTF_8_close_env, stem: nepali_UTF_8_stem }, { name: $("norwegian"), enc: PG_UTF8, create: norwegian_UTF_8_create_env, close: norwegian_UTF_8_close_env, stem: norwegian_UTF_8_stem }, { name: $("porter"), enc: PG_UTF8, create: porter_UTF_8_create_env, close: porter_UTF_8_close_env, stem: porter_UTF_8_stem }, { name: $("polish"), enc: PG_UTF8, create: polish_UTF_8_create_env, close: polish_UTF_8_close_env, stem: polish_UTF_8_stem }, { name: $("portuguese"), enc: PG_UTF8, create: portuguese_UTF_8_create_env, close: portuguese_UTF_8_close_env, stem: portuguese_UTF_8_stem }, { name: $("romanian"), enc: PG_UTF8, create: romanian_UTF_8_create_env, close: romanian_UTF_8_close_env, stem: romanian_UTF_8_stem }, { name: $("russian"), enc: PG_UTF8, create: russian_UTF_8_create_env, close: russian_UTF_8_close_env, stem: russian_UTF_8_stem }, { name: $("serbian"), enc: PG_UTF8, create: serbian_UTF_8_create_env, close: serbian_UTF_8_close_env, stem: serbian_UTF_8_stem }, { name: $("spanish"), enc: PG_UTF8, create: spanish_UTF_8_create_env, close: spanish_UTF_8_close_env, stem: spanish_UTF_8_stem }, { name: $("swedish"), enc: PG_UTF8, create: swedish_UTF_8_create_env, close: swedish_UTF_8_close_env, stem: swedish_UTF_8_stem }, { name: $("tamil"), enc: PG_UTF8, create: tamil_UTF_8_create_env, close: tamil_UTF_8_close_env, stem: tamil_UTF_8_stem }, { name: $("turkish"), enc: PG_UTF8, create: turkish_UTF_8_create_env, close: turkish_UTF_8_close_env, stem: turkish_UTF_8_stem }, { name: $("yiddish"), enc: PG_UTF8, create: yiddish_UTF_8_create_env, close: yiddish_UTF_8_close_env, stem: yiddish_UTF_8_stem }, { name: $("english"), enc: PG_SQL_ASCII, create: english_ISO_8859_1_create_env, close: english_ISO_8859_1_close_env, stem: english_ISO_8859_1_stem }, { name: null, enc: 0, create: null, close: null, stem: null }]);

// Stemmers list from Snowball distribution

// Stemmer with PG_SQL_ASCII encoding should be valid for any server
// encoding

// list end marker

// needs recoding before/after call stem

/**
 * snowball saves alloced memory between calls, so we should run it in our
 * private memory context. Note, init function is executed in long lived
 * context, so we just remember CurrentMemoryContext
 */
export function locate_stem_module(d: DictSnowball, lang: Ptr): void {
  let m: stemmer_module = null;
  // First, try to find exact match of stemmer module. Stemmer with
  // PG_SQL_ASCII encoding is treated as working with any server encoding
  for (m = firstOf(stemmer_modules); m.name; m = stemmer_module.at(m, 1)) {
    if ((m.enc === PG_SQL_ASCII || m.enc === GetDatabaseEncoding() >>> 0) && pg_strcasecmp(m.name, lang) === 0) {
      d.stem = m.stem;
      d.z = m.create();
      d.needrecode = false;
      return;
    }
  }
  // Second, try to find stemmer for needed language for UTF8 encoding.
  for (m = firstOf(stemmer_modules); m.name; m = stemmer_module.at(m, 1)) {
    if (m.enc === PG_UTF8 && pg_strcasecmp(m.name, lang) === 0) {
      d.stem = m.stem;
      d.z = m.create();
      d.needrecode = true;
      return;
    }
  }
  throw ereport(21, $c, 228, 'locate_stem_module')(errcode(67137668), errmsg("no Snowball stemmer available for language \"%s\" and encoding \"%s\"", lang, GetDatabaseEncodingName()));
}

export function dsnowball_init(fcinfo: FunctionCallInfoBaseData): Datum {
  const dictoptions: List = DatumGetPointer(fcinfo.args[0].value);
  let d: DictSnowball = null;
  let stoploaded: boolean = false;
  let l: ListCell = null;
  d = new DictSnowball();
  for (let l__state = { l: dictoptions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    if (strcmp(defel.defname, $("stopwords")) === 0) {
      if (stoploaded) {
        throw ereport(21, $c, 251, 'dsnowball_init')(errcode(50856066), errmsg("multiple StopWords parameters"));
      }
      readstoplist(defGetString(defel), d.stoplist, str_tolower);
      stoploaded = true;
    } else if (strcmp(defel.defname, $("language")) === 0) {
      if (d.stem) {
        throw ereport(21, $c, 260, 'dsnowball_init')(errcode(50856066), errmsg("multiple Language parameters"));
      }
      locate_stem_module(d, defGetString(defel));
    } else {
      throw ereport(21, $c, 267, 'dsnowball_init')(errcode(50856066), errmsg("unrecognized Snowball parameter: \"%s\"", defel.defname));
    }
  }
  if (d.stem === null) {
    throw ereport(21, $c, 275, 'dsnowball_init')(errcode(50856066), errmsg("missing Language parameter"));
  }
  d.dictCtx = CurrentMemoryContext;
  return d ?? 0;
}

export function dsnowball_lexize(fcinfo: FunctionCallInfoBaseData): Datum {
  const d: DictSnowball = DatumGetPointer(fcinfo.args[0].value);
  const in_: Ptr = DatumGetPointer(fcinfo.args[1].value);
  const len: number = DatumGetInt32(fcinfo.args[2].value);
  let txt: Ptr = str_tolower(in_, len, DEFAULT_COLLATION_OID);
  const res: TSLexeme = allocObjs(TSLexeme, 2);
  // Do not pass strings exceeding 1000 bytes to the stemmer, as they're
  // surely not words in any human language.  This restriction avoids
  // wasting cycles on stuff like base64-encoded data, and it protects us
  // against possible inefficiency or misbehavior in the stemmer.  (For
  // example, the Turkish stemmer has an indefinite recursion, so it can
  // crash on long-enough strings.)  However, Snowball dictionaries are
  // defined to recognize all strings, so we can't reject the string as an
  // unknown word.
  if (len > 1000) {
    // return the lexeme lowercased, but otherwise unmodified
    res.lexeme = txt;
  } else if (txt.$m.i8[txt.$o] === 0 /* \x0 */ || searchstoplist(d.stoplist, txt)) {
    // empty or stopword, so report as stopword
    pfree(txt);
  } else {
    let saveCtx: MemoryContextData = null;
    // recode to utf8 if stemmer is utf8 and doesn't match server encoding
    if (d.needrecode) {
      let recoded: Ptr = null;
      recoded = pg_server_to_any(txt, strlen(txt) | 0, PG_UTF8);
      if (!samePtr(recoded, txt)) {
        pfree(txt);
        txt = recoded;
      }
    }
    // see comment about d->dictCtx
    saveCtx = MemoryContextSwitchTo(d.dictCtx);
    SN_set_current(d.z, strlen(txt) | 0, txt);
    d.stem(d.z);
    MemoryContextSwitchTo(saveCtx);
    if (d.z.p !== null && d.z.l !== 0) {
      txt = repalloc(txt, d.z.l + 1);
      memcpy(txt, d.z.p, d.z.l);
      txt.$m.i8[txt.$o + d.z.l] = 0 /* \x0 */;
    }
    // back recode if needed
    if (d.needrecode) {
      let recoded: Ptr = null;
      recoded = pg_any_to_server(txt, strlen(txt) | 0, PG_UTF8);
      if (!samePtr(recoded, txt)) {
        pfree(txt);
        txt = recoded;
      }
    }
    res.lexeme = txt;
  }
  return res ?? 0;
}
