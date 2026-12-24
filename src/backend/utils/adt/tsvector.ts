// tsvector.c
//   I/O functions for tsvector
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsvector.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgstring, pq_sendtext } from '../../libpq/pqformat.ts';
import { tsCompareString } from './tsvector_op.ts';
import { close_tsvector_parser, gettoken_tsvector, init_tsvector_parser } from './tsvector_parser.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_mblen_range } from '../mb/mbutils.ts';
import { pg_cmp_s32 } from '../../../include/common/int.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte, pq_sendint16, pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { DATAHDRSIZE, MAXENTRYPOS, MAXNUMPOS, MAXSTRLEN, MAXSTRPOS, TSVectorData, WordEntry, WordEntryPosVector } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSVector, TSVectorGetDatum } from '../../../include/tsearch/ts_type.inline.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocObjs, arrAt, arrDiff, asArr, copyAs, copyNumbers, elemAt, indexOf, memOf, memcpy, memset, offOf, poke, ptrTo, reallocArr, reallocOf, samePtr, scalarBox, setPlain, subArr, toBytes, typed } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer, SET_VARSIZE } from '../../../runtime/datum.ts';
import { elog, errsave } from '../../../runtime/error.ts';
import { strlen, strncmp } from '../../../runtime/libc.ts';
import { palloc, palloc_mul, pfree, repalloc } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { pg_qsort, qsort_arg } from '../../../runtime/sort.ts';
import type { TSVectorParseStateData } from './tsvector_parser.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { WordEntryPos } from '../../../include/tsearch/ts_type.ts';

export class WordEntryIN extends Struct {
  /** must be first, see compareentry */
  entry: WordEntry = WordEntry.alloc();
  pos: Arr<WordEntryPos> = null;
  /** number of elements in pos */
  poslen: number = 0;
  $copy(s: any): void { this.entry.$set(s.entry); this.pos = s.pos; this.poslen = s.poslen; }
  $clear(): void { memset(this.entry, 0, WordEntry.$size); this.pos = null; this.poslen = 0; }
  static at(p: WordEntryIN, i: number): WordEntryIN { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["entry", 0, "mem", 0, () => WordEntry], ["pos", 8, "ptr", 0], ["poslen", 16, "i32", 0]];
}

/** For error reports. */
const $c = 'tsvector.c';

// must be first, see compareentry

// number of elements in pos

/** Compare two WordEntryPos values for qsort */
export function compareWordEntryPos(a: any, b: any): number {
  const apos: number = asArr(a, "u16")[0] & 0x3fff;
  const bpos: number = asArr(b, "u16")[0] & 0x3fff;
  return pg_cmp_s32(apos, bpos);
}

/**
 * Removes duplicate pos entries. If there's two entries with same pos but
 * different weight, the higher weight is retained, so we can't use
 * qunique here.
 *
 * Returns new length.
 */
export function uniquePos(a: Arr<WordEntryPos>, l: number): number {
  let ptr$: Arr<WordEntryPos> = null, ptr = 0;
  let res$: Arr<WordEntryPos> = null, res = 0;
  if (l <= 1) {
    return l;
  }
  pg_qsort(typed(a, "u16"), l, 2, compareWordEntryPos);
  res$ = a, res = 0;
  ptr$ = a, ptr = 1;
  while (arrDiff(ptr$, ptr, a, 0) < l) {
    if ((ptr$[ptr] & 0x3fff) !== (res$[res] & 0x3fff)) {
      res++;
      res$[res] = ptr$[ptr];
      if (arrDiff(res$, res, a, 0) >= MAXNUMPOS - 1 || (res$[res] & 0x3fff) === MAXENTRYPOS - 1) {
        break;
      }
    } else if (ptr$[ptr] >> 14 > res$[res] >> 14) {
      res$[res] = (ptr$[ptr] >> 14 << 14 | res$[res] & 0x3fff) & 0xffff;
    }
    ptr++;
  }
  return arrDiff(res$, res + 1, a, 0) | 0;
}

/**
 * Compare two WordEntry structs for qsort_arg.  This can also be used on
 * WordEntryIN structs, since those have WordEntry as their first field.
 */
export function compareentry(va: any, vb: any, arg: any): number {
  const a: WordEntry = WordEntry.of(va);
  const b: WordEntry = WordEntry.of(vb);
  const BufferStr: Ptr = toBytes(arg);
  return tsCompareString(BufferStr.$add(a.pos), a.len | 0, BufferStr.$add(b.pos), b.len | 0, false);
}

