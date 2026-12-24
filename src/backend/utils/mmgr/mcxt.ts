// mcxt.c
//   POSTGRES memory context management code.
//
// This module handles context management operations that are independent
// of the particular kind of context being operated on.  It calls
// context-type-specific operations via the function pointers in a
// context's MemoryContextMethods struct.
//
// A note about Valgrind support: when USE_VALGRIND is defined, we provide
// support for memory leak tracking at the allocation-unit level.  Valgrind
// does leak detection by tracking allocated "chunks", which can be grouped
// into "pools".  The "chunk" terminology is overloaded, since we use that
// word for our allocation units, and it's sometimes important to distinguish
// those from the Valgrind objects that describe them.  To reduce confusion,
// let's use the terms "vchunk" and "vpool" for the Valgrind objects.
//
// We use a separate vpool for each memory context.  The context-type-specific
// code is responsible for creating and deleting the vpools, and also for
// creating vchunks to cover its management data structures such as block
// headers.  (There must be a vchunk that includes every pointer we want
// Valgrind to consider for leak-tracking purposes.)  This module creates
// and deletes the vchunks that cover the caller-visible allocated chunks.
// However, the context-type-specific code must handle cleaning up those
// vchunks too during memory context reset operations.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/mmgr/mcxt.c
import { errcode, errdetail, errhidecontext, errhidestmt, errmsg, errmsg_internal } from '../error/elog.ts';
import { MyProcPid, set_InterruptPending, set_LogMemoryContextPending } from '../init/globals.ts';
import { pg_mbcliplen } from '../mb/mbutils.ts';
import { pg_add_size_overflow, pg_mul_size_overflow } from '../../../include/common/int.inline.ts';
import { MemoryContextCounters, MemoryContextMethods } from '../../../include/nodes/memnodes.ts';
import { MEMORY_CONTEXT_METHODID_MASK } from '../../../include/utils/memutils_internal.ts';
import { MCXT_ALLOC_NO_OOM } from '../../../include/utils/palloc.ts';
import { $, Mem, Ptr, arrAt, asArr, copyText, memOf, memcpy, newBytes, offOf, onLoad, ptrTo, scalarBox, structArray, toBytes, toInt8, typed } from '../../../runtime/c.ts';
import { elog, ereport, finallyError, tryStart } from '../../../runtime/error.ts';
import { strcat, strcmp, strcpy, strlen, strnlen } from '../../../runtime/libc.ts';
import { AlignedAllocFree, AlignedAllocGetChunkContext, AlignedAllocGetChunkSpace, AlignedAllocRealloc, AllocSetAlloc, AllocSetContextCreateInternal, AllocSetDelete, AllocSetFree, AllocSetGetChunkContext, AllocSetGetChunkSpace, AllocSetIsEmpty, AllocSetRealloc, AllocSetReset, AllocSetStats, BumpAlloc, BumpDelete, BumpFree, BumpGetChunkContext, BumpGetChunkSpace, BumpIsEmpty, BumpRealloc, BumpReset, BumpStats, GenerationAlloc, GenerationDelete, GenerationFree, GenerationGetChunkContext, GenerationGetChunkSpace, GenerationIsEmpty, GenerationRealloc, GenerationReset, GenerationStats, MemoryContextAlloc, SlabAlloc, SlabDelete, SlabFree, SlabGetChunkContext, SlabGetChunkSpace, SlabIsEmpty, SlabRealloc, SlabReset, SlabStats, palloc } from '../../../runtime/memory.ts';
import { pg_fprintf, stderr } from '../../../runtime/stdio.ts';
import { stack_is_too_deep } from '../../../runtime/sys.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { NodeTag } from '../../../include/nodes/nodes.ts';
import type { MemoryContextMethodID } from '../../../include/utils/memutils_internal.ts';
import type { MemoryContextCallback } from '../../../include/utils/palloc.ts';

/** For error reports. */
const $c = 'mcxt.c';

// GLOBAL MEMORY                               *
export let mcxt_methods: MemoryContextMethods[] = null;
onLoad(() => { mcxt_methods = structArray(MemoryContextMethods, 16, [{ free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { alloc: AllocSetAlloc, free_p: AllocSetFree, realloc: AllocSetRealloc, reset: AllocSetReset, delete_context: AllocSetDelete, get_chunk_context: AllocSetGetChunkContext, get_chunk_space: AllocSetGetChunkSpace, is_empty: AllocSetIsEmpty, stats: AllocSetStats }, { alloc: GenerationAlloc, free_p: GenerationFree, realloc: GenerationRealloc, reset: GenerationReset, delete_context: GenerationDelete, get_chunk_context: GenerationGetChunkContext, get_chunk_space: GenerationGetChunkSpace, is_empty: GenerationIsEmpty, stats: GenerationStats }, { alloc: SlabAlloc, free_p: SlabFree, realloc: SlabRealloc, reset: SlabReset, delete_context: SlabDelete, get_chunk_context: SlabGetChunkContext, get_chunk_space: SlabGetChunkSpace, is_empty: SlabIsEmpty, stats: SlabStats }, { alloc: null, free_p: AlignedAllocFree, realloc: AlignedAllocRealloc, reset: null, delete_context: null, get_chunk_context: AlignedAllocGetChunkContext, get_chunk_space: AlignedAllocGetChunkSpace, is_empty: null, stats: null }, { alloc: BumpAlloc, free_p: BumpFree, realloc: BumpRealloc, reset: BumpReset, delete_context: BumpDelete, get_chunk_context: BumpGetChunkContext, get_chunk_space: BumpGetChunkSpace, is_empty: BumpIsEmpty, stats: BumpStats }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }, { free_p: BogusFree, realloc: BogusRealloc, get_chunk_context: BogusGetChunkContext, get_chunk_space: BogusGetChunkSpace }]); });

