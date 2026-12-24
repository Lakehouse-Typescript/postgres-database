// fork_process.c
//  A simple wrapper on top of fork(). This does not handle the
//  EXEC_BACKEND case; it might be extended to do so, but it would be
//  considerably more complex.
//
// Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/postmaster/fork_process.c
import { BlockSig } from '../libpq/pqsignal.ts';
import { set_MyProcPid } from '../utils/init/globals.ts';
import { O_WRONLY, SIG_SETMASK, __sigset_t } from '../../include/system.ts';
import { $, Ptr } from '../../runtime/c.ts';
import { close, open, write } from '../../runtime/io.ts';
import { strlen } from '../../runtime/libc.ts';
import { fork, getpid, sigprocmask } from '../../runtime/process.ts';
import { fflush } from '../../runtime/stdio.ts';
import { getenv, pg_strong_random_init } from '../../runtime/sys.ts';

/**
 * Wrapper for fork(). Return values are the same as those for fork():
 * -1 if the fork failed, 0 in the child process, and the PID of the
 * child in the parent process.  Signals are blocked while forking, so
 * the child must unblock.
 */
export function fork_process(): number {
  let result: number = 0;
  let oomfilename: Ptr = null;
  // Flush stdio channels just before fork, to avoid double-output problems.
  fflush(null);
  const save_mask = new __sigset_t();
  // We start postmaster children with signals blocked.  This allows them to
  // install their own handlers before unblocking, to avoid races where they
  // might run the postmaster's handler and miss an important control
  // signal. With more analysis this could potentially be relaxed.
  sigprocmask(SIG_SETMASK, BlockSig, save_mask);
  result = fork();
  if (result === 0) {
    // fork succeeded, in child
    set_MyProcPid(getpid());
    // By default, Linux tends to kill the postmaster in out-of-memory
    // situations, because it blames the postmaster for the sum of child
    // process sizes *including shared memory*.  (This is unbelievably
    // stupid, but the kernel hackers seem uninterested in improving it.)
    // Therefore it's often a good idea to protect the postmaster by
    // setting its OOM score adjustment negative (which has to be done in
    // a root-owned startup script).  Since the adjustment is inherited by
    // child processes, this would ordinarily mean that all the
    // postmaster's children are equally protected against OOM kill, which
    // is not such a good idea.  So we provide this code to allow the
    // children to change their OOM score adjustments again.  Both the
    // file name to write to and the value to write are controlled by
    // environment variables, which can be set by the same startup script
    // that did the original adjustment.
    oomfilename = getenv($("PG_OOM_ADJUST_FILE"));
    if (oomfilename !== null) {
      // Use open() not stdio, to ensure we control the open flags. Some
      // Linux security environments reject anything but O_WRONLY.
      const fd: number = open(oomfilename, O_WRONLY, 0);
      // We ignore all errors
      if (fd >= 0) {
        let oomvalue: Ptr = getenv($("PG_OOM_ADJUST_VALUE"));
        let rc: number = 0;
        if (oomvalue === null) {
          // supply a useful default
          oomvalue = $("0");
        }
        rc = write(fd, oomvalue, strlen(oomvalue)) | 0;
        close(fd);
      }
    }
    // do post-fork initialization for random number generation
    pg_strong_random_init();
  } else {
    // in parent, restore signal mask
    sigprocmask(SIG_SETMASK, save_mask, null);
  }
  return result;
}
