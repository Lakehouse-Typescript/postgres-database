# How the port works

[Project overview](../README.md) · [Quick start](../README.md#quick-start) · [CLI](../README.md#command-line) · [Features](../FEATURES.md) · [Guide](usage.md)

[Steps](#steps) · [How C values look](#how-c-values-look) · [Fast paths](#fast-paths) · [Compiled expressions](#compiled-expressions) · [Processes](#processes) · [The built engine](#the-built-engine) · [Finding out more](#finding-out-more)

The server is a translation of the C sources of PostgreSQL 19 (tag `REL_19_0`)
into typed TypeScript, made by the tools in `tools/port` and running on a runtime
written by hand. File names, function names and comments are those of the original,
so its documentation and its source tree are the best guide to this code.

## Steps

```sh
git clone --depth 1 -b REL_19_0 https://github.com/postgres/postgres pgsrc
# build-port: a configured and built tree (--without-icu --without-readline …), for the generated headers
node tools/port/prepare.mjs pgsrc build-port portsrc      # a patched copy of the sources
node tools/port/extract.mjs portsrc ./extract ast         # typed syntax trees as JSON, with extract.cpp and clang
node tools/port/emit.ts portsrc ast .                     # src/backend, src/common, src/include, …
npm run check && npm run build
```

| Tool | What it does |
|---|---|
| `prepare.mjs` | Patches the C sources: thread-per-process start, hooks of the embedded engine, places where C relies on addresses |
| `extract.cpp` | clang tool that writes one JSON file per C file |
| `config.ts` | Decisions per struct, typedef and function: which structs are views, which integers are bigint, hand-written replacements |
| `program.ts` | Reads all JSON files, resolves names, sorts types into kinds |
| `expr.ts`, `stmt.ts`, `emit.ts` | Write expressions, statements and modules |
| `fast.ts` | Hand-written bodies for the functions that run most often |

Make changes in the generator or `config.ts` and regenerate the output. `src/runtime`,
`src/engine`, `src/node`, `src/embed`, `src/client`, `src/initdb` and `src/test` are
written by hand.

Functions of other libraries are declared in `tools/port/include` and written in
`src/runtime`: TLS, LZ4, zstd, gzip and ICU. The collations themselves are in
`src/icu`, a port of that part of ICU 76.1, and their data in
`share/postgresql/icu.bin`:

```sh
node tools/icu.mjs icudt76l.dat icu4c/source      # data and sources from the ICU release
```

Upper and lower case come from PostgreSQL's own Unicode tables, with the special rules
of Turkish, Azerbaijani, Lithuanian, Greek, Armenian and Dutch in `src/runtime/icu.ts`.

## How C values look

| C | TypeScript |
|---|---|
| integers up to 32 bits, enums, floats | number |
| `int64`, `uint64`, timestamps, money | bigint |
| `size_t`, WAL positions and other counters | number |
| `char *`, `void *` | `Ptr`, a memory and an offset; immutable |
| pointer to numbers | typed array |
| structs that live in pages, tuples or shared memory | view classes: accessors over bytes |
| other structs | classes with fields; `$copy` and `$clear` stand for assignment and memset |
| pointer to a field | an array of one element; from then on the field's value lives in it (`fieldBox`) |
| union whose members share one word | a class with one field `$v` and an accessor per member (`ONE_VALUE`) |
| `Datum` | number, bigint or pointer, by type |
| function pointers | functions; in shared memory an index |
| global variables | `export let x` with a setter `set_x` |
| `ereport(ERROR)` | `throw`; `PG_TRY` is `try`, with the error stack kept in step |

A local pointer that moves is split in two: `name$` holds the array or memory and `name`
the index. `PAIRS` does the same for fields such as `NumericVar.digits`. `LINKS` are
pointers from bytes to other private memory, kept in a list beside those bytes, such
as the chains of a hash table.

A view stays valid as long as its memory. Shared memory is one `SharedArrayBuffer`;
pointers in it are positions, and pointers to private memory are kept beside it.

## Fast paths

`tools/port/fast.ts` has functions written by hand. An entry gives the module, the
function and either `body`, which takes the place of the translated body, or `first`,
which goes in front of it: a check for the common case that returns early, with the
translation behind it for everything else. `{{Struct.field}}` becomes the offset of a
field and `{{Struct}}` a size, so these bodies follow the C declarations. `PATCHES` in
`config.ts` changes individual passages. The generator highlights entries that need an update.

The larger ones are in `src/runtime`: `tuple.ts` (forming tuples), `number.ts` and
`sums.ts` (numeric), `clock.ts` (dates and times), `text.ts`, `hash.ts` and `sort.ts`.

`scan.ts` is the loop of a sequential scan, `chains.ts` the table of a hash join, `groups.ts`
the table of groups, `tuplesort.ts` the sort in memory. They follow the C algorithms step
by step, so rows come out in the same order and memory limits apply at the same point.

What makes generated code fast in V8:

- Fields start with a value of their final type, and a struct is filled field by field.
- Variables are declared where they are first set.
- Overflow checks are plain comparisons of the result with its 32-bit form.
- Buffers that a function needs on every call are kept between calls (`KEPT_LOCALS`).
- An array with room for all 1600 columns is made as long as the row is wide.
- Single numbers in memory are read with `readU32` and its relatives, text is copied with
  `copyText`, which leaves the list of pointers in memory alone.
- A function stays below 60 KB of bytecode. `ACTIONS` splits the SQL parser's rules
  into functions of 64 rules each.

## Compiled expressions

PostgreSQL turns expressions that run often into machine code with LLVM. Here they become
JavaScript. `compile.ts` counts how often an expression runs, and after 1000 times writes
one function for it: common operators as plain JavaScript operators, everything else as
the call that the interpreter would make. `reader.ts` does the same for taking the columns
out of a table's rows, `writer.ts` for putting them together.

The environment variable `POSTGRES_COMPILE_AFTER` sets the number of runs. With 1 every
expression is compiled at once, which the regression tests are run with too. With 0
expressions stay interpreted, which helps to tell the two apart. Pages that restrict dynamic code generation
run every expression through the interpreter.

## Processes

A server is one Node.js process. Its main thread owns the sockets, and every server
process of PostgreSQL is a worker thread with an engine of its own. Signals, latches
and semaphores are `Atomics` on a shared process table. File access is synchronous. A row of that
table gives up its process number before it is free, and rows are taken in turn, so late news about a
process that ended stays with that process.
A thread that has finished puts its engine back to its first state and waits for the
next connection, so later sessions start with compiled code. `tools/split.ts` writes
the function that does this: it gives every module variable its first value again.

The embedded database is one engine without threads. `src/engine/session.ts` starts
the single-user backend with a protocol connection in place of the terminal, and
leaves the main loop whenever there is nothing more to read.

## The built engine

`tools/build.ts` bundles the engine and `tools/split.ts` cuts the bundle into parts
that load when a function in them is first called: `engine-0.mjs` has what the
background processes use, `engine-1.mjs` what ordinary sessions use, the others the
rest by subject. A background process so needs 20 MB of heap. Which function goes
where comes from `tools/parts.txt`, a list of the functions that ran in a recorded
workload; `tools/profile/run.sh` records a new one. Any list gives a correct engine.
In the browser all parts are fetched at the start.

## Finding out more

- `SHOW=1` prints errors of JavaScript with their stack, `TRACE=1` every error raised.
- `kill -USR2` makes a test server print the stacks of all its threads.
- `node tools/build.ts --test` adds the C functions the regression tests need;
  `--plain` keeps the names in stack traces, `--report` lists what each part has.
- `pg_ctl kill -D FOLDER SIGNALNAME PID` reaches a single server process.
