// Decisions the emitter cannot make from the C source alone.
import { FAST } from './fast.ts';

/** Struct types that live in bytes: disk pages, WAL, tuples, varlena values and shared memory. */
export const VIEW = new RegExp('^(' + [
  // modules of the tests
  'InjectionPointCondition', 'InjIoErrorState', 'TestShmemData', 'TestDSMRegistry(Struct|HashEntry)', 'test_shm_mq_header',
  'pgss(HashKey|GlobalStats|Entry|SharedState)', 'Counters', 'BlockInfoRecord', 'AutoPrewarmSharedState', 'HStore', 'HEntry', 'HOldEntry',
  // large constant tables
  'yy_trans_info', 'pg_unicode_decomposition', 'pg_unicode_normprops', 'pg_category_range', 'pg_unicode_range', 'Anon_sjis_map_1',
  // catalogs, WAL records
  'FormData_\\w+', 'xl_\\w+', 'xlhp_\\w+', 'gin\\w*xlog\\w*', 'ginxlog\\w+', 'gistxlog\\w+', 'spgxlog\\w+', 'nameData', 'NameData',
  'XLogRecord', 'XLogRecordBlockHeader', 'XLogRecordBlockImageHeader', 'XLogRecordBlockCompressHeader', 'XLogRecordDataHeader\\w+', 'XLogPageHeaderData', 'XLogLongPageHeaderData',
  'CheckPoint', 'ControlFileData', 'RelMapping', 'RelMapFile', 'TwoPhaseRecordOnDisk', 'TwoPhasePredicate\\w+', 'TwoPhasePgStatRecord', 'TwoPhaseLockRecord', 'ReplicationSlotOnDisk', 'ReplicationSlotPersistentData', 'ReplicationStateOnDisk', 'BkpBlock\\w*',
  // pages and tuples
  'PageHeaderData', 'PageXLogRecPtr', 'ItemIdData', 'ItemPointerData', 'BlockIdData', 'HeapTupleHeaderData', 'HeapTupleFields', 'DatumTupleFields', 'MinimalTupleData', 'IndexTupleData', 'IndexAttributeBitMapData', 'GistInetKey', 'WIDGET', 'SlabSlot', '\\w*PageOpaqueData',
  'BTMetaPageData', 'BTDeletedPageData', 'GinMetaPageData', 'GinPostingList', 'PostingItem', 'HashMetaPageData', 'SpGist(Inner|Leaf|Dead)TupleData', 'SpGistMetaPageData', 'SpGistLUPCache', 'SpGistLastUsedPage',
  'GISTDeletedPageContents', 'GISTNodeBufferPage', 'BrinSpecialSpace', 'BrinMetaPageData', 'RevmapContents', 'BrinTuple', 'FSMPageData', 'sequence_magic', 'HeapPageSpecialData', 'ToastCompressHeader', 'toast_compress_header', 'varatt_\\w+', 'BlocktableEntry',
  'AfterTriggerEventData', 'AfterTriggerSharedData', 'AfterTriggerEventData\\w+',
  // values
  'varlena', 'varattrib_\\w+', 'ArrayType', 'int2vector', 'oidvector', 'RangeType', 'MultirangeType', 'VarBit', 'NumericData', 'NumericChoice', 'NumericLong', 'NumericShort', 'inet_struct', 'inet', 'macaddr', 'macaddr8', 'AclItem',
  'JsonbContainer', 'Jsonb', 'JsonPath', 'pg_snapshot', 'pg_uuid_t', 'Interval', 'TimeTzADT', 'Point', 'LSEG', 'PATH', 'LINE', 'BOX', 'POLYGON', 'CIRCLE', 'TSQueryData', 'QueryItem', 'QueryOperator', 'QueryOperand', 'WordEntry', 'WordEntryPosVector1?', 'TSVectorData', 'SignTSVector', 'GISTTYPE',
  'Int8TransTypeData', 'BloomFilter', 'SerializedRanges', 'TapeBlockTrailer', 'HashJoinTupleData', 'SerializedTransactionState', 'SerializedActiveRelMaps', 'SerializedReindexState', 'ComboCidKeyData', 'SnapBuildOnDisk', 'ReorderBufferTupleCidKey_x', 'DynamicZoneAbbrev', 'TimeZoneAbbrevTable', 'datetkn', 'BpChar', 'BTDedupInterval', 'itemIdCompactData',
  'pg_md5_ctx', 'pg_sha\\w+_ctx', 'tzhead', 'in_addr', 'in6_addr\\w*', 'sockaddr', 'sockaddr_in', 'sockaddr_in6', 'sockaddr_un', 'GiST\\w+Key', 'StdRdOptions', 'ViewOptions', 'BTOptions', 'HashOptions', 'GiSTOptions', 'GinOptions', 'SpGistOptions', 'BrinOptions', 'AutoVacOpts', 'AttributeOpts', 'TableSpaceOpts', '\\w+Options_on_bytes', 'TSVectorOptions', 'GistTsVectorOptions', 'BloomOptions', 'MinMaxMultiOptions',
  // files and messages
  'CancelRequestPacket', 'BlockRefTableSerializedEntry', 'SubXactInfo', 'LogicalRewriteMappingData',
  // small values that sit inside the above
  'RelFileLocator', 'RelFileLocatorBackend', 'buftag', 'BufferTag', 'FullTransactionId', 'LOCKTAG', 'SharedInval\\w+Msg', 'SharedInvalidationMessage', 'pg_atomic_\\w+',
  // shared memory
  'PGPROC', 'PROC_HDR', 'XidCacheStatus', 'XidCache', 'LWLock\\w*', 'BufferDesc\\w*', 'BufferStrategyControl', 'BufferLookupEnt', 'CkptSortItem', 'ConditionVariable\\w*', 'Latch', 'proclist_\\w+', 'XLogCtl\\w+', 'WALInsertLock\\w*', 'XLogRecoveryCtlData', 'XLogPrefetchStats', 'SlruSharedData', 'SlruCtlShared\\w*', 'CommitTimestamp\\w+', 'MultiXactStateData',
  'TransamVariablesData', 'ProcArrayStruct', 'BackendStatus', 'PgBackend\\w+', 'TwoPhaseStateData', 'GlobalTransactionData', 'BackgroundWorker\\w*', 'SISeg', 'ProcState', 'PMSignalData', 'PMChildInUse', 'ProcSignal\\w*', 'CheckpointerShmemStruct', 'CheckpointerRequest', 'AutoVacuumShmemStruct', 'AutoVacuumWorkItem', 'WorkerInfoData', 'av_\\w+',
  'ReplicationSlot', 'ReplicationSlotCtlData', 'ReplicationState\\w*', 'WalSndCtlData', 'WalSnd', 'WalRcvData', 'WalSummarizerData', 'PgArchData', 'LogicalRepCtxStruct', 'LogicalRepWorker', 'SlotSyncCtxStruct', 'BTVacInfo', 'BTOneVacInfo', 'ss_\\w+', 'AsyncQueue\\w+', 'GlobalChannel(Key|Entry)', 'ListenerEntry', 'LauncherLastStartTimesEntry', 'QueueBackendStatus', 'QueuePosition',
  'PgStat_(ShmemControl|Snapshot_shared|StatsShmem\\w*)', 'PgStatShared_\\w+', 'PgStat_(Bgwriter|Checkpointer|Wal|Archiver|IO|SLRU|BktypeIO|Backend|StatDB|StatFunc|StatRepl|StatSub|StatTab|Lock)\\w*Entry', 'PgStat_(ArchiverStats|BgWriterStats|CheckpointerStats|WalStats|WalCounters|IO|BktypeIO|SLRUStats|Backend|LockStats|Lock|FunctionCounts|TableCounts|HashKey|SubXactStatus_shared)', 'WaitEventCustom\\w+', 'InjectionPoint\\w*', 'WaitLSN\\w*', 'LogicalDecodingCtl\\w*', 'Pgaio(?!TargetInfo|HandleCallbacks|WaitRef_x)\\w+', 'PgAio(Ctl|Backend|Handle|HandleCallback\\w*_x|TargetData\\w*|OpData\\w*|Result|WaitRef|Handle\\w*Stage)', 'IoWorker\\w*', 'PgAioWorker\\w*',
  'LOCK', 'PROCLOCK', 'PROCLOCKTAG', 'LOCALLOCKTAG', 'FastPathStrongRelationLockData', 'PredXactListData', 'SERIALIZABLEXACT\\w*', 'SERIALIZABLEXID\\w*', 'PREDICATELOCK\\w*', 'RWConflict\\w*', 'SerialControlData', 'VirtualTransactionId',
  // parallel query
  'Parallel(Block)?TableScanDescData', 'ParallelIndexScanDescData', 'BTParallelScanDescData', 'BTShared', 'BrinShared', 'GinBuildShared', 'SharedTuplestore(Participant|Chunk)?', 'ParallelHashJoin(Batch|State)', 'HashMemoryChunkData', 'Shared(Hash|Agg|Sort|IncrementalSort|Memoize)Info', 'Shared\\w+Instrumentation',
  'ParallelAppendState', 'ParallelBitmapHeapState', 'FixedParallelExecutorState', 'BufferUsage', 'WalUsage', '(Hash|Aggregate|Tuplesort|Memoize|BitmapHeapScan|IndexScan|SeqScan|TidRangeScan|Node)Instrumentation', 'FixedParallelState', 'Sharedsort', 'TapeShare', '(Shared)?FileSet',
  'SharedRecordTypmodRegistry', 'SharedRecordTable(Key|Entry)', 'SharedTypmodTableEntry', 'PVShared(CostParams)?', 'PVIndStats', 'ParallelApplyWorkerShared', 'DecodingWorkerShared', '((shared|local)_ts|rt)_node(_\\d+)?', 'shared_ts_radix_tree_control', 'JsonPathItem_content_array_\\w*',
  'GinTuple', 'BrinSortTuple', 'BTScanPosItem', 'HashScanPosItem', 'PGresult_data', 'PGMessageField', 'PGresAttDesc', 'PGresAttValue', 'PGresParamDesc',
  'PipeProtoHeader', 'iovec', 'TBMIterateResult', 'TidStoreIterResult', 'PagetableEntry', 'PTEntryArray', 'PTIterationArray', 'TBMSharedIteratorState', 'PGShmemHeader', 'dsm_control_\\w+', 'DSMRegistry\\w+', 'Named(DSM|DSA|DSHash)State', 'dsa_(area_control|area_span|area_pool|segment_header|block\\w*)', 'dsh?hash_table_(control|item)', 'dshash_partition', 'FreePage\\w+', 'Relptr\\w+', 'shm_mq', 'shm_toc\\w*', 'SharedMemory\\w+', 'ShmemIndexEnt', 'ShmemAllocatorData', 'Barrier', 'HASHHDR_shared',
].join('|') + ')$');