/**
 * Sort an array of WordEntryIN, remove duplicates.
 * *outbuflen receives the amount of space needed for strings and positions.
 */
export function uniqueentry(a: WordEntryIN, l: number, buf: Ptr, outbuflen: Arr<number>): number {
  let buflen: number = 0;
  let ptr: WordEntryIN = null;
  let res: WordEntryIN = null;
  if (l > 1) {
    qsort_arg(a, l, WordEntryIN.$size, compareentry, buf);
  }
  buflen = 0;
  res = a;
  ptr = WordEntryIN.at(a, 1);
  while (indexOf(ptr) - indexOf(a) < l) {
    if (!((ptr.entry.len | 0) === (res.entry.len | 0) && strncmp(buf.$add(ptr.entry.pos), buf.$add(res.entry.pos), res.entry.len) === 0)) {
      // done accumulating data into *res, count space needed
      buflen += res.entry.len | 0;
      if (res.entry.haspos) {
        res.poslen = uniquePos(res.pos, res.poslen);
        buflen = alignDown(buflen + 1, 2) | 0;
        buflen = buflen + (res.poslen * 2 + 2) | 0;
      }
      res = WordEntryIN.at(res, 1);
      if (res !== ptr) {
        res.$set(ptr);
      }
    } else if (ptr.entry.haspos) {
      if (res.entry.haspos) {
        // append ptr's positions to res's positions
        const newlen: number = ptr.poslen + res.poslen;
        res.pos = reallocArr(res.pos, "u16", newlen * 2);
        copyNumbers(res.pos, res.poslen, ptr.pos, 0, "u16", ptr.poslen * 2);
        res.poslen = newlen;
        pfree(typed(ptr.pos, "u16"));
      } else {
        // just give ptr's positions to pos
        res.entry.haspos = 1;
        res.pos = ptr.pos;
        res.poslen = ptr.poslen;
      }
    }
    ptr = WordEntryIN.at(ptr, 1);
  }
  // count space needed for last item
  buflen += res.entry.len | 0;
  if (res.entry.haspos) {
    res.poslen = uniquePos(res.pos, res.poslen);
    buflen = alignDown(buflen + 1, 2) | 0;
    buflen = buflen + (res.poslen * 2 + 2) | 0;
  }
  outbuflen[0] = buflen;
  return indexOf(WordEntryIN.at(res, 1)) - indexOf(a) | 0;
}

