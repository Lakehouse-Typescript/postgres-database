// Makes a patched copy of the Postgres sources that extract.cpp can read.
// The patches replace CPU-specific code and a few macros with plain function
// calls, so the emitter sees them as calls instead of their expansion.
import { MODULES } from './contrib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const [src, build, out] = process.argv.slice(2).map((p) => path.resolve(p));
if (!out) throw new Error('usage: prepare.mjs <postgres source> <configured build> <output>');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
execSync(`cp -r ${src}/src ${out}/src && rm -rf ${out}/src/{test,interfaces/ecpg,interfaces/libpq/test,interfaces/libpq/t,interfaces/libpq/po,interfaces/libpq-oauth,bin,tutorial,makefiles} && mkdir -p ${out}/src/test/regress && cp ${src}/src/test/regress/regress.c ${out}/src/test/regress/`, { shell: '/bin/bash' });
execSync(`cd ${build} && find src -name '*.c' -o -name '*.h' | grep -v 'src/interfaces\\|src/test' | xargs cp --parents -t ${out} -L`, { shell: '/bin/bash' });

const inc = (f) => path.join(out, 'src/include', f);
function edit(file, fn) {
  const before = fs.readFileSync(file, 'utf8');
  const after = fn(before);
  if (after === before) throw new Error(`patch did not apply: ${file}`);
  if (!originals.has(file)) originals.set(file, before);
  fs.writeFileSync(file, after);
}
/** Files before their first edit. */
const originals = new Map();
/** Where the lines of an edited text come from: pairs of a line and what to add to it from there on. */
function movedLines(before, after) {
  const a = before.split('\n'), b = after.split('\n'); const moves = []; let i = 0, j = 0, shift = 0;
  const same = (x, y) => [0, 1, 2].every((k) => a[x + k] === b[y + k]);
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { if (i - j !== shift) moves.push([j + 1, (shift = i - j)]); i++; j++; continue; }
    let found = false;
    for (let d = 1; d < 3000 && !found; d++) for (let x = 0; x <= d; x++) if (same(i + x, j + d - x)) { i += x; j += d - x; found = true; break; }
    if (!found) break;
  }
  return moves;
}
function swap(s, re, to) {
  if (!(typeof re === 'string' ? s.includes(re) : re.test(s))) throw new Error(`pattern not found: ${re}`);
  return s.replace(re, to);
}

/** Add declarations after the last #include. */
const declare = (s, text) => { const i = s.indexOf('\n', s.lastIndexOf('\n#include ') + 1) + 1; return `${s.slice(0, i)}\n${text}\n${s.slice(i)}`; };

// Plain C, no CPU features, no operating system extras.
edit(inc('pg_config.h'), (s) => {
  const off = [/HAVE__BUILTIN_\w+/, /HAVE_COMPUTED_GOTO/, /HAVE_GCC__\w+/, /USE_\w*(RUNTIME_CHECK|_CRC32C|POPCNT\w*)/, /HAVE_X\w+/, /HAVE__\w*CPUID\w*/,
    /HAVE_SYNCFS/, /HAVE_SYNC_FILE_RANGE/, /HAVE_POSIX_FADVISE/, /HAVE_DECL_POSIX_FADVISE/, /HAVE_SYS_EPOLL_H/, /HAVE_SYS_SIGNALFD_H/, /HAVE_SYS_PRCTL_H/,
    /HAVE_SYSLOG/, /HAVE_EXECINFO_H/, /HAVE_BACKTRACE_SYMBOLS/, /USE_SYSV_SHARED_MEMORY/, /HAVE_COPY_FILE_RANGE/, /HAVE_POSIX_FALLOCATE/, /HAVE_PPOLL/, /HAVE_SYS_PERSONALITY_H/, /HAVE_GETIFADDRS/, /HAVE_GETAUXVAL/];
  for (const re of off) s = s.replace(new RegExp(`^#define (${re.source}) .*$`, 'gm'), '/* #undef $1 */');
  return s + '\n#define USE_SLICING_BY_8_CRC32C 1\n#define USE_ICU 1\n';
});
fs.writeFileSync(inc('port/simd.h'), '#ifndef SIMD_H\n#define SIMD_H\n#define USE_NO_SIMD\ntypedef uint64 Vector8;\n' +
  fs.readFileSync(inc('port/simd.h'), 'utf8').replace(/[\s\S]*?typedef uint64 Vector8;\n#endif.*?\n/, '').replace(/^#endif.*\n?$/m, (m) => m));

fs.writeFileSync(inc('port/atomics.h'), `#ifndef ATOMICS_H
#define ATOMICS_H
#include <limits.h>
typedef struct pg_atomic_flag { volatile int value; } pg_atomic_flag;
typedef struct pg_atomic_uint32 { volatile uint32 value; } pg_atomic_uint32;
typedef struct pg_atomic_uint64 { volatile uint64 value pg_attribute_aligned(8); } pg_atomic_uint64;
extern void pg_compiler_barrier(void);
extern void pg_memory_barrier(void);
extern void pg_read_barrier(void);
extern void pg_write_barrier(void);
extern void pg_spin_delay(void);
extern void pg_atomic_init_flag(volatile pg_atomic_flag *ptr);
extern bool pg_atomic_test_set_flag(volatile pg_atomic_flag *ptr);
extern bool pg_atomic_unlocked_test_flag(volatile pg_atomic_flag *ptr);
extern void pg_atomic_clear_flag(volatile pg_atomic_flag *ptr);
${['32', '64'].map((n) => `extern void pg_atomic_init_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} val);
extern uint${n} pg_atomic_read_u${n}(volatile pg_atomic_uint${n} *ptr);
extern uint${n} pg_atomic_read_membarrier_u${n}(volatile pg_atomic_uint${n} *ptr);
extern void pg_atomic_write_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} val);
extern void pg_atomic_unlocked_write_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} val);
extern void pg_atomic_write_membarrier_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} val);
extern uint${n} pg_atomic_exchange_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} newval);
extern bool pg_atomic_compare_exchange_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} *expected, uint${n} newval);
extern uint${n} pg_atomic_fetch_add_u${n}(volatile pg_atomic_uint${n} *ptr, int${n} add_);
extern uint${n} pg_atomic_fetch_sub_u${n}(volatile pg_atomic_uint${n} *ptr, int${n} sub_);
extern uint${n} pg_atomic_fetch_and_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} and_);
extern uint${n} pg_atomic_fetch_or_u${n}(volatile pg_atomic_uint${n} *ptr, uint${n} or_);
extern uint${n} pg_atomic_add_fetch_u${n}(volatile pg_atomic_uint${n} *ptr, int${n} add_);
extern uint${n} pg_atomic_sub_fetch_u${n}(volatile pg_atomic_uint${n} *ptr, int${n} sub_);`).join('\n')}
extern uint64 pg_atomic_monotonic_advance_u64(volatile pg_atomic_uint64 *ptr, uint64 target);
#endif
`);
fs.writeFileSync(inc('storage/s_lock.h'), `#ifndef S_LOCK_H
#define S_LOCK_H
typedef int slock_t;
typedef struct { int spins; int delays; int cur_delay; const char *file; int line; const char *func; } SpinDelayStatus;
extern void init_spin_delay(SpinDelayStatus *status);
#define init_local_spin_delay(status) init_spin_delay(status)
extern void perform_spin_delay(SpinDelayStatus *status);
extern void finish_spin_delay(SpinDelayStatus *status);
#define NUM_DELAYS 1000
#define DEFAULT_SPINS_PER_DELAY 100
extern void set_spins_per_delay(int shared_spins_per_delay);
extern int update_spins_per_delay(int shared_spins_per_delay);
#endif
`);
fs.writeFileSync(inc('storage/spin.h'), `#ifndef SPIN_H
#define SPIN_H
#include "storage/s_lock.h"
extern void SpinLockInit(volatile slock_t *lock);
extern void SpinLockAcquire(volatile slock_t *lock);
extern void SpinLockRelease(volatile slock_t *lock);
#endif
`);