/** Exceptions to the list above. */
/** Pointers to numbers that move through their array: the field holds the array (name$) and the index (name). */
export const PAIRS = new Set(['NumericVar.digits']);
/** Pointers between tuples in memory of one process, kept in an array beside the bytes. */
/** Unions with one word of storage: whoever reads a member has stored the same one before. */
export const ONE_VALUE = new Set(['src/include/nodes/pg_list.ListCell', 'src/include/parser/gram.YYSTYPE', 'src/include/parser/scanner.core_YYSTYPE']);
/** Parsers whose rule actions go into functions of their own, 64 rules each: V8 never optimizes a function as long as all of them together. */
export const ACTIONS = [{ mod: 'src/backend/parser/gram', fn: 'base_yyparse' }];
export const LINKS = new Set(['HashJoinTupleData_next.unshared']);
export const NOT_VIEW = new Set(['PgBackendSSLStatus_x', 'WaitEvent', 'LWLockHandle', 'LWLockStats', 'BackgroundWorkerListEntry', 'InjectionPointCacheEntry', 'WaitLSNResult_x', 'PgAioReturn_x', 'LWLockMode', 'XLogCtlInsert_x', 'dshash_table']);

/** Struct types used both in shared memory and as ordinary objects: two classes with the same fields. */
export const DUAL = /^(dlist_node|dlist_head|dclist_head|slist_node|slist_head|pairingheap|pairingheap_node|instr_time)$/;

/** Struct types that are plain byte strings. */
export const BYTES = /^(varlena|varattrib_\w+)$/;

/** Unions whose members share storage by field name, because the C code reads through one what it wrote through another. */
/** Pointers to these fields are small objects of their own: there are very many sort tuples, and a Node * points to structs of all kinds. */
export const SHORT_POINTERS = /^(SortTuple\.|Node\.type$)/;
export const MERGED = /^(ValUnion|YYSTYPE|core_YYSTYPE|config_var_val|TableScanDescData_st)$/;

/** 64-bit integers kept as plain numbers (safe up to 2^53): sizes, counts and WAL positions. */
export const AS_NUMBER = new Set(['Size', 'size_t', 'ssize_t', 'ptrdiff_t', 'uintptr_t', 'intptr_t', 'off_t', 'pgoff_t', '__off_t', '__off64_t', 'XLogRecPtr', 'XLogSegNo', 'MultiXactOffset', 'time_t', '__time_t', 'pg_time_t', 'dsa_pointer', '__ssize_t',
  'PgStat_Counter', 'instr_time', 'socklen_t', 'dsa_pointer_atomic', '__dev_t', '__ino_t', '__ino64_t', '__blkcnt_t', '__blksize_t', '__suseconds_t', '__syscall_slong_t', 'rlim_t']);

/** Unions of a byte struct and an object: a pointer to one is simply a pointer to whichever it is. */
export const EITHER = /^AnyArrayType$/;

/** The 64-bit counters that are plain numbers, as struct.field. */
export const NUMBERS_IN = /^((BufferUsage|WalUsage|BufFile|NumericAggState|Int128AggState|Tuplestorestate)\.|LOCALLOCK(OWNER)?\.nLocks|Tuplesortstate\.(?!markpos))/;

/** 64-bit integers kept as bigint. */
export const AS_BIGINT = new Set(['int64', 'uint64', 'int64_t', 'uint64_t', 'Timestamp', 'TimestampTz', 'TimeADT', 'TimeOffset', 'Cash', 'bitmapword64', 'Oid8']);

/** Headers whose macros expand into a private copy of the code in each file. */
export const TEMPLATE = /\/(simplehash|sort_template|radixtree)\.h$/;

export const ALLOC: Record<string, number> = {
  palloc: 0, palloc0: 0, compact_palloc0: 1, palloc_extended: 0, malloc: 0, palloc_aligned: 0, calloc: -2, pg_malloc: 0, palloc_mul: -2, palloc0_mul: -2, palloc_mul_extended: -2,
  MemoryContextAlloc: 1, MemoryContextAllocZero: 1, MemoryContextAllocExtended: 1, MemoryContextAllocHuge: 1, MemoryContextAllocAligned: 1, guc_malloc: 1,
};
export const REALLOC: Record<string, number> = { repalloc: 1, repalloc_huge: 1, repalloc0: 2, realloc: 1, guc_realloc: 2, repalloc_extended: 1, repalloc_mul: -2, repalloc_mul_extended: -2 };

