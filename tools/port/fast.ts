// Functions of the hot paths in a form that suits JavaScript better: no BigInt, no short-lived objects.
// They do the same steps as the C code. {{Struct.field}} stands for the offset of a field.

const FORMAT = 'src/include/libpq/pqformat.inline', TEXT = 'src/common/stringinfo';
const BUF = 'src/backend/storage/buffer/bufmgr', DESC = 'src/include/storage/buf_internals', LW = 'src/backend/storage/lmgr/lwlock';
const from = (mod: string, ...names: string[]): [string, string][] => names.map((n) => [n, mod]);

/**
 * The state of a buffer has 64 bits. Its lower half holds the pins, the usage count and most of the flags, the upper
 * half the content lock with its two flags. Each half changes by itself, with atomic operations on 32 bits.
 */
const state = (desc: string, upper = false): string => `${desc}.$m.i32, at = (${desc}.$o + {{BufferDesc.state}}) / 4${upper ? ' + 1' : ''}`;
/** What a lock mode adds to the upper half, and the bits that must be clear to get it. */
const added = (mode: string): string => `${mode} === BUFFER_LOCK_EXCLUSIVE ? 0x200000 : ${mode} === BUFFER_LOCK_SHARE_EXCLUSIVE ? 0x100000 : 4`;

/** Values of a common size take the short paths of src/runtime/number.ts. */
function numeric(): { mod: string; fn: string; body?: string; first?: string; use?: string[] }[] {
  const mod = 'src/backend/utils/adt/numeric', quick = (fn: string, call: string, view = true) => ({ mod, fn, use: [call.slice(0, call.indexOf('('))], first: `
  const quick = ${call};
  if (quick !== null) {
    return ${view ? 'NumericData.of(quick)' : 'quick'};
  }
` });
  return [
    quick('numeric_add_safe', 'shortSum(num1, num2, false)'), quick('numeric_sub_safe', 'shortSum(num1, num2, true)'), quick('numeric_mul_safe', 'shortProduct(num1, num2)'),
    quick('int64_to_numeric', 'shortQuotient(val, 0)'), quick('int64_div_fast_to_numeric', 'shortQuotient(val1, log10val2)'),
    quick('numeric_in', 'shortParse(DatumGetCString(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[2].value))', false),
    quick('numeric_round', 'shortRound(DatumGetNumeric(fcinfo.args[0].value), 99, DatumGetInt32(fcinfo.args[1].value))', false),
    { mod, fn: 'numeric_float8', use: ['shortDouble'], first: `
  const quick = shortDouble(DatumGetNumeric(fcinfo.args[0].value));
  if (!Number.isNaN(quick)) {
    return Float8GetDatum(quick);
  }
` },
    { mod, fn: 'numeric_int4_safe', use: ['shortInteger'], first: `
  const quick = shortInteger(num);
  if (quick >= -0x80000000 && quick <= 0x7fffffff) {
    return quick;
  }
` },
    { mod, fn: 'numeric_int8_safe', use: ['shortInteger'], first: `
  const quick = shortInteger(num);
  if (!Number.isNaN(quick)) {
    return BigInt(quick);
  }
` },
    { mod, fn: 'int64_to_numericvar', use: ['integerVar'], first: `
  if (integerVar(val, var_)) {
    return;
  }
` },
    { mod, fn: 'init_var_from_num', use: ['loadVar'], body: `
  loadVar(num, dest, 0);
` },
    { mod, fn: 'set_var_from_num', use: ['loadVar'], body: `
  loadVar(num, dest, 1);
` },
    { mod, fn: 'cmp_numerics', use: ['compareNumerics'], first: `
  if ((num1.$m.getU16(num1.$o + {{NumericData.choice}}) & 0xc000) !== 0xc000 && (num2.$m.getU16(num2.$o + {{NumericData.choice}}) & 0xc000) !== 0xc000) {
    return compareNumerics(num1, num2);
  }
` },
    { mod, fn: 'hash_numeric', use: ['hashedDigits'], first: `
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  if ((num.$m.getU16(num.$o + {{NumericData.choice}}) & 0xc000) !== 0xc000) {
    const d = hashedDigits(num);
    // For the case of all-zero values, the weight and digits are ignored
    return d === null ? UInt32GetDatum(4294967295) : hash_any(d.digits, d.length) ^ d.weight;
  }
` },
    // most values fit into the digits that a sum has already
    { mod, fn: 'do_numeric_accum', use: ['addToSum', 'scaleOf'], first: `
  const h = newval.$m.getU16(newval.$o + {{NumericData.choice}});
  if (!state_.calcSumX2 && (h & 0xc000) !== 0xc000 && addToSum(state_.sumX, newval)) {
    const scale = scaleOf(h);
    if (scale > state_.maxScale) {
      state_.maxScale = scale;
      state_.maxScaleCount = 1;
    } else if (scale === state_.maxScale) {
      state_.maxScaleCount++;
    }
    state_.N++;
    return;
  }
` },
    { mod, fn: 'make_result_safe', use: ['storeVar'], first: `
  if ((var_.sign & NUMERIC_SIGN_MASK) !== NUMERIC_SPECIAL) {
    // truncate leading and trailing zeroes
    const d = var_.digits$;
    let at: number = var_.digits, n: number = var_.ndigits, weight: number = var_.weight;
    while (n > 0 && d[at] === 0) {
      at++;
      weight--;
      n--;
    }
    while (n > 0 && d[at + n - 1] === 0) {
      n--;
    }
    if (n === 0) {
      weight = 0;
    }
    if (weight >= -0x8000 && weight <= 0x7fff && var_.dscale <= NUMERIC_DSCALE_MAX) {
      return NumericData.of(storeVar(d, at, n, weight, n > 0 && var_.sign === NUMERIC_NEG, var_.dscale));
    }
  }
` },
    { mod, fn: 'get_str_from_var', use: ['writeNumeric'], body: `
  return writeNumeric(var_);
` },
  ];
}

/** Times within 285 years of 2000 are exact as doubles, see src/runtime/clock.ts. */
const TIME = 'src/backend/utils/adt/timestamp', DATE = 'src/backend/utils/adt/datetime';
const clock: { mod: string; fn: string; first: string; use?: (string | [string, string])[] }[] = [
  { mod: TIME, fn: 'timestamp2tm', use: ['splitDay', 'setDate', 'setTime'], first: `
  const t = Number(dt);
  if (Number.isSafeInteger(t)) {
    const [day, rest] = splitDay(t);
    if (tzp === null) {
      setDate(tm, day + POSTGRES_EPOCH_JDATE);
      fsec[0] = setTime(tm, rest);
      tm.tm_isdst = -1;
      tm.tm_gmtoff = 0;
      tm.tm_zone = null;
    } else {
      const part = rest % 1000000, tx = pg_localtime([(t - part) / 1000000 + 946684800], attimezone ?? session_timezone);
      fsec[0] = part;
      tm.tm_year = tx.tm_year + 1900;
      tm.tm_mon = tx.tm_mon + 1;
      tm.tm_mday = tx.tm_mday;
      tm.tm_hour = tx.tm_hour;
      tm.tm_min = tx.tm_min;
      tm.tm_sec = tx.tm_sec;
      tm.tm_isdst = tx.tm_isdst;
      tm.tm_gmtoff = tx.tm_gmtoff;
      tm.tm_zone = tx.tm_zone;
      tzp[0] = -tm.tm_gmtoff | 0;
    }
    if (tzn !== null) {
      tzn[0] = tm.tm_zone;
    }
    return 0;
  }
` },
  { mod: TIME, fn: 'tm2timestamp', use: ['ordinary'], first: `
  const t = ordinary(tm, date2j(tm.tm_year, tm.tm_mon, tm.tm_mday) - POSTGRES_EPOCH_JDATE, fsec);
  if (Number.isSafeInteger(t)) {
    result[0] = BigInt(tzp === null ? t : t + tzp[0] * 1000000);
    return 0;
  }
` },
  { mod: TIME, fn: 'timestamp_mi', use: ['writeSpan'], first: `
  const t1 = Number(DatumGetTimestamp(fcinfo.args[0].value)), t2 = Number(DatumGetTimestamp(fcinfo.args[1].value));
  if (Number.isSafeInteger(t1) && Number.isSafeInteger(t2) && Number.isSafeInteger(t1 - t2)) {
    const span: Interval = Interval.palloc();
    writeSpan(span.$m, span.$o, t1 - t2);
    return IntervalPGetDatum(span);
  }
` },
  { mod: TIME, fn: 'dt2time', first: `
  const t = Number(jd);
  if (t >= 0 && t <= 86400000000) {
    const s = Math.floor(t / 1000000), m = Math.floor(s / 60), h = Math.floor(m / 60);
    hour[0] = h;
    min[0] = m - h * 60;
    sec[0] = s - m * 60;
    fsec[0] = t - s * 1000000;
    return;
  }
` },
  // the original goes over the smallest 64-bit value, where a number has no room for the last digits
  { mod: 'src/timezone/localtime', fn: 'detzcode64', body: `
  const u = codep.$m.u8, o = codep.$o;
  const high = u[o] << 24 | u[o + 1] << 16 | u[o + 2] << 8 | u[o + 3], low = (u[o + 4] << 24 | u[o + 5] << 16 | u[o + 6] << 8 | u[o + 7]) >>> 0;
  return high * 4294967296 + low;
` },
  { mod: 'src/timezone/localtime', fn: 'timesub', use: ['setLocal'], first: `
  if ((sp === null || sp.leapcnt === 0) && Math.abs(timep[0]) < 1e11) {
    setLocal(tmp, timep[0], offset);
    return tmp;
  }
` },
  { mod: DATE, fn: 'EncodeDateTime', use: ['writeStamp', 'Ptr'], first: `
  if (style === USE_ISO_DATES && tm.tm_year > 0 && tm.tm_year <= 9999 && fsec >= 0) {
    const m = str_in.$m;
    let end = writeStamp(m, str_in.$o, tm, fsec);
    if (print_tz && tm.tm_isdst >= 0) {
      end = EncodeTimezone(new Ptr(m, end), tz, style).$o;
    }
    m.u8[end] = 0;
    return;
  }
` },
  { mod: DATE, fn: 'EncodeTimezone', use: ['writeZone'], first: `
  if (style !== USE_XSD_DATES && writeZone(str_in.$m, str_in.$o, tz)) {
    return str_in.$add(3);
  }
` },
  { mod: 'src/backend/utils/adt/numutils', fn: 'pg_ultostr_zeropad', use: ['writeTwo'], first: `
  if (value < 100 && minwidth === 2) {
    writeTwo(str.$m, str.$o, value);
    return str.$add(2);
  }
` },
  // JavaScript writes the same digits: the shortest that read back as the number, for all below 2^52
  { mod: 'src/common/d2s', fn: 'double_to_shortest_decimal_bufn', use: ['writeAscii'], first: `
  const size = Math.abs(f);
  if (size >= 1e-4 && size < 1e15) {
    return writeAscii(result, String(f));
  }
` },
  { mod: 'src/backend/utils/adt/encode', fn: 'hex_encode_scalar', use: ['writeHex'], first: `
  if (len <= 0x3fffffff) {
    writeHex(src_in, len, dst_in);
    return BigInt(len * 2);
  }
` },
  { mod: 'src/backend/utils/adt/encode', fn: 'hex_decode_safe_scalar', use: ['readHex'], first: `
  if (readHex(src, len, dst)) {
    return BigInt(len / 2);
  }
` },
];