export function tsvectorin(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const buf: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let state_: TSVectorParseStateData = null;
  let arr: WordEntryIN = null;
  let totallen: number = 0;
  let arrlen: number = 0; // allocated size of arr
  let inarr: WordEntry = null;
  let len: number = 0;
  let in_: TSVectorData = null;
  let i: number = 0;
  const token = [null] as Arr<Ptr>;
  const toklen = [0];
  const pos = [null] as Arr<Arr<WordEntryPos>>;
  const poslen = [0];
  let strbuf: Ptr = null;
  let stroff: number = 0;
  // Tokens are appended to tmpbuf, cur is a pointer to the end of used
  // space in tmpbuf.
  let tmpbuf: Ptr = null;
  let cur$: Mem = null, cur = 0;
  const buflen = [256]; // allocated size of tmpbuf
  state_ = init_tsvector_parser(buf, 0, escontext);
  arrlen = 64;
  arr = allocObjs(WordEntryIN, arrlen);
  cur$ = memOf($tmp = tmpbuf = palloc_mul(1, buflen[0])), cur = offOf($tmp);
  while (gettoken_tsvector(state_, token, toklen, pos, poslen, null)) {
    if (toklen[0] > MAXSTRLEN) {
      errsave(escontext, $c, 211, 'tsvectorin')?.(errcode(261), errmsg("word is too long (%d bytes, max %d bytes)", toklen[0], 2047));
      return 0;
    }
    if (cur - tmpbuf.$o > MAXSTRPOS) {
      errsave(escontext, $c, 218, 'tsvectorin')?.(errcode(261), errmsg("string is too long for tsvector (%zu bytes, max %zu bytes)", cur - tmpbuf.$o, 1048575));
      return 0;
    }
    // Enlarge buffers if needed
    if (len >= arrlen) {
      arrlen = arrlen * 2;
      arr = reallocOf(arr, WordEntryIN, WordEntryIN.$size * arrlen);
    }
    while (cur - tmpbuf.$o + toklen[0] >= buflen[0]) {
      const dist: number = cur - tmpbuf.$o | 0;
      buflen[0] = buflen[0] * 2;
      tmpbuf = repalloc(tmpbuf, buflen[0]);
      cur$ = memOf($tmp = tmpbuf.$add(dist)), cur = offOf($tmp);
    }
    WordEntryIN.at(arr, len).entry.len = toklen[0] >>> 0;
    WordEntryIN.at(arr, len).entry.pos = cur - tmpbuf.$o >>> 0;
    memcpy(ptrTo(cur$, cur), token[0], toklen[0]);
    cur += toklen[0];
    if (poslen[0] !== 0) {
      WordEntryIN.at(arr, len).entry.haspos = 1;
      WordEntryIN.at(arr, len).pos = pos[0];
      WordEntryIN.at(arr, len).poslen = poslen[0];
    } else {
      WordEntryIN.at(arr, len).entry.haspos = 0;
      WordEntryIN.at(arr, len).pos = null;
      WordEntryIN.at(arr, len).poslen = 0;
    }
    len++;
  }
  close_tsvector_parser(state_);
  // Did gettoken_tsvector fail?
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  if (len > 0) {
    len = uniqueentry(arr, len, tmpbuf, buflen);
  } else {
    buflen[0] = 0;
  }
  if (buflen[0] > MAXSTRPOS) {
    errsave(escontext, $c, 272, 'tsvectorin')?.(errcode(261), errmsg("string is too long for tsvector (%zu bytes, max %zu bytes)", buflen[0], 1048575));
    return 0;
  }
  totallen = 8 /* entries */ + len * WordEntry.$size + buflen[0] | 0;
  in_ = TSVectorData.palloc(totallen);
  SET_VARSIZE(in_, totallen);
  in_.size = len;
  inarr = in_.entries;
  strbuf = WordEntry.at(in_.entries, in_.size);
  stroff = 0;
  for (i = 0; i < len; i++) {
    memcpy(strbuf.$add(stroff), tmpbuf.$add(WordEntryIN.at(arr, i).entry.pos), WordEntryIN.at(arr, i).entry.len);
    WordEntryIN.at(arr, i).entry.pos = stroff >>> 0;
    stroff += WordEntryIN.at(arr, i).entry.len | 0;
    if (WordEntryIN.at(arr, i).entry.haspos) {
      // This should be unreachable because of MAXNUMPOS restrictions
      if (WordEntryIN.at(arr, i).poslen > 0xffff) {
        throw elog(21, $c, 293, 'tsvectorin')("positions array too long");
      }
      // Copy number of positions
      stroff = alignDown(stroff + 1, 2) | 0;
      arrAt(strbuf.$add(stroff), "u16")[0] = WordEntryIN.at(arr, i).poslen & 0xffff;
      stroff = stroff + 2 | 0;
      // Copy positions
      copyAs(strbuf.$add(stroff), "mem", WordEntryIN.at(arr, i).pos, "u16", WordEntryIN.at(arr, i).poslen * 2);
      stroff = stroff + WordEntryIN.at(arr, i).poslen * 2 | 0;
      pfree(WordEntryIN.at(arr, i).pos);
    }
    setPlain(WordEntry.at(inarr, i), WordEntryIN.at(arr, i).entry, 4);
  }
  return TSVectorGetDatum(in_);
}