/** Reserved in TypeScript, or used by generated code. */
export const RESERVED = new Set(['arguments', 'await', 'class', 'debugger', 'delete', 'eval', 'export', 'extends', 'false', 'finally', 'function', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null', 'package', 'private', 'protected', 'public', 'super', 'this', 'throw', 'true', 'try', 'catch', 'typeof', 'var', 'with', 'yield', 'implements', 'symbol', 'undefined', 'NaN', 'Infinity', 'Math', 'Number', 'BigInt', 'Array', 'Int32Array', 'Uint32Array', 'Float64Array']);

/** C files that the runtime replaces as a whole. */
export const SKIP = /\/(dynahash|aset|generation|slab|bump|alignedalloc|ifaddr|s_lock)$/;

/** Functions for other systems, or whose callers use the runtime's version. */
export const DROP = new Set(['tuplehash_delete', 'tuplehash_delete_item', 'tuplehash_stat', 'dsm_impl_posix', 'dsm_impl_posix_resize', 'dsm_impl_sysv', 'dsm_impl_mmap', 'errcode_for_dynamic_shared_memory', 'save_restart_backend_variables', 'internal_forkexec', 'read_backend_variables']);

/** Functions written anew because the C code works on the bits of a Datum. */
/** 32 and 64 bits without BigInt.asIntN(128, …), which is slow. */
const overflow = (['add', 'sub', 'mul'] as const).flatMap((name) => {
  const o = { add: '+', sub: '-', mul: '*' }[name], mod = 'src/include/common/int.inline';
  return [
    { mod, fn: `pg_${name}_s32_overflow`, body: `
  const r = a ${o} b; if (r > 2147483647 || r < -2147483648) { result[0] = 0x5eed; return true; }
  result[0] = r | 0; return false;
` },
    { mod, fn: `pg_${name}_s64_overflow`, body: name === 'mul' ? `
  const r = a * b, t = BigInt.asIntN(64, r); if (r !== t) { result[0] = 24301n; return true; }
  result[0] = t; return false;
` : `
  const r = BigInt.asIntN(64, a ${o} b); if (b >= 0n ? r ${name === 'add' ? '<' : '>'} a : r ${name === 'add' ? '>' : '<'} a) { result[0] = 24301n; return true; }
  result[0] = r; return false;
` },
  ];
});
export const FUNCTIONS: { mod: string; fn: string; body: string; use?: (string | [string, string])[] }[] = [
  ...overflow,
  ...FAST,
  { mod: 'src/include/common/int.inline', fn: 'pg_abs_s32', body: `
  return a < 0 ? -a : a;
` },
  // the list grows by itself, so there is no need to make steps ahead
  { mod: 'src/backend/executor/execExpr', fn: 'ExprEvalPushStep', body: `
  const step = new ExprEvalStep(), n = es.steps_len++; step.$set(s);
  if (n === 0) { step.$arr = [step]; step.$idx = 0; es.steps = step; return; }
  const all = es.steps.$arr; step.$arr = all; step.$idx = n; all.push(step);
` },
  // the caches of a search are kept for the next one: to make them takes longer than most searches
  { mod: 'src/backend/regex/regexec', fn: 'newdfa', use: ['spareDfas'], body: `
  const nss = cnfa_.nstates * 2, wordsper = Math.trunc((cnfa_.nstates + UBITS - 1) / UBITS) | 0;
  if (wordsper >= Math.trunc(INT_MAX / (nss + WORK)) || cnfa_.ncolors >= Math.trunc(INT_MAX / nss)) { v.err = v.err ? v.err : 19; return null; }
  const d: dfa = spareDfas.pop() ?? new dfa(); if (d.ssets === null) d.ssets = allocObjs(sset, 1); if (d.work === null || (d.work as Uint32Array).length < wordsper) d.work = numbers(Uint32Array, wordsper);
  d.nssets = (v.eflags & REG_SMALL ? 7 : nss) | 0; d.nssused = 0; d.nstates = cnfa_.nstates; d.ncolors = cnfa_.ncolors; d.wordsper = wordsper;
  d.cnfa = cnfa_; d.cm = cm; d.lastpost = 0; d.lastnopr = 0; d.search = d.ssets; d.backno = -1; d.backmin = d.backmax = 0;
  return d;
` },
  { mod: 'src/backend/regex/regexec', fn: 'freedfa', use: ['spareDfas'], body: `
  if (spareDfas.length < 8 && d.nssused * d.ncolors < 20000) { d.cnfa = null; d.cm = null; spareDfas.push(d); }
` },
  { mod: 'src/backend/utils/adt/network', fn: 'network_abbrev_convert', use: ['networkShortKey', 'keyHash'], body: `
  const uss: network_sortsupport_state = ssup.ssup_extra;
  const authoritative: inet = DatumGetInetPP(original);
  const data = inet_struct.of(VARDATA_ANY(authoritative));
  const res = networkShortKey(data.family === PGSQL_AF_INET, data.ipaddr, data.bits);
  uss.input_count = BigInt.asIntN(64, uss.input_count + 1n);
  if (uss.estimating) {
    addHyperLogLog(uss.abbr_card, DatumGetUInt32(hash_uint32(keyHash(res * 32))));
  }
  return res;
` },
  // the node's own fields stay, all that the user of the tree added is copied
  { mod: 'src/backend/lib/rbtree', fn: 'rbt_copy_data', body: `
  const { color, left, right, parent } = dest;
  dest.$set(src);
  dest.color = color; dest.left = left; dest.right = right; dest.parent = parent;
` },
  // 64-bit keys may be kept signed, a set top bit makes them the larger ones
  { mod: 'src/backend/utils/sort/tuplesort', fn: 'ssup_datum_unsigned_cmp', body: `
  if (typeof x === 'bigint' && x < 0n !== y < 0n) return x < 0n ? 1 : -1;
  return x < y ? -1 : x > y ? 1 : 0;
` },
  // the bytes of the key come from two halves of 32 bits
  { mod: 'src/backend/utils/sort/tuplesort', fn: 'radix_sort_recursive', use: ['sortBytes', 'swapTuples', 'keepFirst'], body: `
  const ssup: SortSupportData = state_.sortKeys;
  const kind = ssup.comparator === ssup_datum_signed_cmp ? 0 : ssup.comparator === ssup_datum_int32_cmp ? 1 : 2;
  const flip = ssup.ssup_reverse ? 0xff : 0;
  const shift = (3 - (level & 3)) * 8, half = level < 4 ? 1 : 0;
  const all: SortTuple[] = (begin as any).$arr ?? [begin], from: number = (begin as any).$idx ?? 0;
  const counts = new Int32Array(256), offsets = new Int32Array(256), ends = new Int32Array(256), remaining: number[] = [];
  const key = sortBytes(kind, begin.datum1), ref0 = key[0], ref1 = key[1];
  let diff0 = 0, diff1 = 0;
  // count number of occurrences of each byte
  for (let i = 0; i < n_elems; i++) {
    const st = all[from + i];
    sortBytes(kind, st.datum1);
    // accumulate bits different from the reference datum
    diff0 |= key[0] ^ ref0;
    diff1 |= key[1] ^ ref1;
    // extract the byte for this level and save it for the permutation step
    counts[(st.curbyte = ((key[half] >>> shift) & 0xff) ^ flip)]++;
    CHECK_FOR_INTERRUPTS();
  }
  // compute partition offsets
  for (let i = 0, total = 0; i < 256; i++) {
    if (counts[i] !== 0) {
      offsets[i] = total;
      total += counts[i];
      remaining.push(i);
    }
    ends[i] = total;
  }
  // Swap tuples to correct partition: go on to the next element right after
  // each swap, and go over the partitions until all but one are done.
  for (let left = remaining.length; left > 1; ) {
    left = remaining.length;
    for (const idx of remaining) {
      for (let i = offsets[idx]; i < ends[idx]; i++) {
        swapTuples(all, from + i, from + offsets[all[from + i].curbyte]++);
        CHECK_FOR_INTERRUPTS();
      }
      // Is this partition sorted?
      if (offsets[idx] === ends[idx]) left--;
    }
  }
  // recurse, past the bytes that are the same in all keys
  let next = level + 1;
  if (remaining.length === 1) next = diff1 !== 0 ? Math.clz32(diff1) >> 3 : diff0 !== 0 ? 4 + (Math.clz32(diff0) >> 3) : 8;
  let start = 0;
  for (const idx of remaining) {
    const num = ends[idx] - start;
    if (num > 1) {
      const first = all[from + start];
      if (next < 8) {
        if (num < QSORT_THRESHOLD) qsort_tuple(first, num, state_.comparetup, state_);
        else radix_sort_recursive(first, num, next, state_);
      } else if (state_.onlyKey === null) {
        // All bytes of the key are done, now the tiebreak comparator.
        qsort_tuple(first, num, state_.comparetup_tiebreak, state_);
      }
    }
    start = ends[idx];
  }
  keepFirst(all, from, begin);
` },
  // digits in place of pairs of digits: sums of their products stay exact in a double, and the same products are left out
  { mod: 'src/backend/utils/adt/numeric', fn: 'mul_var', body: `
  if (var1.ndigits > var2.ndigits) {
    [var1, var2] = [var2, var1];
  }
  const var1ndigits: number = var1.ndigits, var2ndigits: number = var2.ndigits;
  const var1digits = var1.digits$, at1 = var1.digits, var2digits = var2.digits$, at2 = var2.digits;
  if (var1ndigits === 0) {
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // If var1 has 1-6 digits and the exact result was requested, delegate to mul_var_short() which uses a faster direct multiplication algorithm.
  if (var1ndigits <= 6 && rscale === var1.dscale + var2.dscale) {
    mul_var_short(var1, var2, result);
    return;
  }
  const res_sign = var1.sign === var2.sign ? NUMERIC_POS : NUMERIC_NEG;
  // Determine the number of result digit pairs to compute, as mul_var() in C does.
  const var1ndigitpairs = (var1ndigits + 1) >> 1, var2ndigitpairs = (var2ndigits + 1) >> 1;
  let res_ndigits = var1ndigits + var2ndigits, res_ndigitpairs = (res_ndigits >> 1) + 1;
  const pair_offset = res_ndigitpairs - var1ndigitpairs - var2ndigitpairs + 1;
  const res_weight = var1.weight + var2.weight + 1 + 2 * res_ndigitpairs - res_ndigits - (var1ndigits & 1) - (var2ndigits & 1);
  const maxdigits = res_weight + 1 + Math.trunc((rscale + DEC_DIGITS - 1) / DEC_DIGITS) + MUL_GUARD_DIGITS;
  res_ndigitpairs = Math.min(res_ndigitpairs, Math.trunc(maxdigits / 2) + 1);
  res_ndigits = 2 * res_ndigitpairs;
  if (res_ndigitpairs <= pair_offset) {
    // All input digits will be ignored; so result is zero
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  const sum = new Float64Array(res_ndigits);
  for (let i1 = Math.min(var1ndigitpairs, res_ndigitpairs - pair_offset) * 2 - 1; i1 >= 0; i1--) {
    const digit = i1 < var1ndigits ? var1digits[at1 + i1] : 0;
    if (digit === 0) {
      continue;
    }
    const at = 2 * pair_offset + i1 - 1, n = Math.min(var2ndigits, 2 * (res_ndigitpairs - (i1 >> 1) - pair_offset));
    for (let i2 = 0; i2 < n; i2++) {
      sum[at + i2] += digit * var2digits[at2 + i2];
    }
  }
  // Now do the carry propagation
  alloc_var(result, res_ndigits);
  const res_digits = result.digits$, at = result.digits;
  let carry = 0;
  for (let i = res_ndigits - 1; i >= 0; i--) {
    const newdig = sum[i] + carry;
    carry = Math.floor(newdig / NBASE);
    res_digits[at + i] = newdig - carry * NBASE;
  }
  // Finally, round the result to the requested precision.
  result.weight = res_weight;
  result.sign = res_sign;
  round_var(result, rscale);
  strip_var(result);
` },
  { mod: 'src/port/pg_localeconv_r', fn: 'lconv_string_member', use: ['fieldRef'], body: `
  return fieldRef(lconv_, (lconv_.constructor as any).$layout.find((f: any) => f[1] === table[i].offset)[0], "ptr");
` },
  { mod: 'src/port/pg_localeconv_r', fn: 'lconv_char_member', use: ['fieldRef'], body: `
  return fieldRef(lconv_, (lconv_.constructor as any).$layout.find((f: any) => f[1] === table[i].offset)[0], "i8");
` },
  // every decoded record is an object of its own; the size of the decode buffer still limits how far ahead is read
  { mod: 'src/backend/access/transam/xlogreader', fn: 'XLogReadRecordAlloc', body: `
  const required_space: number = DecodeXLogRecordRequiredSpace(xl_tot_len), state = state_ as any;
  state_.decode_buffer_size ||= DEFAULT_DECODE_BUFFER_SIZE;
  state.$queued ??= 0;
  if (!allow_oversized && state.$queued + required_space > state_.decode_buffer_size) {
    return null;
  }
  state.$queued += required_space;
  const decoded: DecodedXLogRecord = new DecodedXLogRecord();
  decoded.$rawSize = required_space;
  decoded.blocks = [];
  decoded.oversized = true;
  return decoded;
}
/** Forget a decoded record and give its room back. */
function dropRecord(state_: XLogReaderState, record: DecodedXLogRecord): void {
  (state_ as any).$queued -= record.$rawSize;
` },
];

/** Places where the C code relies on something bytes can do and objects cannot. */
const STORE = 'src/backend/utils/sort/tuplestore';
const RECORDS = 'src/backend/utils/adt/expandedrecord';
const JSONB = 'src/backend/utils/adt/jsonb_util';
export const PATCHES: { mod: string; from: string; to: string; use?: (string | [string, string])[] }[] = [
  // The COPY scanners only use the field's end offset. Keep it as a number while scanning each byte.
  { mod: 'src/backend/commands/copyfromparse', from: 'let end_ptr: Ptr = null;', to: 'let endOffset = 0;' },
  { mod: 'src/backend/commands/copyfromparse', from: 'end_ptr = ptrTo(cur_ptr$, cur_ptr);', to: 'endOffset = cur_ptr;' },
  { mod: 'src/backend/commands/copyfromparse', from: 'input_len = end_ptr.$o - start_ptr.$o', to: 'input_len = endOffset - start_ptr.$o' },
  // TS narrows mutable fields across calls that advance the scanner or change errno.
  { mod: 'src/backend/regex/regcomp', from: 'switch (v.nexttype)', to: 'switch (v.nexttype as number)' },
  { mod: 'src/backend/regex/regcomp', from: 'v.nexttype === 44', to: '(v.nexttype as number) === 44' },
  { mod: 'src/backend/utils/init/miscinit', from: 'errno !== EEXIST && errno !== EACCES || ntries', to: '(errno as number) !== EEXIST && (errno as number) !== EACCES || ntries' },
  // The later storage check is a macro covering more relation kinds than this scan visits.
  { mod: 'src/backend/commands/indexcmds', from: 'classtuple.relkind !== RELKIND_RELATION && classtuple.relkind !== RELKIND_MATVIEW', to: '(classtuple.relkind as number) !== RELKIND_RELATION && (classtuple.relkind as number) !== RELKIND_MATVIEW' },
  // On Unix the socket inheritance macro is an assignment that always succeeds.
  { mod: 'src/backend/postmaster/launch_backend', from: `  if ((param.inh_sock$[0] = client_sock ? client_sock.sock : -1, 1) === 0) {
    return false;
  }`, to: '  param.inh_sock$[0] = client_sock ? client_sock.sock : -1;' },
  // A stop between the restart after a crash and the start of redo: PostgreSQL would wait for processes that nobody tells to go. They are all new by then, so this is an ordinary stop.
  { mod: 'src/backend/postmaster/postmaster', from: `        // There should be no clients, so proceed to stop children
        UpdatePMState(PM_STOP_BACKENDS);`, to: `        // There should be no clients, so proceed to stop children
        FatalError = false;
        UpdatePMState(PM_STOP_BACKENDS);` },
  { mod: 'src/backend/postmaster/postmaster', from: `        // Just shut down background processes silently
        UpdatePMState(PM_STOP_BACKENDS);`, to: `        // Just shut down background processes silently
        FatalError = false;
        UpdatePMState(PM_STOP_BACKENDS);` },
  // the places of the tuples that move
  ...['ii.lp_off <= offset', '(ii.lp_len | 0) !== 0 && ii.lp_off <= offset'].map((test, k) => ({ mod: 'src/backend/storage/page/bufpage', from: `    for (i = 1; i <= nline; i++) {
      const ii: ItemIdData = PageGetItemId(page, i & 0xffff);
      if (${test}) {
        ii.lp_off = ii.lp_off + size >>> 0;
      }
    }
`, to: `    for (let dv = page.$m.dv, at = page.$o + 24, end = at + nline * 4; at < end; at += 4) {
      const item = dv.getUint32(at, true);
      if (${k ? 'item >>> 17 !== 0 && ' : ''}(item & 32767) <= offset) {
        dv.setUint32(at, item + size, true);
      }
    }
` })),
  // rows of PL/pgSQL
  { mod: RECORDS, from: '  chunk = rawOf(erh).$add(208);\n', to: '' },
  { mod: RECORDS, from: 'erh.dvalues = arrAt(chunk, "datum");', to: 'erh.dvalues = newArray<Datum>(tupdesc.natts, 0);', use: ['newArray'] },
  { mod: RECORDS, from: 'erh.dnulls = arrAt(chunk.$add(tupdesc.natts * 8), "bool");', to: 'erh.dnulls = newArray(tupdesc.natts, false);' },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: 'const values_local = newArray<Datum>(64, 0);', to: 'const values_local = newArray<Datum>(td_natts, 0);' },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: 'const nulls_local = newArray(64, false);', to: 'const nulls_local = newArray(td_natts, false);' },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: 'const newvalues_local = newArray<Datum>(64, 0);', to: 'const newvalues_local = newArray<Datum>(vtd_natts, 0);' },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: 'const newnulls_local = newArray(64, false);', to: 'const newnulls_local = newArray(vtd_natts, false);' },
  // the list grows with what is put in, the memory is counted as if it were there
  { mod: STORE, from: 'state_.memtuples = newArray(state_.memtupsize, null);', to: 'state_.memtuples = [];' },
  { mod: STORE, from: '    state_.memtuples = reallocArr(state_.memtuples, "ptr", newmemtupsize * 8);\n', to: '' },
  { mod: STORE, from: 'GetMemoryChunkSpace(state_.memtuples)', to: 'spaceOf(state_.memtupsize)', use: ['spaceOf'] },
  // text and numbers hold no pointers
  { mod: 'src/backend/utils/mmgr/mcxt', from: 'memcpy(nstr, string, len);', to: 'copyText(nstr, string, len);', use: ['copyText'] },
  { mod: 'src/backend/utils/mmgr/mcxt', from: 'memcpy(out, in_, len);', to: 'copyText(out, in_, len);', use: ['copyText'] },
  { mod: 'src/backend/utils/adt/varlena', from: 'memcpy(VARDATA(result), s, len);', to: 'copyText(VARDATA(result), s, len);', use: ['copyText'] },
  { mod: 'src/backend/utils/adt/varlena', from: 'memcpy(result, VARDATA_ANY(tunpacked), len);', to: 'copyText(result, VARDATA_ANY(tunpacked), len);', use: ['copyText'] },
  { mod: 'src/backend/utils/adt/varlena', from: 'memcpy(VARDATA(ret), s, p - s.$o);', to: 'copyText(VARDATA(ret), s, p - s.$o);', use: ['copyText'] },
  { mod: 'src/backend/utils/adt/varlena', from: 'memcpy(ptr, VARDATA_ANY(t1), len1);', to: 'copyText(ptr, VARDATA_ANY(t1), len1);', use: ['copyText'] },
  { mod: 'src/backend/utils/adt/varlena', from: 'memcpy(ptr.$add(len1), VARDATA_ANY(t2), len2);', to: 'copyText(ptr.$add(len1), VARDATA_ANY(t2), len2);', use: ['copyText'] },
  { mod: 'src/backend/utils/adt/datum', from: 'memcpy(resultptr, vl, realSize);', to: 'copyText(resultptr, vl, realSize);', use: ['copyText'] },
  { mod: 'src/common/jsonapi', from: 'memcpy(val, lex.token_start, len);', to: 'copyText(val, lex.token_start, len);', use: ['copyText'] },
  { mod: 'src/common/jsonapi', from: `      while (p < end.$add(-8).$o && !pg_lfind8(92 /* '\\' */, ptrTo(p$, p), 8) && !pg_lfind8(34 /* '"' */, ptrTo(p$, p), 8) && !pg_lfind8_le(31, ptrTo(p$, p), 8)) {
        p += 8;
      }
`, to: `      for (let c = 0; p < end.$o && (c = p$.u8[p]) > 31 && c !== 92 && c !== 34; p++) {}
` },
  // jsonb on its way to the disk format, one word at a time
  { mod: JSONB, from: 'scalarBox("u32", 0)', to: '[0]' },
  { mod: JSONB, from: 'copyToBuffer(buffer, jentry_offset, typed(meta, "u32"), 4);', to: 'buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, meta[0], true);' },
  { mod: JSONB, from: 'appendToBuffer(buffer, typed(containerhead, "u32"), 4);', to: 'jentry_offset = reserveFromBuffer(buffer, 4);\n  buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, containerhead[0], true);' },
  { mod: JSONB, from: 'appendToBuffer(buffer, typed(containerheader, "u32"), 4);', to: 'jentry_offset = reserveFromBuffer(buffer, 4);\n  buffer.data.$m.dv.setUint32(buffer.data.$o + jentry_offset, containerheader[0], true);' },
  { mod: JSONB, from: 'copyAs(buffer.data.$add(offset), "mem", data, "any", len);', to: 'copyText(buffer.data.$add(offset), data, len);', use: ['copyText'] },
  { mod: JSONB, from: 'memcpy(buf, v.val.string.val, v.val.string.len);', to: 'copyText(buf, v.val.string.val, v.val.string.len);', use: ['copyText'] },
  { mod: JSONB, from: 'assignAs(JsonbValue, pair, string);', to: 'JsonbValue.prototype.$copy.call(pair, string);' },
  { mod: JSONB, from: 'assignAs(JsonbValue, pair.value, scalarVal);', to: 'JsonbValue.prototype.$copy.call(pair.value, scalarVal);' },
  { mod: JSONB, from: 'assignAs(JsonbValue, elem, scalarVal);', to: 'JsonbValue.prototype.$copy.call(elem, scalarVal);' },
  { mod: JSONB, from: 'it[0].children[', to: 'it[0].container.children$at(' },
  { mod: JSONB, from: 'children$at(it[0].curIndex]', to: 'children$at(it[0].curIndex)' },
  { mod: JSONB, from: 'children$at(((it[0].curIndex >>> 0) + it[0].nElems) >>> 0]', to: 'children$at(((it[0].curIndex >>> 0) + it[0].nElems) >>> 0)' },
  { mod: JSONB, from: '  const children: Arr<JEntry> = container.children;\n', to: '' },
  { mod: JSONB, from: 'bytesOf(subArr(children, count), "u32")', to: 'new Ptr(container.$m, container.$o + 4 + count * 4)', use: ['Ptr'] },
  { mod: JSONB, from: 'const je_: JEntry = children[i];', to: 'const je_: JEntry = container.children$at(i);' },
  { mod: JSONB, from: 'baseAddr = bytesOf(subArr(children, count * 2), "u32");', to: 'baseAddr = new Ptr(container.$m, container.$o + 4 + count * 8);', use: ['Ptr'] },
  { mod: 'src/backend/utils/adt/jsonfuncs', from: 'readU32(VARDATA(jb))', to: 'jb.root.header' },
  { mod: 'src/backend/utils/adt/jsonb_op', from: 'readU32(VARDATA(jb))', to: 'jb.root.header' },
  // lists of columns are as long as the table is wide
  ...['newArray<Datum>(1600, 0)', 'newArray(1600, false)', 'newArray<Datum>(1664, 0)', 'newArray(1664, false)', 'newArray(1664, null)'].map((from) => (
    { mod: 'src/backend/access/heap/heaptoast', from, to: from.replace(/16../, 'tupleDesc.natts') })),
  { mod: 'src/backend/access/heap/heapam', from: 'newArray<Datum>(1600, 0)', to: 'newArray<Datum>(desc.natts, 0)' },
  { mod: 'src/backend/access/heap/heapam', from: 'newArray(1600, false)', to: 'newArray(desc.natts, false)' },
  // what the check of a foreign key needs for every row
  { mod: 'src/backend/utils/adt/ri_triggers', from: 'slot = table_slot_create(pk_rel, null);', to: 'slot = takeSlot(pk_rel);', use: ['takeSlot'] },
  { mod: 'src/backend/utils/adt/ri_triggers', from: '  ExecDropSingleTupleTableSlot(slot);\n  UnregisterSnapshot(snapshot);\n', to: '  giveSlot(pk_rel, slot);\n  UnregisterSnapshot(snapshot);\n', use: ['giveSlot'] },
  { mod: 'src/backend/utils/adt/ri_triggers', from: 'allocArray(ScanKeyData, 32)', to: 'allocArray(ScanKeyData, riinfo.nkeys)' },
  // nobody changes these sets, so they need no copy
  ...['key', 'pk', 'id', 'hotblocking', 'summarized'].map((name) => ({ mod: 'src/backend/utils/cache/relcache', from: `bms_copy(relation.rd_${name}attr)`, to: `relation.rd_${name}attr` })),
  // made for every index scan, and rarely used
  // Ascending keys often land past the rightmost item. Keep the regular tie and posting-list handling.
  { mod: 'src/backend/access/nbtree/nbtsearch', from: '  cmpval = key.nextkey ? 0 : 1; // select comparison value', to: `  cmpval = key.nextkey ? 0 : 1; // select comparison value
  if (opaque.btpo_next === 0 && high - low > 1 && _bt_compare(rel, key, page, high - 1) >= cmpval) {
    low = high;
  }` },
  { mod: 'src/backend/access/nbtree/nbtsearch', from: '  stricthigh = high; // high initially strictly higher', to: `  stricthigh = high; // high initially strictly higher
  if (!insertstate.bounds_valid && opaque.btpo_next === 0 && high - low > 1 && _bt_compare(rel, key, page, high - 1) > 0) {
    low = high;
  }` },
  { mod: 'src/backend/access/nbtree/nbtsearch', from: '    const notnullkey = new ScanKeyData();\n', to: '' },
  { mod: 'src/backend/access/nbtree/nbtsearch', from: 'bkey = notnullkey;', to: 'bkey = new ScanKeyData();' },
  { mod: 'src/backend/access/nbtree/nbtsearch', from: 'const startKeys: Arr<ScanKeyData> = newArray(32, null);', to: 'const startKeys: ScanKeyData[] = [];' },
  // the group of a relation among the fast-path locks: the product fits into a number, and & takes its lower half
  { mod: 'src/backend/storage/lmgr/lock', from: 'Number(BigInt.asUintN(64, BigInt(locktag.locktag_field2) * 49157n) & BigInt.asUintN(64, BigInt(FastPathLockGroupsPerBackend - 1)))', to: '(locktag.locktag_field2 * 49157 & FastPathLockGroupsPerBackend - 1)' },
  { mod: 'src/backend/storage/lmgr/lock', from: 'allocObjs(LOCALLOCKOWNER, locallock.maxLockOwners)', to: 'lazyObjs(LOCALLOCKOWNER)', use: ['lazyObjs'] },
  // LOCALLOCKTAG.alloc() returns fresh zeroed bytes, including padding.
  { mod: 'src/backend/storage/lmgr/lock', from: '  memset(localtag, 0, sizeof(LOCALLOCKTAG)); // must clear padding\n', to: '' },
  { mod: 'src/include/utils/rel', from: '  rd_smgr: SMgrRelationData = null;\n', to: '  rd_smgr: SMgrRelationData = null;\n  /** a slot for the checks of unique indexes */\n  checkSlot$: TupleTableSlot = null;\n', use: ['TupleTableSlot'].map((n): [string, string] => [n, 'src/include/executor/tuptable']) },
  // room for the most that fits on a page, of which most stays free
  ...['nbtdedup', 'nbtinsert'].flatMap((name) => ['TM_IndexDelete', 'TM_IndexStatus'].flatMap((type) => ['1358', 'MaxTIDsPerBTreePage'].map((n) => (
    { mod: `src/backend/access/nbtree/${name}`, from: `allocObjs(${type}, ${n})`, to: `lazyObjs(${type})`, use: ['lazyObjs'] })))).filter((_, i) => [0, 2, 5, 7].includes(i)),
  { mod: 'src/backend/access/heap/heapam', from: 'scalarBox("u16", 0)', to: '[0]' },
  { mod: 'src/backend/access/heap/heapam', from: 'typed(prefixlen, "u16")', to: 'Uint16Array.from(prefixlen)' },
  { mod: 'src/backend/access/heap/heapam', from: 'typed(suffixlen, "u16")', to: 'Uint16Array.from(suffixlen)' },
  // the hash table of groups, see src/runtime/groups.ts
  { mod: 'src/include/lib/generated_types', from: '  data: TupleHashEntryData = null;', to: '  data: GroupTable = null;', use: ['GroupTable'] },
  { mod: 'src/backend/executor/execGrouping', from: '  tb.data = allocObjs(TupleHashEntryData, Number(size));\n', to: '  tb.data = new GroupTable(Number(size));\n', use: ['GroupTable'] },
  { mod: 'src/backend/executor/nodeAgg', from: 'export function agg_fill_hash_table(aggstate: AggState): void {\n', to: 'export function agg_fill_hash_table(aggstate: AggState): void {\n  const lookup = groupLookup(aggstate);\n', use: ['groupLookup'] },
  { mod: 'src/backend/executor/nodeAgg', from: '\n    lookup_hash_entries(aggstate);\n', to: '\n    lookup();\n' },
  // lengths and hash values in temporary files
  ...([['utils/sort/tuplesort', 'len'], ['utils/sort/tuplesortvariants', 'tuplen', 'writtenlen'], ['utils/sort/tuplestore', 'len', 'tuplen'], ['executor/nodeAgg', 'hash', 't_len']] as string[][]).flatMap(([mod, ...names]) => [
    { mod: `src/backend/${mod}`, from: 'scalarBox("u32", ', to: 'word(', use: ['word'] }, ...names.map((n) => ({ mod: `src/backend/${mod}`, from: `typed(${n}, "u32")`, to: n }))]),
  { mod: 'src/backend/executor/nodeHashjoin', from: 'scalarBox("u32", hashvalue_in)', to: 'word(hashvalue_in)', use: ['word'] },
  { mod: 'src/backend/executor/nodeHashjoin', from: 'BufFileWrite(file, typed(hashvalue, "u32"), 4)', to: 'BufFileWrite(file, hashvalue, 4)' },
  // the second key of a tuple is read once, see src/runtime/tuplesort.ts
  { mod: 'src/include/utils/tuplesort', from: '  srctape: number = 0;\n', to: '  srctape: number = 0;\n  /** value of the second key column, null for NULL, undefined until it is needed */\n  datum2: Datum = undefined;\n' },
  { mod: 'src/include/utils/tuplesort', from: 'this.curbyte = s.curbyte; this.srctape = s.srctape; }', to: 'this.curbyte = s.curbyte; this.srctape = s.srctape; this.datum2 = s.datum2; }' },
  { mod: 'src/include/utils/tuplesort', from: 'this.curbyte = 0; this.srctape = 0; }', to: 'this.curbyte = 0; this.srctape = 0; this.datum2 = undefined; }' },
  { mod: 'src/backend/utils/sort/tuplesortvariants', from: '  stup.tuple = tuple;\n', to: '  stup.tuple = tuple;\n  stup.datum2 = undefined;\n' },
  // the page a scan is on, see src/runtime/scan.ts
  { mod: 'src/include/access/heapam', from: '  rs_cindex: number = 0;\n', to: '  rs_cindex: number = 0;\n  /** the page these tuples are on */\n  page$: Ptr = null;\n', use: ['Ptr'] },
  { mod: 'src/backend/access/heap/heapam', from: '      page = BufferGetPage(scan.rs_cbuf);\n      linesleft = scan.rs_ntuples;\n', to: '      page = scan.page$ = BufferGetPage(scan.rs_cbuf);\n      linesleft = scan.rs_ntuples;\n' },
  // the writer of a descriptor, see src/runtime/writer.ts
  { mod: 'src/include/access/tupdesc', from: '  compact_attrs: CompactAttribute[] = null;\n', to: '  compact_attrs: CompactAttribute[] = null;\n  /** How many tuples were made with it, and what makes them when there are many. */\n  forms: number = 0;\n  writer$: TupleWriter = null;\n', use: ['TupleWriter'] },
  { mod: 'src/backend/access/common/tupdesc', from: '  populate_compact_attribute_internal(src, dst);\n', to: '  populate_compact_attribute_internal(src, dst);\n  tupdesc.forms = 0;\n  tupdesc.writer$ = null;\n' },
  // the buckets of a hash join, see src/runtime/chains.ts
  { mod: 'src/include/executor/hashjoin', from: '  unshared: Arr<HashJoinTupleData> = null;', to: '  unshared: TupleChains = null;', use: ['TupleChains'] },
  ...([
    ['hashtable.buckets.unshared = newArray(nbuckets[0], null);', 'hashtable.buckets.unshared = new TupleChains(nbuckets[0]);'],
    ['hashtable.buckets.unshared = newArray(nbuckets, null);', 'hashtable.buckets.unshared = new TupleChains(nbuckets);'],
    ['    hashtable.buckets.unshared = reallocArr(hashtable.buckets.unshared, "ptr", 8 * hashtable.nbuckets);\n  }\n', '  }\n'],
    ['  fillAs(hashtable.buckets.unshared, "ptr", 0, 8 * hashtable.nbuckets);\n', '  const chains = hashtable.buckets.unshared;\n  chains.empty(hashtable.nbuckets);\n  chains.forget();\n'],
    ['        copyTuple.next.unshared = hashtable.buckets.unshared[bucketno[0]];\n        hashtable.buckets.unshared[bucketno[0]] = copyTuple;\n', '        chains.add(bucketno[0], chains.last);\n'],
    ['      copyTuple.next.unshared = hashtable.buckets.unshared[bucketno[0]];\n      hashtable.buckets.unshared[bucketno[0]] = copyTuple;\n', '      hashtable.buckets.unshared.add(bucketno[0], hashtable.buckets.unshared.last);\n'],
  ] as [string, string][]).map(([from, to]) => ({ mod: 'src/backend/executor/nodeHash', from, to, use: ['TupleChains'] })),
  // room for the arguments there are, not for the most there can be
  { mod: 'src/backend/executor/nodeAgg', from: 'const fcinfo: FunctionCallInfoBaseData = callInfo(100);', to: 'const fcinfo: FunctionCallInfoBaseData = callInfo(Math.max(peragg.numFinalArgs, 1));' },
  { mod: 'src/backend/executor/nodeWindowAgg', from: 'const fcinfo: FunctionCallInfoBaseData = callInfo(100);\n  const wfuncstate', to: 'const fcinfo: FunctionCallInfoBaseData = callInfo(perfuncstate.numArguments + 1);\n  const wfuncstate' },
  { mod: 'src/backend/executor/nodeWindowAgg', from: 'const fcinfo: FunctionCallInfoBaseData = callInfo(100);\n    const numFinalArgs: number = peraggstate.numFinalArgs;', to: 'const numFinalArgs: number = peraggstate.numFinalArgs;\n    const fcinfo: FunctionCallInfoBaseData = callInfo(Math.max(numFinalArgs, 1));' },
  { mod: 'src/backend/executor/nodeWindowAgg', from: 'const fcinfo: FunctionCallInfoBaseData = callInfo(100);\n  let oldContext', to: 'const fcinfo: FunctionCallInfoBaseData = callInfo(Math.max(perfuncstate.numArguments, 1));\n  let oldContext' },
  // small values packed into the pointer itself
  ...['shared', 'local'].flatMap((n) => [
    { mod: 'src/backend/access/common/tidstore', from: `export function ${n}_ts_value_is_embeddable(value_p: BlocktableEntry): boolean {`, to: `export function ${n}_ts_value_is_embeddable(value_p: BlocktableEntry): boolean {\n  return false; // values always get a leaf of their own` },
  ]),
  { mod: 'src/backend/access/common/tidstore', from: '    slot[0] = or64(slot[0], 1);\n', to: '' },
  // the scanner state starts with the parser's own part
  ...['gram', 'parser'].map((m) => ({ mod: `src/backend/parser/${m}`, from: 'yyscanner[0]', to: 'yyscanner.yyextra_r' })),
  { mod: 'src/backend/catalog/namespace', from: 'asObj(_FuncCandidateList, resultSpace.$add(nextResult))', to: 'allocOf(_FuncCandidateList, 48)', use: [['allocOf', 'src/runtime/c']] },
  // by-value Datums written to and read from bytes need the length of their type
  ...([
    ['src/backend/nodes/outfuncs', 's = bytesOf(value, "datum");', 's = datumBytes(value[0], typlen);', 'datumBytes'],
    ['src/backend/nodes/readfuncs', 's = bytesOf(res, "datum");', 's = palloc(8);', ''],
    ['src/backend/nodes/readfuncs', 'end datum, but got \\"%s\\"; length = %zu", token ? token : $("[NULL]"), length);\n  }\n  return res[0];', 'end datum, but got \\"%s\\"; length = %zu", token ? token : $("[NULL]"), length);\n  }\n  return typbyval ? getDatum8(s, length) : res[0];', 'getDatum8'],
    ['src/backend/statistics/mcv', 'store_att_byval(tmp, value, DimensionInfo.at(info, dim).typlen);\n        copyAs(ptrTo(ptr$, ptr), "mem", tmp, "datum", DimensionInfo.at(info, dim).typlen);', 'store_att_byval(ptrTo(ptr$, ptr), value, DimensionInfo.at(info, dim).typlen);', ''],
    ['src/backend/statistics/mcv', 'copyAs(v, "datum", ptrTo(ptr$, ptr), "mem", DimensionInfo.at(info, dim).typlen);', '', ''],
    ['src/backend/statistics/mcv', 'fetch_att(v, true, DimensionInfo.at(info, dim).typlen)', 'fetch_att(ptrTo(ptr$, ptr - DimensionInfo.at(info, dim).typlen), true, DimensionInfo.at(info, dim).typlen)', ''],
    ['src/backend/access/brin/brin_minmax_multi', 'store_att_byval(tmp, range.values[i], typlen);\n      copyAs(ptrTo(ptr$, ptr), "mem", tmp, "datum", typlen);', 'store_att_byval(ptrTo(ptr$, ptr), range.values[i], typlen);', ''],
    ['src/backend/access/brin/brin_minmax_multi', 'copyAs(v, "datum", ptrTo(ptr$, ptr), "mem", typlen);\n      range.values[i] = fetch_att(v, true, typlen);', 'range.values[i] = fetch_att(ptrTo(ptr$, ptr), true, typlen);', ''],
    ['src/backend/access/spgist/spgutils', 'copyAs(target, "any", datum, "datum", 8);', 'putDatum8(target, datum[0], att.attlen);', 'putDatum8'],
    ['src/backend/access/spgist/spgutils', 'arrAt(node.$add(8), "datum")[0]', 'getDatum8(node.$add(8), state_.attLabelType.attlen)', 'getDatum8'],
    ['src/backend/access/spgist/spgdoinsert', 'arrAt(tuple.$add(8), "datum")[0]', 'getDatum8(tuple.$add(8), state_.attPrefixType.attlen)', 'getDatum8'],
    ['src/backend/access/spgist/spgdoinsert', 'arrAt(innerTuple.$add(8), "datum")[0]', 'getDatum8(innerTuple.$add(8), state_.attPrefixType.attlen)', 'getDatum8'],
    ['src/backend/access/spgist/spgscan', 'arrAt(innerTuple.$add(8), "datum")[0]', 'getDatum8(innerTuple.$add(8), so.attPrefixType.attlen)', 'getDatum8'],
    ['src/backend/access/gin/gininsert', 'arrAt(tup.data, "datum")[0]', 'getDatum8(tup.data, tup.typlen)', 'getDatum8'],
    ['src/backend/access/gin/gininsert', 'copyAs(tuple.data, "mem", key, "datum", 8);', 'putDatum8(tuple.data, key[0], typlen);', 'putDatum8'],
    ['src/backend/access/gin/gininsert', 'copyAs(key, "datum", a.data, "mem", a.keylen);\n    return key[0];', 'return getDatum8(a.data, a.typlen);', ''],
    ['src/backend/utils/adt/datum', 'hash_bytes(bytesOf(value, "datum"), 8)', 'hash_bytes(datumBytes(value[0], typLen), 8)', 'datumBytes'],
    ['src/backend/utils/adt/datum', 'res = value1 === value2;', 'res = sameDatum(value1, value2, typLen);', 'sameDatum'],
    ['src/backend/utils/adt/datum', 'result = value1 === value2;', 'result = sameDatum(value1, value2, typLen);', ''],
    ['src/backend/utils/adt/datum', 'header[0] = -1;', 'header[0] = typLen === 8 ? -8 : -1; // tells how to read it back', ''],
    ['src/backend/utils/adt/datum', 'copyAs(start_address[0], "mem", value, "datum", 8);', 'putDatum8(start_address[0], value[0], typLen);', 'putDatum8'],
    ['src/backend/utils/adt/datum', 'if (header[0] === -1) {', 'if (header[0] === -1 || header[0] === -8) {', ''],
    ['src/backend/utils/adt/datum', 'copyAs(val, "datum", start_address[0], "mem", 8);', 'val[0] = getDatum8(start_address[0], header[0] === -8 ? 8 : 4);', 'getDatum8'],
    ['src/backend/utils/adt/array_userfuncs', 'pq_sendbytes(buf, state_.dvalues, 8 * state_.nelems | 0);', 'pq_sendbytes(buf, datumArrayBytes(state_.dvalues, state_.nelems, state_.typlen), 8 * state_.nelems);', 'datumArrayBytes'],
    ['src/backend/utils/adt/array_userfuncs', 'copyAs(result.dvalues, "datum", temp, "mem", Number(BigInt.asUintN(64, 8n * nelems)));', 'datumArrayFrom(result.dvalues, temp, Number(nelems), result.typlen);', 'datumArrayFrom'],
    // short sort keys are numbers made of the first six bytes
    ...['varlena', 'bytea'].flatMap((f) => [
      [`src/backend/utils/adt/${f}`, 'pres = bytesOf(res, "datum");', 'pres = newBytes(8);', ''],
      [`src/backend/utils/adt/${f}`, 'tmp = (DatumGetUInt32(res[0]) ^ Number(BigInt.asUintN(32, DatumGetUInt64(res[0]) >> 32n))) >>> 0;', 'tmp = keyHash(shortKey(pres));', 'keyHash'],
      [`src/backend/utils/adt/${f}`, 'res[0] = UInt64GetDatum(pg_bswap64(DatumGetUInt64(res[0])));', 'res[0] = shortKey(pres);', 'shortKey'],
    ]),
    ['src/backend/utils/adt/uuid', 'copyAs(res, "datum", authoritative.data, "mem", 8);', 'res[0] = shortKey(authoritative.data);', 'shortKey'],
    ['src/backend/utils/adt/uuid', 'tmp = (DatumGetUInt32(res[0]) ^ Number(BigInt.asUintN(32, DatumGetUInt64(res[0]) >> 32n))) >>> 0;', 'tmp = keyHash(res[0]);', 'keyHash'],
    ['src/backend/utils/adt/uuid', '  res[0] = UInt64GetDatum(pg_bswap64(DatumGetUInt64(res[0])));\n', '', ''],
    ['src/backend/utils/adt/mac', 'copyAs(res, "datum", authoritative, "mem", macaddr.$size);', 'res[0] = shortKey(authoritative);', 'shortKey'],
    ['src/backend/utils/adt/mac', '  res[0] = UInt64GetDatum(pg_bswap64(DatumGetUInt64(res[0])));\n', '', ''],
  ] as string[][]).map(([mod, from, to, use]) => ({ mod, from, to, use: [...(use ? [[use, 'src/runtime/datum']] : []), ...(/newBytes/.test(to) ? [['newBytes', 'src/runtime/c']] : []), ...(/palloc/.test(to) ? [['palloc', 'src/runtime/memory']] : [])] as [string, string][] })),
  // most text is ASCII, and needs no tables
  { mod: 'src/common/unicode_case', from: '  if (str_casekind === CaseTitle) {\n    boundary = wbnext(wbstate);', to: '  if (str_casekind !== CaseTitle && srclen < dstsize && asciiCase(dst, src, srclen, str_casekind === CaseUpper ? 97 : 65)) {\n    return srclen;\n  }\n  if (str_casekind === CaseTitle) {\n    boundary = wbnext(wbstate);', use: ['asciiCase'] },
  { mod: 'src/backend/regex/regexec', from: 'dfa1: smalldfa = new smalldfa();\n  dfa2: smalldfa = new smalldfa();', to: 'dfa1: smalldfa = null;\n  dfa2: smalldfa = null;' },
  // every state set has arrays of its own
  { mod: 'src/backend/regex/regexec', from: 'ss = sset.at(d.ssets, i);\n    ss.states = subArr(d.statesarea, i * d.wordsper);', to: 'ss = nextOf(sset, d.ssets, i);\n    if (ss.states === null || (ss.states as Uint32Array).length < d.wordsper) {\n      ss.states = numbers(Uint32Array, d.wordsper);\n    }', use: [['nextOf', 'src/runtime/c']] },
  { mod: 'src/backend/regex/regexec', from: 'ss.outs = subArr(d.outsarea, i * d.ncolors);\n    ss.inchain = arcp.at(d.incarea, i * d.ncolors);', to: 'if (ss.outs === null || (ss.outs as sset[]).length < d.ncolors) {\n      ss.outs = newArray(d.ncolors, null);\n      ss.inchain = allocObjs(arcp, d.ncolors);\n    }' },
  { mod: 'src/backend/postmaster/launch_backend', from: 'pid = internal_forkexec(', to: 'pid = internal_forkexec(', use: [['internal_forkexec', 'src/runtime/launch'], ['read_backend_variables', 'src/runtime/launch']] },
  { mod: 'src/backend/storage/ipc/waiteventset', from: 'set.events = asObj(WaitEvent, ptrTo(data$, data));', to: 'set.events = allocObjs(WaitEvent, nevents);', use: [['allocObjs', 'src/runtime/c']] },
  { mod: 'src/backend/storage/ipc/waiteventset', from: 'set.pollfds = asObj(pollfd, ptrTo(data$, data));', to: 'set.pollfds = allocObjs(pollfd, nevents);' },
  ...['pfree(record);', 'pfree(decoded);', 'pfree(r);'].map((from) => ({ mod: 'src/backend/access/transam/xlogreader', from, to: from.replace('pfree(', 'dropRecord(state_, ') })),
  { mod: 'src/backend/access/transam/xlogreader', from: 'decoded.blocks[i].in_use = false;', to: '(decoded.blocks[i] ??= new DecodedBkpBlock()).in_use = false;', use: [['DecodedBkpBlock', 'src/include/access/xlogreader']] },
  { mod: 'src/backend/access/transam/xlogreader', from: 'blk = decoded.blocks[block_id.$m.u8[block_id.$o]];', to: 'blk = decoded.blocks[block_id.$m.u8[block_id.$o]] ??= new DecodedBkpBlock();' },
  { mod: 'src/backend/access/gist/gistutil', from: '  const storage = new Anon_gistutil_c_239();\n  const evec: GistEntryVector = storage.gev;', to: '  const evec: GistEntryVector = allocOf(GistEntryVector, GEVHDRSZ + 2 * sizeof(GISTENTRY));', use: ['allocOf', 'sizeof'] },
  // negative numbers are welcome, a number does not hold all bits of an unsigned long
  { mod: 'src/backend/utils/adt/numutils', from: 'cvt = strtoul(s, endptr, 0);', to: 'cvt = Number(BigInt.asIntN(64, strtoull(s, endptr, 0)));', use: ['strtoull'] },
  { mod: 'src/backend/utils/adt/tid', from: 'cvt = strtoul(coord[0], badp, 10);', to: 'cvt = Number(BigInt.asIntN(64, strtoull(coord[0], badp, 10)));', use: ['strtoull'] },
  { mod: 'src/backend/utils/adt/tid', from: 'cvt = strtoul(coord[1], badp, 10);', to: 'cvt = Number(strtoull(coord[1], badp, 10));' },
  // temp files take any place in memory, as fread() and fwrite() do
  { mod: 'src/backend/storage/file/buffile', from: '  const start_size: number = size;', to: `  if (!(ptr instanceof Ptr)) {
    const bytes = newBytes(size), got = BufFileReadCommon(file, bytes, size, exact, eofOK);
    if (got > 0) {
      copyAs(ptr, wordCode(ptr, size), bytes, 'mem', got);
    }
    return got;
  }
  const start_size: number = size;`, use: ['newBytes', 'Ptr', 'copyAs'] },
  { mod: 'src/backend/storage/file/buffile', from: '  let nthistime: number = 0;\n  while (size > 0) {\n    if (file.pos >= BLCKSZ) {', to: '  let nthistime: number = 0;\n  if (!(ptr instanceof Ptr)) {\n    const bytes = newBytes(size);\n    copyAs(bytes, "mem", ptr, wordCode(ptr, size), size);\n    ptr = bytes;\n  }\n  while (size > 0) {\n    if (file.pos >= BLCKSZ) {' },
  { mod: 'src/common/blkreftable', from: '  const buffer: BlockRefTableBuffer = reader;\n  // Loop until read is fully satisfied.', to: `  if (!(data instanceof Ptr)) {
    const bytes = newBytes(length);
    BlockRefTableRead(reader, bytes, length);
    copyAs(data, 'any', bytes, 'mem', length);
    return;
  }
  const buffer: BlockRefTableBuffer = reader;
  // Loop until read is fully satisfied.`, use: ['newBytes', 'Ptr', 'copyAs'] },
  { mod: 'src/common/blkreftable', from: '  // Update running CRC calculation.', to: `  if (!(data instanceof Ptr)) {
    const bytes = newBytes(length);
    copyAs(bytes, 'mem', data, 'any', length);
    data = bytes;
  }
  // Update running CRC calculation.` },
  { mod: 'src/backend/utils/sort/logtape', from: '  // Allocate data buffer and first block on first write', to: `  if (!(ptr instanceof Ptr)) {
    const bytes = newBytes(size);
    copyAs(bytes, 'mem', ptr, wordCode(ptr, size), size);
    ptr = bytes;
  }
  // Allocate data buffer and first block on first write`, use: ['newBytes', 'Ptr', 'copyAs'] },
  { mod: 'src/backend/utils/sort/logtape', from: '  let nread: number = 0;', to: `  if (!(ptr instanceof Ptr)) {
    const bytes = newBytes(size), got = LogicalTapeRead(lt, bytes, size);
    if (got > 0) {
      copyAs(ptr, wordCode(ptr, size), bytes, 'mem', got);
    }
    return got;
  }
  let nread: number = 0;`, use: ['newBytes', 'Ptr', 'copyAs'] },
  { mod: 'src/backend/utils/sort/tuplesortvariants', from: 'waddr = new datum1$ref(stup);\n    tuplen = 8;', to: 'waddr = packDatum(stup.datum1);\n    tuplen = 9;', use: [['packDatum', 'src/runtime/datum'], ['unpackDatum', 'src/runtime/datum']] },
  { mod: 'src/backend/utils/sort/tuplesortvariants', from: 'if (LogicalTapeRead(tape, new datum1$ref(stup), tuplen[0]) !== tuplen[0]) {', to: 'const bytes = newBytes(9); const n = LogicalTapeRead(tape, bytes, tuplen[0]);\n    stup.datum1 = unpackDatum(bytes);\n    if (n !== tuplen[0]) {', use: ['newBytes'] },
  // the header of a value is read before its size is known
  { mod: 'src/backend/commands/repack', from: 'const chunk_header = scalarBox("u64", 0n);', to: 'const chunk_header = newBytes(8);', use: ['newBytes'] },
  { mod: 'src/backend/commands/repack', from: 'typed(chunk_header, "u64")', to: 'chunk_header' },
  { mod: 'src/backend/commands/repack', from: 'copyAs(value, "any", chunk_header, "u64", VARHDRSZ)', to: 'copyAs(value, "any", chunk_header, "mem", VARHDRSZ)' },
  // rows can't hold objects: a collected command travels as its place in the list
  { mod: 'src/backend/commands/event_trigger', from: 'values[i++] = cmd ?? 0;', to: 'values[i++] = BigInt(lc__state.i + 1);' },
  { mod: 'src/test/contrib/test_ddl_deparse', from: 'const cmd: CollectedCommand = DatumGetPointer(fcinfo.args[0].value);', to: 'const cmd: CollectedCommand = ListCell.at(currentEventTriggerState.commandList.elements, Number(fcinfo.args[0].value) - 1).ptr_value;', use: [['currentEventTriggerState', 'src/backend/commands/event_trigger'], ['ListCell', 'src/include/nodes/pg_list']] },
  { mod: 'src/test/contrib/test_rbtree', from: 'allocOf(RBTNode, sizeof(IntRBTreeNode))', to: 'allocOf(IntRBTreeNode, sizeof(IntRBTreeNode)) as any' },
  // small values stand in the slots themselves
  { mod: 'src/test/contrib/test_radixtree', from: 'return slot;', to: 'return slot as any;' },
  // the character maps are unpacked on first use
  ...['chars16', 'chars32'].map((f) => ({ mod: 'src/backend/utils/mb/conv', from: `rt.${f}`, to: `unpack(rt.${f})`, use: [['unpack', 'src/runtime/c']] as [string, string][] })),
  // the key of this table is the pointer alone
  { mod: 'src/backend/utils/cache/typcache', from: 'const entry: RecordCacheEntry = data;\n  return hashRowType(entry.tupdesc);', to: 'return hashRowType(data[0]);' },
  { mod: 'src/backend/utils/cache/typcache', from: 'const left: RecordCacheEntry = a;\n  const right: RecordCacheEntry = b;\n  return equalRowTypes(left.tupdesc, right.tupdesc) ? 0 : 1;', to: 'return equalRowTypes(a[0], b[0]) ? 0 : 1;' },
  // structs in memory that was asked for by size alone
  ...['rank_context', 'ntile_context'].map((c) => ({ mod: 'src/backend/utils/adt/windowfuncs', from: `WinGetPartitionLocalMemory(winobj, ${c}.$size)`, to: `asObj(${c}, WinGetPartitionLocalMemory(winobj, ${c}.$size))`, use: [['asObj', 'src/runtime/c']] as [string, string][] })),
  { mod: 'src/backend/utils/activity/pgstat', from: 'entry_ref.pending = MemoryContextAllocZero(pgStatPendingContext, entrysize);', to: 'entry_ref.pending = kind === PGSTAT_KIND_RELATION ? new PgStat_TableStatus() : MemoryContextAllocZero(pgStatPendingContext, entrysize);', use: [['PGSTAT_KIND_RELATION', 'src/include/utils/pgstat_kind'], ['PgStat_TableStatus', 'src/include/pgstat']] },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: '  workspace = palloc(func.copiable_size);\n  ws_next$ = memOf(workspace), ws_next = offOf(workspace);\n', to: '' },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: '  let workspace: Ptr = null;\n  let ws_next$: Mem = null, ws_next = 0;\n', to: '' },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: '        outdatum = asObj(PLpgSQL_datum, ptrTo(ws_next$, ws_next));\n        copyAs(outdatum, "obj", indatum, "obj", PLpgSQL_var.$size);\n        ws_next += 72;\n', to: '        outdatum = indatum.$clone();\n' },
  { mod: 'src/pl/plpgsql/src/pl_exec', from: '        outdatum = asObj(PLpgSQL_datum, ptrTo(ws_next$, ws_next));\n        copyAs(outdatum, "obj", indatum, "obj", PLpgSQL_rec.$size);\n        ws_next += 56;\n', to: '        outdatum = indatum.$clone();\n' },
  // the kind of slot decides the class
  { mod: 'src/backend/executor/execTuples', from: '  slot = allocSome(TupleTableSlot, allocsz);', to: '  slot = tts_ops === TTSOpsVirtual ? new VirtualTupleTableSlot() : tts_ops === TTSOpsHeapTuple ? new HeapTupleTableSlot() : tts_ops === TTSOpsMinimalTuple ? new MinimalTupleTableSlot() : new BufferHeapTupleTableSlot();' },
  { mod: 'src/backend/executor/execTuples', from: '    slot.tts_values = arrAt(rawOf(slot).$add(alignDown(basesz + 7, 8)), "datum");\n    slot.tts_isnull = arrAt(rawOf(slot).$add(alignDown(basesz + 7, 8) + alignDown(tupleDesc.natts * 8 + 7, 8)), "bool");', to: '    slot.tts_values = newArray<Datum>(tupleDesc.natts, 0);\n    slot.tts_isnull = newArray(tupleDesc.natts, false);' },
  { mod: 'src/backend/executor/execTuples', from: '  // We round the size of tts_isnull up to the next highest multiple of 8.\n  // This is needed as populate_isnull_array() operates on 8 elements at a\n  // time when converting a tuple\'s NULL bitmap into a boolean array.\n  if (tupleDesc) {\n    allocsz = alignDown(basesz + 7, 8) + alignDown(tupleDesc.natts * 8 + 7, 8) + alignDown(tupleDesc.natts * 1 + 7, 8);\n  } else {\n    allocsz = basesz;\n  }\n', to: '' },
  { mod: 'src/backend/executor/execTuples', from: '  let basesz: number = 0;\n  let allocsz: number = 0;\n  let slot', to: '  let slot' },
  { mod: 'src/backend/executor/execTuples', from: '  basesz = tts_ops.base_slot_size;\n', to: '' },
  { mod: 'src/backend/executor/execTuples', from: '  // When a fixed descriptor is specified, we can reduce overhead by\n  // allocating the entire slot in one go.\n  //\n', to: '' },
  // from the tuple back to its cache entry
  { mod: 'src/backend/utils/cache/catcache', from: 'asObj(CatCTup, rawOf(tuple).$add(-64 /* tuple */))', to: 'containerOf(tuple, CatCTup, 64)', use: [['containerOf', 'src/runtime/c']] },
  { mod: 'src/include/utils/catcache', from: 'tuple: HeapTupleData = new HeapTupleData();', to: 'tuple: HeapTupleData = owned(new HeapTupleData(), this);' },
  { mod: 'src/backend/utils/resowner/resowner', from: 'murmurhash64(value)', to: 'murmurhash64(BigInt(typeof value === "number" ? value >>> 0 : addrOf(value)))' },
  // WAL data given as a plain number or array
  { mod: 'src/backend/access/transam/xloginsert', from: '  rdata.data = data;', to: '  rdata.data = recordData(data);', use: [['recordData', 'src/runtime/c']] },
  { mod: 'src/backend/libpq/pqcomm', from: '  if (pq_getbytes(typed(len, "i32"), 4) === -1) {\n    ereport(16, $c, 1215', to: '  if (PqRecvLength - PqRecvPointer >= 4) {\n    // mostly it is there already\n    len[0] = PqRecvBuffer.$m.dv.getInt32(PqRecvBuffer.$o + PqRecvPointer, true);\n    PqRecvPointer += 4;\n  } else if (pq_getbytes(typed(len, "i32"), 4) === -1) {\n    ereport(16, $c, 1215' },
  { mod: 'src/pl/plpgsql/src/pl_scanner', from: 'core_yylex(auxdata.lval, ', to: 'core_yylex(auxdata.lval as any, ' },
  { mod: 'src/include/executor/tuptable', from: '  tts_nvalid: AttrNumber = 0;\n', to: '  tts_nvalid: AttrNumber = 0;\n  /** Readers for the first columns and for those after them, see src/runtime/reader.ts. */\n  first$: SlotReader = null;\n  rest$: SlotReader = null;\n', use: ['SlotReader'] },
  { mod: 'src/include/nodes/execnodes', from: '  evalfunc_private: any = null;\n', to: '  evalfunc_private: any = null;\n  /** How often the interpreter ran it, see src/runtime/compile.ts. */\n  runs: number = 0;\n' },
  { mod: 'src/backend/executor/execIndexing', from: '  scankeys = allocArray(ScanKeyData, 32);', to: '  scankeys = allocArray(ScanKeyData, indnkeyatts);' },
  { mod: 'src/backend/access/nbtree/nbtree', from: 'so.killedItems = numbers(Int32Array, 1358);', to: 'so.killedItems = [];' },
  { mod: 'src/backend/storage/buffer/bufmgr', from: '  existing_buf_id = BufTableLookup(newTag, newHash);', to: '  existing_buf_id = BufTableLookup(newTag, newHash);\n  recent[slot] = existing_buf_id;', use: [['recent', 'src/runtime/shared']] },
  // the versions hang on the descriptor
  { mod: 'src/backend/access/common/tupdesc', from: '  const off: number = 32 /* compact_attrs */ + tupdesc.natts * CompactAttribute.$size + tupdesc.natts * FormData_pg_attribute.$size;\n  return asObj(TupleDescVersionData, rawOf(tupdesc).$add(alignDown(off + 7, 8)));', to: '  const have: TupleDescVersionData = (tupdesc as any).$versions;\n  if (have) {\n    return have;\n  }\n  const vdata = new TupleDescVersionData();\n  vdata.versions = newArray(tupdesc.natts + 1, 0);\n  (tupdesc as any).$versions = vdata;\n  return vdata;', use: [['newArray', 'src/runtime/c']] },
  // tuple bytes next to the HeapTupleData object, not behind it
  { mod: 'src/backend/utils/cache/relcache', from: 'write_item(rel.rd_indextuple, ', to: 'write_item(tupleBytes(rel.rd_indextuple), ', use: [['tupleBytes', 'src/runtime/datum']] },
  ...([['access/common/heaptuple', 'newTuple', 'tuple.t_len'], ['access/common/heaptuple', 'targetHeapTuple[0]', 'len'], ['access/common/heaptuple', 'tuple', 'len'], ['access/common/heaptuple', 'result', 'len'], ['access/heap/heaptoast', 'result_tuple', 'new_tuple_len'], ['replication/logical/reorderbuffer', 'tuple', 'alloc_len']]).flatMap(([f, v, n]) => [
    { mod: `src/backend/${f}`, from: `  ${v} = allocOf(HeapTupleData, HEAPTUPLESIZE + ${n});`, to: `  ${v} = new HeapTupleData();` },
    { mod: `src/backend/${f}`, from: `HeapTupleHeaderData.from(rawOf(${v}), HEAPTUPLESIZE)`, to: `HeapTupleHeaderData.palloc(${n})` },
  ]),
  // offset 0 asks for the node itself
  ...['next', 'prev'].map((n) => ({ mod: 'src/include/lib/ilist.inline', from: `return rawOf(head.${n}).$add(-off);`, to: `return off === 0 ? head.${n} : rawOf(head.${n}).$add(-off);` })),
  // no per-buffer data: size 0 and a null pointer
  { mod: 'src/backend/access/heap/heapam', from: '      let lpp: ItemIdData = null;\n      let lineoff: OffsetNumber = 0;\n      lineoff = scan.rs_vistuples[lineindex];\n      lpp = PageGetItemId(page, lineoff);\n      tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, lpp));\n      tuple.t_len = lpp.lp_len;\n', to: '      const lineoff: OffsetNumber = scan.rs_vistuples[lineindex];\n      // a line pointer: 15 bits of offset, 2 of flags, 15 of length\n      const lp = page.$m.dv.getUint32(page.$o + SizeOfPageHeaderData + (lineoff - 1) * 4, true);\n      tuple.t_data = new HeapTupleHeaderData(page.$m, page.$o + (lp & 0x7fff));\n      tuple.t_len = lp >>> 17;\n' },
  // a message that fits goes straight into the buffer
  // texts and whole numbers go out without a copy in between
  { mod: 'src/backend/access/common/printtup', from: '      let outputstr: Ptr = null;\n      outputstr = OutputFunctionCall(thisState.finfo, attr);\n      pq_sendcountedtext(buf, outputstr, strlen(outputstr) | 0);', to: `      switch (thisState.finfo.fn_oid) {
        case F_INT4OUT:
          pq_sendnumber(buf, attr | 0);
          break;
        case F_TEXTOUT:
        case F_VARCHAROUT:
        case F_BPCHAROUT: {
          const t = pg_detoast_datum_packed(attr);
          const text = VARDATA_ANY(t);\n          pq_sendcountedtext(buf, text, upToNul(text, VARSIZE_ANY_EXHDR(t)));
          break;
        }
        default: {
          const outputstr = OutputFunctionCall(thisState.finfo, attr);
          pq_sendcountedtext(buf, outputstr, strlen(outputstr) | 0);
        }
      }`, use: ['upToNul', ['F_INT4OUT', 'src/include/utils/fmgroids'], ['F_TEXTOUT', 'src/include/utils/fmgroids'], ['F_VARCHAROUT', 'src/include/utils/fmgroids'], ['F_BPCHAROUT', 'src/include/utils/fmgroids'], ['pg_detoast_datum_packed', 'src/backend/utils/fmgr/fmgr'], 'VARDATA_ANY', 'VARSIZE_ANY_EXHDR', 'pq_sendnumber'] },
  // the smallest year stays negative here, and ValidateDate() refuses it
  { mod: 'src/backend/utils/adt/timestamp', from: 'tm.tm_year = -tm.tm_year;', to: 'tm.tm_year = -tm.tm_year | 0;' },
  // a page that is in memory needs no operation to read it
  { mod: 'src/backend/storage/buffer/bufmgr', from: '  flags = READ_BUFFERS_SYNCHRONOUSLY;', to: `  {
    const temp = persistence === RELPERSISTENCE_TEMP, found = [false];
    buffer[0] = PinBufferForBlock(rel, smgr, persistence, forkNum, blockNum, strategy, temp ? IOOBJECT_TEMP_RELATION : IOOBJECT_RELATION, temp ? IOCONTEXT_NORMAL : IOContextForStrategy(strategy), found);
    if (found[0]) {
      return buffer[0];
    }
  }
  flags = READ_BUFFERS_SYNCHRONOUSLY;` },
  { mod: 'src/backend/storage/buffer/bufmgr', from: 'if (StartReadBuffer(operation, buffer, blockNum, flags)) {', to: 'if (StartReadBuffersImpl(operation, buffer, blockNum, [1], flags, true)) {' },
  { mod: 'src/backend/storage/aio/read_stream', from: 'return stream.per_buffer_data.$add(stream.per_buffer_data_size * buffer_index);', to: 'return stream.per_buffer_data === null ? null : stream.per_buffer_data.$add(stream.per_buffer_data_size * buffer_index);' },
  // declared as char *, holds a struct
  { mod: 'src/include/regex/regex', from: '  re_guts: Ptr', to: '  re_guts: any' },
  // arrays placed by hand behind a struct
  { mod: 'src/backend/storage/aio/read_stream', from: 'stream.ios = asObj(InProgressIO, alignPtr(subArr(stream.buffers, queue_size + queue_overflow), 8));', to: 'stream.ios = allocObjs(InProgressIO, 1 > max_ios ? 1 : max_ios);', use: [['allocObjs', 'src/runtime/c']] },
  { mod: 'src/backend/storage/aio/read_stream', from: 'stream.per_buffer_data = alignPtr(InProgressIO.at(stream.ios, 1 > max_ios ? 1 : max_ios), 8);', to: 'stream.per_buffer_data = palloc0(per_buffer_data_size * queue_size);', use: [['palloc0', 'src/runtime/memory']] },
  { mod: 'src/common/percentrepl', from: 'for (let lp$: Mem = memOf(letters), lp = offOf(letters);', to: "const names = typeof letters === 'string' ? $(letters) : letters;\n        for (let lp$: Mem = memOf(names), lp = offOf(names);", use: [['$', 'src/runtime/c']] },
  // the attribute rows stay in bytes behind the compact ones
  { mod: 'src/backend/access/common/tupdesc', from: '  desc = allocSome(TupleDescData, sz);', to: '  desc = allocOf(TupleDescData, 32 /* compact_attrs */ + natts * CompactAttribute.$size);\n  desc.$rawSize = sz;', use: [['allocOf', 'src/runtime/c']] },
  { mod: 'src/backend/access/transam/xlogprefetcher', from: 'addrOf(prefetcher)', to: 'prefetcher as any' },
  { mod: 'src/include/storage/proc', from: 'export type XidStatus = number;\n', to: '' },
  { mod: 'src/backend/utils/misc/guc-file', from: 'GUC_flex_fatal_jmp = firstOf(flex_fatal_jmp);', to: 'GUC_flex_fatal_jmp = [flex_fatal_jmp];' },
  { mod: 'src/backend/utils/error/elog', from: 'fmt = err_gettext(fmt);', to: 'fmt = err_gettext(fmt as Ptr);' },
  { mod: 'src/backend/utils/error/elog', from: 'edata.message_id = fmt;', to: "edata.message_id = typeof fmt === 'string' ? $(fmt) : fmt;", use: ['$'] },
  { mod: 'src/backend/utils/error/elog', from: 'edata.message_id = fmt_singular;', to: "edata.message_id = typeof fmt_singular === 'string' ? $(fmt_singular) : fmt_singular;" },
];