// aset.c
// generation.c
// slab.c
// alignedalloc.c
// not required
// not required
// not required
// not required
// not required
// bump.c
// Reserved and unused IDs should have dummy entries here.  This allows us
// to fail cleanly if a bogus pointer is passed to pfree or the like.  It
// seems sufficient to provide routines for the methods that might get
// invoked from inspection of a chunk (see MCXT_METHOD calls below).
// CurrentMemoryContext
//   Default memory context for allocations.
export let CurrentMemoryContext: MemoryContextData = null;
export function set_CurrentMemoryContext(v: MemoryContextData): MemoryContextData { return (CurrentMemoryContext = v); }

// Standard top-level contexts. For a description of the purpose of each
// of these contexts, refer to src/backend/utils/mmgr/README
export let TopMemoryContext: MemoryContextData = null;
export function set_TopMemoryContext(v: MemoryContextData): MemoryContextData { return (TopMemoryContext = v); }

export let ErrorContext: MemoryContextData = null;
export function set_ErrorContext(v: MemoryContextData): MemoryContextData { return (ErrorContext = v); }

export let PostmasterContext: MemoryContextData = null;
export function set_PostmasterContext(v: MemoryContextData): MemoryContextData { return (PostmasterContext = v); }

export let CacheMemoryContext: MemoryContextData = null;
export function set_CacheMemoryContext(v: MemoryContextData): MemoryContextData { return (CacheMemoryContext = v); }

export let MessageContext: MemoryContextData = null;
export function set_MessageContext(v: MemoryContextData): MemoryContextData { return (MessageContext = v); }

export let TopTransactionContext: MemoryContextData = null;
export function set_TopTransactionContext(v: MemoryContextData): MemoryContextData { return (TopTransactionContext = v); }

export let CurTransactionContext: MemoryContextData = null;
export function set_CurTransactionContext(v: MemoryContextData): MemoryContextData { return (CurTransactionContext = v); }

// This is a transient link to the active portal's memory context:
export let PortalContext: MemoryContextData = null;
export function set_PortalContext(v: MemoryContextData): MemoryContextData { return (PortalContext = v); }

// Is memory context logging currently in progress?
export let LogMemoryContextInProgress: boolean = false;
export function set_LogMemoryContextInProgress(v: boolean): boolean { return (LogMemoryContextInProgress = v); }

// You should not do memory allocations within a critical section, because
// an out-of-memory error will be escalated to a PANIC. To enforce that
// rule, the allocation functions Assert that.

// Call the given function in the MemoryContextMethods for the memory context
// type that 'pointer' belongs to.

/**
 * GetMemoryChunkMethodID
 *   Return the MemoryContextMethodID from the uint64 chunk header which
 *   directly precedes 'pointer'.
 */
export function GetMemoryChunkMethodID(pointer: any): MemoryContextMethodID {
  let header: bigint = 0n;
  // Try to detect bogus pointers handed to us, poorly though we can.
  // Presumably, a pointer that isn't MAXALIGNED isn't pointing at an
  // allocated chunk.
  // Allow access to the uint64 header
  header = arrAt(toBytes(pointer).$add(-8), "u64")[0];
  // Disallow access to the uint64 header
  return Number(BigInt.asUintN(32, header & 15n));
}

/**
 * GetMemoryChunkHeader
 *   Return the uint64 chunk header which directly precedes 'pointer'.
 *
 * This is only used after GetMemoryChunkMethodID, so no need for error checks.
 */
export function GetMemoryChunkHeader(pointer: any): bigint {
  let header: bigint = 0n;
  // Allow access to the uint64 header
  header = arrAt(toBytes(pointer).$add(-8), "u64")[0];
  // Disallow access to the uint64 header
  return header;
}

/**
 * MemoryContextTraverseNext
 *   Helper function to traverse all descendants of a memory context
 *   without recursion.
 *
 * Recursion could lead to out-of-stack errors with deep context hierarchies,
 * which would be unpleasant in error cleanup code paths.
 *
 * To process 'context' and all its descendants, use a loop like this:
 *
 *     <process 'context'>
 *     for (MemoryContext curr = context->firstchild;
 *          curr != NULL;
 *          curr = MemoryContextTraverseNext(curr, context))
 *     {
 *         <process 'curr'>
 *     }
 *
 * This visits all the contexts in pre-order, that is a node is visited
 * before its children.
 */
export function MemoryContextTraverseNext(curr: MemoryContextData, top: MemoryContextData): MemoryContextData {
  // After processing a node, traverse to its first child if any
  if (curr.firstchild !== null) {
    return curr.firstchild;
  }
  // After processing a childless node, traverse to its next sibling if
  // there is one.  If there isn't, traverse back up to the parent (which
  // has already been visited, and now so have all its descendants).  We're
  // done if that is "top", otherwise traverse to its next sibling if any,
  // otherwise repeat moving up.
  while (curr.nextchild === null) {
    curr = curr.parent;
    if (curr === top) {
      return null;
    }
  }
  return curr.nextchild;
}

/**
 * Support routines to trap use of invalid memory context method IDs
 * (from calling pfree or the like on a bogus pointer).  As a possible
 * aid in debugging, we report the header word along with the pointer
 * address (if we got here, there must be an accessible header word).
 */
export function BogusFree(pointer: any): void {
  throw elog(21, $c, 311, 'BogusFree')("pfree called with invalid pointer %p (header 0x%016lx)", pointer, GetMemoryChunkHeader(pointer));
}

export function BogusRealloc(pointer: any, size: number, flags: number): any {
  throw elog(21, $c, 318, 'BogusRealloc')("repalloc called with invalid pointer %p (header 0x%016lx)", pointer, GetMemoryChunkHeader(pointer));
  return null; // keep compiler quiet
}

export function BogusGetChunkContext(pointer: any): MemoryContextData {
  throw elog(21, $c, 326, 'BogusGetChunkContext')("GetMemoryChunkContext called with invalid pointer %p (header 0x%016lx)", pointer, GetMemoryChunkHeader(pointer));
  return null; // keep compiler quiet
}

