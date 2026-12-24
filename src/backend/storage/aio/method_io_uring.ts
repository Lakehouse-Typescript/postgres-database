// method_io_uring.c
//    AIO - perform AIO using Linux' io_uring
//
// For now we create one io_uring instance for each backend. These io_uring
// instances have to be created in postmaster, during startup, to allow other
// backends to process IO completions, if the issuing backend is currently
// busy doing other things. Other backends may not use another backend's
// io_uring instance to submit IO, that'd require additional locking that
// would likely be harmful for performance.
//
// We likely will want to introduce a backend-local io_uring instance in the
// future, e.g. for FE/BE network IO.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//    src/backend/storage/aio/method_io_uring.c