/** `body` takes the place of the translated one, `first` comes before it. */
const LOCKS = 'src/backend/storage/lmgr/lock';
const XLOG = 'src/backend/access/transam/xlog', XLOGINSERT = 'src/backend/access/transam/xloginsert';
const SORT = 'src/backend/utils/sort/tuplesort';
const GROUPS = 'src/backend/executor/execGrouping';
const JSON_ = 'src/backend/utils/adt/json';
const HASH = 'src/backend/executor/nodeHash';
export const FAST: { mod: string; fn: string; body?: string; first?: string; use?: (string | [string, string])[] }[] = [
  ...numeric(), ...clock,
  { mod: 'src/backend/utils/adt/numutils', fn: 'pg_strtoint64_safe', first: `
  // Read up to 19 decimal digits as two exact numbers. Leave other syntax and range errors to the full parser.
  const bytes = s.$m.u8, minus = bytes[s.$o] === 45, start = s.$o + (minus ? 1 : 0);
  let pos = start, leading = 0, trailing = 0;
  while (pos < start + 10 && bytes[pos] >= 48 && bytes[pos] <= 57) {
    leading = leading * 10 + (bytes[pos++] - 48);
  }
  while (pos < start + 19 && bytes[pos] >= 48 && bytes[pos] <= 57) {
    trailing = trailing * 10 + (bytes[pos++] - 48);
  }
  if (pos > start && bytes[pos] === 0) {
    const digits = pos - start;
    const magnitude = digits <= 10 ? BigInt(leading) : BigInt(leading) * BigInt(10 ** (digits - 10)) + BigInt(trailing);
    const value = minus ? -magnitude : magnitude;
    if (value >= -9223372036854775808n && value <= 9223372036854775807n) {
      return value;
    }
  }
` },
  { mod: 'src/backend/utils/fmgr/fmgr', fn: 'InputFunctionCallSafe', use: ['Int64GetDatum', ...from('src/backend/utils/adt/int', 'int4in'), ...from('src/backend/utils/adt/int8', 'int8in'), ...from('src/backend/utils/adt/numutils', 'pg_strtoint32_safe', 'pg_strtoint64_safe')], first: `
  // The built-in integer input functions use only the string and error context.
  if (str !== null && escontext === null) {
    if (flinfo.fn_addr === int4in) {
      result[0] = Int32GetDatum(pg_strtoint32_safe(str, null));
      return true;
    }
    if (flinfo.fn_addr === int8in) {
      result[0] = Int64GetDatum(pg_strtoint64_safe(str, null));
      return true;
    }
  }
` },
  { mod: 'src/backend/utils/fmgr/fmgr', fn: 'FunctionCall1Coll', use: ['lendInfo1', 'giveInfo1'], body: `
  const fcinfo = lendInfo1(), a = fcinfo.args[0];
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 1;
  a.value = arg1;
  a.isnull = false;
  const result = flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1145, 'FunctionCall1Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  giveInfo1(fcinfo);
  return result;
` },
  { mod: 'src/backend/utils/fmgr/fmgr', fn: 'FunctionCall2Coll', use: ['lendInfo2', 'giveInfo2'], body: `
  const fcinfo = lendInfo2(), a = fcinfo.args[0], b = fcinfo.args[1];
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = collation;
  fcinfo.isnull = false;
  fcinfo.nargs = 2;
  a.value = arg1;
  a.isnull = false;
  b.value = arg2;
  b.isnull = false;
  const result = flinfo.fn_addr(fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (fcinfo.isnull) {
    throw elog(21, $c, 1167, 'FunctionCall2Coll')("function %u returned NULL", flinfo.fn_oid);
  }
  giveInfo2(fcinfo);
  return result;
` },
  { mod: 'src/backend/nodes/bitmapset', fn: 'bms_copy', use: ['numbers'], body: `
  if (a === null) {
    return null;
  }
  const n = a.nwords, words = a.words, result = new Bitmapset(), copy = numbers(Uint32Array, n);
  for (let i = 0; i < n; i++) {
    copy[i] = words[i];
  }
  result.type = a.type;
  result.nwords = n;
  result.words = copy;
  return result;
` },
  { mod: 'src/backend/nodes/bitmapset', fn: 'bms_make_singleton', use: ['numbers'], body: `
  if (x < 0) {
    throw elog(21, $c, 223, 'bms_make_singleton')("negative bitmapset member not allowed");
  }
  const result = new Bitmapset();
  result.type = T_Bitmapset;
  result.nwords = (x >> 5) + 1;
  result.words = numbers(Uint32Array, (x >> 5) + 1);
  result.words[x >> 5] = (1 << (x & 31)) >>> 0;
  return result;
` },
  // an index scan with one plain condition on the first column has nothing to prepare
  { mod: 'src/backend/access/nbtree/nbtpreprocesskeys', fn: '_bt_preprocess_keys', use: [...from('src/include/access/skey', 'SK_SEARCHARRAY')], first: `
  if (scan.numberOfKeys === 1 && scan.keyData.sk_attno === 1 && (scan.keyData.sk_flags & SK_SEARCHARRAY) === 0) {
    const so: BTScanOpaqueData = scan.opaque, key = scan.keyData;
    if (so.numberOfKeys > 0) {
      return;
    }
    so.skipScan = false;
    so.qual_ok = _bt_fix_scankey_strategy(key, scan.indexRelation.rd_indoption);
    so.keyData.$set(key);
    so.numberOfKeys = 1;
    _bt_mark_scankey_required(so.keyData);
    return;
  }
` },
  // A list has the cells that are in use; more are made when they are needed.
  { mod: 'src/backend/nodes/list', fn: 'new_list', body: `
  const list = new List(), cells = allocArray(ListCell, min_size);
  list.type = type;
  list.length = min_size;
  list.max_length = min_size;
  list.initial_elements = cells;
  list.elements = cells[0];
  return list;
`, use: ['allocArray'] },
  { mod: 'src/backend/nodes/list', fn: 'enlarge_list', body: `
  const cells: any[] = (list.elements as any).$arr;
  while (cells.length < min_size) {
    const cell: any = new ListCell();
    cell.$arr = cells;
    cell.$idx = cells.length;
    cells.push(cell);
  }
  list.max_length = cells.length;
` },
  { mod: 'src/backend/nodes/list', fn: 'list_copy', body: `
  if (oldlist === null) {
    return null;
  }
  const newlist = new_list(oldlist.type, oldlist.length), from = oldlist.elements, to = newlist.elements;
  for (let i = 0; i < newlist.length; i++) {
    ListCell.at(to, i).$v = ListCell.at(from, i).$v;
  }
  return newlist;
` },
  { mod: 'src/backend/libpq/pqformat', fn: 'pq_getmsgint', first: `
  if (msg.len - msg.cursor >= b) {
    const m = msg.data.$m, at = msg.data.$o + msg.cursor;
    if (b === 4) {
      msg.cursor += 4;
      return m.dv.getUint32(at);
    }
    if (b === 2) {
      msg.cursor += 2;
      return m.dv.getUint16(at);
    }
  }
` },
  // A message that fits into the buffer goes there at once.
  { mod: 'src/backend/libpq/pqcomm', fn: 'socket_putmessage', use: ['Ptr', 'copyBytes'], first: `
  if (!PqCommBusy && len + 5 <= PqSendBufferSize - PqSendPointer && (len === 0 || s instanceof Ptr)) {
    const m = PqSendBuffer.$m, o = PqSendBuffer.$o + PqSendPointer;
    m.u8[o] = msgtype_in;
    m.dv.setInt32(o + 1, len + 4);
    if (len > 0) {
      copyBytes(m.u8, o + 5, s.$m.u8, s.$o, len);
    }
    PqSendPointer += len + 5;
    return 0;
  }
` },
  // An expression that runs often is compiled.
  { mod: 'src/backend/executor/execExprInterp', fn: 'ExecInterpExpr', use: ['compileExpr', 'compileAfter'], first: `
  if (++state_.runs === compileAfter) {
    const compiled = compileExpr(state_);
    if (compiled !== null) {
      state_.evalfunc_private = compiled;
      state_.evalfunc = compiled;
      return compiled(state_, econtext, isnull);
    }
  }
` },
  // A hit has no bytes to count.
  { mod: 'src/backend/utils/activity/pgstat_io', fn: 'pgstat_count_io_op', first: `
  if (bytes === 0) {
    PendingIOStats.counts[io_object][io_context][io_op] += cnt;
    pgstat_count_backend_io_op(io_object, io_context, io_op, cnt, 0);
    have_iostats = true;
    set_pgstat_report_fixed(true);
    return;
  }
` },
  { mod: 'src/backend/utils/activity/pgstat_backend', fn: 'pgstat_count_backend_io_op', first: `
  if (bytes === 0) {
    if (MyBackendType === B_BACKEND || pgstat_tracks_backend_bktype(MyBackendType)) {
      PendingBackendStats.counts[io_object][io_context][io_op] += cnt;
      backend_has_iostats = true;
    }
    return;
  }
` },
  // A record that fits on the page goes there in one go.
  { mod: 'src/backend/access/transam/xlog', fn: 'CopyXLogRecordToWAL', use: ['copyBytes'], first: `
  const at = StartPos % 8192;
  if (!isLogSwitch && at !== 0 && at + write_len <= 8192 && alignDown(StartPos + write_len + 7, 8) === EndPos) {
    const page = GetXLogBuffer(StartPos, tli), u = page.$m.u8;
    let o = page.$o;
    for (let r = rdata; r !== null; r = r.next) {
      if (r.len > 0) {
        copyBytes(u, o, r.data.$m.u8, r.data.$o, r.len);
        o += r.len;
      }
    }
    return;
  }
` },
  // Shellsort over the keys alone; the structs move once, at the end.
  { mod: 'src/backend/access/heap/heapam', fn: 'index_delete_sort', use: ['reorder'], body: `
  const deltids: TM_IndexDelete = delstate.deltids, n = delstate.ndeltids;
  if (n < 2) {
    return;
  }
  const keys: number[] = [], order: number[] = [], gaps = [1968, 861, 336, 112, 48, 21, 7, 3, 1];
  for (let i = 0; i < n; i++) {
    const tid = TM_IndexDelete.at(deltids, i).tid;
    keys.push(ItemPointerGetBlockNumber(tid) * 65536 + ItemPointerGetOffsetNumber(tid));
    order.push(i);
  }
  for (let g = 0; g < 9; g++) {
    const hi = gaps[g];
    for (let i = hi; i < n; i++) {
      const key = keys[i], place = order[i];
      let j = i;
      while (j >= hi && keys[j - hi] >= key) {
        keys[j] = keys[j - hi];
        order[j] = order[j - hi];
        j -= hi;
      }
      keys[j] = key;
      order[j] = place;
    }
  }
  delstate.deltids = reorder(deltids, n, order);
` },
  { mod: 'src/backend/access/heap/heapam', fn: 'bottomup_sort_and_shrink', use: ['lazyObjs', 'reorder'], body: `
  // First per-TID pass: count the TIDs of each heap block
  const { deltids, status, ndeltids } = delstate, blockgroups = lazyObjs(IndexDeleteCounts);
  let curblock: BlockNumber = InvalidBlockNumber, nblockgroups = 0, group: IndexDeleteCounts = null;
  for (let i = 0; i < ndeltids; i++) {
    const ideltid = TM_IndexDelete.at(deltids, i), block = ItemPointerGetBlockNumber(ideltid.tid);
    if (curblock !== block) {
      // Start of new block group
      curblock = block;
      group = IndexDeleteCounts.at(blockgroups, nblockgroups++);
      group.ifirsttid = i;
      group.ntids = 1;
      group.npromisingtids = 0;
    } else {
      group.ntids++;
    }
    if (TM_IndexStatus.at(status, ideltid.id).promising) {
      group.npromisingtids++;
    }
  }
  // We're about ready to sort block groups to determine the optimal order for
  // visiting heap blocks. But before we do, round the number of promising
  // tuples for each block group up to the next power-of-two, unless it is very
  // low (less than 4), in which case we round up to 4.
  for (let b = 0; b < nblockgroups; b++) {
    const g = IndexDeleteCounts.at(blockgroups, b);
    g.npromisingtids = g.npromisingtids <= 4 ? 4 : pg_nextpower2_32(g.npromisingtids);
  }
  // Sort groups and rearrange caller's deltids array
  pg_qsort(blockgroups, nblockgroups, IndexDeleteCounts.$size, bottomup_sort_and_shrink_cmp);
  nblockgroups = Math.min(6, nblockgroups); // BOTTOMUP_MAX_NBLOCKS
  // Determine number of favorable blocks at the start of final deltids array
  const nblocksfavorable = bottomup_nblocksfavorable(blockgroups, nblockgroups, deltids), order: number[] = [];
  for (let b = 0; b < nblockgroups; b++) {
    const g = IndexDeleteCounts.at(blockgroups, b);
    for (let i = 0; i < g.ntids; i++) {
      order.push(g.ifirsttid + i);
    }
  }
  // the new order, and only the first of them count from now on
  delstate.deltids = reorder(deltids, ndeltids, order);
  delstate.ndeltids = order.length;
  return nblocksfavorable;
` },
  // the check for a unique index needs a slot for every row it looks at
  { mod: 'src/backend/access/table/tableam', fn: 'table_index_fetch_tuple_check', use: ['takeSlot', 'giveSlot'], body: `
  const slot = takeSlot(rel), call_again = [false], scan = table_index_fetch_begin(rel, SO_NONE);
  const found = table_index_fetch_tuple(scan, tid, snapshot, slot, call_again, all_dead);
  table_index_fetch_end(scan);
  giveSlot(rel, slot);
  return found;
` },
  // A page that was read a short time ago is mostly still in the same buffer. Like ReadRecentBuffer(), pin it first and
  // look at its tag then: that needs neither the hash table nor the lock of its partition.
  { mod: BUF, fn: 'BufferAlloc', use: ['recent', ...from(DESC, 'BM_VALID')], first: `
  const loc: RelFileLocator = smgr.smgr_rlocator, slot = (Math.imul(loc.relNumber, 31) ^ blockNum ^ forkNum << 7) & 1023, guess = recent[slot];
  if (guess >= 0 && guess < NBuffers) {
    const buf = GetBufferDescriptor(guess), m = buf.$m.i32, o = buf.$o / 4, k = loc.$m, p = loc.$o;
    const same = (): boolean => m[o + 4] === (blockNum | 0) && m[o + 2] === k.getI32(p + 8) && m[o + 3] === forkNum && m[o + 1] === k.getI32(p + 4) && m[o] === k.getI32(p);
    if (same() && (Atomics.load(m, o + {{BufferDesc.state}} / 4) & BM_VALID) !== 0) {
      ResourceOwnerEnlarge(CurrentResourceOwner);
      ReservePrivateRefCountEntry();
      if (PinBuffer(buf, strategy, true)) {
        if (same()) {
          foundPtr[0] = true;
          return buf;
        }
        UnpinBuffer(buf);
      }
    }
  }
` },
  { mod: 'src/backend/access/nbtree/nbtsearch', fn: '_bt_compare', use: ['DatumGetInt64', 'DatumGetObjectId', ...from('src/include/access/nbtree', 'INDEX_ALT_TID_MASK'), ...from('src/backend/access/nbtree/nbtcompare', 'btint4cmp', 'btint8cmp', 'btoidcmp'), ...from('src/backend/utils/adt/timestamp', 'timestamp_cmp')], body: `
  const m = page.$m, base = page.$o, special = base + m.getU16(base + {{PageHeaderData.pd_special}});
  // Force result ">" if target item is first data item on an internal page
  // --- see NOTE above.
  if ((m.getU16(special + {{BTPageOpaqueData.btpo_flags}}) & 1) === 0 && offnum === (m.getU32(special + {{BTPageOpaqueData.btpo_next}}) === 0 ? 1 : 2)) {
    return 1;
  }
  const at = base + (m.getU32(base + {{PageHeaderData.pd_linp}} - 4 + offnum * 4) & 0x7fff), info = m.getU16(at + 6);
  // Most leaf comparisons finish on the first column, before we need a tuple view.
  const alt = (info & INDEX_ALT_TID_MASK) !== 0 ? new IndexTupleData(m, at) : null;
  const ntupatts = alt !== null && BTreeTupleIsPivot(alt) ? ItemPointerGetOffsetNumberNoCheck(alt) & 0xfff : rel.rd_index.indnatts;
  const ncmpkey = ntupatts < key.keysz ? ntupatts : key.keysz;
  let scankey: ScanKeyData = firstOf(key.scankeys), i = 1;
  // The first column of the usual types, when the tuple has no nulls and its data starts right after the header.
  if (ncmpkey > 0 && (info & 0x8000) === 0 && (scankey.sk_flags & SK_ISNULL) === 0) {
    const cmp = scankey.sk_func.fn_addr, b = scankey.sk_argument;
    let result = NaN;
    if (cmp === btint4cmp) {
      const x = m.getI32(at + 8), y = DatumGetInt32(b);
      result = x > y ? 1 : x === y ? 0 : -1;
    } else if (cmp === btint8cmp || cmp === timestamp_cmp) {
      const x = m.getI64(at + 8), y = DatumGetInt64(b);
      result = x > y ? 1 : x === y ? 0 : -1;
    } else if (cmp === btoidcmp) {
      const x = m.getU32(at + 8), y = DatumGetObjectId(b);
      result = x > y ? 1 : x === y ? 0 : -1;
    }
    if (result === result) {
      if (result !== 0) {
        return (scankey.sk_flags & SK_BT_DESC) === 0 ? -result : result;
      }
      scankey = ScanKeyData.at(scankey, 1);
      i = 2;
    }
  }
  const itup = alt ?? new IndexTupleData(m, at), itupdesc: TupleDescData = rel.rd_att;
  const isNull = [false];
  for (; i <= ncmpkey; i++) {
    const datum = index_getattr(itup, scankey.sk_attno, itupdesc, isNull);
    let result: number = 0;
    if (scankey.sk_flags & SK_ISNULL) {
      if (isNull[0]) {
        result = 0; // NULL "=" NULL
      } else if (scankey.sk_flags & SK_BT_NULLS_FIRST) {
        result = -1; // NULL "<" NOT_NULL
      } else {
        result = 1; // NULL ">" NOT_NULL
      }
    } else if (isNull[0]) {
      if (scankey.sk_flags & SK_BT_NULLS_FIRST) {
        result = 1; // NOT_NULL ">" NULL
      } else {
        result = -1; // NOT_NULL "<" NULL
      }
    } else {
      // The sk_func needs to be passed the index value as left arg and
      // the sk_argument as right arg (they might be of different
      // types).  Since it is convenient for callers to think of
      // _bt_compare as comparing the scankey to the index item, we have
      // to flip the sign of the comparison result.  (Unless it's a DESC
      // column, in which case we *don't* flip the sign.)
      result = DatumGetInt32(FunctionCall2Coll(scankey.sk_func, scankey.sk_collation, datum, scankey.sk_argument));
      if ((scankey.sk_flags & SK_BT_DESC) === 0) {
        result = result < 0 ? 1 : -result;
      }
    }
    // if the keys are unequal, return the difference
    if (result !== 0) {
      return result;
    }
    scankey = ScanKeyData.at(scankey, 1);
  }
  // All non-truncated attributes (other than heap TID) were found to be
  // equal.  Treat truncated attributes as minus infinity when scankey has a
  // key attribute value that would otherwise be compared directly.
  if (key.keysz > ntupatts) {
    return 1;
  }
  // Use the heap TID attribute and scantid to try to break the tie.  The
  // rules are the same as any other key attribute -- only the
  // representation differs.
  const heapTid: ItemPointerData = BTreeTupleGetHeapTID(itup);
  if (key.scantid === null) {
    // Most searches have a scankey that is considered greater than a
    // truncated pivot tuple if and when the scankey has equal values for
    // attributes up to and including the least significant untruncated
    // attribute in tuple.
    if (!key.backward && key.keysz === ntupatts && heapTid === null && key.heapkeyspace) {
      return 1;
    }
    // All provided scankey arguments found to be equal
    return 0;
  }
  // Treat truncated heap TID as minus infinity, since scankey has a key
  // attribute value (scantid) that would otherwise be compared directly
  if (heapTid === null) {
    return 1;
  }
  const result = ItemPointerCompare(key.scantid, heapTid);
  if (result <= 0 || !BTreeTupleIsPosting(itup)) {
    return result;
  }
  return ItemPointerCompare(key.scantid, BTreeTupleGetMaxHeapTID(itup)) > 0 ? 1 : 0;
` },
  { mod: BUF, fn: 'PinBuffer', use: from(DESC, 'BM_LOCKED', 'BM_VALID', 'BM_MAX_USAGE_COUNT', 'BUF_USAGECOUNT_MASK', 'BUF_USAGECOUNT_ONE'), body: `
  const b: Buffer = buf.buf_id + 1, s = ${state('buf')};
  const ref = GetPrivateRefCountEntry(b, true);
  if (ref !== null) {
    // If we previously pinned the buffer, it is likely to be valid, but it
    // may not be if StartReadBuffers() was called and WaitReadBuffers()
    // hasn't been called yet.
    ref.data.refcount++;
    ResourceOwnerRememberBuffer(CurrentResourceOwner, b);
    return (Atomics.load(s, at) & BM_VALID) !== 0;
  }
  for (let old = Atomics.load(s, at); ; ) {
    if (skip_if_not_valid && (old & BM_VALID) === 0) {
      return false;
    }
    if ((old & BM_LOCKED) !== 0) {
      WaitBufHdrUnlocked(buf);
      old = Atomics.load(s, at);
      continue;
    }
    // increase refcount
    let now = old + 1;
    const usage = now & BUF_USAGECOUNT_MASK;
    // Default case: increase usagecount unless already max. With a strategy, a scan
    // over a big table must not make its buffers look popular.
    if (strategy === null ? usage < BM_MAX_USAGE_COUNT * BUF_USAGECOUNT_ONE : usage === 0) {
      now += BUF_USAGECOUNT_ONE;
    }
    const was = Atomics.compareExchange(s, at, old, now);
    if (was === old) {
      TrackNewBufferPin(b);
      return (now & BM_VALID) !== 0;
    }
    old = was;
  }
` },
  { mod: BUF, fn: 'UnpinBufferNoOwner', use: from(DESC, 'BM_PIN_COUNT_WAITER'), body: `
  // not moving as we're likely deleting it soon anyway
  const ref = GetPrivateRefCountEntry(buf.buf_id + 1, false);
  if (--ref.data.refcount === 0) {
    // decrement the shared reference count
    const s = ${state('buf')};
    if ((Atomics.sub(s, at, 1) & BM_PIN_COUNT_WAITER) !== 0) {
      WakePinCountWaiter(buf);
    }
    ForgetPrivateRefCountEntry(ref);
  }
` },
  { mod: BUF, fn: 'ForgetPrivateRefCountEntry', body: `
  const last = PrivateRefCountEntryLast, i = last !== -1 && PrivateRefCountArray[last] === ref ? last : PrivateRefCountArray.indexOf(ref);
  if (i >= 0) {
    ref.buffer = InvalidBuffer;
    PrivateRefCountArrayKeys[i] = InvalidBuffer;
    // Mark the just used entry as reserved - in many scenarios that
    // allows us to avoid ever having to search the array/hash for free
    // entries.
    ReservedRefCountSlot = i;
  } else {
    refcount_delete_item(PrivateRefCountHash, ref);
    PrivateRefCountOverflowed--;
  }
` },
  { mod: BUF, fn: 'MarkBufferDirty', use: from(DESC, 'BM_LOCKED', 'BM_DIRTY'), body: `
  if (!BufferIsValid(buffer)) {
    throw elog(21, $c, 3179, 'MarkBufferDirty')("bad buffer ID: %d", buffer);
  }
  if (buffer < 0) {
    MarkLocalBufferDirty(buffer);
    return;
  }
  const buf = GetBufferDescriptor(buffer - 1), s = ${state('buf')};
  // NB: We have to wait for the buffer header spinlock to be not held, as
  // TerminateBufferIO() relies on the spinlock.
  let old = Atomics.load(s, at);
  for (;;) {
    while ((old & BM_LOCKED) !== 0) {
      WaitBufHdrUnlocked(buf);
      old = Atomics.load(s, at);
    }
    const was = Atomics.compareExchange(s, at, old, old | BM_DIRTY);
    if (was === old) {
      break;
    }
    old = was;
  }
  // If the buffer was not dirty already, do vacuum accounting.
  if ((old & BM_DIRTY) === 0) {
    pgBufferUsage.shared_blks_dirtied++;
    if (VacuumCostActive) {
      set_VacuumCostBalance(VacuumCostBalance + VacuumCostPageDirty);
    }
  }
` },
  { mod: BUF, fn: 'LockBufHdr', use: from(DESC, 'BM_LOCKED'), body: `
  const s = ${state('desc')};
  // Always try once to acquire the lock directly, without setting up
  // the spin-delay infrastructure. The work necessary for that shows up
  // in profiles and is rarely necessary.
  while ((Atomics.or(s, at, BM_LOCKED) & BM_LOCKED) !== 0) {
    const delayStatus = new SpinDelayStatus();
    init_spin_delay(delayStatus);
    while ((Atomics.load(s, at) & BM_LOCKED) !== 0) {
      perform_spin_delay(delayStatus);
    }
    finish_spin_delay(delayStatus);
  }
  return pg_atomic_read_u64(desc.state);
` },
  { mod: BUF, fn: 'BufferLockAttempt', body: `
  // We do not have a spinlock: change the state only if it is still what we saw.
  const s = ${state('buf_hdr', true)};
  const add = ${added('mode')}, busy = mode === BUFFER_LOCK_EXCLUSIVE ? 0x3ffffc : mode === BUFFER_LOCK_SHARE_EXCLUSIVE ? 0x300000 : 0x200000;
  for (let old = Atomics.load(s, at); ; ) {
    if ((old & busy) !== 0) {
      return true; // somebody else has the lock
    }
    const was = Atomics.compareExchange(s, at, old, old + add);
    if (was === old) {
      return false;
    }
    old = was;
  }
` },
  { mod: BUF, fn: 'BufferLockUnlock', body: `
  const mode: BufferLockMode = BufferLockDisownInternal(buffer, buf_hdr) >>> 0;
  // Release my hold on lock, after that it can immediately be acquired by
  // others, even if we still have to wakeup other waiters.
  const s = ${state('buf_hdr', true)};
  const add = ${added('mode')}, now = Atomics.sub(s, at, add) - add;
  // someone waits and nobody wakes them yet
  if ((now & 3) === 1) {
    BufferLockProcessRelease(buf_hdr, mode, BigInt(now >>> 0) << 32n);
  }
  // Now okay to allow cancel/die interrupts.
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
` },
  { mod: BUF, fn: 'UnlockReleaseBuffer', body: `
  if (buffer < 0) {
    UnpinLocalBuffer(buffer);
    return;
  }
  ResourceOwnerForgetBuffer(CurrentResourceOwner, buffer);
  const buf = GetBufferDescriptor(buffer - 1);
  BufferLockUnlock(buffer, buf);
  UnpinBufferNoOwner(buf);
` },
  { mod: `${DESC}.inline`, fn: 'GetBufferDescriptor', body: `
  return new BufferDesc(BufferDescriptors.$m, BufferDescriptors.$o + id * {{BufferDescPadded}});
` },
  { mod: LW, fn: 'LWLockAttemptLock', body: `
  const s = lock.$m.i32, at = (lock.$o + {{LWLock.state}}) / 4;
  const add = mode === LW_EXCLUSIVE ? LW_VAL_EXCLUSIVE : LW_VAL_SHARED, busy = mode === LW_EXCLUSIVE ? LW_LOCK_MASK : LW_VAL_EXCLUSIVE;
  // loop until we've determined whether we could acquire the lock or not
  for (let old = Atomics.load(s, at); ; ) {
    if ((old & busy) !== 0) {
      return true; // somebody else has the lock
    }
    const was = Atomics.compareExchange(s, at, old, old + add);
    if (was === old) {
      return false;
    }
    old = was;
  }
` },
  { mod: 'src/include/storage/bufpage.inline', fn: 'PageGetLSN', body: `
  // one load, so that it never sees half of a new value
  const v = page.$m.getU64(page.$o);
  return Number(BigInt.asUintN(32, v)) * 4294967296 + Number(v >> 32n);
` },
  { mod: 'src/include/storage/bufpage.inline', fn: 'PageSetLSN', body: `
  const hi = Math.floor(lsn / 4294967296);
  page.$m.setU64(page.$o, BigInt((lsn - hi * 4294967296)) << 32n | BigInt(hi));
` },
  // messages: numbers go out with the highest byte first
  ...([[8, 'dv.setInt8(o, i)'], [16, 'dv.setInt16(o, i)'], [32, 'dv.setInt32(o, i)'], [64, 'dv.setBigInt64(o, i)']] as const).map(([bits, put]) => ({ mod: FORMAT, fn: `pq_writeint${bits}`, body: `
  const d = buf.data, o = d.$o + buf.len;
  d.$m.${put};
  buf.len += ${bits / 8};
` })),
  ...['appendBinaryStringInfoNT', 'appendBinaryStringInfo'].map((fn) => ({ mod: TEXT, fn, use: ['copyText', 'Ptr'], body: `
  // Make more room if needed
  enlargeStringInfo(str, datalen);
  const d = str.data;
  if (data instanceof Ptr) {
    copyText(d.$add(str.len), data, datalen);
  } else {
    copyAs(d.$add(str.len), "mem", data, "any", datalen);
  }
  str.len += datalen;${fn.endsWith('NT') ? '' : `
  // Keep a trailing null in place, even though it's probably useless for
  // binary data.  (Some callers are dealing with text but call this because
  // their input isn't null-terminated.)
  d.$put(str.len, 0);`}
` })),
  ...[['', 'null, null'], ['WithQual', 'pstate.qual, null'], ['WithProject', 'null, pstate.ps_ProjInfo'], ['WithQualProject', 'pstate.qual, pstate.ps_ProjInfo']].map(([n, args]) => ({ mod: 'src/backend/executor/nodeSeqscan', fn: `ExecSeqScan${n}`, use: ['seqScan'], body: `
  return seqScan(pstate as any as SeqScanState, ${args});
` })),
  // what fits into the block at hand
  { mod: 'src/backend/storage/file/buffile', fn: 'BufFileWrite', use: ['putBlock', 'wordCode'], first: `
  if (size > 0 && file.pos + size <= BLCKSZ && putBlock(file.buffer, file.pos, ptr, size)) {
    file.dirty = true;
    file.pos += size;
    if (file.nbytes < file.pos) {
      file.nbytes = file.pos;
    }
    return;
  }
` },
  { mod: 'src/backend/storage/file/buffile', fn: 'BufFileReadCommon', use: ['takeBlock', 'wordCode'], first: `
  if (size > 0 && !file.dirty && file.pos + size <= file.nbytes && takeBlock(file.buffer, file.pos, ptr, size)) {
    file.pos += size;
    return size;
  }
` },
  { mod: 'src/backend/utils/sort/logtape', fn: 'LogicalTapeWrite', use: ['putBlock', 'wordCode'], first: `
  if (lt.buffer !== null && lt.curBlockNumber !== -1n && size > 0 && lt.pos + size <= TapeBlockPayloadSize && putBlock(lt.buffer, lt.pos, ptr, size)) {
    lt.dirty = true;
    lt.pos += size;
    if (lt.nbytes < lt.pos) {
      lt.nbytes = lt.pos;
    }
    return;
  }
` },
  { mod: 'src/backend/utils/sort/logtape', fn: 'LogicalTapeRead', use: ['takeBlock', 'wordCode'], first: `
  if (lt.buffer !== null && size > 0 && lt.pos + size <= lt.nbytes && takeBlock(lt.buffer, lt.pos, ptr, size)) {
    lt.pos += size;
    return size;
  }
` },
  // the fast-path locks: 3 bits for each of the 16 relations of a group make up 48 bits
  { mod: LOCKS, fn: 'FastPathGrantRelationLock', body: `
  const group = (relid * 49157) & (FastPathLockGroupsPerBackend - 1), ids = MyProc.fpRelId as Uint32Array, all = MyProc.fpLockBits as BigUint64Array;
  const bits = Number(all[group]);
  let unused = -1;
  // Scan for existing entry for this relid, remembering empty slot.
  for (let i = 0, place = 1; i < FP_LOCK_SLOTS_PER_GROUP; i++, place *= 8) {
    const held = (bits / place) & 7;
    if (held === 0) {
      unused = i;
    } else if (ids[group * FP_LOCK_SLOTS_PER_GROUP + i] === relid) {
      all[group] = BigInt(bits + ((1 << (lockmode - 1)) & ~held) * place);
      return true;
    }
  }
  // If no existing entry, use any empty slot.
  if (unused < 0) {
    return false;
  }
  ids[group * FP_LOCK_SLOTS_PER_GROUP + unused] = relid;
  all[group] = BigInt(bits + (1 << (lockmode - 1)) * 8 ** unused);
  ++FastPathLocalUseCounts[group];
  return true;
` },
  { mod: LOCKS, fn: 'FastPathUnGrantRelationLock', body: `
  const group = (relid * 49157) & (FastPathLockGroupsPerBackend - 1), ids = MyProc.fpRelId as Uint32Array, all = MyProc.fpLockBits as BigUint64Array;
  const bits = Number(all[group]), mode = 1 << (lockmode - 1);
  let result = false, used = 0;
  for (let i = 0, place = 1; i < FP_LOCK_SLOTS_PER_GROUP; i++, place *= 8) {
    let held = (bits / place) & 7;
    if ((held & mode) !== 0 && ids[group * FP_LOCK_SLOTS_PER_GROUP + i] === relid) {
      held &= ~mode;
      all[group] = BigInt(bits - mode * place);
      // we continue iterating so as to update FastPathLocalUseCount
      result = true;
    }
    if (held !== 0) {
      used++;
    }
  }
  FastPathLocalUseCounts[group] = used;
  return result;
` },
  // a WAL record without page images, which is what most of them are
  { mod: XLOGINSERT, fn: 'XLogRecordAssemble', use: ['crcOf'], first: `
  if (!wal_consistency_checking[rmid] && ((curinsert_flags & XLOG_INCLUDE_ORIGIN) === 0 || replorigin_xact_state.origin === InvalidReplOriginId) && !IsSubxactTopXidLogPending()) {
    const m = hdr_scratch.$m, dv = m.dv, u = m.u8, start = hdr_scratch.$o, first = hdr_rdt;
    let at = start + 24, total = 0, last = first, before: RelFileLocator = null, oldest = 0, plain = true;
    for (let id = 0; id < max_registered_block_id; id++) {
      const b = registered_buffer.at(registered_buffers, id);
      if (!b.in_use) {
        continue;
      }
      const flags = b.flags, len = b.rdata_len, l = b.rlocator;
      if ((flags & REGBUF_FORCE_IMAGE) !== 0) {
        plain = false;
        break;
      }
      if (doPageWrites && (flags & REGBUF_NO_IMAGE) === 0) {
        const lsn = PageGetLSN(b.page);
        if (lsn <= RedoRecPtr) {
          plain = false;
          break;
        }
        if (oldest === 0 || lsn < oldest) {
          oldest = lsn;
        }
      }
      const same = before !== null && l.relNumber === before.relNumber && l.dbOid === before.dbOid && l.spcOid === before.spcOid;
      u[at] = id;
      u[at + 1] = (b.forkno & 0xff) | ((flags & REGBUF_WILL_INIT) === REGBUF_WILL_INIT ? BKPBLOCK_WILL_INIT : 0) | (len !== 0 ? BKPBLOCK_HAS_DATA : 0) | (same ? BKPBLOCK_SAME_REL : 0);
      dv.setUint16(at + 2, len, true);
      at += 4;
      if (!same) {
        dv.setUint32(at, l.spcOid, true);
        dv.setUint32(at + 4, l.dbOid, true);
        dv.setUint32(at + 8, l.relNumber, true);
        at += 12;
      }
      dv.setUint32(at, b.block, true);
      at += 4;
      before = l;
      if (len !== 0) {
        total += len;
        last.next = b.rdata_first.next;
        last = b.rdata_tail;
      }
    }
    if (plain && total + mainrdata_len <= XLogRecordMaxSize - 1000) {
      if (mainrdata_len > 0) {
        if (mainrdata_len > 255) {
          u[at] = XLR_BLOCK_ID_DATA_LONG;
          dv.setUint32(at + 1, mainrdata_len, true);
          at += 5;
        } else {
          u[at] = XLR_BLOCK_ID_DATA_SHORT;
          u[at + 1] = mainrdata_len;
          at += 2;
        }
        last.next = mainrdata_first.next;
        last = mainrdata_last;
        total += mainrdata_len;
      }
      last.next = null;
      first.data = hdr_scratch;
      first.len = at - start;
      // the CRC of everything but the header, which comes last
      let crc = crcOf(0xffffffff, m, start + 24, at - start - 24);
      for (let r = first.next; r !== null; r = r.next) {
        crc = crcOf(crc, r.data.$m, r.data.$o, r.len);
      }
      dv.setUint32(start + {{XLogRecord.xl_tot_len}}, total + at - start, true);
      dv.setUint32(start + {{XLogRecord.xl_xid}}, GetCurrentTransactionIdIfAny(), true);
      dv.setFloat64(start + {{XLogRecord.xl_prev}}, 0, true);
      dv.setUint32(start + {{XLogRecord.xl_info}}, info | rmid << 8, true);
      dv.setUint32(start + {{XLogRecord.xl_crc}}, crc, true);
      fpw_lsn[0] = oldest;
      return first;
    }
  }
` },
  { mod: XLOGINSERT, fn: 'XLogRegisterBuffer', use: [...from('src/include/storage/buf_internals.inline', 'GetBufferDescriptor', 'GetLocalBufferDescriptor')], body: `
  if (block_id >= max_registered_block_id) {
    if (block_id >= max_registered_buffers) {
      throw elog(21, $c, 275, 'XLogRegisterBuffer')("too many registered buffers");
    }
    max_registered_block_id = block_id + 1;
  }
  const regbuf = registered_buffer.at(registered_buffers, block_id), l = regbuf.rlocator;
  const h = buffer < 0 ? GetLocalBufferDescriptor(-buffer - 1) : GetBufferDescriptor(buffer - 1), dv = h.$m.dv, o = h.$o;
  l.spcOid = dv.getUint32(o + {{BufferTag.spcOid}}, true);
  l.dbOid = dv.getUint32(o + {{BufferTag.dbOid}}, true);
  l.relNumber = dv.getUint32(o + {{BufferTag.relNumber}}, true);
  regbuf.forkno = dv.getInt32(o + {{BufferTag.forkNum}}, true);
  regbuf.block = dv.getUint32(o + {{BufferTag.blockNum}}, true);
  regbuf.page = BufferGetPage(buffer);
  regbuf.flags = flags;
  regbuf.rdata_tail = regbuf.rdata_first;
  regbuf.rdata_len = 0;
  regbuf.in_use = true;
` },
  { mod: XLOG, fn: 'XLogInsertRecord', use: ['crcOf', 'spinOn', 'spinOff'], first: `
  const head = rdata.data, hm = head.$m, ho = head.$o;
  if (hm.u8[ho + {{XLogRecord.xl_rmid}}] !== RM_XLOG_ID && !topxid_included && XLogInsertAllowed()) {
    const c = XLogCtl.$m, i = XLogCtl.$o, dv = hm.dv, len = dv.getUint32(ho, true), before = doPageWrites;
    set_CritSectionCount(CritSectionCount + 1);
    WALInsertLockAcquire();
    // Check to see if my copy of RedoRecPtr is out of date, and the full-page writes too
    const redo = c.getUn64(i + {{XLogCtlInsert.RedoRecPtr}});
    if (RedoRecPtr !== redo) {
      RedoRecPtr = redo;
    }
    doPageWrites = c.u8[i + {{XLogCtlInsert.fullPageWrites}}] !== 0 || c.dv.getInt32(i + {{XLogCtlInsert.runningBackups}}, true) > 0;
    if (doPageWrites && (!before || (fpw_lsn !== 0 && fpw_lsn <= redo))) {
      // Oops, some buffer now needs to be backed up that the caller didn't back up. Start over.
      WALInsertLockRelease();
      set_CritSectionCount(CritSectionCount - 1);
      return InvalidXLogRecPtr;
    }
    // Reserve space for the record in the WAL. This also sets the xl_prev pointer.
    spinOn(c, i);
    const from = c.getUn64(i + {{XLogCtlInsert.CurrBytePos}}), to = from + ((len + 7) & ~7), last = c.getUn64(i + {{XLogCtlInsert.PrevBytePos}});
    c.setUn64(i + {{XLogCtlInsert.CurrBytePos}}, to);
    c.setUn64(i + {{XLogCtlInsert.PrevBytePos}}, from);
    spinOff(c, i);
    const start = XLogBytePosToRecPtr(from), end = XLogBytePosToEndRecPtr(to);
    hm.setUn64(ho + {{XLogRecord.xl_prev}}, XLogBytePosToRecPtr(last));
    // Now that xl_prev has been filled in, calculate CRC of the record header.
    dv.setUint32(ho + {{XLogRecord.xl_crc}}, ~crcOf(dv.getUint32(ho + {{XLogRecord.xl_crc}}, true), hm, ho, {{XLogRecord.xl_crc}}), true);
    // All the record data, including the header, is now ready to be inserted.
    CopyXLogRecordToWAL(len, false, rdata, start, end, XLogCtl.InsertTimeLineID);
    // Unless record is flagged as not important, update LSN of last important
    // record in the current slot.
    if ((flags & XLOG_MARK_UNIMPORTANT) === 0) {
      WALInsertLockPadded.at(WALInsertLocks, holdingAllLocks ? 0 : MyLockNo).l.lastImportantAt = start;
    }
    // Done! Let others know that we're finished.
    WALInsertLockRelease();
    set_CritSectionCount(CritSectionCount - 1);
    MarkCurrentTransactionIdLoggedIfAny();
    // Update shared LogwrtRqst.Write, if we crossed page boundary.
    if (Math.floor(start / XLOG_BLCKSZ) !== Math.floor(end / XLOG_BLCKSZ)) {
      spinOn(c, i + {{XLogCtlData.info_lck}});
      if (c.getUn64(i + {{XLogCtlData.LogwrtRqst}}) < end) {
        c.setUn64(i + {{XLogCtlData.LogwrtRqst}}, end);
      }
      spinOff(c, i + {{XLogCtlData.info_lck}});
      LogwrtResult.Flush = Number(pg_atomic_read_u64(XLogCtl.logFlushResult));
      LogwrtResult.Write = Number(pg_atomic_read_u64(XLogCtl.logWriteResult));
    }
    PrimaryFlushWakeupProcessRequests();
    ProcLastRecPtr = start;
    XactLastRecEnd = end;
    pgWalUsage.wal_bytes += len;
    pgWalUsage.wal_records++;
    pgWalUsage.wal_fpi += num_fpi;
    pgWalUsage.wal_fpi_bytes += fpi_bytes;
    set_pgstat_report_fixed(true);
    return end;
  }
` },
  { mod: XLOG, fn: 'XLogBytePosToRecPtr', body: `
  const segment = Math.floor(bytepos / UsableBytesInSegment), left = bytepos - segment * UsableBytesInSegment;
  if (left < XLOG_BLCKSZ - SizeOfXLogLongPHD) {
    // fits on first page of segment
    return segment * wal_segment_size + left + SizeOfXLogLongPHD;
  }
  // account for the first page on segment with long header
  const rest = left - (XLOG_BLCKSZ - SizeOfXLogLongPHD), page = Math.floor(rest / UsableBytesInPage);
  return segment * wal_segment_size + (page + 1) * XLOG_BLCKSZ + (rest - page * UsableBytesInPage) + SizeOfXLogShortPHD;
` },
  { mod: XLOG, fn: 'XLogBytePosToEndRecPtr', body: `
  const segment = Math.floor(bytepos / UsableBytesInSegment), left = bytepos - segment * UsableBytesInSegment;
  if (left < XLOG_BLCKSZ - SizeOfXLogLongPHD) {
    // fits on first page of segment
    return segment * wal_segment_size + (left === 0 ? 0 : left + SizeOfXLogLongPHD);
  }
  // account for the first page on segment with long header
  const rest = left - (XLOG_BLCKSZ - SizeOfXLogLongPHD), page = Math.floor(rest / UsableBytesInPage), on = rest - page * UsableBytesInPage;
  return segment * wal_segment_size + (page + 1) * XLOG_BLCKSZ + (on === 0 ? 0 : on + SizeOfXLogShortPHD);
` },
  { mod: XLOG, fn: 'WALInsertLockRelease', body: `
  const from = holdingAllLocks ? 0 : MyLockNo, to = holdingAllLocks ? NUM_XLOGINSERT_LOCKS : from + 1;
  for (let i = from; i < to; i++) {
    const l = WALInsertLockPadded.at(WALInsertLocks, i).l, at = l.insertingAt;
    // only who has the lock changes this value, and most never do
    if (at.$m.i32[at.$o >> 2] !== 0 || at.$m.i32[(at.$o >> 2) + 1] !== 0) {
      LWLockReleaseClearVar(l, at, 0n);
    } else {
      LWLockRelease(l);
    }
  }
  holdingAllLocks = false;
`, use: [...from('src/backend/storage/lmgr/lwlock', 'LWLockRelease')] },
  // sorts in memory, see src/runtime/tuplesort.ts
  { mod: SORT, fn: 'qsort_tuple', use: ['sortTuples'], body: `
  sortTuples(data, n, compare, arg);
` },
  { mod: SORT, fn: 'qsort_ssup', use: ['sortTuples', 'compareOnly'], body: `
  sortTuples(data, n, compareOnly, arg);
` },
  { mod: `${SORT}variants`, fn: 'tuplesort_puttupleslot', use: ['minimalColumn', ...from('src/include/utils/tuplesort', 'TUPLESORT_ALLOWBOUNDED')], body: `
  const oldcontext = MemoryContextSwitchTo(state_.tuplecontext), key = state_.sortKeys, stup = new SortTuple();
  // copy the tuple into sort storage
  const tuple = ExecCopySlotMinimalTuple(slot), value = minimalColumn(tuple, key.ssup_attno, state_.arg);
  stup.tuple = tuple;
  if (value === null) stup.isnull1 = true; else stup.datum1 = value;
  // GetMemoryChunkSpace is not supported for bump contexts
  const tuplen = (state_.sortopt & TUPLESORT_ALLOWBOUNDED) === 0 ? alignDown(tuple.t_len + 7, 8) : GetMemoryChunkSpace(tuple);
  tuplesort_puttuple_common(state_, stup, key.abbrev_converter !== null && !stup.isnull1, tuplen);
  MemoryContextSwitchTo(oldcontext);
` },
  { mod: `${SORT}variants`, fn: 'comparetup_heap_tiebreak', use: ['minimalColumn'], body: `
  const first = state_.sortKeys, desc: TupleDescData = state_.arg;
  if (first.abbrev_converter !== null) {
    const x = minimalColumn(a.tuple, first.ssup_attno, desc), y = minimalColumn(b.tuple, first.ssup_attno, desc);
    const compare = ApplySortAbbrevFullComparator(x, x === null, y, y === null, first);
    if (compare !== 0) {
      return compare;
    }
  }
  for (let i = 1; i < state_.nKeys; i++) {
    const key = SortSupportData.at(first, i), at = key.ssup_attno;
    let x: Datum, y: Datum;
    if (i === 1) {
      x = a.datum2 === undefined ? (a.datum2 = minimalColumn(a.tuple, at, desc)) : a.datum2;
      y = b.datum2 === undefined ? (b.datum2 = minimalColumn(b.tuple, at, desc)) : b.datum2;
    } else {
      x = minimalColumn(a.tuple, at, desc);
      y = minimalColumn(b.tuple, at, desc);
    }
    const compare = ApplySortComparator(x, x === null, y, y === null, key);
    if (compare !== 0) {
      return compare;
    }
  }
  return 0;
` },
  { mod: `${SORT}variants`, fn: 'comparetup_index_btree_tiebreak', use: ['indexColumn', 'Ptr'], body: `
  const first = state_.sortKeys, arg: TuplesortIndexBTreeArg = state_.arg, desc = arg.indexRel.rd_att, tuple1: Ptr = a.tuple, tuple2: Ptr = b.tuple;
  // Compare additional sort keys, and whether any of them is null
  let equal_hasnull = a.isnull1;
  if (first.abbrev_converter !== null) {
    const x = indexColumn(tuple1, 1, desc), y = indexColumn(tuple2, 1, desc);
    const compare = ApplySortAbbrevFullComparator(x, x === null, y, y === null, first);
    if (compare !== 0) {
      return compare;
    }
  }
  for (let i = 1; i < state_.nKeys; i++) {
    let x: Datum, y: Datum;
    if (i === 1) {
      x = a.datum2 === undefined ? (a.datum2 = indexColumn(tuple1, 2, desc)) : a.datum2;
      y = b.datum2 === undefined ? (b.datum2 = indexColumn(tuple2, 2, desc)) : b.datum2;
    } else {
      x = indexColumn(tuple1, i + 1, desc);
      y = indexColumn(tuple2, i + 1, desc);
    }
    const compare = ApplySortComparator(x, x === null, y, y === null, SortSupportData.at(first, i));
    if (compare !== 0) {
      // done when we find unequal attributes
      return compare;
    }
    // they are equal, so we only need to examine one null flag
    if (x === null) {
      equal_hasnull = true;
    }
  }
  // If btree has asked us to enforce uniqueness, complain if two equal tuples
  // are detected (unless there was at least one NULL field and NULLS NOT
  // DISTINCT was not set).
  if (arg.enforceUnique && !(!arg.uniqueNullsNotDistinct && equal_hasnull)) {
    const isnull = newArray(32, false), values = newArray<Datum>(32, 0);
    index_deform_tuple(IndexTupleData.of(tuple1), desc, values, isnull);
    const key_desc = BuildIndexValueDescription(arg.indexRel, values, isnull);
    throw ereport(21, $c, 1706, 'comparetup_index_btree_tiebreak')(errcode(83906754), errmsg("could not create unique index \\"%s\\"", arg.indexRel.rd_rel.relname.data), key_desc ? errdetail("Key %s is duplicated.", key_desc) : errdetail("Duplicate keys exist."), errtableconstraint(arg.heapRel, arg.indexRel.rd_rel.relname.data));
  }
  // If key values are equal, we sort on ItemPointer. This is required for btree
  // indexes, since heap TID is an implicit last key attribute in order to
  // ensure that all keys in the index are physically unique.
  const dv1 = tuple1.$m.dv, dv2 = tuple2.$m.dv, o1 = tuple1.$o, o2 = tuple2.$o;
  const blk1 = dv1.getUint16(o1, true) * 65536 + dv1.getUint16(o1 + 2, true), blk2 = dv2.getUint16(o2, true) * 65536 + dv2.getUint16(o2 + 2, true);
  if (blk1 !== blk2) {
    return blk1 < blk2 ? -1 : 1;
  }
  return dv1.getUint16(o1 + 4, true) - dv2.getUint16(o2 + 4, true);
` },
  { mod: 'src/backend/access/common/heaptuple', fn: 'heap_form_minimal_tuple', use: ['minimalStart', 'formMinimal'], first: `
  if (tupleDescriptor.natts <= MaxTupleAttributeNumber) {
    const start = minimalStart(tupleDescriptor.natts, isnull), len = start + heap_compute_data_size(tupleDescriptor, values, isnull);
    // the padding between values has to be zero
    const at = palloc0(len + extra);
    formMinimal(at.$m, at.$o + extra, tupleDescriptor, values, isnull, start, len);
    return MinimalTupleData.from(at, extra);
  }
` },
  // the hash table of groups, see src/runtime/groups.ts
  { mod: GROUPS, fn: 'tuplehash_destroy', body: `
  pfree(tb);
` },
  { mod: GROUPS, fn: 'tuplehash_reset', body: `
  tb.data.clear();
  tb.members = 0;
` },
  { mod: GROUPS, fn: 'tuplehash_grow', use: ['GroupTable'], body: `
  const old: GroupTable = tb.data;
  // round up size to the next power of 2, that's how bucketing works
  newsize = tuplehash_compute_size(newsize);
  tb.data = new GroupTable(Number(newsize));
  tuplehash_update_parameters(tb, newsize);
  tb.data.take(old);
` },
  { mod: GROUPS, fn: 'tuplehash_insert_hash_internal', use: ['GroupTable', 'MAX_MOVE', 'MAX_DISTANCE'], body: `
  for (;;) {
    // We do the grow check even if the key is actually present, to avoid doing
    // the check inside the loop.
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'tuplehash_insert_hash_internal')("hash table size exceeded");
      }
      // When optimizing, it can be very useful to print these out.
      tuplehash_grow(tb, tb.size * 2n);
    }
    const table: GroupTable = tb.data, { mask, used, hashes, entries } = table;
    let at = (hash & mask) >>> 0, distance = 0;
    for (;;) {
      if (used[at] === 0) {
        break;
      }
      const other = hashes[at];
      if (other === hash && TupleHashTableMatch(tb, entries[at].firstTuple, key) === 0) {
        found[0] = true;
        return entries[at];
      }
      // whoever is closer to where they belong makes room
      if (distance > ((at - (other & mask)) & mask) >>> 0) {
        let free = at, passed = 0;
        do {
          free = ((free + 1) & mask) >>> 0;
        } while (used[free] !== 0 && ++passed <= MAX_MOVE);
        if (passed > MAX_MOVE) {
          if (tb.members / (mask + 1) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            break;
          }
          while (used[free] !== 0) {
            free = ((free + 1) & mask) >>> 0;
          }
        }
        table.shift(at, free);
        break;
      }
      at = ((at + 1) & mask) >>> 0;
      // Upon a certain number of collisions grow, if the table isn't nearly empty
      if (++distance > MAX_DISTANCE && tb.members / (mask + 1) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        break;
      }
    }
    if (tb.grow_threshold === 0) {
      continue;
    }
    const entry = new TupleHashEntryData();
    entry.firstTuple = key;
    entry.hash = hash;
    entry.status = SH_STATUS_IN_USE;
    table.put(at, hash, entry);
    tb.members++;
    found[0] = false;
    return entry;
  }
` },
  { mod: GROUPS, fn: 'tuplehash_lookup_hash_internal', use: ['GroupTable'], body: `
  const { mask, used, hashes, entries }: GroupTable = tb.data;
  for (let at = (hash & mask) >>> 0; used[at] !== 0; at = ((at + 1) & mask) >>> 0) {
    if (hashes[at] === hash && TupleHashTableMatch(tb, entries[at].firstTuple, key) === 0) {
      return entries[at];
    }
  }
  return null;
` },
  { mod: GROUPS, fn: 'tuplehash_start_iterate', use: ['GroupTable'], body: `
  // Search for the first empty element. As deletions during iterations are
  // supported, we want to start/end at an element that cannot be affected by
  // elements being shifted.
  iter.cur = tb.data.used.indexOf(0) >>> 0;
  iter.end = iter.cur;
  iter.done = false;
` },
  { mod: GROUPS, fn: 'tuplehash_iterate', use: ['GroupTable'], body: `
  const { mask, used, entries }: GroupTable = tb.data;
  while (!iter.done) {
    const at = iter.cur;
    // next element in backward direction
    iter.cur = ((at - 1) & mask) >>> 0;
    if (iter.cur === (iter.end & mask) >>> 0) {
      iter.done = true;
    }
    if (used[at] !== 0) {
      return entries[at];
    }
  }
  return null;
` },
  // ASCII characters are a byte of their own in every encoding
  ...([['unbounded', ''], ['with_len', ' && limit > 0'], ['range', ' && mbstr.$o < end.$o'], ['cstr', '']] as const).map(([n, room]) => ({ mod: 'src/backend/utils/mb/mbutils', fn: `pg_mblen_${n}`, first: `
  if (mbstr.$m.u8[mbstr.$o] < 128${room}) {
    return 1;
  }
` })),
  { mod: 'src/backend/access/gin/ginutil', fn: 'qsort_arg_entries', use: ['qsort_arg'], body: `
  qsort_arg(data, n, 8, cmpEntries, arg);
` },
  { mod: 'src/backend/utils/adt/jsonb_gin', fn: 'gin_compare_jsonb', use: ['compareBytes'], body: `
  const a = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)), b = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  // Compare text as bttextcmp does, but always using C collation
  const u = a.$m.u8, v = b.$m.u8, n = VARSIZE_ANY_EXHDR(a), k = VARSIZE_ANY_EXHDR(b);
  const result = compareBytes(u, a.$o + (u[a.$o] & 1 ? 1 : 4), v, b.$o + (v[b.$o] & 1 ? 1 : 4), n < k ? n : k);
  return result !== 0 ? result : n < k ? -1 : n > k ? 1 : 0;
` },
  { mod: 'src/backend/tsearch/wparser_def', fn: 'p_isspecial', body: `
  // pg_dsplen could return -1 which means error or control character
  if (pg_dsplen(prs.str.$add(prs.state.posbyte)) === 0) {
    return 1;
  }
  // Unicode Characters in the 'Mark, Spacing Combining' Category That
  // characters are not alpha although they are not breakers of word too.
  // Check that only in utf encoding, because other encodings aren't supported
  // by postgres or even exists.
  if (GetDatabaseEncoding() === PG_UTF8) {
    const c = prs.pgwstr[prs.state.poschar];
    let low = 0, high = 228;
    while (low < high) {
      const middle = low + (high - low >> 1), letter = p_isspecial$strange_letter[middle];
      if (letter === c) {
        return 1;
      } else if (letter < c) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
  }
  return 0;
` },
  { mod: 'src/backend/tsearch/ts_utils', fn: 'searchstoplist', use: ['strcmp'], body: `
  const stop = s.stop;
  for (let low = 0, high = stop === null ? 0 : s.len; low < high; ) {
    const middle = low + high >>> 1, res = strcmp(key_in, stop[middle]);
    if (res === 0) {
      return true;
    }
    if (res < 0) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return false;
` },
  // the tokens of a text that is there as a whole
  { mod: 'src/common/jsonapi', fn: 'json_lex', first: `
  if (!lex.incremental && lex !== failed_oom && lex.inc_state !== failed_inc_oom) {
    const from = lex.token_terminator, m = from.$m, u = m.u8, end = lex.input.$o + lex.input_length;
    let s = from.$o, c = 0, lines = 0, line = 0, token = 0;
    while (s < end && ((c = u[s]) === 32 || c === 9 || c === 10 || c === 13)) {
      s++;
      if (c === 10) {
        lines++;
        line = s;
      }
    }
    if (s < end) {
      switch (c) {
        case 123: token = JSON_TOKEN_OBJECT_START; break;
        case 125: token = JSON_TOKEN_OBJECT_END; break;
        case 91: token = JSON_TOKEN_ARRAY_START; break;
        case 93: token = JSON_TOKEN_ARRAY_END; break;
        case 44: token = JSON_TOKEN_COMMA; break;
        case 58: token = JSON_TOKEN_COLON; break;
        case 34: token = JSON_TOKEN_STRING; break;
        case 48: case 49: case 50: case 51: case 52: case 53: case 54: case 55: case 56: case 57: token = JSON_TOKEN_NUMBER; break;
      }
    }
    if (token !== 0) {
      if (lines > 0) {
        lex.line_number += lines;
        lex.line_start = new Ptr(m, line);
      }
      const start = lex.token_start = new Ptr(m, s);
      if (token === JSON_TOKEN_STRING || token === JSON_TOKEN_NUMBER) {
        const result = token === JSON_TOKEN_STRING ? json_lex_string(lex) : json_lex_number(lex, start, null, null);
        if (result !== JSON_SUCCESS) {
          return result;
        }
      } else {
        lex.prev_token_terminator = from;
        lex.token_terminator = new Ptr(m, s + 1);
      }
      lex.token_type = token;
      return JSON_SUCCESS;
    }
  }
`, use: ['Ptr'] },
  // text that is looked at 8 bytes at a time in C
  { mod: 'src/include/utils/ascii.inline', fn: 'is_valid_ascii', body: `
  const u = s_in.$m.u8;
  for (let o = s_in.$o, end = o + len; o < end; o++) {
    if (u[o] === 0 || u[o] > 127) {
      return false;
    }
  }
  return true;
` },
  { mod: 'src/include/port/pg_lfind.inline', fn: 'pg_lfind8', body: `
  const u = base.$m.u8;
  for (let o = base.$o, end = o + nelem; o < end; o++) {
    if (u[o] === key) {
      return true;
    }
  }
  return false;
` },
  { mod: 'src/include/port/pg_lfind.inline', fn: 'pg_lfind8_le', body: `
  const u = base.$m.u8;
  for (let o = base.$o, end = o + nelem; o < end; o++) {
    if (u[o] <= key) {
      return true;
    }
  }
  return false;
` },
  { mod: 'src/backend/utils/mb/mbutils', fn: 'pg_mbstrlen_with_len', first: `
  if (pg_database_encoding_max_length() !== 1) {
    // ASCII characters are a byte of their own in every encoding of a database
    const m = mbstr_in.$m, u = m.u8, end = mbstr_in.$o + limit;
    let count = 0;
    for (let o = mbstr_in.$o; o < end && u[o] !== 0; count++) {
      o += u[o] < 128 ? 1 : pg_mblen_with_len(new Ptr(m, o), end - o);
    }
    return count;
  }
`, use: ['Ptr'] },
  { mod: JSON_, fn: 'escape_json_with_len', use: ['Ptr'], body: `
  enlargeStringInfo(buf, len + 2);
  appendStringInfoChar(buf, 34);
  const m = str.$m, u = m.u8, end = str.$o + len;
  let from = str.$o;
  for (let o = from; o < end; o++) {
    const c = u[o];
    if (c < 32 || c === 34 || c === 92) {
      // what lies before the character that needs an escape goes in one piece
      if (o > from) {
        appendBinaryStringInfo(buf, new Ptr(m, from), o - from);
      }
      escape_json_char(buf, c);
      from = o + 1;
    }
  }
  if (end > from) {
    appendBinaryStringInfo(buf, new Ptr(m, from), end - from);
  }
  appendStringInfoChar(buf, 34);
` },
  { mod: JSON_, fn: 'escape_json', body: `
  escape_json_with_len(buf, str_in, strlen(str_in));
` },
  // the types that most columns have, without a look at the catalogs
  { mod: 'src/backend/utils/adt/jsonfuncs', fn: 'json_categorize_type', first: `
  switch (typoid) {
    case TEXTOID:
      outfuncoid[0] = F_TEXTOUT;
      tcategory[0] = JSONTYPE_OTHER;
      return;
    case INT4OID:
      outfuncoid[0] = F_INT4OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
    case INT8OID:
      outfuncoid[0] = F_INT8OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
    case FLOAT8OID:
      outfuncoid[0] = F_FLOAT8OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
    case NUMERICOID:
      outfuncoid[0] = F_NUMERIC_OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
  }
`, use: [...from('src/include/catalog/pg_type_d', 'TEXTOID'), ...from('src/include/utils/fmgroids', 'F_TEXTOUT', 'F_INT4OUT', 'F_INT8OUT', 'F_FLOAT8OUT', 'F_NUMERIC_OUT')] },
  { mod: 'src/backend/utils/cache/lsyscache', fn: 'getBaseTypeAndTypmod', first: `
  // none of the types that initdb starts with is a domain
  if (typid < FirstGenbkiObjectId) {
    return typid;
  }
`, use: [...from('src/include/access/transam', 'FirstGenbkiObjectId')] },
  { mod: JSON_, fn: 'composite_to_json', use: ['newArray', ...from('src/backend/access/common/heaptuple', 'heap_deform_tuple')], body: `
  // We can avoid expensive strlen() call by precalculating the separator length.
  const sep = use_line_feeds ? $(",\\n ") : $(","), seplen = use_line_feeds ? 3 : 1;
  const td = DatumGetHeapTupleHeader(composite);
  // Extract rowtype info and find a tupdesc
  const tupdesc = lookup_rowtype_tupdesc(HeapTupleHeaderGetTypeId(td), HeapTupleHeaderGetTypMod(td)), natts = tupdesc.natts;
  // Build a temporary HeapTuple control structure
  const tuple = new HeapTupleData();
  tuple.t_len = HeapTupleHeaderGetDatumLength(td);
  tuple.t_data = td;
  const values = newArray<Datum>(natts, 0), nulls = newArray(natts, false), tcategory = [0], outfuncoid = [0];
  heap_deform_tuple(tuple, tupdesc, values, nulls);
  let needsep = false;
  appendStringInfoChar(result, 123 /* '{' */);
  for (let i = 0; i < natts; i++) {
    const att = TupleDescAttr(tupdesc, i);
    if (att.attisdropped) {
      continue;
    }
    if (needsep) {
      appendBinaryStringInfo(result, sep, seplen);
    }
    needsep = true;
    escape_json(result, att.attname.data);
    appendStringInfoChar(result, 58 /* ':' */);
    if (nulls[i]) {
      tcategory[0] = JSONTYPE_NULL;
      outfuncoid[0] = InvalidOid;
    } else {
      json_categorize_type(att.atttypid, false, tcategory, outfuncoid);
    }
    datum_to_json_internal(values[i], nulls[i], result, tcategory[0], outfuncoid[0], false);
  }
  appendStringInfoChar(result, 125 /* '}' */);
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
` },
  // the hash join that is not shared, see src/runtime/chains.ts
  { mod: HASH, fn: 'dense_alloc', body: `
  const chains = hashtable.buckets.unshared, top = hashtable.chunks;
  // just in case the size is not already aligned properly
  size = alignDown(size + 7, 8);
  if (size > HASH_CHUNK_THRESHOLD) {
    // a chunk of its own, behind the first, which still has room
    const chunk = HashMemoryChunkData.allocIn(hashtable.batchCxt, HASH_CHUNK_HEADER_SIZE + size);
    chunk.maxlen = size;
    chunk.used = size;
    chunk.ntuples = 1;
    if (top !== null) {
      chunk.next.$set(top.next);
      top.next.unshared = chunk;
    } else {
      chunk.next.unshared = null;
      hashtable.chunks = chunk;
    }
    chains.last = chains.number(chunk) << 12;
    return chunk.$add(HASH_CHUNK_HEADER_SIZE);
  }
  if (top !== null) {
    const dv = top.$m.dv, o = top.$o, used = dv.getUint32(o + {{HashMemoryChunkData.used}}, true);
    if (dv.getUint32(o + {{HashMemoryChunkData.maxlen}}, true) - used >= size) {
      dv.setUint32(o + {{HashMemoryChunkData.used}}, used + size, true);
      dv.setInt32(o + {{HashMemoryChunkData.ntuples}}, dv.getInt32(o + {{HashMemoryChunkData.ntuples}}, true) + 1, true);
      chains.last = TupleChains.numberOf(top) << 12 | used >> 3;
      return new Ptr(top.$m, o + HASH_CHUNK_HEADER_SIZE + used);
    }
  }
  const chunk = HashMemoryChunkData.allocIn(hashtable.batchCxt, HASH_CHUNK_HEADER_SIZE + HASH_CHUNK_SIZE);
  // tuples are formed in it, with nothing but zeros between their values
  memset(chunk, 0, HASH_CHUNK_HEADER_SIZE + HASH_CHUNK_SIZE);
  chunk.maxlen = HASH_CHUNK_SIZE;
  chunk.used = size;
  chunk.ntuples = 1;
  chunk.next.unshared = top;
  hashtable.chunks = chunk;
  chains.last = chains.number(chunk) << 12;
  return chunk.$add(HASH_CHUNK_HEADER_SIZE);
`, use: ['Ptr', 'memset', 'TupleChains'] },
  { mod: HASH, fn: 'ExecHashIncreaseNumBuckets', body: `
  const chains = hashtable.buckets.unshared;
  // do nothing if not an increase (it's called increase for a reason)
  if (hashtable.nbuckets >= hashtable.nbuckets_optimal) {
    return;
  }
  hashtable.nbuckets = hashtable.nbuckets_optimal;
  hashtable.log2_nbuckets = hashtable.log2_nbuckets_optimal;
  chains.empty(hashtable.nbuckets);
  // there is just one batch, so the bucket is all that's needed
  const heads = chains.heads, mask = hashtable.nbuckets - 1;
  for (let chunk = hashtable.chunks; chunk !== null; chunk = chunk.next.unshared) {
    const dv = chunk.$m.dv, start = chunk.$o + HASH_CHUNK_HEADER_SIZE, used = chunk.used, block = TupleChains.numberOf(chunk) << 12;
    for (let at = 0; at < used; ) {
      const o = start + at, bucket = dv.getUint32(o + {{HashJoinTupleData.hashvalue}}, true) & mask;
      dv.setInt32(o, heads[bucket], true);
      heads[bucket] = block | at >> 3;
      at += (HJTUPLE_OVERHEAD + dv.getUint32(o + HJTUPLE_OVERHEAD, true) + 7) & -8;
    }
    // allow this loop to be cancellable
    CHECK_FOR_INTERRUPTS();
  }
`, use: ['TupleChains'] },
  { mod: HASH, fn: 'ExecHashTableInsert', use: ['Ptr', 'minimalStart', 'formMinimal', ...from('src/backend/access/common/heaptuple', 'heap_compute_data_size'), ...from('src/backend/executor/execTuples', 'TTSOpsVirtual'), ...from('src/include/access/htup_details', 'HEAP_TUPLE_HAS_MATCH', 'MaxTupleAttributeNumber')], body: `
  const bucketno = [0];
  const batchno = [0];
  ExecHashGetBucketAndBatch(hashtable, hashvalue, bucketno, batchno);
  if (batchno[0] !== hashtable.curbatch) {
    // put the tuple into a temp file for later batches
    const shouldFree = [false], tuple = ExecFetchSlotMinimalTuple(slot, shouldFree);
    ExecHashJoinSaveTuple(tuple, hashvalue, subArr(hashtable.innerBatchFile, batchno[0]), hashtable);
    if (shouldFree[0]) {
      heap_free_minimal_tuple(tuple);
    }
    return;
  }
  let size: number, to: Ptr;
  const desc = slot.tts_tupleDescriptor;
  if (slot.tts_ops === TTSOpsVirtual && desc.natts <= MaxTupleAttributeNumber) {
    // values become a tuple right where it stays
    const start = minimalStart(desc.natts, slot.tts_isnull), len = start + heap_compute_data_size(desc, slot.tts_values, slot.tts_isnull);
    size = HJTUPLE_OVERHEAD + len;
    to = dense_alloc(hashtable, size);
    formMinimal(to.$m, to.$o + HJTUPLE_OVERHEAD, desc, slot.tts_values, slot.tts_isnull, start, len);
  } else {
    const shouldFree = [false], tuple = ExecFetchSlotMinimalTuple(slot, shouldFree);
    size = HJTUPLE_OVERHEAD + tuple.t_len;
    to = dense_alloc(hashtable, size);
    memcpy(new Ptr(to.$m, to.$o + HJTUPLE_OVERHEAD), tuple, tuple.t_len);
    // the match bit may be left over from another join
    const at = to.$o + HJTUPLE_OVERHEAD + {{MinimalTupleData.t_infomask2}};
    to.$m.dv.setUint16(at, to.$m.dv.getUint16(at, true) & ~HEAP_TUPLE_HAS_MATCH, true);
    if (shouldFree[0]) {
      heap_free_minimal_tuple(tuple);
    }
  }
  to.$m.dv.setUint32(to.$o + {{HashJoinTupleData.hashvalue}}, hashvalue, true);
  const chains = hashtable.buckets.unshared;
  chains.add(bucketno[0], chains.last);
  // Increase the (optimal) number of buckets if we just exceeded the
  // NTUP_PER_BUCKET threshold, but only when there's still a single batch.
  if (hashtable.nbatch === 1 && hashtable.totalTuples - hashtable.skewTuples > hashtable.nbuckets_optimal * NTUP_PER_BUCKET) {
    // Guard against integer overflow and alloc size overflow
    if (hashtable.nbuckets_optimal <= Math.trunc(INT_MAX / 2) && hashtable.nbuckets_optimal * 2 <= Math.trunc(MaxAllocSize / 8)) {
      hashtable.nbuckets_optimal *= 2;
      hashtable.log2_nbuckets_optimal += 1;
    }
  }
  // Account for space used, and back off if we've used too much
  hashtable.spaceUsed += size;
  if (hashtable.spaceUsed > hashtable.spacePeak) {
    hashtable.spacePeak = hashtable.spaceUsed;
  }
  if (hashtable.spaceUsed + hashtable.nbuckets_optimal * 8 > hashtable.spaceAllowed) {
    ExecHashIncreaseNumBatches(hashtable);
  }
` },
  { mod: HASH, fn: 'ExecScanHashBucket', body: `
  const hashtable = hjstate.hj_HashTable, hashvalue = hjstate.hj_CurHashValue, clauses = hjstate.hashclauses, slot = hjstate.hj_HashTupleSlot;
  const current = hjstate.hj_CurTuple;
  if (hjstate.hj_CurSkewBucketNo === INVALID_SKEW_BUCKET_NO) {
    const { mems, starts, heads } = hashtable.buckets.unshared;
    let id = current !== null ? current.$m.dv.getInt32(current.$o, true) : heads[hjstate.hj_CurBucketNo];
    while (id !== 0) {
      const m = mems[id >>> 12], o = starts[id >>> 12] + (id & 4095) * 8, dv = m.dv;
      if (dv.getUint32(o + {{HashJoinTupleData.hashvalue}}, true) === hashvalue) {
        econtext.ecxt_innertuple = ExecStoreMinimalTuple(new MinimalTupleData(m, o + HJTUPLE_OVERHEAD), slot, false);
        if (ExecQualAndReset(clauses, econtext)) {
          hjstate.hj_CurTuple = new HashJoinTupleData(m, o);
          return true;
        }
      }
      id = dv.getInt32(o, true);
    }
    return false;
  }
  for (let tuple = current !== null ? current.next.unshared : hashtable.skewBucket[hjstate.hj_CurSkewBucketNo].tuples; tuple !== null; tuple = tuple.next.unshared) {
    if (tuple.hashvalue === hashvalue) {
      econtext.ecxt_innertuple = ExecStoreMinimalTuple(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD), slot, false);
      if (ExecQualAndReset(clauses, econtext)) {
        hjstate.hj_CurTuple = tuple;
        return true;
      }
    }
  }
  return false;
` },
  { mod: HASH, fn: 'ExecScanHashTableForUnmatched', body: `
  const hashtable = hjstate.hj_HashTable, chains = hashtable.buckets.unshared;
  const found = (tuple: HashJoinTupleData): boolean => {
    econtext.ecxt_innertuple = ExecStoreMinimalTuple(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD), hjstate.hj_HashTupleSlot, false);
    // Reset temp memory each time; although this function doesn't do any
    // qual eval, the caller will, so let's keep it parallel to ExecScanHashBucket.
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    hjstate.hj_CurTuple = tuple;
    return true;
  };
  let tuple = hjstate.hj_CurTuple;
  // the ordinary buckets come first
  if (hjstate.hj_CurSkewBucketNo === 0) {
    let id = tuple !== null ? tuple.$m.dv.getInt32(tuple.$o, true) : 0;
    for (;;) {
      while (id !== 0) {
        const m = chains.mems[id >>> 12], o = chains.starts[id >>> 12] + (id & 4095) * 8;
        if ((m.dv.getUint16(o + HJTUPLE_OVERHEAD + {{MinimalTupleData.t_infomask2}}, true) & HEAP_TUPLE_HAS_MATCH) === 0) {
          return found(new HashJoinTupleData(m, o));
        }
        id = m.dv.getInt32(o, true);
      }
      if (hjstate.hj_CurBucketNo >= hashtable.nbuckets) {
        break;
      }
      id = chains.heads[hjstate.hj_CurBucketNo++];
      // allow this loop to be cancellable
      CHECK_FOR_INTERRUPTS();
    }
    tuple = null;
  } else if (tuple !== null) {
    tuple = tuple.next.unshared;
  }
  for (;;) {
    for (; tuple !== null; tuple = tuple.next.unshared) {
      if (!HeapTupleHeaderHasMatch(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD))) {
        return found(tuple);
      }
    }
    if (hjstate.hj_CurSkewBucketNo >= hashtable.nSkewBuckets) {
      break;
    }
    tuple = hashtable.skewBucket[hashtable.skewBucketNums[hjstate.hj_CurSkewBucketNo++]].tuples;
    CHECK_FOR_INTERRUPTS();
  }
  // no more unmatched tuples
  return false;
`, use: from('src/include/access/htup_details', 'HEAP_TUPLE_HAS_MATCH') },
  { mod: HASH, fn: 'ExecHashTableResetMatchFlags', body: `
  const { mems, starts, heads } = hashtable.buckets.unshared;
  for (let i = 0; i < hashtable.nbuckets; i++) {
    for (let id = heads[i]; id !== 0; ) {
      const dv = mems[id >>> 12].dv, o = starts[id >>> 12] + (id & 4095) * 8, at = o + HJTUPLE_OVERHEAD + {{MinimalTupleData.t_infomask2}};
      dv.setUint16(at, dv.getUint16(at, true) & ~HEAP_TUPLE_HAS_MATCH, true);
      id = dv.getInt32(o, true);
    }
  }
  // ... and the same for the skew buckets, if any
  for (let i = 0; i < hashtable.nSkewBuckets; i++) {
    for (let tuple = hashtable.skewBucket[hashtable.skewBucketNums[i]].tuples; tuple !== null; tuple = tuple.next.unshared) {
      HeapTupleHeaderClearMatch(MinimalTupleData.from(tuple, HJTUPLE_OVERHEAD));
    }
  }
`, use: from('src/include/access/htup_details', 'HEAP_TUPLE_HAS_MATCH') },
  { mod: 'src/backend/executor/execTuples', fn: 'slot_deform_heap_tuple', use: ['SlotReader', 'deformColumns', 'first_null_attr', 'populate_isnull_array', ...from('src/include/access/htup_details', 'HEAP_HASNULL', 'HEAP_NATTS_MASK')], body: `
  const tup = tuple.t_data, m = tup.$m, dv = m.dv, values = slot.tts_values, isnull = slot.tts_isnull, attrs = slot.tts_tupleDescriptor.compact_attrs;
  const has = dv.getUint16(tup.$o + {{HeapTupleHeaderData.t_infomask2}}, true) & HEAP_NATTS_MASK;
  // these need no look at the bitmap or at the number of columns in the tuple
  const sure = reqnatts < slot.tts_first_nonguaranteed ? reqnatts : slot.tts_first_nonguaranteed;
  let natts = reqnatts, tp = tup.$o + 24, attnum = slot.tts_nvalid;
  let firstNull: number;
  const nulls = (dv.getUint16(tup.$o + {{HeapTupleHeaderData.t_infomask}}, true) & HEAP_HASNULL) !== 0;
  if (nulls) tp = tup.$o + ((23 + ((has + 7) >> 3) + 7) & ~7);
  const reader = attnum === 0 ? (slot.first$ ??= new SlotReader()) : (slot.rest$ ??= new SlotReader());
  if (reader.attrs === attrs && reader.from === attnum && reader.to === reqnatts && has >= reqnatts) {
    const read = nulls && reqnatts > sure ? reader.nulls : reader.plain;
    if (read !== null) {
      slot.tts_nvalid = reqnatts;
      offp[0] = read(m, tp, attnum === 0 ? 0 : offp[0], values, isnull, tup.$o + 23);
      return;
    }
  }
  reader.count(attrs, attnum, reqnatts);
  if (nulls) {
    natts = has < reqnatts ? has : reqnatts;
    firstNull = natts;
    if (natts > sure) {
      // Find the first NULL, and fill isnull for all of the columns that are read
      const bp: Ptr = tup.t_bits;
      firstNull = first_null_attr(bp, natts);
      populate_isnull_array(bp, natts, isnull);
    }
  } else {
    // the number of columns only matters when some may be missing
    if (reqnatts > sure && has < reqnatts) {
      natts = has;
    }
    firstNull = natts;
  }
  slot.tts_nvalid = reqnatts;
  // go on where the last call stopped
  let off = attnum === 0 ? 0 : offp[0];
  if (attnum < firstNull) {
    off = deformColumns(m, tp, attrs, values, isnull, attnum, firstNull, off);
    attnum = firstNull;
  }
  for (; attnum < natts; attnum++) {
    if (isnull[attnum]) {
      values[attnum] = 0;
    } else {
      off = deformColumns(m, tp, attrs, values, isnull, attnum, attnum + 1, off);
    }
  }
  offp[0] = off;
  // Fetch any missing attrs and fill in the rest
  if (attnum < reqnatts) {
    slot_getmissingattrs(slot, has, reqnatts);
  }
` },
  { mod: 'src/backend/access/common/heaptuple', fn: 'heap_deform_tuple', use: ['deformAll', 'subArr', ...from('src/include/access/htup_details', 'HEAP_NATTS_MASK')], body: `
  const tup: HeapTupleHeaderData = tuple.t_data;
  // Ensure that the tuple is still what the descriptor says
  if (HeapTupleHeaderIsVersionedDatum(tup)) {
    heap_datum_check(tup, tupleDesc);
  }
  const want: number = tupleDesc.natts, has: number = tup.t_infomask2 & HEAP_NATTS_MASK, natts = has < want ? has : want;
  deformAll(tup.$m, tup.$o + tup.t_hoff, HeapTupleHasNulls(tuple) ? tup.$o + {{HeapTupleHeaderData.t_bits}} : -1, tupleDesc.compact_attrs, values, isnull, natts);
  // If tuple doesn't have all the atts indicated by tupleDesc, read the rest
  // as nulls or missing values as appropriate.
  for (let attnum = natts; attnum < want; attnum++) {
    values[attnum] = getmissingattr(tupleDesc, attnum + 1, subArr(isnull, attnum));
  }
` },
  { mod: 'src/backend/access/common/indextuple', fn: 'index_deform_tuple_internal', use: ['deformAll'], body: `
  deformAll(tp.$m, tp.$o, hasnulls ? bp.$o : -1, tupleDescriptor.compact_attrs, values, isnull, tupleDescriptor.natts);
` },
  { mod: 'src/backend/access/common/heaptuple', fn: 'heap_compute_data_size_ext', use: ['dataSize', ...from('src/include/utils/memutils', 'MaxAllocSize')], body: `
  const size = dataSize(tupleDesc, values, isnull);
  // Unless caller allows huge values, prevent going beyond the palloc
  // limit.
  if (!allow_huge && size > MaxAllocSize) {
    throw ereport(21, $c, 307, 'heap_compute_data_size_ext')(errcode(261), errmsg("tuple is too big"));
  }
  return size;
` },
  { mod: 'src/backend/access/heap/heapam', fn: 'page_collect_tuples', use: [...from('src/backend/access/heap/heapam_visibility', 'HeapTupleSatisfiesMVCC', 'SHB_INITIAL', 'SHB_ENABLED'), ...from(BUF, 'BufferFinishSetHintBits')], body: `
  const batchmvcc = page_collect_tuples$batchmvcc ??= new BatchMVCCState(), relid: Oid = scan.rs_rd.rd_id, seen = scan.rs_vistuples;
  const dv = page.$m.dv, state_ = [SHB_INITIAL];
  let ntup: number = 0, nvis: number = 0;
  // page at a time should have been disabled otherwise
  for (let lineoff: OffsetNumber = FirstOffsetNumber, at = page.$o + {{PageHeaderData.pd_linp}}; lineoff <= lines; lineoff++, at += 4) {
    // a line pointer: 15 bits of offset, 2 of flags, 15 of length
    const lp = dv.getUint32(at, true);
    if ((lp & 0x18000) !== 0x8000) {
      continue;
    }
    if (!all_visible || check_serializable) {
      const t = page.$o + (lp & 0x7fff);
      if (!check_serializable) {
        // xmin is known as committed and there is no xmax: only a snapshot older than xmin does not see the tuple
        const mask = dv.getUint16(t + 20, true);
        if ((mask & 0x900) === 0x900 && ((mask & 0x200) !== 0 || TransactionIdPrecedes(dv.getUint32(t, true), snapshot.xmin))) {
          seen[nvis++] = lineoff;
          continue;
        }
      }
      const tup: HeapTupleData = batchmvcc.tuples[ntup];
      tup.t_data = new HeapTupleHeaderData(page.$m, t);
      tup.t_len = lp >>> 17;
      tup.t_tableOid = relid;
      ItemPointerSet(tup.t_self, block, lineoff);
      const valid = all_visible || HeapTupleSatisfiesMVCC(tup, snapshot, buffer, state_);
      if (check_serializable) {
        batchmvcc.visible[ntup++] = valid;
      }
      if (!valid) {
        continue;
      }
    }
    seen[nvis++] = lineoff;
  }
  if (state_[0] === SHB_ENABLED) {
    BufferFinishSetHintBits(buffer, true, true);
  }
  // So far we don't have batch API for testing serializabilty, so do so
  // one-by-one.
  for (let i: number = 0; i < ntup; i++) {
    HeapCheckForSerializableConflictOut(batchmvcc.visible[i], scan.rs_rd, batchmvcc.tuples[i], buffer, snapshot);
  }
  return nvis;
` },
];