export function BogusGetChunkSpace(pointer: any): number {
  throw elog(21, $c, 334, 'BogusGetChunkSpace')("GetMemoryChunkSpace called with invalid pointer %p (header 0x%016lx)", pointer, GetMemoryChunkHeader(pointer));
  return 0; // keep compiler quiet
}

// EXPORTED ROUTINES                             *

/**
 * MemoryContextInit
 *   Start up the memory-context subsystem.
 *
 * This must be called before creating contexts or allocating memory in
 * contexts.  TopMemoryContext and ErrorContext are initialized here;
 * other contexts must be created afterwards.
 *
 * In normal multi-backend operation, this is called once during
 * postmaster startup, and not at all by individual backend startup
 * (since the backends inherit an already-initialized context subsystem
 * by virtue of being forked off the postmaster).  But in an EXEC_BACKEND
 * build, each process must do this for itself.
 *
 * In a standalone backend this must be called during backend startup.
 */
export function MemoryContextInit(): void {
  // First, initialize TopMemoryContext, which is the parent of all others.
  TopMemoryContext = AllocSetContextCreateInternal(null, $("TopMemoryContext"), 0, 8192, 8388608);
  // Not having any other place to point CurrentMemoryContext, make it point
  // to TopMemoryContext.  Caller should change this soon!
  CurrentMemoryContext = TopMemoryContext;
  // Initialize ErrorContext as an AllocSetContext with slow growth rate ---
  // we don't really expect much to be allocated in it. More to the point,
  // require it to contain at least 8K at all times. This is the only case
  // where retained memory in a context is *essential* --- we want to be
  // sure ErrorContext still has some memory even if we've run out
  // elsewhere! Also, allow allocations in ErrorContext within a critical
  // section. Otherwise a PANIC will cause an assertion failure in the error
  // reporting code, before printing out the real cause of the failure.
  //
  // This should be the last step in this function, as elog.c assumes memory
  // management works once ErrorContext is non-null.
  ErrorContext = AllocSetContextCreateInternal(TopMemoryContext, $("ErrorContext"), 8192, 8192, 8192);
  MemoryContextAllowInCriticalSection(ErrorContext, true);
}

/**
 * MemoryContextReset
 *   Release all space allocated within a context and delete all its
 *   descendant contexts (but not the named context itself).
 */
export function MemoryContextReset(context: MemoryContextData): void {
  // save a function call in common case where there are no children
  if (context.firstchild !== null) {
    MemoryContextDeleteChildren(context);
  }
  // save a function call if no pallocs since startup or last reset
  if (!context.isReset) {
    MemoryContextResetOnly(context);
  }
}

/**
 * MemoryContextResetOnly
 *   Release all space allocated within a context.
 *   Nothing is done to the context's descendant contexts.
 */
export function MemoryContextResetOnly(context: MemoryContextData): void {
  // Nothing to do if no pallocs since startup or last reset
  if (!context.isReset) {
    MemoryContextCallResetCallbacks(context);
    // If context->ident points into the context's memory, it will become
    // a dangling pointer.  We could prevent that by setting it to NULL
    // here, but that would break valid coding patterns that keep the
    // ident elsewhere, e.g. in a parent context.  So for now we assume
    // the programmer got it right.
    context.methods.reset(context);
    context.isReset = true;
  }
}

/**
 * MemoryContextResetChildren
 *   Release all space allocated within a context's descendants,
 *   but don't delete the contexts themselves.  The named context
 *   itself is not touched.
 */
export function MemoryContextResetChildren(context: MemoryContextData): void {
  for (let curr: MemoryContextData = context.firstchild; curr !== null; curr = MemoryContextTraverseNext(curr, context)) {
    MemoryContextResetOnly(curr);
  }
}

/**
 * MemoryContextDelete
 *   Delete a context and its descendants, and release all space
 *   allocated therein.
 *
 * The type-specific delete routine removes all storage for the context,
 * but we have to deal with descendant nodes here.
 */
export function MemoryContextDelete(context: MemoryContextData): void {
  let curr: MemoryContextData = null;
  // Delete subcontexts from the bottom up.
  //
  // Note: Do not use recursion here.  A "stack depth limit exceeded" error
  // would be unpleasant if we're already in the process of cleaning up from
  // transaction abort.  We also cannot use MemoryContextTraverseNext() here
  // because we modify the tree as we go.
  curr = context;
  for (;;) {
    let parent: MemoryContextData = null;
    // Descend down until we find a leaf context with no children
    while (curr.firstchild !== null) {
      curr = curr.firstchild;
    }
    // We're now at a leaf with no children. Free it and continue from the
    // parent.  Or if this was the original node, we're all done.
    parent = curr.parent;
    MemoryContextDeleteOnly(curr);
    if (curr === context) {
      break;
    }
    curr = parent;
  }
}

/**
 * Subroutine of MemoryContextDelete,
 * to delete a context that has no children.
 * We must also delink the context from its parent, if it has one.
 */
export function MemoryContextDeleteOnly(context: MemoryContextData): void {
  // We had better not be deleting TopMemoryContext ...
  // And not CurrentMemoryContext, either
  // All the children should've been deleted already
  // It's not entirely clear whether 'tis better to do this before or after
  // delinking the context; but an error in a callback will likely result in
  // leaking the whole context (if it's not a root context) if we do it
  // after, so let's do it before.
  MemoryContextCallResetCallbacks(context);
  // We delink the context from its parent before deleting it, so that if
  // there's an error we won't have deleted/busted contexts still attached
  // to the context tree.  Better a leak than a crash.
  MemoryContextSetParent(context, null);
  // Also reset the context's ident pointer, in case it points into the
  // context.  This would only matter if someone tries to get stats on the
  // (already unlinked) context, which is unlikely, but let's be safe.
  context.ident = null;
  context.methods.delete_context(context);
}

/**
 * MemoryContextDeleteChildren
 *   Delete all the descendants of the named context and release all
 *   space allocated therein.  The named context itself is not touched.
 */
export function MemoryContextDeleteChildren(context: MemoryContextData): void {
  // MemoryContextDelete will delink the child from me, so just iterate as
  // long as there is a child.
  while (context.firstchild !== null) {
    MemoryContextDelete(context.firstchild);
  }
}