// Errors: keep the parts of a report together in one call.
edit(inc('utils/elog.h'), (s) => {
  s = swap(s, /#ifdef HAVE_PG_INTEGER_CONSTANT_P\n#define ereport_domain[\s\S]*?#endif\s*\/\* HAVE_PG_INTEGER_CONSTANT_P \*\/\n/, `extern bool __errstart(int elevel);
extern void __errfinish(int parts);
extern void __elog(int elevel, const char *fmt, ...);
#define ereport_domain(elevel, domain, ...) do { if (__errstart(elevel)) __errfinish((__VA_ARGS__)); } while (0)
`);
  s = swap(s, /#define errcontext\s+set_errcontext_domain\(TEXTDOMAIN\),\s*errcontext_msg/, '#define errcontext errcontext_msg');
  s = swap(s, /#define elog\(elevel, \.\.\.\)[\s\S]*?__VA_ARGS__\)\)\n/, '#define elog(elevel, ...) do { __elog(elevel, __VA_ARGS__); } while (0)\n');
  s = swap(s, /#define errsave_domain\(context, domain, \.\.\.\)[\s\S]*?\} while\(0\)\n/, `extern bool __errsave_start(struct Node *context);
extern void __errsave_finish(struct Node *context, int parts);
#define errsave_domain(context, domain, ...) do { if (__errsave_start(context)) __errsave_finish(context, (__VA_ARGS__)); } while (0)
`);
  s = swap(s, /#define PG_TRY\(\.\.\.\)[\s\S]*?#define PG_RE_THROW\(\)\s*\\\n\s*pg_re_throw\(\)\n/, `extern bool __pg_try(void);
extern bool __pg_catch(void);
extern bool __pg_finally(void);
#define PG_TRY(...) do { if (__pg_try()) {
#define PG_CATCH(...) } else if (__pg_catch()) {
#define PG_FINALLY(...) } else if (__pg_finally()) {
#define PG_END_TRY(...) } } while (0)
#define PG_RE_THROW() pg_re_throw()
`);
  return s;
});

// Call frames for functions: one allocation instead of a union on the stack.
edit(inc('fmgr.h'), (s) => swap(s, /#define LOCAL_FCINFO\(name, nargs\)[\s\S]*?&name##data\.fcinfo\n/, '#define LOCAL_FCINFO(name, nargs) FunctionCallInfo name = (FunctionCallInfo) palloc(SizeForFunctionCallInfo(nargs))\n'));

// New nodes: allocation and tag in one call.
edit(inc('nodes/nodes.h'), (s) => swap(s, /#define makeNode\(_type_\).*\n/, 'extern void *__make_node(size_t size, NodeTag tag);\n#define makeNode(_type_) ((_type_ *) __make_node(sizeof(_type_), T_##_type_))\n'));

// Interrupt checks stay one call.
edit(inc('miscadmin.h'), (s) => swap(s, /#define CHECK_FOR_INTERRUPTS\(\) \\\ndo \{[\s\S]*?\} while\(0\)\n/, 'extern void CHECK_FOR_INTERRUPTS(void);\n'));

// Finding the struct around an embedded list node.
const container = (name) => [new RegExp(`#define ${name}\\(type, membername, ptr\\)[\\s\\S]*?offsetof\\(type, membername\\)\\)\\)\\)\\n`), `#define ${name}(type, membername, ptr) ((type *) __container_of((void *) (ptr), offsetof(type, membername)))\n`];
edit(inc('lib/ilist.h'), (s) => {
  s = swap(s, '#ifndef ILIST_H\n#define ILIST_H\n', '#ifndef ILIST_H\n#define ILIST_H\nextern void *__container_of(void *ptr, size_t off);\n');
  s = swap(s, ...container('dlist_container'));
  for (const [list, end] of [['dlist', 'head'], ['dlist', 'tail'], ['dclist', 'head'], ['dclist', 'tail'], ['slist', 'head']]) {
    const node = list === 'dclist' ? `dlist_${end}_node(&(lhead)->dlist)` : `${list}_${end}_node(lhead)`;
    s = swap(s, new RegExp(`#define ${list}_${end}_element\\(type, membername, lhead\\)[\\s\\S]*?offsetof\\(type, membername\\)\\)\\)+\\n`), `#define ${list}_${end}_element(type, membername, lhead) ((type *) __container_of((void *) ${node}, offsetof(type, membername)))\n`);
  }
  return swap(s, ...container('slist_container'));
});
edit(inc('lib/pairingheap.h'), (s) => {
  s = swap(s, '#define PAIRINGHEAP_H\n', '#define PAIRINGHEAP_H\nextern void *__container_of(void *ptr, size_t off);\n');
  s = swap(s, ...container('pairingheap_container'));
  return swap(s, ...container('pairingheap_const_container'));
});

// 32-bit words keep bitmap sets on plain numbers.
edit(inc('nodes/bitmapset.h'), (s) => swap(s, '#if SIZEOF_VOID_P >= 8', '#if 0'));

// errno as a plain variable, memset as a call.
edit(inc('c.h'), (s) => {
  s = swap(s, /#define MemSet\(start, val, len\)[\s\S]*?while \(0\)\n/, '#define MemSet(start, val, len) memset(start, val, len)\n');
  s = swap(s, /#define MemSetAligned\(start, val, len\)[\s\S]*?while \(0\)\n/, '#define MemSetAligned(start, val, len) memset(start, val, len)\n');
  s = swap(s, '#define USE_SSE2', '/* no SSE2 */');
  const at = s.lastIndexOf('#endif');
  return s.slice(0, at) + '#undef errno\nextern int errno;\n' + s.slice(at);
});

// Uses of the old call-frame union.
edit(path.join(out, 'src/backend/executor/nodeWindowAgg.c'), (s) => s.replaceAll('fcinfodata.fcinfo', '(*fcinfo)'));

// Jumps into the middle of a loop, written as a flag or a plain loop.
edit(path.join(out, 'src/backend/access/heap/heapam.c'), (s) => {
  for (const fn of ['heapgettup', 'heapgettup_pagemode']) {
    const at = s.indexOf(`\n${fn}(HeapScanDesc`); const end = s.indexOf('\n}\n', at); let f = s.slice(at, end);
    f = swap(f, '\tif (likely(scan->rs_inited))', '\tbool\t\tresume = scan->rs_inited;\n\n\tif (resume)');
    f = swap(f, /\t\tgoto continue_page;\n/, '');
    f = swap(f, /\twhile \(true\)\n\t\{\n/, '\twhile (true)\n\t{\n\t\tif (!resume)\n\t\t{\n');
    f = swap(f, /\ncontinue_page:\n/, '\n\t\t}\n\t\tresume = false;\n');
    s = s.slice(0, at) + f + s.slice(end);
  }
  return s;
});
edit(path.join(out, 'src/backend/access/spgist/spgdoinsert.c'), (s) => {
  s = swap(s, '\t\tif (current.blkno == InvalidBlockNumber)\n', '\t\tif (inner_only)\n\t\t\tinner_only = false;\n\t\telse if (current.blkno == InvalidBlockNumber)\n');
  s = swap(s, '\t\t\t\tgoto process_inner_tuple;\n\t\t\t}\n\t\t}\n', '\t\t\t\tinner_only = true;\n\t\t\t\tcontinue;\n\t\t\t}\n\t\t}\n');
  return swap(s, /(\nspgdoinsert\([^)]*\)\n\{\n)/, '$1\tbool\t\tinner_only = false;\n');
});
edit(path.join(out, 'src/backend/optimizer/path/equivclass.c'), (s) => {
  s = swap(s, '\n\tnextcell:\n', '\n');
  return swap(s, '\t\t\t\tgoto nextcell;\n', '\t\t\t\tbreak;\n').replace(/(goto nextcell;|break;)(\n\t\t\t\}\n\t\t\})\n\t\treturn NULL;\n\t\}/, '$1$2\n\t\tif (it->current_cell == NULL)\n\t\t\treturn NULL;\n\t}');
});

// The chain head as a full struct, so that "last" can point at it.
edit(path.join(out, 'src/backend/access/transam/xloginsert.c'), (s) => s
  .replace(/XLogRecData \*rdata_head;/, 'XLogRecData rdata_first;')
  .replace('static XLogRecData *mainrdata_head;\nstatic XLogRecData *mainrdata_last = (XLogRecData *) &mainrdata_head;', 'static XLogRecData mainrdata_first;\nstatic XLogRecData *mainrdata_last = &mainrdata_first;')
  .replaceAll('(XLogRecData *) &mainrdata_head', '&mainrdata_first').replaceAll('(XLogRecData *) &regbuf->rdata_head', '&regbuf->rdata_first')
  .replaceAll('regbuf->rdata_head', 'regbuf->rdata_first.next').replace(/\bmainrdata_head\b/g, 'mainrdata_first.next'));

edit(path.join(out, 'src/backend/utils/adt/inet_net_pton.c'), (s) => s.replace('#include <assert.h>', '#undef assert\n#define assert(x) ((void) 0)'));
edit(path.join(out, 'src/backend/nodes/bitmapset.c'), (s) => swap(s, 'a->words[wordnum++] |= ~(bitmapword) (((bitmapword) 1 << lbitnum) - 1);', 'a->words[wordnum] |= ~(bitmapword) (((bitmapword) 1 << lbitnum) - 1);\n\t\twordnum++;'));
// The test library takes spinlocks through the macros below SpinLockAcquire.
edit(`${out}/src/test/regress/regress.c`, (s) => s.replace(/S_INIT_LOCK/g, 'SpinLockInit').replace(/S_LOCK\(/g, 'SpinLockAcquire(').replace(/S_UNLOCK/g, 'SpinLockRelease').replace(/\bs_lock\((&[\w.]+), "testfile", 17, "testfunc"\)/, 'SpinLockAcquire($1)'));

// The matcher holds places in the searched string as numbers, counted from 1, in place of pointers into it.
for (const file of ['regexec.c', 'rege_dfa.c']) edit(`${out}/src/backend/regex/${file}`, (s) => {
  s = s.replace(/\bconst chr \*string\b/g, 'const CHR *string').replace(/\bchr\s*\*\*/g, 'chrpos *').replace(/\bchr(\s+)\*(?!\/)/g, 'chrpos$1').replace(/\bCHR\b/g, 'chr');
  s = s.replace(/\*\(cp - 1\)/g, 'v->string[cp - 2]').replace(/(GETCOLOR\(cm, )\*cp\)/g, '$1v->string[cp - 1])');
  s = s.replace(/((?:\b(?:end|mid|cold|close|post|cp|nopr)|\*coldp|(?:\w+(?:\[i\]\.|->))?\b(?:lastseen|lastpost|lastnopr)|lblastcp\[i\]|\bendpts\[k\])\s*(?:==|!=|=)\s*)NULL\b/g, '$10');
  for (const fn of ['longest', 'shortest', 'dfa_backref', 'lastcold']) { const at = s.indexOf(`\n${fn}(`), end = s.indexOf('\n}\n', at); if (at >= 0) s = s.slice(0, at) + s.slice(at, end).replace(/return NULL;/g, 'return 0;') + s.slice(end); }
  s = s.replace('(*v->g->compare) (brstring, p, brlen)', '(*v->g->compare) (v->string + (brstring - 1), v->string + (p - 1), brlen)');
  if (file === 'regexec.c') {
    s = swap(s, '\n/* lazy-DFA representation */\n', '\n/* a place in the string that is searched, counted from 1; 0 is none */\ntypedef int chrpos;\n\n/* lazy-DFA representation */\n');
    s = swap(s, /(\n\tchrpos\s+start;)/, '\n\tconst chr  *string;\t\t\t/* the string */$1');
    s = swap(s, '\tv->start = (chrpos ) string;\n\tv->search_start = (chrpos ) string + search_start;\n\tv->stop = (chrpos ) string + len;', '\tv->string = string;\n\tv->start = 1;\n\tv->search_start = 1 + search_start;\n\tv->stop = 1 + len;');
  }
  return s;
});
// The data type covers all 64 bits, WAL positions elsewhere are plain numbers.
edit(`${out}/src/backend/utils/adt/pg_lsn.c`, (s) => s.replace(/\bXLogRecPtr\b/g, 'uint64').replace(/PG_GETARG_LSN\((\d)\)/g, 'DatumGetUInt64(PG_GETARG_DATUM($1))').replace(/PG_RETURN_LSN/g, 'PG_RETURN_UINT64').replace(/DatumGetLSN/g, 'DatumGetUInt64').replace(/LSNGetDatum/g, 'UInt64GetDatum'));
edit(`${out}/src/backend/utils/adt/numeric.c`, (s) => s.replace('\tXLogRecPtr\tresult;', '\tuint64\t\tresult;').replace('PG_RETURN_LSN(result)', 'PG_RETURN_UINT64(result)'));
edit(inc('utils/pg_lsn.h'), (s) => s.replace('extern XLogRecPtr pg_lsn_in_safe', 'extern uint64 pg_lsn_in_safe'));
// Parser stacks grow one by one, not as one block of memory.
for (const file of ['backend/parser/gram.c', 'pl/plpgsql/src/pl_gram.c', 'backend/replication/repl_gram.c', 'backend/replication/syncrep_gram.c', 'backend/utils/adt/jsonpath_gram.c', 'backend/bootstrap/bootparse.c']) edit(`${out}/src/${file}`, (s) => {
  const parts = [['yyss', 'yy_state_t'], ['yyvs', 'YYSTYPE'], ...(s.includes('YYSTACK_RELOCATE (yyls_alloc, yyls);') ? [['yyls', 'YYLTYPE']] : [])];
  return swap(s, /yy_state_t \*yyss1 = yyss;\s*union yyalloc \*yyptr =[\s\S]*?YYSTACK_FREE \(yyss1\);/, `${parts.map(([v, t]) => `${t} *${v}1 = (${t} *) palloc (yystacksize * sizeof (${t}));`).join('\n        ')}
        ${parts.map(([v, t]) => `memcpy (${v}1, ${v}, yysize * sizeof (${t}));\n        ${v} = ${v}1;`).join('\n        ')}`);
});
// The data that goes with a hashed group is an array of its own, not bytes in front of the tuple.
edit(inc('nodes/execnodes.h'), (s) => swap(s, /(typedef struct TupleHashEntryData\s*\{\s*MinimalTuple firstTuple;[^\n]*\n)/, '$1\tvoid\t   *additional;\t\t/* what the caller keeps with the group */\n'));
edit(inc('executor/executor.h'), (s) => {
  s = swap(s, 'return sizeof(TupleHashEntryData);', 'return 16;');
  return swap(s, /(\nTupleHashEntryGetAdditional\([^)]*\)\n\{\n)[\s\S]*?\n\}\n/, '$1\treturn entry->additional;\n}\n');
});
edit(`${out}/src/backend/executor/execGrouping.c`, (s) => {
  s = swap(s, 'entrysize = sizeof(TupleHashEntryData) + additionalsize;', 'entrysize = TupleHashEntrySize() + additionalsize;');
  return swap(s, /entry->firstTuple = ExecCopySlotMinimalTupleExtra\(slot,\s*hashtable->additionalsize\);/, 'entry->firstTuple = ExecCopySlotMinimalTuple(slot);\n\t\t\tentry->additional = NULL;');
});
edit(`${out}/src/backend/executor/nodeAgg.c`, (s) => swap(s, /(\ninitialize_hash_entry\([\s\S]*?pergroup = )\(AggStatePerGroup\) TupleHashEntryGetAdditional\(hashtable, entry\);/, '$1(AggStatePerGroup) palloc(sizeof(AggStatePerGroupData) * aggstate->numtrans);\n\tentry->additional = pergroup;'));
edit(`${out}/src/backend/executor/nodeSetOp.c`, (s) => swap(s, /(\t\t)pergroup = TupleHashEntryGetAdditional\(hashtable, entry\);\n(\t\t\/\* If new tuple group)/, '$1if (isnew)\n\t\t\tentry->additional = palloc(sizeof(SetOpStatePerGroupData));\n$1pergroup = TupleHashEntryGetAdditional(hashtable, entry);\n$2'));
// An expanded object is an object of its own class; flat values are bytes.
edit(`${out}/src/backend/utils/sort/tuplesort.c`, (s) => swap(s, /#define IS_SLAB_SLOT\(state, tuple\) \\\n[^\n]*\n[^\n]*\n/, 'extern bool liesWithin(const void *ptr, const char *from, const char *to);\n#define IS_SLAB_SLOT(state, tuple) liesWithin(tuple, (state)->slabMemoryBegin, (state)->slabMemoryEnd)\n'));
edit(`${out}/src/backend/utils/adt/mac8.c`, (s) => s.replace(/\(\(unsigned long\)\(\(\(addr\)/g, '((uint32)(((addr)'));
// Shared memory holds the bytes of a row type, every process makes its own descriptor from them.
edit(`${out}/src/backend/utils/cache/typcache.c`, (s) => {
  s = swap(s, /\nshare_tupledesc\(dsa_area \*area, TupleDesc tupdesc, uint32 typmod\)\n\{[\s\S]*?\n\}\n/, `
share_tupledesc(dsa_area *area, TupleDesc tupdesc, uint32 typmod)
{
	dsa_pointer shared_dp = dsa_allocate(area, 16 + tupdesc->natts * sizeof(FormData_pg_attribute));
	char	   *bytes = (char *) dsa_get_address(area, shared_dp);
	int32	   *head = (int32 *) bytes;

	head[0] = tupdesc->natts;
	head[1] = (int32) tupdesc->tdtypeid;
	head[2] = (int32) typmod;
	for (int i = 0; i < tupdesc->natts; i++)
	{
		Form_pg_attribute att = (Form_pg_attribute) (bytes + 16 + i * sizeof(FormData_pg_attribute));

		memcpy(att, TupleDescAttr(tupdesc, i), ATTRIBUTE_FIXED_PART_SIZE);
		att->attnotnull = false;
		att->atthasdef = false;
		att->atthasmissing = false;
		att->attidentity = '\\0';
		att->attgenerated = '\\0';
	}
	return shared_dp;
}
`);
  s = swap(s, '\nstatic dsa_pointer share_tupledesc(', `
/* A descriptor made from the bytes that share_tupledesc() left. */
static TupleDesc
shared_tupledesc(dsa_area *area, dsa_pointer shared_dp, MemoryContext context)
{
	char	   *bytes = (char *) dsa_get_address(area, shared_dp);
	int32	   *head = (int32 *) bytes;
	MemoryContext oldcontext = MemoryContextSwitchTo(context);
	TupleDesc	tupdesc = CreateTemplateTupleDesc(head[0]);

	MemoryContextSwitchTo(oldcontext);
	tupdesc->tdtypeid = (Oid) head[1];
	tupdesc->tdtypmod = head[2];
	for (int i = 0; i < tupdesc->natts; i++)
	{
		memcpy(TupleDescAttr(tupdesc, i), bytes + 16 + i * sizeof(FormData_pg_attribute), ATTRIBUTE_FIXED_PART_SIZE);
		populate_compact_attribute(tupdesc, i);
	}
	TupleDescFinalize(tupdesc);
	return tupdesc;
}

static dsa_pointer share_tupledesc(`);
  s = swap(s, '\nstatic int\nshared_record_table_compare(', '\nstatic TupleDesc shared_tupledesc(dsa_area *area, dsa_pointer shared_dp, MemoryContext context);\nstatic int\nshared_record_table_compare(');
  s = s.replace(/\(TupleDesc\) dsa_get_address\(area, (\w+)->u\.shared_tupdesc\)/g, 'shared_tupledesc(area, $1->u.shared_tupdesc, CurrentMemoryContext)');
  return swap(s, /\(TupleDesc\)\s*dsa_get_address\(CurrentSession->area,\s*([\w>.-]+)\)/g, 'shared_tupledesc(CurrentSession->area, $1, CacheMemoryContext)');
});
edit(`${out}/src/interfaces/libpq/fe-connect.c`, (s) => swap(s, '\nstatic const PQEnvironmentOption', '\nextern char **textFieldAt(const void *obj, long offset);\nstatic const PQEnvironmentOption').replace(/\((?:const )?char \*\*\) \(\(char \*\) (\w+) \+ option->connofs\)/g, 'textFieldAt($1, option->connofs)'));
edit(`${out}/src/interfaces/libpq/fe-cancel.c`, (s) => swap(s, '(CancelRequestPacket *) &cancel->cancel_req', '(CancelRequestPacket *) cancel->cancel_req'));
edit(`${out}/src/backend/utils/sort/tuplesortvariants.c`, (s) => swap(s, /\(HeapTuple\) tuplesort_readtup_alloc\(state,\s*t_len \+ HEAPTUPLESIZE\)/, '(HeapTuple) palloc(t_len + HEAPTUPLESIZE)'));
edit(`${out}/src/backend/utils/activity/pgstat.c`, (s) => swap(swap(s, '((char *) &pgStatLocal.snapshot) + info->snapshot_ctl_off', 'memberAt(&pgStatLocal.snapshot, info->snapshot_ctl_off)'), '\nPgStat_LocalState pgStatLocal;', '\nextern char *memberAt(const void *obj, long offset);\nPgStat_LocalState pgStatLocal;'));
edit(`${out}/src/backend/bootstrap/bootstrap.c`, (s) => swap(s, 'if (pg_link_canary_is_frontend())', 'if (false)'));
edit(inc('utils/expandeddatum.h'), (s) => swap(s, /#define VARATT_IS_EXPANDED_HEADER\(PTR\)[^\n]*\n[^\n]*\n/, 'extern bool isExpandedHeader(const void *ptr);\n#define VARATT_IS_EXPANDED_HEADER(PTR) isExpandedHeader(PTR)\n'));

// Index scans need two arrays of 13 kB each; the next scan takes over those of one that ended.
edit(path.join(out, 'src/backend/access/nbtree/nbtree.c'), (s) => swap(swap(declare(s, '/* Workspace of scans that ended, for the next ones */\nstatic BTScanOpaque spare_scans[8];\nstatic int\tnspare_scans = 0;'), '\tso = palloc_object(BTScanOpaqueData);\n', '\tif (nspare_scans > 0)\n\t\tso = spare_scans[--nspare_scans];\n\telse\n\t\tso = palloc_object(BTScanOpaqueData);\n'),
  /\tpfree\(so\);\n\}/, '\tif (nspare_scans < lengthof(spare_scans))\n\t\tspare_scans[nspare_scans++] = so;\n}'));

// The same for the key that a scan starts with.
edit(path.join(out, 'src/backend/access/nbtree/nbtsearch.c'), (s) => {
  s = swap(s, '\tBTScanInsertData inskey;\n\tScanKey\t\tstartKeys', '\tBTScanInsert inskey = spare_inskey != NULL ? spare_inskey : palloc_object(BTScanInsertData);\n\tScanKey\t\tstartKeys');
  s = s.replace(/&inskey\b(?!\.)/g, 'inskey').replace(/([^>\w"*])inskey\.(?=\w+( =|,|\)| \+|;|\[))/g, '$1inskey->');
  s = swap(s, /(\n\tint\t\t\tkeysz = 0;\n[\s\S]*?\n)(\n\tAssert\(!BTScanPosIsValid\(so->currPos\)\);)/, '$1\n\tspare_inskey = NULL;\n$2');
  s = swap(s, '\toffnum = _bt_binsrch(rel, inskey, so->currPos.buf);\n', '\toffnum = _bt_binsrch(rel, inskey, so->currPos.buf);\n\tspare_inskey = inskey;\n');
  return declare(s, 'static BTScanInsert spare_inskey = NULL;');
});

// The embedded engine is one backend without a postmaster. It calls the main loop
// with the messages it has and gets control back when they are used up.
edit(path.join(out, 'src/backend/tcop/postgres.c'), (s) => {
  s = swap(s, '\n\t/* these must be volatile to ensure state is preserved across longjmp: */\n\tvolatile bool send_ready_for_query = true;\n\tvolatile bool idle_in_transaction_timeout_enabled = false;\n\tvolatile bool idle_session_timeout_enabled = false;\n', '');
  s = swap(s, /PostgresMain\(const char \*dbname, const char \*username\)\n\{\n\tsigjmp_buf\tlocal_sigjmp_buf;\n/, 'PostgresMain(const char *dbname, const char *username)\n{\n');
  s = swap(s, '\tEventTriggerOnLogin();\n', '\tEventTriggerOnLogin();\n\n\tPostgresLoop(false);\n}\n\n/*\n * The main loop. The embedded engine leaves it when it has nothing to read, and\n * calls it again, with again = true, when there is something.\n */\nvoid\nPostgresLoop(bool again)\n{\n\tsigjmp_buf\tlocal_sigjmp_buf;\n');
  s = swap(s, '\tif (!ignore_till_sync)\n\t\tsend_ready_for_query = true;\t/* initially, or after error */\n', '\tif (!ignore_till_sync && !again)\n\t\tsend_ready_for_query = true;\t/* initially, or after error */\n\tagain = false;\n');
  s = swap(s, /(\n\t\t\/\*\n\t\t \* \(2\) Allow asynchronous signals)/, '\n\t\tif (embedded_idle_hook)\n\t\t\tembedded_idle_hook();\n$1');
  s = swap(s, /(\n\t\/\*\n\t \* Now that sufficient infrastructure has been initialized, PostgresMain\(\))/, '\n\tif (embedded_start_hook)\n\t\tembedded_start_hook();\n$1');
  return declare(s, '/* Set by the embedded engine: to make its connection, and to leave when there is no more input. */\nvoid\t\t(*embedded_start_hook) (void) = NULL;\nvoid\t\t(*embedded_idle_hook) (void) = NULL;\nvoid\t\tPostgresLoop(bool again);\n\n/* State of the main loop */\nstatic bool send_ready_for_query = true;\nstatic bool idle_in_transaction_timeout_enabled = false;\nstatic bool idle_session_timeout_enabled = false;');
});

// Files are read by the process itself: a thread that only reads would cost more than it saves.
// direct I/O needs memory at addresses that JavaScript can't choose
edit(inc('storage/fd.h'), (s) => swap(s, '#if defined(O_DIRECT)\n', '#if 0\n'));
edit(path.join(out, 'src/include/storage/aio.h'), (s) => swap(s, /#define DEFAULT_IO_METHOD\s+IOMETHOD_WORKER/, '#define DEFAULT_IO_METHOD IOMETHOD_SYNC'));

// An embedded session can collect notifications: it does so after every command.
edit(path.join(out, 'src/backend/tcop/utility.c'), (s) => swap(s, 'if (MyBackendType != B_BACKEND)\n\t\t\t\t\tereport(ERROR,\n\t\t\t\t\t\t\t(errcode(ERRCODE_FEATURE_NOT_SUPPORTED),\n\t\t\t\t\t/* translator: %s is name of a SQL command, eg LISTEN */', 'if (MyBackendType != B_BACKEND && MyBackendType != B_STANDALONE_BACKEND)\n\t\t\t\t\tereport(ERROR,\n\t\t\t\t\t\t\t(errcode(ERRCODE_FEATURE_NOT_SUPPORTED),\n\t\t\t\t\t/* translator: %s is name of a SQL command, eg LISTEN */'));

// The postmaster's settings for its processes go where backups and pg_checksums do not look.
edit(path.join(out, 'src/backend/utils/misc/guc.c'), (s) => swap(swap(s, '"global/config_exec_params"', '"pg_stat_tmp/config_exec_params"'), '"global/config_exec_params.new"', '"pg_stat_tmp/config_exec_params.new"'));

edit(path.join(out, 'src/include/pg_config.h'), (s) => swap(s, /#define PG_VERSION_STR "PostgreSQL ([\w.]+) .*"/, '#define PG_VERSION_STR "PostgreSQL $1 on JavaScript, compiled by postgres-database, 64-bit"'));

// Encryption: the runtime has the part of the OpenSSL interface that Postgres calls.
fs.mkdirSync(inc('openssl')); fs.copyFileSync(new URL('include/ssl.h', import.meta.url), inc('openssl/ssl.h'));
for (const f of ['err', 'bn', 'conf', 'dh', 'ec', 'x509v3']) fs.writeFileSync(inc(`openssl/${f}.h`), '#include <openssl/ssl.h>\n');
edit(inc('pg_config.h'), (s) => s + ['USE_OPENSSL', 'HAVE_SSL_CTX_SET_CIPHERSUITES', 'HAVE_SSL_CTX_SET_CLIENT_HELLO_CB', 'HAVE_SSL_CTX_SET_KEYLOG_CALLBACK', 'HAVE_SSL_CTX_SET_NUM_TICKETS', 'HAVE_X509_GET_SIGNATURE_INFO'].map((x) => `#define ${x} 1\n`).join(''));
// Compression: as in the packages of PostgreSQL, all methods are there.
fs.mkdirSync(inc('unicode'), { recursive: true });
for (const f of ['lz4', 'lz4frame', 'zlib', 'zstd', 'unicode/utypes', 'unicode/uloc', 'unicode/ucol', 'unicode/ucnv', 'unicode/ucasemap', 'unicode/ustring']) fs.copyFileSync(new URL(`include/${f}.h`, import.meta.url), inc(`${f}.h`));
edit(inc('pg_config.h'), (s) => s + ['USE_LZ4', 'USE_ZSTD', 'HAVE_LIBZ'].map((x) => `#define ${x} 1\n`).join(''));
// A new server process gets the configuration that the postmaster has loaded, as a forked one would.
edit(inc('libpq/libpq-be.h'), (s) => swap(s, 'extern void be_tls_destroy(void);\n', 'extern void be_tls_destroy(void);\nextern void be_tls_send(void);\nextern bool be_tls_receive(void);\n'));
edit(path.join(out, 'src/backend/tcop/backend_startup.c'), (s) => swap(s, 'if (secure_initialize(false) == 0)', 'if (be_tls_receive())'));
edit(path.join(out, 'src/backend/libpq/be-secure-openssl.c'), (s) => s + `
static void
send_host(int kind, HostsLine *host)
{
	ssl_send_host(kind, host->ssl_ctx, host->sourcefile, host->linenumber, host->ssl_ca);
	foreach_ptr(char, hostname, host->hostnames)
		ssl_send_name(hostname);
}

/* Pack the loaded configuration for a new server process. */
void
be_tls_send(void)
{
	if (!SSL_context)
		return;
	ssl_send_context(SSL_context, SSL_hosts->sni_enabled);
	if (SSL_hosts->default_host)
		send_host(0, SSL_hosts->default_host);
	if (SSL_hosts->no_sni)
		send_host(1, SSL_hosts->no_sni);
	foreach_ptr(HostsLine, host, SSL_hosts->sni)
		send_host(2, host);
}

/* Take over the configuration of the postmaster. */
bool
be_tls_receive(void)
{
	MemoryContext oldcxt;
	SSL_CTX    *context;
	SSL_CTX    *ctx;
	bool		sni;
	int			kind;
	int			line;
	const char *file;
	const char *ca;
	const char *name;

	context = ssl_receive_context(&sni);
	if (!context)
		return false;
	oldcxt = MemoryContextSwitchTo(TopMemoryContext);
	SSL_hosts = palloc0_object(struct hosts);
	SSL_hosts->sni_enabled = sni;
	while (ssl_receive_host(&kind, &ctx, &file, &line, &ca))
	{
		HostsLine  *host = palloc0_object(HostsLine);

		host->ssl_ctx = ctx;
		host->sourcefile = pstrdup(file);
		host->linenumber = line;
		host->ssl_ca = pstrdup(ca);
		while ((name = ssl_receive_name()) != NULL)
			host->hostnames = lappend(host->hostnames, pstrdup(name));
		if (kind == 0)
			SSL_hosts->default_host = host;
		else if (kind == 1)
			SSL_hosts->no_sni = host;
		else
			SSL_hosts->sni = lappend(SSL_hosts->sni, host);
	}
	MemoryContextSwitchTo(oldcxt);
	SSL_context = context;
	return true;
}
`);
// Children start from a message, but in every way that shows they are like forked ones.
edit(path.join(out, 'src/backend/utils/misc/guc_tables.c'), (s) => swap(s, '#define EXEC_BACKEND_ENABLED true', '#define EXEC_BACKEND_ENABLED false'));

// Scanners allocate everything through functions of their own that know no types.
for (const f of ['parser/scan', 'replication/repl_scanner', 'replication/syncrep_scanner', 'utils/misc/guc-file', 'utils/adt/jsonpath_scan', 'bootstrap/bootscanner'])
  edit(path.join(out, `src/backend/${f}.c`), (s) => {
    s = swap(s, /\(YY_BUFFER_STATE\) yyalloc\(\s*sizeof\( struct yy_buffer_state \)\s*, yyscanner \)/g, '(YY_BUFFER_STATE) malloc(sizeof(struct yy_buffer_state))');
    s = swap(s, /\(struct yy_buffer_state\*\*\)yyalloc\s*\(num_to_alloc \* sizeof\(struct yy_buffer_state\*\)\s*, yyscanner\)/, '(struct yy_buffer_state **) malloc(num_to_alloc * sizeof(struct yy_buffer_state *))');
    s = swap(s, /\(struct yy_buffer_state\*\*\)yyrealloc\s*\(yyg->yy_buffer_stack,\s*num_to_alloc \* sizeof\(struct yy_buffer_state\*\)\s*, yyscanner\)/, '(struct yy_buffer_state **) realloc(yyg->yy_buffer_stack, num_to_alloc * sizeof(struct yy_buffer_state *))');
    s = swap(s, /\(yyscan_t\) yyalloc \( sizeof\( struct yyguts_t \), (NULL|&dummy_yyguts) \)/g, '(struct yyguts_t *) malloc(sizeof(struct yyguts_t))');
    return s.replace('free( (char *) ptr );', 'free(ptr);');
  });

// Modules that the tests use.
fs.mkdirSync(path.join(out, 'src/test/contrib'), { recursive: true });
for (const m of MODULES) for (const f of fs.readdirSync(path.join(src, m.from))) if (/\.[ch]$/.test(f)) fs.copyFileSync(path.join(src, m.from, f), path.join(out, 'src/test/contrib', f));

// The version of a collation depends on where the locale comes from.
edit(path.join(out, 'src/backend/utils/adt/pg_locale_libc.c'), (s) => swap(swap(s, 'collversion = pstrdup(gnu_get_libc_version());', 'collversion = libc_collation_version(collcollate);'), '#include "access/htup_details.h"', 'extern char *libc_collation_version(const char *name);\n#include "access/htup_details.h"'));

// Text compares where it lies, without a copy that ends in a zero, and a sort first looks at a short prefix of each key.
edit(path.join(out, 'src/backend/utils/adt/pg_locale_libc.c'), (s) => {
  const methods = /static const struct collate_methods collate_methods_libc = \{[\s\S]*?\n\};\n/.exec(s)[0];
  s = swap(s, /(\nstrncoll_libc\(const char \*arg1, size_t len1, const char \*arg2, size_t len2,\s*pg_locale_t locale\)\n)\{[\s\S]*?\n\}\n/, '$1{\n\treturn libc_strncoll(arg1, len1, arg2, len2, locale->lt);\n}\n');
  s = swap(s, methods, () => `static size_t
strnxfrm_prefix_libc(char *dest, size_t destsize, const char *src, size_t srclen, pg_locale_t locale)
{
	return libc_prefix(dest, destsize, src, srclen, locale->lt);
}

static size_t
strxfrm_prefix_libc(char *dest, size_t destsize, const char *src, pg_locale_t locale)
{
	return libc_prefix(dest, destsize, src, strlen(src), locale->lt);
}

${methods}
/* For locales whose first level can be read as a prefix */
${methods.replace('collate_methods_libc', 'collate_methods_libc_prefix').replace('prefix = NULL', 'prefix = strnxfrm_prefix_libc').replace('prefix = NULL', 'prefix = strxfrm_prefix_libc').replace('#ifdef TRUST_STRXFRM', '#if 1')}`);
  s = swap(s, 'result->collate = &collate_methods_libc;', 'result->collate = libc_has_prefix(loc) ? &collate_methods_libc_prefix : &collate_methods_libc;');
  return swap(s, 'extern char *libc_collation_version(const char *name);\n', `extern char *libc_collation_version(const char *name);
extern int	libc_strncoll(const char *a, size_t len1, const char *b, size_t len2, locale_t l);
extern size_t libc_prefix(char *dest, size_t destsize, const char *src, size_t srclen, locale_t l);
extern bool libc_has_prefix(locale_t l);
`);
});
edit(path.join(out, 'src/backend/utils/adt/varlena.c'), (s) => {
  const from = s.indexOf('\tif (len1 >= sss->buflen1)', s.indexOf('\nvarstrfastcmp_locale(char *a1p'));
  const to = s.indexOf('\n}\n', from); if (from < 0 || to < 0) throw new Error('varstrfastcmp_locale');
  return swap(s.slice(0, from) + `	result = pg_strncoll(a1p, len1, a2p, len2, sss->locale);

	/* Break tie if necessary. */
	if (result == 0 && sss->locale->deterministic)
	{
		result = memcmp(a1p, a2p, Min(len1, len2));
		if (result == 0)
			result = len1 - len2;
	}
	return result;` + s.slice(to), /(\nvarstrfastcmp_locale\(char \*a1p[\s\S]*?)\n\tbool\t\targ1_match;/, '$1');
});

// Changes that logical decoding puts into a file, see src/runtime/spill.ts.
edit(path.join(out, 'src/backend/replication/logical/reorderbuffer.c'), (s) => {
  const DISK = '(ReorderBufferDiskChange *)';
  s = swap(s, `	ondisk = ${DISK} rb->outbuf;\n	memcpy(&ondisk->change, change, sizeof(ReorderBufferChange));\n`, '');
  s = swap(s, '	ondisk->size = sz;\n', '	spilled_change_save(rb->outbuf, sz, change);\n');
  s = swap(s, 'if (write(fd, rb->outbuf, ondisk->size) != ondisk->size)', 'if (write(fd, rb->outbuf, sz) != sz)');
  s = swap(s, '	Assert(ondisk->change.action == change->action);\n', '');
  // reading: how much there is, then all of it
  s = swap(s, `		ondisk = ${DISK} rb->outbuf;\n\n		ReorderBufferSerializeReserve(rb,\n									  sizeof(ReorderBufferDiskChange) + ondisk->size);\n		ondisk = ${DISK} rb->outbuf;\n`, '		size = spilled_change_size(rb->outbuf);\n		ReorderBufferSerializeReserve(rb, sizeof(ReorderBufferDiskChange) + size);\n');
  s = s.replaceAll('ondisk->size - sizeof(ReorderBufferDiskChange)', 'size - sizeof(ReorderBufferDiskChange)');
  s = swap(s, '\t\tReorderBufferDiskChange *ondisk;\n', '\t\tSize\t\tsize;\n');
  s = s.replaceAll(/\n\tReorderBufferDiskChange \*ondisk;/g, '').replaceAll(/\n\t+ondisk = \(ReorderBufferDiskChange \*\) (rb->outbuf|data);/g, '');
  s = swap(s, '	memcpy(change, &ondisk->change, sizeof(ReorderBufferChange));\n', '	spilled_change_load(change, data);\n	change->txn = txn;\n	has_old = spilled_change_has_old(data);\n	has_new = spilled_change_has_new(data);\n');
  s = swap(s, /(\nReorderBufferRestoreChange\(ReorderBuffer \*rb, ReorderBufferTXN \*txn,\s*char \*data\)\n\{)/, '$1\n	bool		has_old;\n	bool		has_new;');
  const at = s.indexOf('spilled_change_load(change, data)'); let rest = s.slice(at);
  rest = swap(rest, 'if (change->data.tp.oldtuple)', 'if (has_old)'); rest = swap(rest, 'if (change->data.tp.newtuple)', 'if (has_new)');
  rest = swap(rest, 'uint32		tuplelen = ((HeapTuple) data)->t_len;', 'uint32		tuplelen;\n\n				memcpy(&tuplelen, data + offsetof(HeapTupleData, t_len), sizeof(uint32));');
  rest = swap(rest, '				Snapshot	oldsnap;\n', '				SnapshotData oldsnap;\n'); rest = swap(rest, '				oldsnap = (Snapshot) data;\n', '				memcpy(&oldsnap, data, sizeof(SnapshotData));\n').replaceAll('oldsnap->', 'oldsnap.');
  rest = swap(rest, 'memcpy(newsnap, data, size);', 'memcpy(newsnap, data, sizeof(SnapshotData));'); rest = swap(rest, 'newsnap->subxip = newsnap->xip + newsnap->xcnt;', 'newsnap->subxip = newsnap->xip + newsnap->xcnt;\n				memcpy(newsnap->xip, data + sizeof(SnapshotData), size - sizeof(SnapshotData));');
  // a row keeps the buffer that it was given
  for (const t of ['oldtuple', 'newtuple']) {
    rest = swap(rest, new RegExp(`(\\n\\t+)memcpy\\(change->data\\.tp\\.${t}, data,`), `$1HeapTupleHeader body = change->data.tp.${t}->t_data;$1$&`.replace('$1$&', '$&'));
    rest = swap(rest, new RegExp(`change->data\\.tp\\.${t}->t_data =\\s*\\(HeapTupleHeader\\) \\(\\(char \\*\\) change->data\\.tp\\.${t} \\+ HEAPTUPLESIZE\\);`), `change->data.tp.${t}->t_data = body;`);
  }
  if (/ondisk/.test(s.slice(0, at) + rest)) throw new Error('ondisk is still in use');
  return declare(s.slice(0, at) + rest, `extern void spilled_change_save(char *to, Size size, ReorderBufferChange *change);
extern Size spilled_change_size(char *from);
extern bool spilled_change_has_old(char *from);
extern bool spilled_change_has_new(char *from);
extern void spilled_change_load(ReorderBufferChange *change, char *from);`);
});

// WAL positions without page headers, record lengths and statistics are plain numbers like all other positions and sizes.
edit(path.join(out, 'src/backend/access/transam/xlog.c'), (s) => {
  s = swap(s, /uint64(\t\tCurrBytePos;\n\t)uint64(\t\tPrevBytePos;)/, 'XLogRecPtr$1XLogRecPtr$2');
  s = s.replace(/\buint64(\t+(?:startbytepos|endbytepos|prevbytepos|bytepos|current_bytepos|fullsegs|fullpages|bytesleft);)/g, 'XLogRecPtr$1').replace(/\(uint64 bytepos\)/g, '(XLogRecPtr bytepos)');
  s = swap(swap(s, 'static uint64 XLogRecPtrToBytePos(', 'static XLogRecPtr XLogRecPtrToBytePos('), 'static uint64\nXLogRecPtrToBytePos(', 'static XLogRecPtr\nXLogRecPtrToBytePos(');
  s = swap(s, /(\nXLogRecPtrToBytePos\([\s\S]*?)uint64(\t\tresult;)/, '$1XLogRecPtr$2');
  s = swap(swap(s, 'static uint64 cachedPage', 'static XLogRecPtr cachedPage'), 'CurrPos = MAXALIGN64(CurrPos);', 'CurrPos = MAXALIGN(CurrPos);');
  return swap(s, 'uint64 fpi_bytes,', 'Size fpi_bytes,');
});
edit(inc('access/xlog.h'), (s) => swap(s, 'uint64 fpi_bytes,', 'Size fpi_bytes,'));
edit(path.join(out, 'src/backend/access/transam/xloginsert.c'), (s) => swap(swap(s.replaceAll('uint64 *fpi_bytes', 'Size *fpi_bytes'), 'uint64\t\tfpi_bytes', 'Size\t\tfpi_bytes'), 'uint64\t\ttotal_len', 'Size\t\ttotal_len').replace('static uint64 mainrdata_len;', 'static Size mainrdata_len;'));
edit(inc('pgstat.h'), (s) => swap(s, /\buint64 bytes\)/g, 'PgStat_Counter bytes)').replace(/\tuint64(\t\tbytes\[IOOBJECT_NUM_TYPES\])/g, '\tPgStat_Counter$1'));
for (const f of ['pgstat_io', 'pgstat_backend']) edit(path.join(out, `src/backend/utils/activity/${f}.c`), (s) => s.replace(/uint64 bytes\)/g, 'PgStat_Counter bytes)'));

// Injection points are compiled in for the tests; `testing` is false in the package, so nothing of them is left there.
edit(inc('pg_config.h'), (s) => swap(s, '/* #undef USE_INJECTION_POINTS */', '#define USE_INJECTION_POINTS 1'));
edit(inc('utils/injection_point.h'), (s) => {
  s = swap(s, '#define INJECTION_POINT_LOAD(name) InjectionPointLoad(name)', 'extern const bool testing;\n#define INJECTION_POINT_LOAD(name) do { if (testing) InjectionPointLoad(name); } while (0)');
  s = swap(s, '#define INJECTION_POINT(name, arg) InjectionPointRun(name, arg)', '#define INJECTION_POINT(name, arg) do { if (testing) InjectionPointRun(name, arg); } while (0)');
  s = swap(s, '#define INJECTION_POINT_CACHED(name, arg) InjectionPointCached(name, arg)', '#define INJECTION_POINT_CACHED(name, arg) do { if (testing) InjectionPointCached(name, arg); } while (0)');
  return swap(s, '#define IS_INJECTION_POINT_ATTACHED(name) IsInjectionPointAttached(name)', '#define IS_INJECTION_POINT_ATTACHED(name) (testing && IsInjectionPointAttached(name))');
});
edit(path.join(out, 'src/backend/utils/misc/injection_point.c'), (s) => {
  s = swap(s, 'InjectionPointShmemRequest(void *arg)\n{\n', 'InjectionPointShmemRequest(void *arg)\n{\n\tif (!testing)\n\t\treturn;\n');
  return swap(s, 'InjectionPointShmemInit(void *arg)\n{\n', 'InjectionPointShmemInit(void *arg)\n{\n\tif (!testing)\n\t\treturn;\n');
});

// The folders that the configured tree would be installed in turn into the usual ones.
const prefix = /PGBINDIR "(.*)\/bin"/.exec(fs.readFileSync(path.join(out, 'src/port/pg_config_paths.h'), 'utf8'))[1];
for (const f of ['src/port/pg_config_paths.h', 'src/include/pg_config.h']) edit(path.join(out, f), (s) => s.replaceAll(prefix, '/usr/local/pgsql'));
edit(inc('pg_config.h'), (s) => swap(s, /#define CONFIGURE_ARGS .*/, `#define CONFIGURE_ARGS " '--with-ssl=openssl' '--with-lz4' '--with-zstd' '--without-readline'"`));

// Error reports name the line of the original file.
fs.writeFileSync(path.join(out, 'lines.json'), JSON.stringify(Object.fromEntries([...originals].map(([f, s]) => [path.relative(out, f), movedLines(s, fs.readFileSync(f, 'utf8'))]).filter(([, m]) => m.length))));