export function tsvectorout(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const out: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  let outbuf: Ptr = null;
  let i: number = 0;
  let pp: number = 0;
  let lenbuf: number = 0;
  let ptr: WordEntry = out.entries;
  let curin$: Mem = null, curin = 0;
  let curout$: Mem = null, curout = 0;
  let curend: Ptr = null;
  lenbuf = out.size * 2 + out.size - 1 + 2; // ''
  // space
  // \0
  for (i = 0; i < out.size; i++) {
    lenbuf += (WordEntry.at(ptr, i).len | 0) * 2; // allow for escapes
    if (WordEntry.at(ptr, i).haspos) {
      lenbuf += 1 + 7 * (WordEntry.at(ptr, i).haspos | 0 ? WordEntryPosVector.from(WordEntry.at(out.entries, out.size), alignDown((WordEntry.at(ptr, i).pos | 0) + (WordEntry.at(ptr, i).len | 0) + 1, 2)).npos : 0); // :
    }
    // int2 + , + weight
  }
  curout$ = memOf($tmp = outbuf = palloc(lenbuf)), curout = offOf($tmp);
  for (i = 0; i < out.size; i++) {
    curin$ = memOf($tmp = WordEntry.at(out.entries, out.size).$add(ptr.pos | 0)), curin = offOf($tmp);
    curend = ptrTo(curin$, curin + (ptr.len | 0));
    if (i !== 0) {
      curout$.i8[curout++] = 32 /* ' ' */;
    }
    curout$.i8[curout++] = 39 /* ''' */;
    while (curin < curend.$o) {
      let len: number = pg_mblen_range(ptrTo(curin$, curin), curend);
      if (curin$.u8[curin] === 39 /* ''' */) {
        curout$.i8[curout++] = 39 /* ''' */;
      } else if (curin$.u8[curin] === 92 /* '\' */) {
        curout$.i8[curout++] = 92 /* '\' */;
      }
      while (len--) {
        curout$.i8[curout++] = curin$.i8[curin++];
      }
    }
    curout$.i8[curout++] = 39 /* ''' */;
    if ((pp = ptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(out.entries, out.size), alignDown((ptr.pos | 0) + (ptr.len | 0) + 1, 2)).npos : 0) !== 0) {
      let wptr$: Arr<WordEntryPos> = null, wptr = 0;
      curout$.i8[curout++] = 58 /* ':' */;
      wptr$ = WordEntryPosVector.from(WordEntry.at(out.entries, out.size), alignDown((ptr.pos | 0) + (ptr.len | 0) + 1, 2)).pos, wptr = 0;
      while (pp) {
        curout += pg_sprintf(ptrTo(curout$, curout), "%d", wptr$[wptr] & 0x3fff);
        switch (wptr$[wptr] >> 14) {
          case 3:
            curout$.i8[curout++] = 65 /* 'A' */;
            break;
          case 2:
            curout$.i8[curout++] = 66 /* 'B' */;
            break;
          case 1:
            curout$.i8[curout++] = 67 /* 'C' */;
            break;
          case 0:
          default:
            break;
        }
        if (pp > 1) {
          curout$.i8[curout++] = 44 /* ',' */;
        }
        pp--;
        wptr++;
      }
    }
    ptr = WordEntry.at(ptr, 1);
  }
  curout$.i8[curout] = 0 /* \x0 */;
  if (!samePtr(out, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(out);
  }
  return CStringGetDatum(outbuf);
}

/**
 * Binary Input / Output functions. The binary format is as follows:
 *
 * uint32  number of lexemes
 *
 * for each lexeme:
 *   lexeme text in client encoding, null-terminated
 *   uint16  number of positions
 *   for each position:
 *     uint16 WordEntryPos
 */
export function tsvectorsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const vec: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  let i: number = 0;
  let j: number = 0;
  let weptr: WordEntry = vec.entries;
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, vec.size >>> 0);
  for (i = 0; i < vec.size; i++) {
    let npos: number = 0;
    // the strings in the TSVector array are not null-terminated, so we
    // have to send the null-terminator separately
    pq_sendtext(buf, WordEntry.at(vec.entries, vec.size).$add(weptr.pos | 0), weptr.len | 0);
    pq_sendbyte(buf, 0 /* \x0 */);
    npos = (weptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(vec.entries, vec.size), alignDown((weptr.pos | 0) + (weptr.len | 0) + 1, 2)).npos : 0) & 0xffff;
    pq_sendint16(buf, npos);
    if (npos > 0) {
      const wepptr: Arr<WordEntryPos> = WordEntryPosVector.from(WordEntry.at(vec.entries, vec.size), alignDown((weptr.pos | 0) + (weptr.len | 0) + 1, 2)).pos;
      for (j = 0; j < npos; j++) {
        pq_sendint16(buf, wepptr[j]);
      }
    }
    weptr = WordEntry.at(weptr, 1);
  }
  return pq_endtypsend(buf) ?? 0;
}