/**
 * MemoryContextRegisterResetCallback
 *   Register a function to be called before next context reset/delete.
 *   Such callbacks will be called in reverse order of registration.
 *
 * The caller is responsible for allocating a MemoryContextCallback struct
 * to hold the info about this callback request, and for filling in the
 * "func" and "arg" fields in the struct to show what function to call with
 * what argument.  Typically the callback struct should be allocated within
 * the specified context, since that means it will automatically be freed
 * when no longer needed.
 *
 * Note that callers can assume this cannot fail.
 */
export function MemoryContextRegisterResetCallback(context: MemoryContextData, cb: MemoryContextCallback): void {
  // Push onto head so this will be called before older registrants.
  cb.next = context.reset_cbs;
  context.reset_cbs = cb;
  // Mark the context as non-reset (it probably is already).
  context.isReset = false;
}

/**
 * MemoryContextUnregisterResetCallback
 *   Undo the effects of MemoryContextRegisterResetCallback.
 *
 * This can be used if a callback's effects are no longer required
 * at some point before the context has been reset/deleted.  It is the
 * caller's responsibility to pfree the callback struct (if needed).
 *
 * An assertion failure occurs if the callback was not registered.
 * We could alternatively define that case as a no-op, but that seems too
 * likely to mask programming errors such as passing the wrong context.
 */
export function MemoryContextUnregisterResetCallback(context: MemoryContextData, cb: MemoryContextCallback): void {
  let prev: MemoryContextCallback = null;
  let cur: MemoryContextCallback = null;
  for (prev = null, cur = context.reset_cbs; cur !== null; prev = cur, cur = cur.next) {
    if (cur !== cb) {
      continue;
    }
    if (prev) {
      prev.next = cur.next;
    } else {
      context.reset_cbs = cur.next;
    }
    return;
  }
}

/**
 * MemoryContextCallResetCallbacks
 *   Internal function to call all registered callbacks for context.
 */
export function MemoryContextCallResetCallbacks(context: MemoryContextData): void {
  let cb: MemoryContextCallback = null;
  // We pop each callback from the list before calling.  That way, if an
  // error occurs inside the callback, we won't try to call it a second time
  // in the likely event that we reset or delete the context later.
  while ((cb = context.reset_cbs) !== null) {
    context.reset_cbs = cb.next;
    cb.func(cb.arg);
  }
}

/**
 * MemoryContextSetIdentifier
 *   Set the identifier string for a memory context.
 *
 * An identifier can be provided to help distinguish among different contexts
 * of the same kind in memory context stats dumps.  The identifier string
 * must live at least as long as the context it is for; typically it is
 * allocated inside that context, so that it automatically goes away on
 * context deletion.  Pass id = NULL to forget any old identifier.
 */
export function MemoryContextSetIdentifier(context: MemoryContextData, id: Ptr): void {
  context.ident = id;
}

/**
 * MemoryContextSetParent
 *   Change a context to belong to a new parent (or no parent).
 *
 * We provide this as an API function because it is sometimes useful to
 * change a context's lifespan after creation.  For example, a context
 * might be created underneath a transient context, filled with data,
 * and then reparented underneath CacheMemoryContext to make it long-lived.
 * In this way no special effort is needed to get rid of the context in case
 * a failure occurs before its contents are completely set up.
 *
 * Callers often assume that this function cannot fail, so don't put any
 * elog(ERROR) calls in it.
 *
 * A possible caller error is to reparent a context under itself, creating
 * a loop in the context graph.  We assert here that context != new_parent,
 * but checking for multi-level loops seems more trouble than it's worth.
 */
export function MemoryContextSetParent(context: MemoryContextData, new_parent: MemoryContextData): void {
  // Fast path if it's got correct parent already
  if (new_parent === context.parent) {
    return;
  }
  // Delink from existing parent, if any
  if (context.parent) {
    const parent: MemoryContextData = context.parent;
    if (context.prevchild !== null) {
      context.prevchild.nextchild = context.nextchild;
    } else {
      parent.firstchild = context.nextchild;
    }
    if (context.nextchild !== null) {
      context.nextchild.prevchild = context.prevchild;
    }
  }
  // And relink
  if (new_parent) {
    context.parent = new_parent;
    context.prevchild = null;
    context.nextchild = new_parent.firstchild;
    if (new_parent.firstchild !== null) {
      new_parent.firstchild.prevchild = context;
    }
    new_parent.firstchild = context;
  } else {
    context.parent = null;
    context.prevchild = null;
    context.nextchild = null;
  }
}

/**
 * MemoryContextAllowInCriticalSection
 *   Allow/disallow allocations in this memory context within a critical
 *   section.
 *
 * Normally, memory allocations are not allowed within a critical section,
 * because a failure would lead to PANIC.  There are a few exceptions to
 * that, like allocations related to debugging code that is not supposed to
 * be enabled in production.  This function can be used to exempt specific
 * memory contexts from the assertion in palloc().
 */
export function MemoryContextAllowInCriticalSection(context: MemoryContextData, allow: boolean): void {
  context.allowInCritSection = allow;
}

// GetMemoryChunkContext
//   Given a currently-allocated chunk, determine the MemoryContext that
//   the chunk belongs to.

// GetMemoryChunkSpace
//   Given a currently-allocated chunk, determine the total space
//   it occupies (including all memory-allocation overhead).
//
// This is useful for measuring the total space occupied by a set of
// allocated chunks.

/**
 * MemoryContextGetParent
 *   Get the parent context (if any) of the specified context
 */
export function MemoryContextGetParent(context: MemoryContextData): MemoryContextData {
  return context.parent;
}

/**
 * MemoryContextIsEmpty
 *   Is a memory context empty of any allocated space?
 */
export function MemoryContextIsEmpty(context: MemoryContextData): boolean {
  // For now, we consider a memory context nonempty if it has any children;
  // perhaps this should be changed later.
  if (context.firstchild !== null) {
    return false;
  }
  // Otherwise use the type-specific inquiry
  return context.methods.is_empty(context);
}