/** Unions of which a copy takes over only the member that was used last. */
export const LAST_MEMBER = /^ExprEvalStep_d$/;

/** Big locals of functions that never run inside themselves; they are made once and used again. */
export const KEPT_LOCALS = new Set(['BufferAlloc.newTag', 'page_collect_tuples.batchmvcc', 'heap_toast_insert_or_update.toast_attr', 'heap_page_prune_and_freeze.prstate', 'heap_prune_chain.chainitems', 'base_yyparse.yyssa', 'base_yyparse.yyvsa', 'base_yyparse.yylsa',
  'XLogRecordAssemble.bkpb', 'XLogRecordAssemble.bimg', 'XLogRecordAssemble.cbimg', 'log_heap_update.xlrec', 'log_heap_update.xlhdr', 'heap_insert.xlrec', 'heap_insert.xlhdr', '_bt_insertonpg.xlrec']);

/** Structs of .c files that headers need as classes, and the module that gets them. */
export const MOVED: [RegExp, string][] = [
  [/resowner\.c#(ResourceOwnerData|ResourceElem)$/, 'src/include/utils/resowner'],
  [/freepage\.c#(FreePageSpanLeader|FreePageBtree\w*)$/, 'src/include/utils/freepage'],
  [/syscache\.c#cachedesc$/, 'src/include/catalog/syscache_info'],
  [/pgtz\.h#(pg_tz|state|ttinfo|lsinfo)$/, 'src/include/pgtz'],
];