export function tsvectorrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let vec: TSVectorData = null;
  let i: number = 0;
  let nentries: number = 0;
  let datalen: number = 0;
  // number of bytes used in the variable size
  // area after fixed size TSVector header and
  // WordEntries
  let hdrlen: number = 0;
  let len: number = 0; // allocated size of vec
  let needSort: boolean = false;
  nentries = pq_getmsgint(buf, 4) | 0;
  // We disallow empty lexemes, so more than MAXSTRPOS of them can't fit
  if (nentries < 0 || nentries > MAXSTRPOS) {
    throw elog(21, $c, 465, 'tsvectorrecv')("invalid size of tsvector");
  }
  hdrlen = DATAHDRSIZE + WordEntry.$size * nentries;
  len = hdrlen * 2; // times two to make some room for lexemes
  vec = TSVectorData.palloc(len);
  vec.size = nentries;
  datalen = 0;
  for (i = 0; i < nentries; i++) {
    let lexeme: Ptr = null;
    const npos = scalarBox("u16", 0);
    let lex_len: number = 0;
    lexeme = pq_getmsgstring(buf);
    npos[0] = pq_getmsgint(buf, 2) & 0xffff;
    // sanity checks
    lex_len = strlen(lexeme);
    if (lex_len === 0) {
      throw elog(21, $c, 487, 'tsvectorrecv')("invalid tsvector: empty lexeme");
    }
    if (lex_len > MAXSTRLEN) {
      throw elog(21, $c, 489, 'tsvectorrecv')("invalid tsvector: lexeme too long");
    }
    if (datalen > MAXSTRPOS) {
      throw elog(21, $c, 492, 'tsvectorrecv')("invalid tsvector: maximum total lexeme length exceeded");
    }
    if (npos[0] > MAXNUMPOS) {
      throw elog(21, $c, 495, 'tsvectorrecv')("unexpected number of tsvector positions");
    }
    // Looks valid. Fill the WordEntry struct, and copy lexeme.
    //
    // But make sure the buffer is large enough first.
    while (hdrlen + alignDown(datalen + lex_len + 1, 2) + 2 + npos[0] * 2 >= len) {
      len *= 2;
      vec = reallocOf(vec, TSVectorData, len);
    }
    WordEntry.at(vec.entries, i).haspos = (npos[0] > 0 ? 1 : 0) >>> 0;
    WordEntry.at(vec.entries, i).len = lex_len >>> 0;
    WordEntry.at(vec.entries, i).pos = datalen >>> 0;
    memcpy(WordEntry.at(vec.entries, vec.size).$add(datalen), lexeme, lex_len);
    datalen = datalen + lex_len | 0;
    if (i > 0 && compareentry(WordEntry.at(vec.entries, i), WordEntry.at(vec.entries, i - 1), WordEntry.at(vec.entries, vec.size)) <= 0) {
      needSort = true;
    }
    // Receive positions
    if (npos[0] > 0) {
      let j: number = 0;
      let wepptr: Arr<WordEntryPos> = null;
      // Pad to 2-byte alignment if necessary. Though we used palloc0
      // for the initial allocation, subsequent repalloc'd memory areas
      // are not initialized to zero.
      if (datalen !== alignDown(datalen + 1, 2)) {
        WordEntry.at(vec.entries, vec.size).$add(datalen).$put(0, 0 /* \x0 */);
        datalen = alignDown(datalen + 1, 2) | 0;
      }
      poke(WordEntry.at(vec.entries, vec.size).$add(datalen), "u16", npos[0]);
      wepptr = WordEntryPosVector.from(WordEntry.at(vec.entries, vec.size), alignDown((WordEntry.at(vec.entries, i).pos | 0) + (WordEntry.at(vec.entries, i).len | 0) + 1, 2)).pos;
      for (j = 0; j < npos[0]; j++) {
        wepptr[j] = pq_getmsgint(buf, 2) & 0xffff;
        if (j > 0 && (wepptr[j] & 0x3fff) <= (wepptr[j - 1] & 0x3fff)) {
          throw elog(21, $c, 546, 'tsvectorrecv')("position information is misordered");
        }
      }
      datalen = datalen + (2 + npos[0] * 2) | 0;
    }
  }
  // Enforce that datalen is still within MAXSTRPOS, ie the last lexeme
  // didn't go past that.  We could allow that, since no "pos" field
  // overflowed, but tsvectorrecv shouldn't accept values that other
  // tsvector-constructing routines wouldn't.
  if (datalen > MAXSTRPOS) {
    throw elog(21, $c, 560, 'tsvectorrecv')("invalid tsvector: maximum total lexeme length exceeded");
  }
  SET_VARSIZE(vec, hdrlen + datalen);
  if (needSort) {
    qsort_arg(vec.entries, vec.size, WordEntry.$size, compareentry, WordEntry.at(vec.entries, vec.size));
  }
  return TSVectorGetDatum(vec);
}