// Find the memory allocated to blocks for this memory context. If recurse is
// true, also include children.

/**
 * Return the memory consumption statistics about the given context and its
 * children.
 */
export function MemoryContextMemConsumed(context: MemoryContextData, consumed: MemoryContextCounters): void {
  consumed.$zero();
  // Examine the context itself
  context.methods.stats(context, null, null, consumed, false);
  // Examine children, using iteration not recursion
  for (let curr: MemoryContextData = context.firstchild; curr !== null; curr = MemoryContextTraverseNext(curr, context)) {
    curr.methods.stats(curr, null, null, consumed, false);
  }
}

/**
 * MemoryContextStats
 *   Print statistics about the named context and all its descendants.
 *
 * This is just a debugging utility, so it's not very fancy.  However, we do
 * make some effort to summarize when the output would otherwise be very long.
 * The statistics are sent to stderr.
 */
export function MemoryContextStats(context: MemoryContextData): void {
  // Hard-wired limits are usually good enough
  MemoryContextStatsDetail(context, 100, 100, true);
}

/**
 * MemoryContextStatsDetail
 *
 * Entry point for use if you want to vary the number of child contexts shown.
 *
 * If print_to_stderr is true, print statistics about the memory contexts
 * with fprintf(stderr), otherwise use ereport().
 */
export function MemoryContextStatsDetail(context: MemoryContextData, max_level: number, max_children: number, print_to_stderr: boolean): void {
  const grand_totals = new MemoryContextCounters();
  MemoryContextStatsInternal(context, 1, max_level, max_children, grand_totals, print_to_stderr);
  if (print_to_stderr) {
    pg_fprintf(stderr, "Grand total: %zu bytes in %zu blocks; %zu free (%zu chunks); %zu used\n", grand_totals.totalspace, grand_totals.nblocks, grand_totals.freespace, grand_totals.freechunks, grand_totals.totalspace - grand_totals.freespace);
  } else {
    // Use LOG_SERVER_ONLY to prevent the memory contexts from being sent
    // to the connected client.
    //
    // We don't buffer the information about all memory contexts in a
    // backend into StringInfo and log it as one message.  That would
    // require the buffer to be enlarged, risking an OOM as there could be
    // a large number of memory contexts in a backend.  Instead, we log
    // one message per memory context.
    ereport(16, $c, 910, 'MemoryContextStatsDetail')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("Grand total: %zu bytes in %zu blocks; %zu free (%zu chunks); %zu used", grand_totals.totalspace, grand_totals.nblocks, grand_totals.freespace, grand_totals.freechunks, grand_totals.totalspace - grand_totals.freespace));
  }
}

/**
 * MemoryContextStatsInternal
 *   One recursion level for MemoryContextStats
 *
 * Print stats for this context if possible, but in any case accumulate counts
 * into *totals (if not NULL).
 */
export function MemoryContextStatsInternal(context: MemoryContextData, level_in: number, max_level: number, max_children: number, totals: MemoryContextCounters, print_to_stderr: boolean): void {
  const level = scalarBox("i32", level_in);
  let child: MemoryContextData = null;
  let ichild: number = 0;
  // Examine the context itself
  context.methods.stats(context, MemoryContextStatsPrint, typed(level, "i32"), totals, print_to_stderr);
  // Examine children.
  //
  // If we are past the recursion depth limit or already running low on
  // stack, do not print them explicitly but just summarize them. Similarly,
  // if there are more than max_children of them, we do not print the rest
  // explicitly, but just summarize them.
  child = context.firstchild;
  ichild = 0;
  if (level[0] <= max_level && !stack_is_too_deep()) {
    for (; child !== null && ichild < max_children; child = child.nextchild, ichild++) {
      MemoryContextStatsInternal(child, level[0] + 1, max_level, max_children, totals, print_to_stderr);
    }
  }
  if (child !== null) {
    // Summarize the rest of the children, avoiding recursion.
    const local_totals = new MemoryContextCounters();
    ichild = 0;
    while (child !== null) {
      child.methods.stats(child, null, null, local_totals, false);
      ichild++;
      child = MemoryContextTraverseNext(child, context);
    }
    if (print_to_stderr) {
      for (let i: number = 0; i < level[0]; i++) {
        pg_fprintf(stderr, "  ");
      }
      pg_fprintf(stderr, "%d more child contexts containing %zu total in %zu blocks; %zu free (%zu chunks); %zu used\n", ichild, local_totals.totalspace, local_totals.nblocks, local_totals.freespace, local_totals.freechunks, local_totals.totalspace - local_totals.freespace);
    } else {
      ereport(16, $c, 995, 'MemoryContextStatsInternal')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("level: %d; %d more child contexts containing %zu total in %zu blocks; %zu free (%zu chunks); %zu used", level[0], ichild, local_totals.totalspace, local_totals.nblocks, local_totals.freespace, local_totals.freechunks, local_totals.totalspace - local_totals.freespace));
    }
    if (totals) {
      totals.nblocks += local_totals.nblocks;
      totals.freechunks += local_totals.freechunks;
      totals.totalspace += local_totals.totalspace;
      totals.freespace += local_totals.freespace;
    }
  }
}

/**
 * MemoryContextStatsPrint
 *   Print callback used by MemoryContextStatsInternal
 *
 * For now, the passthru pointer just points to "int level"; later we might
 * make that more complicated.
 */
