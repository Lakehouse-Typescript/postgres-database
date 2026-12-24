// main.c
//   Stub main() routine for the postgres executable.
//
// This does some essential startup tasks for any incarnation of postgres
// (postmaster, standalone backend, standalone bootstrap process, or a
// separately exec'd child of a postmaster) and then dispatches to the
// proper FooMain() routine for the incarnation.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/main/main.c
import { BootstrapModeMain } from '../bootstrap/bootstrap.ts';
import { SubPostmasterMain } from '../postmaster/launch_backend.ts';
import { PostmasterMain } from '../postmaster/postmaster.ts';
import { PostgresSingleUserMain } from '../tcop/postgres.ts';
import { pg_perm_setlocale } from '../utils/adt/pg_locale.ts';
import { write_stderr } from '../utils/error/elog.ts';
import { set_MyProcPid } from '../utils/init/globals.ts';
import { GucInfoMain } from '../utils/misc/help_config.ts';
import { save_ps_display_args } from '../utils/misc/ps_status.ts';
import { MemoryContextInit } from '../utils/mmgr/mcxt.ts';
import { get_user_name_or_exit } from '../../common/username.ts';
import { DISPATCH_BOOT, DISPATCH_CHECK, DISPATCH_DESCRIBE_CONFIG, DISPATCH_FORKCHILD, DISPATCH_POSTMASTER, DISPATCH_SINGLE } from '../../include/postmaster/postmaster.ts';
import { LC_COLLATE, LC_CTYPE, LC_MESSAGES, LC_MONETARY, LC_NUMERIC, LC_TIME } from '../../include/system.ts';
import { get_progname } from '../../port/path.ts';
import { $, Arr, Ptr } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { strcmp, strdup, strlen, strncmp } from '../../runtime/libc.ts';
import { abort, exit, getpid } from '../../runtime/process.ts';
import { fputs, pg_printf, stdout } from '../../runtime/stdio.ts';
import { getenv, geteuid, getuid, set_pglocale_pgservice, set_stack_base, unsetenv } from '../../runtime/sys.ts';
import type { DispatchOption } from '../../include/postmaster/postmaster.ts';

/** For error reports. */
const $c = 'main.c';

export let progname: Ptr = null;
export function set_progname(v: Ptr): Ptr { return (progname = v); }

export let reached_main: boolean = false;
export function set_reached_main(v: boolean): boolean { return (reached_main = v); }

// names of special must-be-first options for dispatching to subprograms
export const DispatchOptionNames: Arr<Ptr> = [$("check"), $("boot"), $("forkchild"), $("describe-config"), $("single")];

// DISPATCH_POSTMASTER has no name

/** Any Postgres server process begins execution here. */
export function main(argc: number, argv: Arr<Ptr>): number {
  let do_check_root: boolean = true;
  let dispatch_option: DispatchOption = DISPATCH_POSTMASTER;
  reached_main = true;
  // If supported on the current platform, set up a handler to be called if
  // the backend/postmaster crashes with a fatal signal or exception.
  progname = get_progname(argv[0]);
  // Platform-specific startup hacks
  startup_hacks(progname);
  // Remember the physical location of the initially given argv[] array for
  // possible use by ps display.  On some platforms, the argv[] storage must
  // be overwritten in order to set the process title for ps. In such cases
  // save_ps_display_args makes and returns a new copy of the argv[] array.
  //
  // save_ps_display_args may also move the environment strings to make
  // extra room. Therefore this should be done as early as possible during
  // startup, to avoid entanglements with code that might save a getenv()
  // result pointer.
  argv = save_ps_display_args(argc, argv);
  // Fire up essential subsystems: error and memory management
  //
  // Code after this point is allowed to use elog/ereport, though
  // localization of messages may not work right away, and messages won't go
  // anywhere but stderr until GUC settings get loaded.
  set_MyProcPid(getpid());
  MemoryContextInit();
  // Set reference point for stack-depth checking.  (There's no point in
  // enabling this before error reporting works.)
  set_stack_base();
  // Set up locale information
  set_pglocale_pgservice(argv[0], $("postgres-19"));
  // In the postmaster, absorb the environment values for LC_COLLATE and
  // LC_CTYPE.  Individual backends will change these later to settings
  // taken from pg_database, but the postmaster cannot do that.  If we leave
  // these set to "C" then message localization might not work well in the
  // postmaster.
  init_locale($("LC_COLLATE"), LC_COLLATE, $(""));
  init_locale($("LC_CTYPE"), LC_CTYPE, $(""));
  // LC_MESSAGES will get set later during GUC option processing, but we set
  // it here to allow startup error messages to be localized.
  init_locale($("LC_MESSAGES"), LC_MESSAGES, $(""));
  // We keep these set to "C" always.  See pg_locale.c for explanation.
  init_locale($("LC_MONETARY"), LC_MONETARY, $("C"));
  init_locale($("LC_NUMERIC"), LC_NUMERIC, $("C"));
  init_locale($("LC_TIME"), LC_TIME, $("C"));
  // Now that we have absorbed as much as we wish to from the locale
  // environment, remove any LC_ALL setting, so that the environment
  // variables installed by pg_perm_setlocale have force.
  unsetenv($("LC_ALL"));
  // Catch standard options before doing much else, in particular before we
  // insist on not being root.
  if (argc > 1) {
    if (strcmp(argv[1], $("--help")) === 0 || strcmp(argv[1], $("-?")) === 0) {
      help(progname);
      exit(0);
    }
    if (strcmp(argv[1], $("--version")) === 0 || strcmp(argv[1], $("-V")) === 0) {
      fputs($("postgres (PostgreSQL) 19.0\n"), stdout);
      exit(0);
    }
    // In addition to the above, we allow "--describe-config" and "-C var"
    // to be called by root.  This is reasonably safe since these are
    // read-only activities.  The -C case is important because pg_ctl may
    // try to invoke it while still holding administrator privileges on
    // Windows.  Note that while -C can normally be in any argv position,
    // if you want to bypass the root check you must put it first.  This
    // reduces the risk that we might misinterpret some other mode's -C
    // switch as being the postmaster/postgres one.
    if (strcmp(argv[1], $("--describe-config")) === 0) {
      do_check_root = false;
    } else if (argc > 2 && strcmp(argv[1], $("-C")) === 0) {
      do_check_root = false;
    }
  }
  // Make sure we are not running as root, unless it's safe for the selected
  // option.
  if (do_check_root) {
    check_root(progname);
  }
  // Dispatch to one of various subprograms depending on first argument.
  if (argc > 1 && argv[1].$i8(0) === 45 /* '-' */ && argv[1].$i8(1) === 45 /* '-' */) {
    dispatch_option = parse_dispatch_option(argv[1].$add(2));
  }
  switch (dispatch_option) {
    case DISPATCH_CHECK:
      BootstrapModeMain(argc, argv, true);
      break;
    case DISPATCH_BOOT:
      BootstrapModeMain(argc, argv, false);
      break;
    case DISPATCH_FORKCHILD:
      SubPostmasterMain(argc, argv);
      break;
    case DISPATCH_DESCRIBE_CONFIG:
      GucInfoMain();
      break;
    case DISPATCH_SINGLE:
      PostgresSingleUserMain(argc, argv, strdup(get_user_name_or_exit(progname)));
      break;
    case DISPATCH_POSTMASTER:
      PostmasterMain(argc, argv);
      break;
  }
  // the functions above should not return
  abort();
}

