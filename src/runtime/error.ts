// Errors: ereport, elog and PG_TRY as JavaScript exceptions.
//
// elog.c keeps the error data on its own stack. What is thrown is only a signal
// that unwinds to the nearest PG_CATCH or main loop.
import { max_stack_depth } from '../backend/utils/misc/stack_depth.ts';
import { errstart, errfinish, errmsg_internal, errmsg, errcode, errhint, errdetail_internal, errsave_start, errsave_finish, error_context_stack, set_error_context_stack } from '../backend/utils/error/elog.ts';
import { $, type Ptr } from './c.ts';

/** Thrown after errfinish has recorded an error. */
export class PgThrow extends Error { constructor() { super('PostgreSQL error'); this.name = 'PgThrow'; } }
/** What is thrown for every error; the report itself is in errordata. */
const thrown = new PgThrow();
/** Thrown by exit() to leave a backend that runs inside another program. */
export class ProcExit extends Error { code: number; constructor(code: number) { super(`exit ${code}`); this.name = 'ProcExit'; this.code = code; } }
let exiting: ProcExit | null = null;
export function throwExit(code: number): never { exiting = new ProcExit(code); throw exiting; }
/** Forget an exit, before the same instance starts over. */
export function clearExit(): void { exiting = null; }

/** For debugging: print where every error comes from. */
let traceErrors = false;
export function setTraceErrors(v: boolean): void { traceErrors = v; }
const trace = (level: number): void => { if (traceErrors && level >= 21) console.error(new Error('raised').stack); };

const text = (s: string | undefined): Ptr => (s ? $(s) : null);
/** File, line and function are those of the C source, like in the reports of Postgres itself. */
export function ereport(level: number, file?: string, line = 0, fn?: string): ((...parts: any[]) => any) | null { trace(level); return errstart(level, null) ? (..._parts) => { errfinish(text(file), line, text(fn)); return thrown; } : null; }
export function elog(level: number, file?: string, line = 0, fn?: string): ((fmt: string | Ptr, ...args: any[]) => any) | null { trace(level); return errstart(level, null) ? (fmt, ...args) => { errmsg_internal(fmt, ...args); errfinish(text(file), line, text(fn)); return thrown; } : null; }
/** Reports into an ErrorSaveContext when there is one, else throws. */
export function errsave(context: any, file?: string, line = 0, fn?: string): ((...parts: any[]) => void) | null { return errsave_start(context, null) ? (..._parts) => errsave_finish(context, text(file), line, text(fn)) : null; }

/** Only tells whether somebody catches errors. */
export let PG_exception_stack: any = null;
export function set_PG_exception_stack(v: any): any { return (PG_exception_stack = v); }
export function siglongjmp(_buf: any, _val: number): never { throw thrown; }
export function rethrow(): Error { return exiting ?? thrown; }

type Saved = { context: any; stack: any };
const handler: any = [];
export function tryStart(): Saved { const s = { context: error_context_stack, stack: PG_exception_stack }; set_PG_exception_stack(handler); return s; }
export function tryEnd(s: Saved): void { set_PG_exception_stack(s.stack); set_error_context_stack(s.context); }
/** Start of a PG_CATCH block. */
export function catchError(e: unknown, s: Saved): void { if (exiting) throw exiting; tryEnd(s); record(e); }
/** Start of a PG_FINALLY block, which runs with or without an error. */
export function finallyError(s: Saved): void { if (exiting) throw exiting; tryEnd(s); }
/** Start of the recovery code of a main loop. */
export function caughtInMain(e: unknown): void { if (exiting) throw exiting; if (e === idle) throw e; record(e); }
/** What an embedded session throws to leave the main loop. */
let idle: Error | null = null;
export function setIdle(e: Error): void { idle = e; }

export let showInternalErrors = false;
export function setShowInternalErrors(v: boolean): void { showInternalErrors = v; }
/** Errors of the JavaScript engine become PostgreSQL errors, so sessions survive them. */
function record(e: any): void {
  if (e instanceof PgThrow) return;
  const deep = e instanceof RangeError && /call stack/i.test(e.message);
  if (!deep && showInternalErrors) console.error(e);
  try {
    set_PG_exception_stack(PG_exception_stack ?? handler);
    if (deep) ereport(21)!(errcode(16777477), errmsg('stack depth limit exceeded'), errhint('Increase the configuration parameter "max_stack_depth" (currently %dkB), after ensuring the platform\'s stack depth limit is adequate.', max_stack_depth));
    else ereport(21)!(errcode(2600), errmsg_internal('internal error: %s', String(e?.message ?? e)), errdetail_internal('%s', String(e?.stack ?? '').split('\n').slice(1, 6).map((l) => l.trim()).join('\n')));
  } catch (x) { if (!(x instanceof PgThrow)) throw x; }
}