export function MemoryContextStatsPrint(context: MemoryContextData, passthru: any, stats_string: Ptr, print_to_stderr: boolean): void {
  let $tmp: Ptr;
  const level: number = asArr(passthru, "i32")[0];
  let name: Ptr = context.name;
  let ident$: Mem = memOf($tmp = context.ident), ident = offOf($tmp);
  let i: number = 0;
  // It seems preferable to label dynahash contexts with just the hash table
  // name.  Those are already unique enough, so the "dynahash" part isn't
  // very helpful, and this way is more consistent with pre-v11 practice.
  if (ident$ !== null && strcmp(name, $("dynahash")) === 0) {
    name = ptrTo(ident$, ident);
    ident$ = null, ident = 0;
  }
  const truncated_ident = newBytes(110);
  truncated_ident.$m.i8[truncated_ident.$o] = 0 /* \x0 */;
  if (ident$ !== null) {
    // Some contexts may have very long identifiers (e.g., SQL queries).
    // Arbitrarily truncate at 100 bytes, but be careful not to break
    // multibyte characters.  Also, replace ASCII control characters, such
    // as newlines, with spaces.
    let idlen: number = strlen(ptrTo(ident$, ident)) | 0;
    let truncated: boolean = false;
    strcpy(truncated_ident, $(": "));
    i = strlen(truncated_ident) | 0;
    if (idlen > 100) {
      idlen = pg_mbcliplen(ptrTo(ident$, ident), idlen, 100);
      truncated = true;
    }
    while (idlen-- > 0) {
      let c: number = ident$.i8[ident++] & 0xff;
      if (c < 32 /* ' ' */) {
        c = 32 /* ' ' */;
      }
      truncated_ident.$m.i8[truncated_ident.$o + i++] = toInt8(c);
    }
    truncated_ident.$m.i8[truncated_ident.$o + i] = 0 /* \x0 */;
    if (truncated) {
      strcat(truncated_ident, $("..."));
    }
  }
  if (print_to_stderr) {
    for (i = 1; i < level; i++) {
      pg_fprintf(stderr, "  ");
    }
    pg_fprintf(stderr, "%s: %s%s\n", name, stats_string, truncated_ident);
  } else {
    ereport(16, $c, 1089, 'MemoryContextStatsPrint')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("level: %d; %s: %s%s", level, name, stats_string, truncated_ident));
  }
}

// MemoryContextCheck
//   Check all chunks in the named context and its children.
//
// This is just a debugging utility, so it's not fancy.

/**
 * MemoryContextCreate
 *   Context-type-independent part of context creation.
 *
 * This is only intended to be called by context-type-specific
 * context creation routines, not by the unwashed masses.
 *
 * The memory context creation procedure goes like this:
 * 1.  Context-type-specific routine makes some initial space allocation,
 *   including enough space for the context header.  If it fails,
 *   it can ereport() with no damage done.
 * 2.  Context-type-specific routine sets up all type-specific fields of
 *   the header (those beyond MemoryContextData proper), as well as any
 *   other management fields it needs to have a fully valid context.
 *   Usually, failure in this step is impossible, but if it's possible
 *   the initial space allocation should be freed before ereport'ing.
 * 3.  Context-type-specific routine calls MemoryContextCreate() to fill in
 *   the generic header fields and link the context into the context tree.
 * 4.  We return to the context-type-specific routine, which finishes
 *   up type-specific initialization.  This routine can now do things
 *   that might fail (like allocate more memory), so long as it's
 *   sure the node is left in a state that delete will handle.
 *
 * node: the as-yet-uninitialized common part of the context header node.
 * tag: NodeTag code identifying the memory context type.
 * method_id: MemoryContextMethodID of the context-type being created.
 * parent: parent context, or NULL if this will be a top-level context.
 * name: name of context (must be statically allocated).
 *
 * Context routines generally assume that MemoryContextCreate can't fail,
 * so this can contain Assert but not elog/ereport.
 */
export function MemoryContextCreate(node: MemoryContextData, tag: NodeTag, method_id: MemoryContextMethodID, parent: MemoryContextData, name: Ptr): void {
  // Creating new memory contexts is not allowed in a critical section
  // Validate parent, to help prevent crazy context linkages
  // Initialize all standard fields of memory context header
  node.type = tag;
  node.isReset = true;
  node.methods = mcxt_methods[method_id];
  node.parent = parent;
  node.firstchild = null;
  node.mem_allocated = 0;
  node.prevchild = null;
  node.name = name;
  node.ident = null;
  node.reset_cbs = null;
  // OK to link node into context tree
  if (parent) {
    node.nextchild = parent.firstchild;
    if (parent.firstchild !== null) {
      parent.firstchild.prevchild = node;
    }
    parent.firstchild = node;
    // inherit allowInCritSection flag from parent
    node.allowInCritSection = parent.allowInCritSection;
  } else {
    node.nextchild = null;
    node.allowInCritSection = false;
  }
}

/**
 * MemoryContextAllocationFailure
 *   For use by MemoryContextMethods implementations to handle when malloc
 *   returns NULL.  The behavior is specific to whether MCXT_ALLOC_NO_OOM
 *   is in 'flags'.
 */
export function MemoryContextAllocationFailure(context: MemoryContextData, size: number, flags: number): any {
  if ((flags & MCXT_ALLOC_NO_OOM) === 0) {
    if (TopMemoryContext) {
      MemoryContextStats(TopMemoryContext);
    }
    throw ereport(21, $c, 1207, 'MemoryContextAllocationFailure')(errcode(8389), errmsg("out of memory"), errdetail("Failed on request of size %zu in memory context \"%s\".", size, context.name));
  }
  return null;
}

/**
 * MemoryContextSizeFailure
 *   For use by MemoryContextMethods implementations to handle invalid
 *   memory allocation request sizes.
 */
export function MemoryContextSizeFailure(context: MemoryContextData, size: number, flags: number): never {
  throw elog(21, $c, 1224, 'MemoryContextSizeFailure')("invalid memory alloc request size %zu", size);
}

// MemoryContextAlloc
//   Allocate space within the specified context.
//
// This could be turned into a macro, but we'd have to import
// nodes/memnodes.h into postgres.h which seems a bad idea.

// For efficiency reasons, we purposefully offload the handling of
// allocation failures to the MemoryContextMethods implementation as this
// allows these checks to be performed only when an actual malloc needs to
// be done to request more memory from the OS.  Additionally, not having
// to execute any instructions after this call allows the compiler to use
// the sibling call optimization.  If you're considering adding code after
// this call, consider making it the responsibility of the 'alloc'
// function instead.