/**
 * Returns the matching DispatchOption value for the given option name.  If no
 * match is found, DISPATCH_POSTMASTER is returned.
 */
export function parse_dispatch_option(name: Ptr): DispatchOption {
  for (let i: number = 0; i < 5; i++) {
    // Unlike the other dispatch options, "forkchild" takes an argument,
    // so we just look for the prefix for that one.  For non-EXEC_BACKEND
    // builds, we never want to return DISPATCH_FORKCHILD, so skip over it
    // in that case.
    if (i === DISPATCH_FORKCHILD) {
      if (strncmp(DispatchOptionNames[DISPATCH_FORKCHILD], name, strlen(DispatchOptionNames[DISPATCH_FORKCHILD])) === 0) {
        return DISPATCH_FORKCHILD;
      }
      continue;
    }
    if (strcmp(DispatchOptionNames[i], name) === 0) {
      return i >>> 0;
    }
  }
  // no match means this is a postmaster
  return DISPATCH_POSTMASTER;
}

/**
 * Place platform-specific startup hacks here.  This is the right
 * place to put code that must be executed early in the launch of any new
 * server process.  Note that this code will NOT be executed when a backend
 * or sub-bootstrap process is forked, unless we are in a fork/exec
 * environment (ie EXEC_BACKEND is defined).
 *
 * XXX The need for code here is proof that the platform in question
 * is too brain-dead to provide a standard C execution environment
 * without help.  Avoid adding more here, if you can.
 */
export function startup_hacks(progname: Ptr): void {
  // Windows-specific execution environment hacking.
  // WIN32
}

/**
 * Make the initial permanent setting for a locale category.  If that fails,
 * perhaps due to LC_foo=invalid in the environment, use locale C.  If even
 * that fails, perhaps due to out-of-memory, the entire startup fails with it.
 * When this returns, we are guaranteed to have a setting for the given
 * category's environment variable.
 */
export function init_locale(categoryname: Ptr, category: number, locale: Ptr): void {
  if (pg_perm_setlocale(category, locale) === null && pg_perm_setlocale(category, $("C")) === null) {
    throw elog(22, $c, 369, 'init_locale')("could not adopt \"%s\" locale nor C locale for %s", locale, categoryname);
  }
}

/**
 * Help display should match the options accepted by PostmasterMain()
 * and PostgresMain().
 *
 * XXX On Windows, non-ASCII localizations of these messages only display
 * correctly if the console output code page covers the necessary characters.
 * Messages emitted in write_console() do not exhibit this problem.
 */