// MemoryContextAllocZero
//   Like MemoryContextAlloc, but clears allocated memory
//
// We could just call MemoryContextAlloc then clear the memory, but this
// is a very common combination, so we provide the combined operation.

// MemoryContextAllocExtended
//   Allocate space within the specified context using the given flags.

/**
 * HandleLogMemoryContextInterrupt
 *   Handle receipt of an interrupt indicating logging of memory
 *   contexts.
 *
 * All the actual work is deferred to ProcessLogMemoryContextInterrupt(),
 * because we cannot safely emit a log message inside the signal handler.
 */
export function HandleLogMemoryContextInterrupt(): void {
  set_InterruptPending(1);
  set_LogMemoryContextPending(1);
  // latch will be set by procsignal_sigusr1_handler
}

/**
 * ProcessLogMemoryContextInterrupt
 *     Perform logging of memory contexts of this backend process.
 *
 * Any backend that participates in ProcSignal signaling must arrange
 * to call this function if we see LogMemoryContextPending set.
 * It is called from CHECK_FOR_INTERRUPTS(), which is enough because
 * the target process for logging of memory contexts is a backend.
 */
export function ProcessLogMemoryContextInterrupt(): void {
  set_LogMemoryContextPending(0);
  // Exit immediately if memory context logging is already in progress. This
  // prevents recursive calls, which could occur if logging is requested
  // repeatedly and rapidly, potentially leading to infinite recursion and a
  // crash.
  if (LogMemoryContextInProgress) {
    return;
  }
  LogMemoryContextInProgress = true;
  const $ctx1 = tryStart();
  try {
    {
      // Use LOG_SERVER_ONLY to prevent this message from being sent to the
      // connected client.
      ereport(16, $c, 1363, 'ProcessLogMemoryContextInterrupt')?.(errhidestmt(true), errhidecontext(true), errmsg("logging memory contexts of PID %d", MyProcPid));
      // When a backend process is consuming huge memory, logging all its
      // memory contexts might overrun available disk space. To prevent
      // this, we limit the depth of the hierarchy, as well as the number of
      // child contexts to log per parent to 100.
      //
      // As with MemoryContextStats(), we suppose that practical cases where
      // the dump gets long will typically be huge numbers of siblings under
      // the same parent context; while the additional debugging value from
      // seeing details about individual siblings beyond 100 will not be
      // large.
      MemoryContextStatsDetail(TopMemoryContext, 100, 100, false);
    }
  } finally {
    finallyError($ctx1);
    {
      LogMemoryContextInProgress = false;
    }
  }
}

// duplicates MemoryContextAlloc to avoid increased overhead

// For efficiency reasons, we purposefully offload the handling of
// allocation failures to the MemoryContextMethods implementation as this
// allows these checks to be performed only when an actual malloc needs to
// be done to request more memory from the OS.  Additionally, not having
// to execute any instructions after this call allows the compiler to use
// the sibling call optimization.  If you're considering adding code after
// this call, consider making it the responsibility of the 'alloc'
// function instead.

// We expect OOM to be handled by the alloc function

// duplicates MemoryContextAllocZero to avoid increased overhead

// We expect OOM to be handled by the alloc function

// duplicates MemoryContextAllocExtended to avoid increased overhead

// NULL can be returned only when using MCXT_ALLOC_NO_OOM

// MemoryContextAllocAligned
//   Allocate 'size' bytes of memory in 'context' aligned to 'alignto'
//   bytes.
//
// Currently, we align addresses by requesting additional bytes from the
// MemoryContext's standard allocator function and then aligning the returned
// address by the required alignment.  This means that the given MemoryContext
// must support providing us with a chunk of memory that's larger than 'size'.
// For allocators such as Slab, that's not going to work, as slab only allows
// chunks of the size that's specified when the context is created.
//
// 'alignto' must be a power of 2.
// 'flags' may be 0 or set the same as MemoryContextAllocExtended().

// Restrict alignto to ensure that it can fit into the "value" field of
// the redirection MemoryChunk, and that the distance back to the start of
// the unaligned chunk will fit into the space available for that.  This
// isn't a limitation in practice, since it wouldn't make much sense to
// waste that much space.

// ensure alignto is a power of 2

// If the alignment requirements are less than what we already guarantee
// then just use the standard allocation function.

// We implement aligned pointers by simply allocating enough memory for
// the requested size plus the alignment and an additional "redirection"
// MemoryChunk.  This additional MemoryChunk is required for operations
// such as pfree when used on the pointer returned by this function.  We
// use this redirection MemoryChunk in order to find the pointer to the
// memory that was returned by the MemoryContextAllocExtended call below.
// We do that by "borrowing" the block offset field and instead of using
// that to find the offset into the owning block, we use it to find the
// original allocated address.
//
// Here we must allocate enough extra memory so that we can still align
// the pointer returned by MemoryContextAllocExtended and also have enough
// space for the redirection MemoryChunk.  Since allocations will already
// be at least aligned by MAXIMUM_ALIGNOF, we can subtract that amount
// from the allocation size to save a little memory.

// Perform the actual allocation, but do not pass down MCXT_ALLOC_ZERO.
// This ensures that wasted bytes beyond the aligned chunk do not become
// DEFINED.

// NULL can be returned only when using MCXT_ALLOC_NO_OOM

// compute the aligned pointer

// We set the redirect MemoryChunk so that the block offset calculation is
// used to point back to the 'unaligned' allocated chunk.  This allows us
// to use MemoryChunkGetBlock() to find the unaligned chunk when we need
// to perform operations such as pfree() and repalloc().
//
// We store 'alignto' in the MemoryChunk's 'value' so that we know what
// the alignment was set to should we ever be asked to realloc this
// pointer.

// double check we produced a correctly aligned pointer

// MemoryContextAllocExtended marked the whole unaligned chunk as a
// vchunk.  Undo that, instead making just the aligned chunk be a vchunk.
// This prevents Valgrind from complaining that the vchunk is possibly
// leaked, since only pointers to the aligned chunk will exist.
//
// After these calls, the aligned chunk will be marked UNDEFINED, and all
// the rest of the unaligned chunk (the redirection chunk header, the
// padding bytes before it, and any wasted trailing bytes) will be marked
// NOACCESS, which is what we want.

// Now zero (and make DEFINED) just the aligned chunk, if requested

// palloc_aligned
//   Allocate 'size' bytes returning a pointer that's aligned to the
//   'alignto' boundary.
//
// Currently, we align addresses by requesting additional bytes from the
// MemoryContext's standard allocator function and then aligning the returned
// address by the required alignment.  This means that the given MemoryContext
// must support providing us with a chunk of memory that's larger than 'size'.
// For allocators such as Slab, that's not going to work, as slab only allows
// chunks of the size that's specified when the context is created.
//
// 'alignto' must be a power of 2.
// 'flags' may be 0 or set the same as MemoryContextAllocExtended().

// pfree
//   Release an allocated chunk.

// repalloc
//   Adjust the size of a previously allocated chunk.

// isReset must be false already

// For efficiency reasons, we purposefully offload the handling of
// allocation failures to the MemoryContextMethods implementation as this
// allows these checks to be performed only when an actual malloc needs to
// be done to request more memory from the OS.  Additionally, not having
// to execute any instructions after this call allows the compiler to use
// the sibling call optimization.  If you're considering adding code after
// this call, consider making it the responsibility of the 'realloc'
// function instead.

// repalloc_extended
//   Adjust the size of a previously allocated chunk,
//   with HUGE and NO_OOM options.

// isReset must be false already

// For efficiency reasons, we purposefully offload the handling of
// allocation failures to the MemoryContextMethods implementation as this
// allows these checks to be performed only when an actual malloc needs to
// be done to request more memory from the OS.  Additionally, not having
// to execute any instructions after this call allows the compiler to use
// the sibling call optimization.  If you're considering adding code after
// this call, consider making it the responsibility of the 'realloc'
// function instead.

// repalloc0
//   Adjust the size of a previously allocated chunk and zero out the added
//   space.

// catch wrong argument order

/**
 * Support for safe calculation of memory request sizes
 *
 * These functions perform the requested calculation, but throw error if the
 * result overflows.
 *
 * An important property of these functions is that if an argument was a
 * negative signed int before promotion (implying overflow in calculating it)
 * we will detect that as an error.  That happens because we reject results
 * larger than SIZE_MAX / 2 later on, in the actual allocation step.
 */
export function add_size(s1: number, s2: number): number {
  const result = [0];
  if (pg_add_size_overflow(s1, s2, result)) {
    add_size_error(s1, s2);
  }
  return result[0];
}

export function add_size_error(s1: number, s2: number): never {
  throw ereport(21, $c, 1752, 'add_size_error')(errcode(261), errmsg("invalid memory allocation request size %zu + %zu", s1, s2));
}

export function mul_size(s1: number, s2: number): number {
  const result = [0];
  if (pg_mul_size_overflow(s1, s2, result)) {
    mul_size_error(s1, s2);
  }
  return result[0];
}

export function mul_size_error(s1: number, s2: number): never {
  throw ereport(21, $c, 1771, 'mul_size_error')(errcode(261), errmsg("invalid memory allocation request size %zu * %zu", s1, s2));
}

// palloc_mul
//   Equivalent to palloc(mul_size(s1, s2)).

// inline mul_size() for efficiency

// palloc0_mul
//   Equivalent to palloc0(mul_size(s1, s2)).
//
// This is comparable to standard calloc's behavior.

// inline mul_size() for efficiency

// palloc_mul_extended
//   Equivalent to palloc_extended(mul_size(s1, s2), flags).

// inline mul_size() for efficiency

// repalloc_mul
//   Equivalent to repalloc(p, mul_size(s1, s2)).

// inline mul_size() for efficiency

// repalloc_mul_extended
//   Equivalent to repalloc_extended(p, mul_size(s1, s2), flags).

// inline mul_size() for efficiency

// MemoryContextAllocHuge
//   Allocate (possibly-expansive) space within the specified context.
//
// See considerations in comment at MaxAllocHugeSize.

// For efficiency reasons, we purposefully offload the handling of
// allocation failures to the MemoryContextMethods implementation as this
// allows these checks to be performed only when an actual malloc needs to
// be done to request more memory from the OS.  Additionally, not having
// to execute any instructions after this call allows the compiler to use
// the sibling call optimization.  If you're considering adding code after
// this call, consider making it the responsibility of the 'alloc'
// function instead.

// repalloc_huge
//   Adjust the size of a previously allocated chunk, permitting a large
//   value.  The previous allocation need not have been "huge".

// this one seems not worth its own implementation

/**
 * MemoryContextStrdup
 *   Like strdup(), but allocate from the specified context
 */
export function MemoryContextStrdup(context: MemoryContextData, string: Ptr): Ptr {
  let nstr: Ptr = null;
  const len: number = strlen(string) + 1;
  nstr = MemoryContextAlloc(context, len);
  copyText(nstr, string, len);
  return nstr;
}

export function pstrdup(in_: Ptr): Ptr {
  return MemoryContextStrdup(CurrentMemoryContext, in_);
}

/**
 * pnstrdup
 *   Like pstrdup(), but append null byte to a
 *   not-necessarily-null-terminated input string.
 */
export function pnstrdup(in_: Ptr, len: number): Ptr {
  let out: Ptr = null;
  len = strnlen(in_, len);
  out = palloc(len + 1);
  copyText(out, in_, len);
  out.$m.i8[out.$o + len] = 0 /* \x0 */;
  return out;
}

/** Make copy of string with all trailing newline characters removed. */
export function pchomp(in_: Ptr): Ptr {
  let n: number = 0;
  n = strlen(in_);
  while (n > 0 && in_.$m.i8[in_.$o + (n - 1)] === 10 /* \xa */) {
    n--;
  }
  return pnstrdup(in_, n);
}