export function help(progname: Ptr): void {
  pg_printf("%s is the PostgreSQL server.\n\n", progname);
  pg_printf("Usage:\n  %s [OPTION]...\n\n", progname);
  pg_printf("Options:\n");
  pg_printf("  -B NBUFFERS        number of shared buffers\n");
  pg_printf("  -c NAME=VALUE      set run-time parameter\n");
  pg_printf("  -C NAME            print value of run-time parameter, then exit\n");
  pg_printf("  -d 1-5             debugging level\n");
  pg_printf("  -D DATADIR         database directory\n");
  pg_printf("  -e                 use European date input format (DMY)\n");
  pg_printf("  -F                 turn fsync off\n");
  pg_printf("  -h HOSTNAME        host name or IP address to listen on\n");
  pg_printf("  -i                 enable TCP/IP connections (deprecated)\n");
  pg_printf("  -k DIRECTORY       Unix-domain socket location\n");
  pg_printf("  -l                 enable SSL connections\n");
  pg_printf("  -N MAX-CONNECT     maximum number of allowed connections\n");
  pg_printf("  -p PORT            port number to listen on\n");
  pg_printf("  -s                 show statistics after each query\n");
  pg_printf("  -S WORK-MEM        set amount of memory for sorts (in kB)\n");
  pg_printf("  -V, --version      output version information, then exit\n");
  pg_printf("  --NAME=VALUE       set run-time parameter\n");
  pg_printf("  --describe-config  describe configuration parameters, then exit\n");
  pg_printf("  -?, --help         show this help, then exit\n");
  pg_printf("\nDeveloper options:\n");
  pg_printf("  -f s|i|o|b|t|n|m|h forbid use of some plan types\n");
  pg_printf("  -O                 allow system table structure changes\n");
  pg_printf("  -P                 disable system indexes\n");
  pg_printf("  -t pa|pl|ex        show timings after each query\n");
  pg_printf("  -T                 send SIGABRT to all backend processes if one dies\n");
  pg_printf("  -W NUM             wait NUM seconds to allow attach from a debugger\n");
  pg_printf("\nOptions for single-user mode:\n");
  pg_printf("  --single           selects single-user mode (must be first argument)\n");
  pg_printf("  DBNAME             database name (defaults to user name)\n");
  pg_printf("  -d 0-5             override debugging level\n");
  pg_printf("  -E                 echo statement before execution\n");
  pg_printf("  -j                 do not use newline as interactive query delimiter\n");
  pg_printf("  -r FILENAME        send stdout and stderr to given file\n");
  pg_printf("\nOptions for bootstrapping mode:\n");
  pg_printf("  --boot             selects bootstrapping mode (must be first argument)\n");
  pg_printf("  --check            selects check mode (must be first argument)\n");
  pg_printf("  DBNAME             database name (mandatory argument in bootstrapping mode)\n");
  pg_printf("  -r FILENAME        send stdout and stderr to given file\n");
  pg_printf("\nPlease read the documentation for the complete list of run-time\nconfiguration settings and how to set them on the command line or in\nthe configuration file.\n\nReport bugs to <%s>.\n", "pgsql-bugs@lists.postgresql.org");
  pg_printf("%s home page: <%s>\n", "PostgreSQL", "https://www.postgresql.org/");
}

export function check_root(progname: Ptr): void {
  if (geteuid() === 0) {
    write_stderr("\"root\" execution of the PostgreSQL server is not permitted.\nThe server must be started under an unprivileged user ID to prevent\npossible system security compromise.  See the documentation for\nmore information on how to properly start the server.\n");
    exit(1);
  }
  // Also make sure that real and effective uids are the same. Executing as
  // a setuid program from a root shell is a security hole, since on many
  // platforms a nefarious subroutine could setuid back to root if real uid
  // is root.  (Since nobody actually uses postgres as a setuid program,
  // trying to actively fix this situation seems more trouble than it's
  // worth; we'll just expend the effort to check for it.)
  if (getuid() !== geteuid()) {
    write_stderr("%s: real and effective user IDs must match\n", progname);
    exit(1);
  }
  // WIN32
  // WIN32
}

/**
 * At least on linux, set_ps_display() breaks /proc/$pid/environ. The
 * sanitizer library uses /proc/$pid/environ to implement getenv() as it wants
 * to work independent of libc. Depending on which sanitizers are enabled,
 * the sanitizer library may not get initialized until after we've called
 * set_ps_display(), preventing the sanitizer from seeing environment-supplied
 * options.
 *
 * We can work around that by defining __ubsan_default_options, a weak symbol
 * libsanitizer uses to get defaults from the application, and return
 * getenv("UBSAN_OPTIONS"). But only if main already was reached, so that we
 * don't end up relying on a not-yet-working getenv().
 *
 * On the other hand, with different sanitizers enabled, libsanitizer can
 * call this so early that it's not fully initialized itself, resulting in
 * recursion and a core dump within libsanitizer.  To prevent that, ensure
 * that this function is built without any sanitizer callbacks in it.
 *
 * As this function won't get called when not running a sanitizer, it doesn't
 * seem necessary to only compile it conditionally.
 */
export function __ubsan_default_options(): Ptr {
  // don't call libc before it's guaranteed to be initialized
  if (!reached_main) {
    return $("");
  }
  return getenv($("UBSAN_OPTIONS"));
}
