import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, bare, elemAt, fieldBox, getPtr, newArray, newBytes, reserve, reserved, setArr, setPtr, zeroArr } from '../runtime/c.ts';

export type __locale_data = any;
export type DIR = any;
export type __va_list_tag = any;
export type _IO_marker = any;
export type _IO_codecvt = any;
export type _IO_wide_data = any;
export type internal_state = any;
export type sockaddr_at = any;
export type sockaddr_ax25 = any;
export type sockaddr_dl = any;
export type sockaddr_eon = any;
export type sockaddr_inarp = any;
export type sockaddr_ipx = any;
export type sockaddr_iso = any;
export type sockaddr_ns = any;
export type sockaddr_x25 = any;
export type X509_NAME_LIST = any;
export type ASN1_INTEGER = any;
export type BIGNUM = any;
export type X509_LIST = any;
export type UBreakIterator = any;
export type GENERAL_NAME_LIST = any;
export const INT_MAX = 2147483647;
export const INFINITY = Infinity;
export const DBL_MAX = 1.7976931348623157e+308;
export const UINT64_MAX = 18446744073709551615;
export const UINT16_MAX = 65535;
export const NAN = NaN;
export const O_CREAT = 64;
export const O_EXCL = 128;
export const O_WRONLY = 1;
export const ENOSPC = 28;
export const O_RDWR = 2;
export const UCHAR_MAX = 255;
export const SIZE_MAX = 18446744073709551615;
export const INT32_MAX = 2147483647;
export const O_RDONLY = 0;
export const ENOENT = 2;
export const SEEK_END = 2;
export const O_TRUNC = 512;
export const F_OK = 0;
export const SIG_SETMASK = 2;
export const EINTR = 4;
export const O_CLOEXEC = 524288;
export const SIGUSR1 = 10;
export const O_SYNC = 1052672;
export const O_DSYNC = 4096;
export const EINVAL = 22;
export const ERANGE = 34;
export const SIGTERM = 15;
export const S_IRUSR = 256;
export const S_IWUSR = 128;
export const SEEK_SET = 0;
export const S_IFDIR = 16384;
export const ENOMEM = 12;
export const SIGHUP = 1;
export const SIGINT = 2;
export const SIGQUIT = 3;
export const INT16_MAX = 32767;
export const SIGPIPE = 13;
export const EPIPE = 32;
export const S_IWGRP = 16;
export const S_IWOTH = 2;
export const EEXIST = 17;
export const LC_COLLATE = 3;
export const LC_CTYPE = 0;
export const SHRT_MAX = 32767;
export const NI_NUMERICHOST = 1;
export const NI_NUMERICSERV = 2;
export const AI_NUMERICHOST = 4;
export const SOCK_STREAM = 1;
export const ENOSYS = 38;
export const S_IRGRP = 32;
export const S_IROTH = 4;
export const S_IRWXG = 56;
export const S_IRWXO = 7;
export const S_IXGRP = 8;
export const EWOULDBLOCK = 11;
export const ECONNRESET = 104;
export const EAGAIN = 11;
export const NI_NAMEREQD = 8;
export const AF_INET = 2;
export const AF_INET6 = 10;
export const AF_UNSPEC = 0;
export const EAI_NONAME = -2;
export const AF_UNIX = 1;
export const INADDR_ANY = 0;
export const SOCK_DGRAM = 2;
export const SIOCGIFCONF = 35090;
export const SIOCGIFADDR = 35093;
export const SIOCGIFNETMASK = 35099;
export const IPPROTO_TCP = 6;
export const TCP_NODELAY = 1;
export const SOL_SOCKET = 1;
export const SO_KEEPALIVE = 9;
export const F_SETFD = 2;
export const FD_CLOEXEC = 1;
export const AI_PASSIVE = 1;
export const SO_REUSEADDR = 2;
export const IPPROTO_IPV6 = 41;
export const IPV6_V6ONLY = 26;
export const TCP_KEEPINTVL = 5;
export const TCP_KEEPCNT = 6;
export const TCP_USER_TIMEOUT = 18;
export const SIGTRAP = 5;
export const SIGABRT = 6;
export const SIGILL = 4;
export const SIGFPE = 8;
export const SIGSEGV = 11;
export const SIGBUS = 7;
export const SIGSYS = 31;
export const SIGCONT = 18;
export const SIGALRM = 14;
export const LC_MESSAGES = 5;
export const LC_MONETARY = 4;
export const LC_NUMERIC = 1;
export const LC_TIME = 2;
export const UINT_MAX = 4294967295;
export const SIGUSR2 = 12;
export const SIGCHLD = 17;
export const SIGTTIN = 21;
export const SIGTTOU = 22;
export const SIGXFSZ = 25;
export const SIGKILL = 9;
export const WNOHANG = 1;
export const F_SETFL = 4;
export const O_NONBLOCK = 2048;
export const STDOUT_FILENO = 1;
export const STDERR_FILENO = 2;
export const S_IRWXU = 448;
export const ENFILE = 23;
export const EMFILE = 24;
export const O_APPEND = 1024;
export const NI_MAXHOST = 1025;
export const SEEK_CUR = 1;
export const ENOTDIR = 20;
export const EACCES = 13;
export const _SC_PAGESIZE = 30;
export const SSIZE_MAX = 9223372036854775807n;
export const PROT_READ = 1;
export const MAP_SHARED = 1;
export const MS_ASYNC = 1;
export const EISDIR = 21;
export const EBADF = 9;
export const PROT_WRITE = 2;
export const IPC_PRIVATE = 0;
export const IPC_CREAT = 512;
export const IPC_EXCL = 1024;
export const IPC_RMID = 0;
export const IPC_STAT = 2;
export const EFBIG = 27;
export const ESRCH = 3;
export const SIGURG = 23;
export const POLLIN = 1;
export const POLLOUT = 4;
export const POLLRDHUP = 8192;
export const POLLHUP = 16;
export const POLLERR = 8;
export const POLLNVAL = 32;
export const LONG_MAX = 9223372036854775807n;
export const BUFSIZ = 8192;
export const SCHAR_MIN = -128;
export const SCHAR_MAX = 127;
export const INT_MIN = -2147483648;
export const HUGE_VALF = Infinity;
export const FLT_DIG = 6;
export const HUGE_VAL = Infinity;
export const DBL_DIG = 15;
export const EDOM = 33;
export const M_PI = 3.141592653589793;
export const EAFNOSUPPORT = 97;
export const EMSGSIZE = 90;
export const SHRT_MIN = -32768;
export const LC_ALL_MASK = 8127;
export const LC_COLLATE_MASK = 8;
export const LC_CTYPE_MASK = 1;
export const USHRT_MAX = 65535;
export const CLOCK_REALTIME = 0;
export const EPERM = 1;
export const EROFS = 30;
export const ENOTEMPTY = 39;
export const EIO = 5;
export const ENAMETOOLONG = 36;
export const RTLD_NOW = 2;
export const RTLD_GLOBAL = 256;
export const RLIM_INFINITY = 18446744073709551615;
export const DT_REG = 8;
export const DT_DIR = 4;
export const DT_LNK = 10;
export const EAI_FAIL = -4;
export const EAI_MEMORY = -10;
export const SOCK_CLOEXEC = 524288;
export const SOCK_NONBLOCK = 2048;
export const EINPROGRESS = 115;
export const SO_ERROR = 4;
export const MSG_NOSIGNAL = 16384;
export const S_IXUSR = 64;
export const UINT32_MAX = 4294967295;
export const EOVERFLOW = 75;
export const _ISupper: number = 256;
export const _ISlower: number = 512;
export const _ISalpha: number = 1024;
export const _ISdigit: number = 2048;
export const _ISxdigit: number = 4096;
export const _ISspace: number = 8192;
export const _ISprint: number = 16384;
export const _ISgraph: number = 32768;
export const _ISblank: number = 1;
export const _IScntrl: number = 2;
export const _ISpunct: number = 4;
export const _ISalnum: number = 8;

/** Kinds of resource limit. */

export type __rlimit_resource = number;
export const RLIMIT_CPU: number = 0;
export const RLIMIT_FSIZE: number = 1;
export const RLIMIT_DATA: number = 2;
export const RLIMIT_STACK: number = 3;
export const RLIMIT_CORE: number = 4;
export const __RLIMIT_RSS: number = 5;
export const RLIMIT_NOFILE: number = 7;
export const __RLIMIT_OFILE: number = 7;
export const RLIMIT_AS: number = 9;
export const __RLIMIT_NPROC: number = 6;
export const __RLIMIT_MEMLOCK: number = 8;
export const __RLIMIT_LOCKS: number = 10;
export const __RLIMIT_SIGPENDING: number = 11;
export const __RLIMIT_MSGQUEUE: number = 12;
export const __RLIMIT_NICE: number = 13;
export const __RLIMIT_RTPRIO: number = 14;
export const __RLIMIT_RTTIME: number = 15;
export const __RLIMIT_NLIMITS: number = 16;
export const __RLIM_NLIMITS: number = 16;

/** Whose usage statistics do you want? */

export type __rusage_who = number;
export const RUSAGE_SELF: number = 0;
export const RUSAGE_CHILDREN: number = -1;
export const RUSAGE_THREAD: number = 1;

/** Values for the first argument to `getitimer' and `setitimer'. */

export type __itimer_which = number;
export const ITIMER_REAL: number = 0;
export const ITIMER_VIRTUAL: number = 1;
export const ITIMER_PROF: number = 2;
export const PTHREAD_MUTEX_TIMED_NP: number = 0;
export const PTHREAD_MUTEX_RECURSIVE_NP: number = 1;
export const PTHREAD_MUTEX_ERRORCHECK_NP: number = 2;
export const PTHREAD_MUTEX_ADAPTIVE_NP: number = 3;
export const PTHREAD_MUTEX_NORMAL: number = 0;
export const PTHREAD_MUTEX_RECURSIVE: number = 1;
export const PTHREAD_MUTEX_ERRORCHECK: number = 2;
export const PTHREAD_MUTEX_DEFAULT: number = 0;
export const PTHREAD_MUTEX_FAST_NP: number = 0;
export const ABDAY_1: number = 131072;
export const ABDAY_2: number = 131073;
export const ABDAY_3: number = 131074;
export const ABDAY_4: number = 131075;
export const ABDAY_5: number = 131076;
export const ABDAY_6: number = 131077;
export const ABDAY_7: number = 131078;
export const DAY_1: number = 131079;
export const DAY_2: number = 131080;
export const DAY_3: number = 131081;
export const DAY_4: number = 131082;
export const DAY_5: number = 131083;
export const DAY_6: number = 131084;
export const DAY_7: number = 131085;
export const ABMON_1: number = 131086;
export const ABMON_2: number = 131087;
export const ABMON_3: number = 131088;
export const ABMON_4: number = 131089;
export const ABMON_5: number = 131090;
export const ABMON_6: number = 131091;
export const ABMON_7: number = 131092;
export const ABMON_8: number = 131093;
export const ABMON_9: number = 131094;
export const ABMON_10: number = 131095;
export const ABMON_11: number = 131096;
export const ABMON_12: number = 131097;
export const MON_1: number = 131098;
export const MON_2: number = 131099;
export const MON_3: number = 131100;
export const MON_4: number = 131101;
export const MON_5: number = 131102;
export const MON_6: number = 131103;
export const MON_7: number = 131104;
export const MON_8: number = 131105;
export const MON_9: number = 131106;
export const MON_10: number = 131107;
export const MON_11: number = 131108;
export const MON_12: number = 131109;
export const AM_STR: number = 131110;
export const PM_STR: number = 131111;
export const D_T_FMT: number = 131112;
export const D_FMT: number = 131113;
export const T_FMT: number = 131114;
export const T_FMT_AMPM: number = 131115;
export const ERA: number = 131116;
export const __ERA_YEAR: number = 131117;
export const ERA_D_FMT: number = 131118;
export const ALT_DIGITS: number = 131119;
export const ERA_D_T_FMT: number = 131120;
export const ERA_T_FMT: number = 131121;
export const _NL_TIME_ERA_NUM_ENTRIES: number = 131122;
export const _NL_TIME_ERA_ENTRIES: number = 131123;
export const _NL_WABDAY_1: number = 131124;
export const _NL_WABDAY_2: number = 131125;
export const _NL_WABDAY_3: number = 131126;
export const _NL_WABDAY_4: number = 131127;
export const _NL_WABDAY_5: number = 131128;
export const _NL_WABDAY_6: number = 131129;
export const _NL_WABDAY_7: number = 131130;
export const _NL_WDAY_1: number = 131131;
export const _NL_WDAY_2: number = 131132;
export const _NL_WDAY_3: number = 131133;
export const _NL_WDAY_4: number = 131134;
export const _NL_WDAY_5: number = 131135;
export const _NL_WDAY_6: number = 131136;
export const _NL_WDAY_7: number = 131137;
export const _NL_WABMON_1: number = 131138;
export const _NL_WABMON_2: number = 131139;
export const _NL_WABMON_3: number = 131140;
export const _NL_WABMON_4: number = 131141;
export const _NL_WABMON_5: number = 131142;
export const _NL_WABMON_6: number = 131143;
export const _NL_WABMON_7: number = 131144;
export const _NL_WABMON_8: number = 131145;
export const _NL_WABMON_9: number = 131146;
export const _NL_WABMON_10: number = 131147;
export const _NL_WABMON_11: number = 131148;
export const _NL_WABMON_12: number = 131149;
export const _NL_WMON_1: number = 131150;
export const _NL_WMON_2: number = 131151;
export const _NL_WMON_3: number = 131152;
export const _NL_WMON_4: number = 131153;
export const _NL_WMON_5: number = 131154;
export const _NL_WMON_6: number = 131155;
export const _NL_WMON_7: number = 131156;
export const _NL_WMON_8: number = 131157;
export const _NL_WMON_9: number = 131158;
export const _NL_WMON_10: number = 131159;
export const _NL_WMON_11: number = 131160;
export const _NL_WMON_12: number = 131161;
export const _NL_WAM_STR: number = 131162;
export const _NL_WPM_STR: number = 131163;
export const _NL_WD_T_FMT: number = 131164;
export const _NL_WD_FMT: number = 131165;
export const _NL_WT_FMT: number = 131166;
export const _NL_WT_FMT_AMPM: number = 131167;
export const _NL_WERA_YEAR: number = 131168;
export const _NL_WERA_D_FMT: number = 131169;
export const _NL_WALT_DIGITS: number = 131170;
export const _NL_WERA_D_T_FMT: number = 131171;
export const _NL_WERA_T_FMT: number = 131172;
export const _NL_TIME_WEEK_NDAYS: number = 131173;
export const _NL_TIME_WEEK_1STDAY: number = 131174;
export const _NL_TIME_WEEK_1STWEEK: number = 131175;
export const _NL_TIME_FIRST_WEEKDAY: number = 131176;
export const _NL_TIME_FIRST_WORKDAY: number = 131177;
export const _NL_TIME_CAL_DIRECTION: number = 131178;
export const _NL_TIME_TIMEZONE: number = 131179;
export const _DATE_FMT: number = 131180;
export const _NL_W_DATE_FMT: number = 131181;
export const _NL_TIME_CODESET: number = 131182;
export const __ALTMON_1: number = 131183;
export const __ALTMON_2: number = 131184;
export const __ALTMON_3: number = 131185;
export const __ALTMON_4: number = 131186;
export const __ALTMON_5: number = 131187;
export const __ALTMON_6: number = 131188;
export const __ALTMON_7: number = 131189;
export const __ALTMON_8: number = 131190;
export const __ALTMON_9: number = 131191;
export const __ALTMON_10: number = 131192;
export const __ALTMON_11: number = 131193;
export const __ALTMON_12: number = 131194;
export const _NL_WALTMON_1: number = 131195;
export const _NL_WALTMON_2: number = 131196;
export const _NL_WALTMON_3: number = 131197;
export const _NL_WALTMON_4: number = 131198;
export const _NL_WALTMON_5: number = 131199;
export const _NL_WALTMON_6: number = 131200;
export const _NL_WALTMON_7: number = 131201;
export const _NL_WALTMON_8: number = 131202;
export const _NL_WALTMON_9: number = 131203;
export const _NL_WALTMON_10: number = 131204;
export const _NL_WALTMON_11: number = 131205;
export const _NL_WALTMON_12: number = 131206;
export const _NL_ABALTMON_1: number = 131207;
export const _NL_ABALTMON_2: number = 131208;
export const _NL_ABALTMON_3: number = 131209;
export const _NL_ABALTMON_4: number = 131210;
export const _NL_ABALTMON_5: number = 131211;
export const _NL_ABALTMON_6: number = 131212;
export const _NL_ABALTMON_7: number = 131213;
export const _NL_ABALTMON_8: number = 131214;
export const _NL_ABALTMON_9: number = 131215;
export const _NL_ABALTMON_10: number = 131216;
export const _NL_ABALTMON_11: number = 131217;
export const _NL_ABALTMON_12: number = 131218;
export const _NL_WABALTMON_1: number = 131219;
export const _NL_WABALTMON_2: number = 131220;
export const _NL_WABALTMON_3: number = 131221;
export const _NL_WABALTMON_4: number = 131222;
export const _NL_WABALTMON_5: number = 131223;
export const _NL_WABALTMON_6: number = 131224;
export const _NL_WABALTMON_7: number = 131225;
export const _NL_WABALTMON_8: number = 131226;
export const _NL_WABALTMON_9: number = 131227;
export const _NL_WABALTMON_10: number = 131228;
export const _NL_WABALTMON_11: number = 131229;
export const _NL_WABALTMON_12: number = 131230;
export const _NL_NUM_LC_TIME: number = 131231;
export const _NL_COLLATE_NRULES: number = 196608;
export const _NL_COLLATE_RULESETS: number = 196609;
export const _NL_COLLATE_TABLEMB: number = 196610;
export const _NL_COLLATE_WEIGHTMB: number = 196611;
export const _NL_COLLATE_EXTRAMB: number = 196612;
export const _NL_COLLATE_INDIRECTMB: number = 196613;
export const _NL_COLLATE_GAP1: number = 196614;
export const _NL_COLLATE_GAP2: number = 196615;
export const _NL_COLLATE_GAP3: number = 196616;
export const _NL_COLLATE_TABLEWC: number = 196617;
export const _NL_COLLATE_WEIGHTWC: number = 196618;
export const _NL_COLLATE_EXTRAWC: number = 196619;
export const _NL_COLLATE_INDIRECTWC: number = 196620;
export const _NL_COLLATE_SYMB_HASH_SIZEMB: number = 196621;
export const _NL_COLLATE_SYMB_TABLEMB: number = 196622;
export const _NL_COLLATE_SYMB_EXTRAMB: number = 196623;
export const _NL_COLLATE_COLLSEQMB: number = 196624;
export const _NL_COLLATE_COLLSEQWC: number = 196625;
export const _NL_COLLATE_CODESET: number = 196626;
export const _NL_NUM_LC_COLLATE: number = 196627;
export const _NL_CTYPE_CLASS: number = 0;
export const _NL_CTYPE_TOUPPER: number = 1;
export const _NL_CTYPE_GAP1: number = 2;
export const _NL_CTYPE_TOLOWER: number = 3;
export const _NL_CTYPE_GAP2: number = 4;
export const _NL_CTYPE_CLASS32: number = 5;
export const _NL_CTYPE_GAP3: number = 6;
export const _NL_CTYPE_GAP4: number = 7;
export const _NL_CTYPE_GAP5: number = 8;
export const _NL_CTYPE_GAP6: number = 9;
export const _NL_CTYPE_CLASS_NAMES: number = 10;
export const _NL_CTYPE_MAP_NAMES: number = 11;
export const _NL_CTYPE_WIDTH: number = 12;
export const _NL_CTYPE_MB_CUR_MAX: number = 13;
export const _NL_CTYPE_CODESET_NAME: number = 14;
export const CODESET: number = 14;
export const _NL_CTYPE_TOUPPER32: number = 15;
export const _NL_CTYPE_TOLOWER32: number = 16;
export const _NL_CTYPE_CLASS_OFFSET: number = 17;
export const _NL_CTYPE_MAP_OFFSET: number = 18;
export const _NL_CTYPE_INDIGITS_MB_LEN: number = 19;
export const _NL_CTYPE_INDIGITS0_MB: number = 20;
export const _NL_CTYPE_INDIGITS1_MB: number = 21;
export const _NL_CTYPE_INDIGITS2_MB: number = 22;
export const _NL_CTYPE_INDIGITS3_MB: number = 23;
export const _NL_CTYPE_INDIGITS4_MB: number = 24;
export const _NL_CTYPE_INDIGITS5_MB: number = 25;
export const _NL_CTYPE_INDIGITS6_MB: number = 26;
export const _NL_CTYPE_INDIGITS7_MB: number = 27;
export const _NL_CTYPE_INDIGITS8_MB: number = 28;
export const _NL_CTYPE_INDIGITS9_MB: number = 29;
export const _NL_CTYPE_INDIGITS_WC_LEN: number = 30;
export const _NL_CTYPE_INDIGITS0_WC: number = 31;
export const _NL_CTYPE_INDIGITS1_WC: number = 32;
export const _NL_CTYPE_INDIGITS2_WC: number = 33;
export const _NL_CTYPE_INDIGITS3_WC: number = 34;
export const _NL_CTYPE_INDIGITS4_WC: number = 35;
export const _NL_CTYPE_INDIGITS5_WC: number = 36;
export const _NL_CTYPE_INDIGITS6_WC: number = 37;
export const _NL_CTYPE_INDIGITS7_WC: number = 38;
export const _NL_CTYPE_INDIGITS8_WC: number = 39;
export const _NL_CTYPE_INDIGITS9_WC: number = 40;
export const _NL_CTYPE_OUTDIGIT0_MB: number = 41;
export const _NL_CTYPE_OUTDIGIT1_MB: number = 42;
export const _NL_CTYPE_OUTDIGIT2_MB: number = 43;
export const _NL_CTYPE_OUTDIGIT3_MB: number = 44;
export const _NL_CTYPE_OUTDIGIT4_MB: number = 45;
export const _NL_CTYPE_OUTDIGIT5_MB: number = 46;
export const _NL_CTYPE_OUTDIGIT6_MB: number = 47;
export const _NL_CTYPE_OUTDIGIT7_MB: number = 48;
export const _NL_CTYPE_OUTDIGIT8_MB: number = 49;
export const _NL_CTYPE_OUTDIGIT9_MB: number = 50;
export const _NL_CTYPE_OUTDIGIT0_WC: number = 51;
export const _NL_CTYPE_OUTDIGIT1_WC: number = 52;
export const _NL_CTYPE_OUTDIGIT2_WC: number = 53;
export const _NL_CTYPE_OUTDIGIT3_WC: number = 54;
export const _NL_CTYPE_OUTDIGIT4_WC: number = 55;
export const _NL_CTYPE_OUTDIGIT5_WC: number = 56;
export const _NL_CTYPE_OUTDIGIT6_WC: number = 57;
export const _NL_CTYPE_OUTDIGIT7_WC: number = 58;
export const _NL_CTYPE_OUTDIGIT8_WC: number = 59;
export const _NL_CTYPE_OUTDIGIT9_WC: number = 60;
export const _NL_CTYPE_TRANSLIT_TAB_SIZE: number = 61;
export const _NL_CTYPE_TRANSLIT_FROM_IDX: number = 62;
export const _NL_CTYPE_TRANSLIT_FROM_TBL: number = 63;
export const _NL_CTYPE_TRANSLIT_TO_IDX: number = 64;
export const _NL_CTYPE_TRANSLIT_TO_TBL: number = 65;
export const _NL_CTYPE_TRANSLIT_DEFAULT_MISSING_LEN: number = 66;
export const _NL_CTYPE_TRANSLIT_DEFAULT_MISSING: number = 67;
export const _NL_CTYPE_TRANSLIT_IGNORE_LEN: number = 68;
export const _NL_CTYPE_TRANSLIT_IGNORE: number = 69;
export const _NL_CTYPE_MAP_TO_NONASCII: number = 70;
export const _NL_CTYPE_NONASCII_CASE: number = 71;
export const _NL_CTYPE_EXTRA_MAP_1: number = 72;
export const _NL_CTYPE_EXTRA_MAP_2: number = 73;
export const _NL_CTYPE_EXTRA_MAP_3: number = 74;
export const _NL_CTYPE_EXTRA_MAP_4: number = 75;
export const _NL_CTYPE_EXTRA_MAP_5: number = 76;
export const _NL_CTYPE_EXTRA_MAP_6: number = 77;
export const _NL_CTYPE_EXTRA_MAP_7: number = 78;
export const _NL_CTYPE_EXTRA_MAP_8: number = 79;
export const _NL_CTYPE_EXTRA_MAP_9: number = 80;
export const _NL_CTYPE_EXTRA_MAP_10: number = 81;
export const _NL_CTYPE_EXTRA_MAP_11: number = 82;
export const _NL_CTYPE_EXTRA_MAP_12: number = 83;
export const _NL_CTYPE_EXTRA_MAP_13: number = 84;
export const _NL_CTYPE_EXTRA_MAP_14: number = 85;
export const _NL_NUM_LC_CTYPE: number = 86;
export const __INT_CURR_SYMBOL: number = 262144;
export const __CURRENCY_SYMBOL: number = 262145;
export const __MON_DECIMAL_POINT: number = 262146;
export const __MON_THOUSANDS_SEP: number = 262147;
export const __MON_GROUPING: number = 262148;
export const __POSITIVE_SIGN: number = 262149;
export const __NEGATIVE_SIGN: number = 262150;
export const __INT_FRAC_DIGITS: number = 262151;
export const __FRAC_DIGITS: number = 262152;
export const __P_CS_PRECEDES: number = 262153;
export const __P_SEP_BY_SPACE: number = 262154;
export const __N_CS_PRECEDES: number = 262155;
export const __N_SEP_BY_SPACE: number = 262156;
export const __P_SIGN_POSN: number = 262157;
export const __N_SIGN_POSN: number = 262158;
export const _NL_MONETARY_CRNCYSTR: number = 262159;
export const __INT_P_CS_PRECEDES: number = 262160;
export const __INT_P_SEP_BY_SPACE: number = 262161;
export const __INT_N_CS_PRECEDES: number = 262162;
export const __INT_N_SEP_BY_SPACE: number = 262163;
export const __INT_P_SIGN_POSN: number = 262164;
export const __INT_N_SIGN_POSN: number = 262165;
export const _NL_MONETARY_DUO_INT_CURR_SYMBOL: number = 262166;
export const _NL_MONETARY_DUO_CURRENCY_SYMBOL: number = 262167;
export const _NL_MONETARY_DUO_INT_FRAC_DIGITS: number = 262168;
export const _NL_MONETARY_DUO_FRAC_DIGITS: number = 262169;
export const _NL_MONETARY_DUO_P_CS_PRECEDES: number = 262170;
export const _NL_MONETARY_DUO_P_SEP_BY_SPACE: number = 262171;
export const _NL_MONETARY_DUO_N_CS_PRECEDES: number = 262172;
export const _NL_MONETARY_DUO_N_SEP_BY_SPACE: number = 262173;
export const _NL_MONETARY_DUO_INT_P_CS_PRECEDES: number = 262174;
export const _NL_MONETARY_DUO_INT_P_SEP_BY_SPACE: number = 262175;
export const _NL_MONETARY_DUO_INT_N_CS_PRECEDES: number = 262176;
export const _NL_MONETARY_DUO_INT_N_SEP_BY_SPACE: number = 262177;
export const _NL_MONETARY_DUO_P_SIGN_POSN: number = 262178;
export const _NL_MONETARY_DUO_N_SIGN_POSN: number = 262179;
export const _NL_MONETARY_DUO_INT_P_SIGN_POSN: number = 262180;
export const _NL_MONETARY_DUO_INT_N_SIGN_POSN: number = 262181;
export const _NL_MONETARY_UNO_VALID_FROM: number = 262182;
export const _NL_MONETARY_UNO_VALID_TO: number = 262183;
export const _NL_MONETARY_DUO_VALID_FROM: number = 262184;
export const _NL_MONETARY_DUO_VALID_TO: number = 262185;
export const _NL_MONETARY_CONVERSION_RATE: number = 262186;
export const _NL_MONETARY_DECIMAL_POINT_WC: number = 262187;
export const _NL_MONETARY_THOUSANDS_SEP_WC: number = 262188;
export const _NL_MONETARY_CODESET: number = 262189;
export const _NL_NUM_LC_MONETARY: number = 262190;
export const __DECIMAL_POINT: number = 65536;
export const RADIXCHAR: number = 65536;
export const __THOUSANDS_SEP: number = 65537;
export const THOUSEP: number = 65537;
export const __GROUPING: number = 65538;
export const _NL_NUMERIC_DECIMAL_POINT_WC: number = 65539;
export const _NL_NUMERIC_THOUSANDS_SEP_WC: number = 65540;
export const _NL_NUMERIC_CODESET: number = 65541;
export const _NL_NUM_LC_NUMERIC: number = 65542;
export const __YESEXPR: number = 327680;
export const __NOEXPR: number = 327681;
export const __YESSTR: number = 327682;
export const __NOSTR: number = 327683;
export const _NL_MESSAGES_CODESET: number = 327684;
export const _NL_NUM_LC_MESSAGES: number = 327685;
export const _NL_PAPER_HEIGHT: number = 458752;
export const _NL_PAPER_WIDTH: number = 458753;
export const _NL_PAPER_CODESET: number = 458754;
export const _NL_NUM_LC_PAPER: number = 458755;
export const _NL_NAME_NAME_FMT: number = 524288;
export const _NL_NAME_NAME_GEN: number = 524289;
export const _NL_NAME_NAME_MR: number = 524290;
export const _NL_NAME_NAME_MRS: number = 524291;
export const _NL_NAME_NAME_MISS: number = 524292;
export const _NL_NAME_NAME_MS: number = 524293;
export const _NL_NAME_CODESET: number = 524294;
export const _NL_NUM_LC_NAME: number = 524295;
export const _NL_ADDRESS_POSTAL_FMT: number = 589824;
export const _NL_ADDRESS_COUNTRY_NAME: number = 589825;
export const _NL_ADDRESS_COUNTRY_POST: number = 589826;
export const _NL_ADDRESS_COUNTRY_AB2: number = 589827;
export const _NL_ADDRESS_COUNTRY_AB3: number = 589828;
export const _NL_ADDRESS_COUNTRY_CAR: number = 589829;
export const _NL_ADDRESS_COUNTRY_NUM: number = 589830;
export const _NL_ADDRESS_COUNTRY_ISBN: number = 589831;
export const _NL_ADDRESS_LANG_NAME: number = 589832;
export const _NL_ADDRESS_LANG_AB: number = 589833;
export const _NL_ADDRESS_LANG_TERM: number = 589834;
export const _NL_ADDRESS_LANG_LIB: number = 589835;
export const _NL_ADDRESS_CODESET: number = 589836;
export const _NL_NUM_LC_ADDRESS: number = 589837;
export const _NL_TELEPHONE_TEL_INT_FMT: number = 655360;
export const _NL_TELEPHONE_TEL_DOM_FMT: number = 655361;
export const _NL_TELEPHONE_INT_SELECT: number = 655362;
export const _NL_TELEPHONE_INT_PREFIX: number = 655363;
export const _NL_TELEPHONE_CODESET: number = 655364;
export const _NL_NUM_LC_TELEPHONE: number = 655365;
export const _NL_MEASUREMENT_MEASUREMENT: number = 720896;
export const _NL_MEASUREMENT_CODESET: number = 720897;
export const _NL_NUM_LC_MEASUREMENT: number = 720898;
export const _NL_IDENTIFICATION_TITLE: number = 786432;
export const _NL_IDENTIFICATION_SOURCE: number = 786433;
export const _NL_IDENTIFICATION_ADDRESS: number = 786434;
export const _NL_IDENTIFICATION_CONTACT: number = 786435;
export const _NL_IDENTIFICATION_EMAIL: number = 786436;
export const _NL_IDENTIFICATION_TEL: number = 786437;
export const _NL_IDENTIFICATION_FAX: number = 786438;
export const _NL_IDENTIFICATION_LANGUAGE: number = 786439;
export const _NL_IDENTIFICATION_TERRITORY: number = 786440;
export const _NL_IDENTIFICATION_AUDIENCE: number = 786441;
export const _NL_IDENTIFICATION_APPLICATION: number = 786442;
export const _NL_IDENTIFICATION_ABBREVIATION: number = 786443;
export const _NL_IDENTIFICATION_REVISION: number = 786444;
export const _NL_IDENTIFICATION_DATE: number = 786445;
export const _NL_IDENTIFICATION_CATEGORY: number = 786446;
export const _NL_IDENTIFICATION_CODESET: number = 786447;
export const _NL_NUM_LC_IDENTIFICATION: number = 786448;
export const _NL_NUM: number = 786449;
export type uint32_t = number;
export type __uint32_t = number;
export type int64_t = bigint;
export type __int64_t = number;
export type size_t = number;
export type uint64_t = bigint;
export type __uint64_t = number;
export type uint16_t = number;
export type __uint16_t = number;
export type uint8_t = number;
export type __uint8_t = number;
export type uintptr_t = number;
export type int16_t = number;
export type __int16_t = number;
export type int32_t = number;
export type __int32_t = number;
export type ssize_t = number;
export type __ssize_t = number;
export type int8_t = number;
export type __int8_t = number;
export type __compar_fn_t = (a0: any, a1: any) => number;
export type off_t = number;
export type __off_t = number;
export type __ino_t = number;
export type sig_atomic_t = number;
export type __sig_atomic_t = number;
export type __time_t = number;
export type __suseconds_t = number;
export type socklen_t = number;
export type __socklen_t = number;
export type clockid_t = number;
export type __clockid_t = number;
export type __syscall_slong_t = number;
export type sa_family_t = number;
export type time_t = number;
export type pid_t = number;
export type __pid_t = number;
export type __off64_t = number;
export type __dev_t = number;
export type __nlink_t = number;
export type __mode_t = number;
export type __uid_t = number;
export type __gid_t = number;
export type __blksize_t = number;
export type __blkcnt_t = number;
export type mode_t = number;
export type uid_t = number;
export type gid_t = number;
export type __sighandler_t = (a0: number) => void;
export type intptr_t = number;
export type in_port_t = number;
export type in_addr_t = number;
export type char32_t = number;
export type __uint_least32_t = number;
export type char16_t = number;
export type __uint_least16_t = number;
export type dev_t = number;
export type ino_t = number;
export type __rlimit_resource_t = number;
export type rlim_t = number;
export type __rlim_t = number;
export type key_t = number;
export type __key_t = number;
export type shmatt_t = number;
export type __syscall_ulong_t = number;
export type nfds_t = number;
export type __rusage_who_t = number;
export type u_char = number;
export type __u_char = number;
export type u_int = number;
export type __u_int = number;
export type wchar_t = number;
export type wint_t = number;
export type __itimer_which_t = number;
export type ptrdiff_t = number;
export type nl_item = number;
export type intmax_t = number;
export type __intmax_t = number;
export type uintmax_t = number;
export type __uintmax_t = number;
export type int_fast32_t = number;
export type int_fast64_t = number;
export type uint_fast64_t = number;

export class __sigset_t extends Struct {
  __val: Arr<number> = newArray(16, 0);
  $copy(s: any): void { setArr(this.__val, s.__val, 16); }
  $clear(): void { zeroArr(this.__val, "un64", 16, null); }
  static at(p: __sigset_t, i: number): __sigset_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["__val", 0, "un64[]", 16]];
}

/** ISO C `broken-down time' structure. */
export class tm_ extends Struct {
  /** Seconds.	[0-60] (1 leap second) */
  tm_sec: number = 0;
  /** Minutes.	[0-59] */
  tm_min: number = 0;
  /** Hours.	[0-23] */
  tm_hour: number = 0;
  /** Day.		[1-31] */
  tm_mday: number = 0;
  /** Month.	[0-11] */
  tm_mon: number = 0;
  /** Year	- 1900. */
  tm_year: number = 0;
  /** Day of week.	[0-6] */
  tm_wday: number = 0;
  /** Days in year.[0-365] */
  tm_yday: number = 0;
  /** DST.		[-1/0/1] */
  tm_isdst: number = 0;
  /** Seconds east of UTC. */
  tm_gmtoff: number = 0;
  /** Timezone abbreviation. */
  tm_zone: Ptr = null;
  $copy(s: any): void { this.tm_sec = s.tm_sec; this.tm_min = s.tm_min; this.tm_hour = s.tm_hour; this.tm_mday = s.tm_mday; this.tm_mon = s.tm_mon; this.tm_year = s.tm_year; this.tm_wday = s.tm_wday; this.tm_yday = s.tm_yday; this.tm_isdst = s.tm_isdst; this.tm_gmtoff = s.tm_gmtoff; this.tm_zone = s.tm_zone; }
  $clear(): void { this.tm_sec = 0; this.tm_min = 0; this.tm_hour = 0; this.tm_mday = 0; this.tm_mon = 0; this.tm_year = 0; this.tm_wday = 0; this.tm_yday = 0; this.tm_isdst = 0; this.tm_gmtoff = 0; this.tm_zone = null; }
  static at(p: tm_, i: number): tm_ { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["tm_sec", 0, "i32", 0], ["tm_min", 4, "i32", 0], ["tm_hour", 8, "i32", 0], ["tm_mday", 12, "i32", 0], ["tm_mon", 16, "i32", 0], ["tm_year", 20, "i32", 0], ["tm_wday", 24, "i32", 0], ["tm_yday", 28, "i32", 0], ["tm_isdst", 32, "i32", 0], ["tm_gmtoff", 40, "n64", 0], ["tm_zone", 48, "ptr", 0]];
}

/**
 * A time value that is accurate to the nearest
 * microsecond but also has a range of years.
 */
export class timeval extends Struct {
  /** Seconds. */
  tv_sec: number = 0;
  /** Microseconds. */
  tv_usec: number = 0;
  $copy(s: any): void { this.tv_sec = s.tv_sec; this.tv_usec = s.tv_usec; }
  $clear(): void { this.tv_sec = 0; this.tv_usec = 0; }
  static at(p: timeval, i: number): timeval { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tv_sec", 0, "n64", 0], ["tv_usec", 8, "n64", 0]];
}

/**
 * POSIX.1b structure for a time value.  This is like a `struct timeval' but
 * has nanoseconds instead of microseconds.
 */
export class timespec extends Struct {
  /** Seconds. */
  tv_sec: number = 0;
  /** Nanoseconds. */
  tv_nsec: number = 0;
  $copy(s: any): void { this.tv_sec = s.tv_sec; this.tv_nsec = s.tv_nsec; }
  $clear(): void { this.tv_sec = 0; this.tv_nsec = 0; }
  static at(p: timespec, i: number): timespec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tv_sec", 0, "n64", 0], ["tv_nsec", 8, "n64", 0]];
}

export class dirent extends Struct {
  d_ino: number = 0;
  d_off: number = 0;
  d_reclen: number = 0;
  d_type: number = 0;
  /** We must not include limits.h! */
  d_name: Ptr = newBytes(256);
  $copy(s: any): void { this.d_ino = s.d_ino; this.d_off = s.d_off; this.d_reclen = s.d_reclen; this.d_type = s.d_type; setArr(this.d_name, s.d_name, 256); }
  $clear(): void { this.d_ino = 0; this.d_off = 0; this.d_reclen = 0; this.d_type = 0; zeroArr(this.d_name, "mem", 256, null); }
  static at(p: dirent, i: number): dirent { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 280;
  static $layout: Layout = [["d_ino", 0, "un64", 0], ["d_off", 8, "n64", 0], ["d_reclen", 16, "u16", 0], ["d_type", 18, "u8", 0], ["d_name", 19, "mem[]", 256]];
}

export class __pthread_mutex_s extends Struct {
  __lock: number = 0;
  __count: number = 0;
  __owner: number = 0;
  __nusers: number = 0;
  __kind: number = 0;
  __spins: number = 0;
  __elision: number = 0;
  __list: __pthread_list_t = new __pthread_list_t();
  $copy(s: any): void { this.__lock = s.__lock; this.__count = s.__count; this.__owner = s.__owner; this.__nusers = s.__nusers; this.__kind = s.__kind; this.__spins = s.__spins; this.__elision = s.__elision; this.__list.$set(s.__list); }
  $clear(): void { this.__lock = 0; this.__count = 0; this.__owner = 0; this.__nusers = 0; this.__kind = 0; this.__spins = 0; this.__elision = 0; this.__list.$zero(); }
  static at(p: __pthread_mutex_s, i: number): __pthread_mutex_s { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["__lock", 0, "i32", 0], ["__count", 4, "u32", 0], ["__owner", 8, "i32", 0], ["__nusers", 12, "u32", 0], ["__kind", 16, "i32", 0], ["__spins", 20, "i16", 0], ["__elision", 22, "i16", 0], ["__list", 24, "obj", 0, () => __pthread_list_t]];
}

/**
 * Data structure used to pass permission information to IPC operations.
 * It follows the kernel ipc64_perm size so the syscall can be made directly
 * without temporary buffer copy.  However, since glibc defines the MODE
 * field as mode_t per POSIX definition (BZ#18231), it omits the __PAD1 field
 * (since glibc does not export mode_t as 16-bit for any architecture).
 */
export class ipc_perm extends Struct {
  /** Key. */
  __key: number = 0;
  /** Owner's user ID. */
  uid: number = 0;
  /** Owner's group ID. */
  gid: number = 0;
  /** Creator's user ID. */
  cuid: number = 0;
  /** Creator's group ID. */
  cgid: number = 0;
  /** Read/write permission. */
  mode: number = 0;
  /** Sequence number. */
  __seq: number = 0;
  __pad2: number = 0;
  __glibc_reserved1: number = 0;
  __glibc_reserved2: number = 0;
  $copy(s: any): void { this.__key = s.__key; this.uid = s.uid; this.gid = s.gid; this.cuid = s.cuid; this.cgid = s.cgid; this.mode = s.mode; this.__seq = s.__seq; this.__pad2 = s.__pad2; this.__glibc_reserved1 = s.__glibc_reserved1; this.__glibc_reserved2 = s.__glibc_reserved2; }
  $clear(): void { this.__key = 0; this.uid = 0; this.gid = 0; this.cuid = 0; this.cgid = 0; this.mode = 0; this.__seq = 0; this.__pad2 = 0; this.__glibc_reserved1 = 0; this.__glibc_reserved2 = 0; }
  static at(p: ipc_perm, i: number): ipc_perm { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["__key", 0, "i32", 0], ["uid", 4, "u32", 0], ["gid", 8, "u32", 0], ["cuid", 12, "u32", 0], ["cgid", 16, "u32", 0], ["mode", 20, "u32", 0], ["__seq", 24, "u16", 0], ["__pad2", 26, "u16", 0], ["__glibc_reserved1", 32, "un64", 0], ["__glibc_reserved2", 40, "un64", 0]];
}

/** Data structure describing a shared memory segment. */
export class shmid_ds extends bare(ipc_perm) {
  /** size of segment in bytes */
  shm_segsz: number = 0;
  /** time of last shmat() */
  shm_atime: number = 0;
  /** time of last shmdt() */
  shm_dtime: number = 0;
  /** time of last change by shmctl() */
  shm_ctime: number = 0;
  /** pid of creator */
  shm_cpid: number = 0;
  /** pid of last shmop */
  shm_lpid: number = 0;
  /** number of current attaches */
  shm_nattch: number = 0;
  __glibc_reserved5: number = 0;
  __glibc_reserved6: number = 0;
  constructor() { super(); this.__key = 0; this.uid = 0; this.gid = 0; this.cuid = 0; this.cgid = 0; this.mode = 0; this.__seq = 0; this.__pad2 = 0; this.__glibc_reserved1 = 0; this.__glibc_reserved2 = 0; }
  $copy(s: any): void { super.$copy(s); this.shm_segsz = s.shm_segsz; this.shm_atime = s.shm_atime; this.shm_dtime = s.shm_dtime; this.shm_ctime = s.shm_ctime; this.shm_cpid = s.shm_cpid; this.shm_lpid = s.shm_lpid; this.shm_nattch = s.shm_nattch; this.__glibc_reserved5 = s.__glibc_reserved5; this.__glibc_reserved6 = s.__glibc_reserved6; }
  $clear(): void { super.$clear(); this.shm_segsz = 0; this.shm_atime = 0; this.shm_dtime = 0; this.shm_ctime = 0; this.shm_cpid = 0; this.shm_lpid = 0; this.shm_nattch = 0; this.__glibc_reserved5 = 0; this.__glibc_reserved6 = 0; }
  static at(p: shmid_ds, i: number): shmid_ds { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["shm_segsz", 48, "un64", 0], ["shm_atime", 56, "n64", 0], ["shm_dtime", 64, "n64", 0], ["shm_ctime", 72, "n64", 0], ["shm_cpid", 80, "i32", 0], ["shm_lpid", 84, "i32", 0], ["shm_nattch", 88, "un64", 0], ["__glibc_reserved5", 96, "un64", 0], ["__glibc_reserved6", 104, "un64", 0]];
}

/** Structure for scatter/gather I/O. */
export class iovec extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Pointer to data. */
  get iov_base(): any { return getPtr(this.$m, this.$o, null) as any; }
  set iov_base(v: any) { setPtr(this.$m, this.$o, v); }
  /** Length of data. */
  get iov_len(): number { return this.$m.getUn64(this.$o + 8); }
  set iov_len(v: number) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): iovec { return p === null || p.constructor === iovec ? p : p.$m !== undefined ? new iovec(p.$m, p.$o) : asView(iovec, p); }
  static at(p: Ptr, i: number): iovec { return new iovec(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): iovec { return new iovec(p.$m, p.$o + n); }
  static alloc(n: number = 16): iovec { const o = reserve(n); return new iovec(reserved, o); }
  static palloc(n: number = 16): iovec { const o = allocator.take(allocator.current(), n); return new iovec(reserved, o); }
  static $size = 16;
}

export class stat_ extends Struct {
  /** Device. */
  st_dev: number = 0;
  /** File serial number. */
  st_ino: number = 0;
  /** Link count. */
  st_nlink: number = 0;
  /** File mode. */
  st_mode: number = 0;
  /** User ID of the file's owner. */
  st_uid: number = 0;
  /** Group ID of the file's group. */
  st_gid: number = 0;
  __pad0: number = 0;
  /** Device number, if device. */
  st_rdev: number = 0;
  /** Size of file, in bytes. */
  st_size: number = 0;
  /** Optimal block size for I/O. */
  st_blksize: number = 0;
  /** Number 512-byte blocks allocated. */
  st_blocks: number = 0;
  /** Time of last access. */
  st_atim: timespec = new timespec();
  /** Time of last modification. */
  st_mtim: timespec = new timespec();
  /** Time of last status change. */
  st_ctim: timespec = new timespec();
  __glibc_reserved: Arr<number> = newArray(3, 0);
  $copy(s: any): void { this.st_dev = s.st_dev; this.st_ino = s.st_ino; this.st_nlink = s.st_nlink; this.st_mode = s.st_mode; this.st_uid = s.st_uid; this.st_gid = s.st_gid; this.__pad0 = s.__pad0; this.st_rdev = s.st_rdev; this.st_size = s.st_size; this.st_blksize = s.st_blksize; this.st_blocks = s.st_blocks; this.st_atim.$set(s.st_atim); this.st_mtim.$set(s.st_mtim); this.st_ctim.$set(s.st_ctim); setArr(this.__glibc_reserved, s.__glibc_reserved, 3); }
  $clear(): void { this.st_dev = 0; this.st_ino = 0; this.st_nlink = 0; this.st_mode = 0; this.st_uid = 0; this.st_gid = 0; this.__pad0 = 0; this.st_rdev = 0; this.st_size = 0; this.st_blksize = 0; this.st_blocks = 0; this.st_atim.$zero(); this.st_mtim.$zero(); this.st_ctim.$zero(); zeroArr(this.__glibc_reserved, "n64", 3, null); }
  static at(p: stat_, i: number): stat_ { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["st_dev", 0, "un64", 0], ["st_ino", 8, "un64", 0], ["st_nlink", 16, "un64", 0], ["st_mode", 24, "u32", 0], ["st_uid", 28, "u32", 0], ["st_gid", 32, "u32", 0], ["__pad0", 36, "i32", 0], ["st_rdev", 40, "un64", 0], ["st_size", 48, "n64", 0], ["st_blksize", 56, "n64", 0], ["st_blocks", 64, "n64", 0], ["st_atim", 72, "obj", 0, () => timespec], ["st_mtim", 88, "obj", 0, () => timespec], ["st_ctim", 104, "obj", 0, () => timespec], ["__glibc_reserved", 120, "n64[]", 3]];
}

/** Calling environment, plus possibly a saved signal mask. */
export class __jmp_buf_tag extends Struct {
  /** Calling environment. */
  __jmpbuf: Arr<number> = newArray(8, 0);
  /** Saved the signal mask? */
  __mask_was_saved: number = 0;
  /** Saved signal mask. */
  __saved_mask: __sigset_t = new __sigset_t();
  $copy(s: any): void { setArr(this.__jmpbuf, s.__jmpbuf, 8); this.__mask_was_saved = s.__mask_was_saved; this.__saved_mask.$set(s.__saved_mask); }
  $clear(): void { zeroArr(this.__jmpbuf, "n64", 8, null); this.__mask_was_saved = 0; this.__saved_mask.$zero(); }
  static at(p: __jmp_buf_tag, i: number): __jmp_buf_tag { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 200;
  static $layout: Layout = [["__jmpbuf", 0, "n64[]", 8], ["__mask_was_saved", 64, "i32", 0], ["__saved_mask", 72, "obj", 0, () => __sigset_t]];
}

export class __locale_struct extends Struct {
  /** 13 = __LC_LAST. */
  __locales: Arr<__locale_data> = newArray(13, null);
  __ctype_b: Arr<number> = null;
  __ctype_tolower: Arr<number> = null;
  __ctype_toupper: Arr<number> = null;
  __names: Arr<Ptr> = newArray(13, null);
  $copy(s: any): void { setArr(this.__locales, s.__locales, 13); this.__ctype_b = s.__ctype_b; this.__ctype_tolower = s.__ctype_tolower; this.__ctype_toupper = s.__ctype_toupper; setArr(this.__names, s.__names, 13); }
  $clear(): void { zeroArr(this.__locales, "ptr", 13, null); this.__ctype_b = null; this.__ctype_tolower = null; this.__ctype_toupper = null; zeroArr(this.__names, "ptr", 13, null); }
  static at(p: __locale_struct, i: number): __locale_struct { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["__locales", 0, "ptr[]", 13], ["__ctype_b", 104, "ptr", 0], ["__ctype_tolower", 112, "ptr", 0], ["__ctype_toupper", 120, "ptr", 0], ["__names", 128, "ptr[]", 13]];
}

/** Structure describing the address of an AF_LOCAL (aka AF_UNIX) socket. */
export class sockaddr_un extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get sun_family(): number { return this.$m.getU16(this.$o); }
  set sun_family(v: number) { this.$m.setU16(this.$o, v); }
  /** Path name. */
  sun_path$at(i: number): number { return this.$m.getI8(this.$o + 2 + i); }
  sun_path$put(i: number, v: number): number { this.$m.setI8(this.$o + 2 + i, v); return v; }
  get sun_path(): Ptr { return new Ptr(this.$m, this.$o + 2); }
  set sun_path(v: Ptr) { setArr(this.sun_path, v, 108); }
  static of(p: any): sockaddr_un { return p === null || p.constructor === sockaddr_un ? p : p.$m !== undefined ? new sockaddr_un(p.$m, p.$o) : asView(sockaddr_un, p); }
  static at(p: Ptr, i: number): sockaddr_un { return new sockaddr_un(p.$m, p.$o + i * 110); }
  static from(p: Ptr, n: number): sockaddr_un { return new sockaddr_un(p.$m, p.$o + n); }
  static alloc(n: number = 110): sockaddr_un { const o = reserve(n); return new sockaddr_un(reserved, o); }
  static palloc(n: number = 110): sockaddr_un { const o = allocator.take(allocator.current(), n); return new sockaddr_un(reserved, o); }
  static $size = 110;
}

/** Internet address. */
export class in_addr extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get s_addr(): number { return this.$m.getU32(this.$o); }
  set s_addr(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): in_addr { return p === null || p.constructor === in_addr ? p : p.$m !== undefined ? new in_addr(p.$m, p.$o) : asView(in_addr, p); }
  static at(p: Ptr, i: number): in_addr { return new in_addr(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): in_addr { return new in_addr(p.$m, p.$o + n); }
  static alloc(n: number = 4): in_addr { const o = reserve(n); return new in_addr(reserved, o); }
  static palloc(n: number = 4): in_addr { const o = allocator.take(allocator.current(), n); return new in_addr(reserved, o); }
  static $size = 4;
}

/**
 * The purpose of all the unions is to have the kernel-compatible layout
 * while keeping the API type as 'long int', and among machines where
 * __syscall_slong_t is not 'long int', this only does the right thing
 * for little-endian ones, like x32.
 */
export class rusage extends bare(timeval) {
  ru_stime: timeval = new timeval();
  ru_maxrss: number = 0;
  get __ru_maxrss_word(): number { return this.ru_maxrss; }
  set __ru_maxrss_word(v: number) { this.ru_maxrss = v; }
  ru_ixrss: number = 0;
  get __ru_ixrss_word(): number { return this.ru_ixrss; }
  set __ru_ixrss_word(v: number) { this.ru_ixrss = v; }
  ru_idrss: number = 0;
  get __ru_idrss_word(): number { return this.ru_idrss; }
  set __ru_idrss_word(v: number) { this.ru_idrss = v; }
  ru_isrss: number = 0;
  get __ru_isrss_word(): number { return this.ru_isrss; }
  set __ru_isrss_word(v: number) { this.ru_isrss = v; }
  ru_minflt: number = 0;
  get __ru_minflt_word(): number { return this.ru_minflt; }
  set __ru_minflt_word(v: number) { this.ru_minflt = v; }
  ru_majflt: number = 0;
  get __ru_majflt_word(): number { return this.ru_majflt; }
  set __ru_majflt_word(v: number) { this.ru_majflt = v; }
  ru_nswap: number = 0;
  get __ru_nswap_word(): number { return this.ru_nswap; }
  set __ru_nswap_word(v: number) { this.ru_nswap = v; }
  ru_inblock: number = 0;
  get __ru_inblock_word(): number { return this.ru_inblock; }
  set __ru_inblock_word(v: number) { this.ru_inblock = v; }
  ru_oublock: number = 0;
  get __ru_oublock_word(): number { return this.ru_oublock; }
  set __ru_oublock_word(v: number) { this.ru_oublock = v; }
  ru_msgsnd: number = 0;
  get __ru_msgsnd_word(): number { return this.ru_msgsnd; }
  set __ru_msgsnd_word(v: number) { this.ru_msgsnd = v; }
  ru_msgrcv: number = 0;
  get __ru_msgrcv_word(): number { return this.ru_msgrcv; }
  set __ru_msgrcv_word(v: number) { this.ru_msgrcv = v; }
  ru_nsignals: number = 0;
  get __ru_nsignals_word(): number { return this.ru_nsignals; }
  set __ru_nsignals_word(v: number) { this.ru_nsignals = v; }
  ru_nvcsw: number = 0;
  get __ru_nvcsw_word(): number { return this.ru_nvcsw; }
  set __ru_nvcsw_word(v: number) { this.ru_nvcsw = v; }
  ru_nivcsw: number = 0;
  get __ru_nivcsw_word(): number { return this.ru_nivcsw; }
  set __ru_nivcsw_word(v: number) { this.ru_nivcsw = v; }
  constructor() { super(); this.tv_sec = 0; this.tv_usec = 0; }
  $copy(s: any): void { super.$copy(s); this.ru_stime.$set(s.ru_stime); this.ru_maxrss = s.ru_maxrss; this.ru_ixrss = s.ru_ixrss; this.ru_idrss = s.ru_idrss; this.ru_isrss = s.ru_isrss; this.ru_minflt = s.ru_minflt; this.ru_majflt = s.ru_majflt; this.ru_nswap = s.ru_nswap; this.ru_inblock = s.ru_inblock; this.ru_oublock = s.ru_oublock; this.ru_msgsnd = s.ru_msgsnd; this.ru_msgrcv = s.ru_msgrcv; this.ru_nsignals = s.ru_nsignals; this.ru_nvcsw = s.ru_nvcsw; this.ru_nivcsw = s.ru_nivcsw; }
  $clear(): void { super.$clear(); this.ru_stime.$zero(); this.ru_maxrss = 0; this.ru_ixrss = 0; this.ru_idrss = 0; this.ru_isrss = 0; this.ru_minflt = 0; this.ru_majflt = 0; this.ru_nswap = 0; this.ru_inblock = 0; this.ru_oublock = 0; this.ru_msgsnd = 0; this.ru_msgrcv = 0; this.ru_nsignals = 0; this.ru_nvcsw = 0; this.ru_nivcsw = 0; }
  static at(p: rusage, i: number): rusage { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["ru_stime", 16, "obj", 0, () => timeval], ["ru_maxrss", 32, "n64", 0], ["ru_ixrss", 40, "n64", 0], ["ru_idrss", 48, "n64", 0], ["ru_isrss", 56, "n64", 0], ["ru_minflt", 64, "n64", 0], ["ru_majflt", 72, "n64", 0], ["ru_nswap", 80, "n64", 0], ["ru_inblock", 88, "n64", 0], ["ru_oublock", 96, "n64", 0], ["ru_msgsnd", 104, "n64", 0], ["ru_msgrcv", 112, "n64", 0], ["ru_nsignals", 120, "n64", 0], ["ru_nvcsw", 128, "n64", 0], ["ru_nivcsw", 136, "n64", 0]];
}

/** Structure describing file times. */
export class utimbuf extends Struct {
  /** Access time. */
  actime: number = 0;
  /** Modification time. */
  modtime: number = 0;
  $copy(s: any): void { this.actime = s.actime; this.modtime = s.modtime; }
  $clear(): void { this.actime = 0; this.modtime = 0; }
  static at(p: utimbuf, i: number): utimbuf { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["actime", 0, "n64", 0], ["modtime", 8, "n64", 0]];
}

/** Data structure describing a polling request. */
export class pollfd extends Struct {
  /** File descriptor to poll. */
  fd: number = 0;
  /** Types of events poller cares about. */
  events: number = 0;
  /** Types of events that actually occurred. */
  revents: number = 0;
  $copy(s: any): void { this.fd = s.fd; this.events = s.events; this.revents = s.revents; }
  $clear(): void { this.fd = 0; this.events = 0; this.revents = 0; }
  static at(p: pollfd, i: number): pollfd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["fd", 0, "i32", 0], ["events", 4, "i16", 0], ["revents", 6, "i16", 0]];
}

/** Maximum resident set size (in kilobytes). */
export class rusage_u2 extends Struct {
  ru_maxrss: number = 0;
  get __ru_maxrss_word(): number { return this.ru_maxrss; }
  set __ru_maxrss_word(v: number) { this.ru_maxrss = v; }
  $copy(s: any): void { this.ru_maxrss = s.ru_maxrss; }
  $clear(): void { this.ru_maxrss = 0; }
  static at(p: rusage_u2, i: number): rusage_u2 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_maxrss", 0, "n64", 0]];
}

/** The group structure. */
export class group extends Struct {
  /** Group name. */
  gr_name: Ptr = null;
  /** Password. */
  gr_passwd: Ptr = null;
  /** Group ID. */
  gr_gid: number = 0;
  /** Member list. */
  gr_mem: Arr<Ptr> = null;
  $copy(s: any): void { this.gr_name = s.gr_name; this.gr_passwd = s.gr_passwd; this.gr_gid = s.gr_gid; this.gr_mem = s.gr_mem; }
  $clear(): void { this.gr_name = null; this.gr_passwd = null; this.gr_gid = 0; this.gr_mem = null; }
  static at(p: group, i: number): group { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["gr_name", 0, "ptr", 0], ["gr_passwd", 8, "ptr", 0], ["gr_gid", 16, "u32", 0], ["gr_mem", 24, "ptr", 0]];
}

/**
 * Amount of sharing of text segment memory
 * with other processes (kilobyte-seconds).
 */
export class rusage_u3 extends Struct {
  ru_ixrss: number = 0;
  get __ru_ixrss_word(): number { return this.ru_ixrss; }
  set __ru_ixrss_word(v: number) { this.ru_ixrss = v; }
  $copy(s: any): void { this.ru_ixrss = s.ru_ixrss; }
  $clear(): void { this.ru_ixrss = 0; }
  static at(p: rusage_u3, i: number): rusage_u3 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_ixrss", 0, "n64", 0]];
}

/** A record in the user database. */
export class passwd extends Struct {
  /** Username. */
  pw_name: Ptr = null;
  pw_passwd: Ptr = null;
  /** User ID. */
  pw_uid: number = 0;
  /** Group ID. */
  pw_gid: number = 0;
  /** Real name. */
  pw_gecos: Ptr = null;
  /** Home directory. */
  pw_dir: Ptr = null;
  /** Shell program. */
  pw_shell: Ptr = null;
  $copy(s: any): void { this.pw_name = s.pw_name; this.pw_passwd = s.pw_passwd; this.pw_uid = s.pw_uid; this.pw_gid = s.pw_gid; this.pw_gecos = s.pw_gecos; this.pw_dir = s.pw_dir; this.pw_shell = s.pw_shell; }
  $clear(): void { this.pw_name = null; this.pw_passwd = null; this.pw_uid = 0; this.pw_gid = 0; this.pw_gecos = null; this.pw_dir = null; this.pw_shell = null; }
  static at(p: passwd, i: number): passwd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["pw_name", 0, "ptr", 0], ["pw_passwd", 8, "ptr", 0], ["pw_uid", 16, "u32", 0], ["pw_gid", 20, "u32", 0], ["pw_gecos", 24, "ptr", 0], ["pw_dir", 32, "ptr", 0], ["pw_shell", 40, "ptr", 0]];
}

/** Structure giving information about numeric and monetary notation. */
export class lconv extends Struct {
  /** Decimal point character. */
  decimal_point$v: Ptr = null;
  decimal_point$p: Arr<Ptr> = null;
  get decimal_point(): Ptr { const p = this.decimal_point$p; return p === null ? this.decimal_point$v : p[0]; }
  set decimal_point(v: Ptr) { const p = this.decimal_point$p; if (p === null) this.decimal_point$v = v; else p[0] = v; }
  get decimal_point$(): Arr<Ptr> { return (this.decimal_point$p ??= fieldBox(this.decimal_point$v, "ptr")); }
  /** Thousands separator. */
  thousands_sep$v: Ptr = null;
  thousands_sep$p: Arr<Ptr> = null;
  get thousands_sep(): Ptr { const p = this.thousands_sep$p; return p === null ? this.thousands_sep$v : p[0]; }
  set thousands_sep(v: Ptr) { const p = this.thousands_sep$p; if (p === null) this.thousands_sep$v = v; else p[0] = v; }
  get thousands_sep$(): Arr<Ptr> { return (this.thousands_sep$p ??= fieldBox(this.thousands_sep$v, "ptr")); }
  grouping: Ptr = null;
  int_curr_symbol$v: Ptr = null;
  int_curr_symbol$p: Arr<Ptr> = null;
  get int_curr_symbol(): Ptr { const p = this.int_curr_symbol$p; return p === null ? this.int_curr_symbol$v : p[0]; }
  set int_curr_symbol(v: Ptr) { const p = this.int_curr_symbol$p; if (p === null) this.int_curr_symbol$v = v; else p[0] = v; }
  get int_curr_symbol$(): Arr<Ptr> { return (this.int_curr_symbol$p ??= fieldBox(this.int_curr_symbol$v, "ptr")); }
  /** Local currency symbol. */
  currency_symbol$v: Ptr = null;
  currency_symbol$p: Arr<Ptr> = null;
  get currency_symbol(): Ptr { const p = this.currency_symbol$p; return p === null ? this.currency_symbol$v : p[0]; }
  set currency_symbol(v: Ptr) { const p = this.currency_symbol$p; if (p === null) this.currency_symbol$v = v; else p[0] = v; }
  get currency_symbol$(): Arr<Ptr> { return (this.currency_symbol$p ??= fieldBox(this.currency_symbol$v, "ptr")); }
  /** Decimal point character. */
  mon_decimal_point$v: Ptr = null;
  mon_decimal_point$p: Arr<Ptr> = null;
  get mon_decimal_point(): Ptr { const p = this.mon_decimal_point$p; return p === null ? this.mon_decimal_point$v : p[0]; }
  set mon_decimal_point(v: Ptr) { const p = this.mon_decimal_point$p; if (p === null) this.mon_decimal_point$v = v; else p[0] = v; }
  get mon_decimal_point$(): Arr<Ptr> { return (this.mon_decimal_point$p ??= fieldBox(this.mon_decimal_point$v, "ptr")); }
  /** Thousands separator. */
  mon_thousands_sep$v: Ptr = null;
  mon_thousands_sep$p: Arr<Ptr> = null;
  get mon_thousands_sep(): Ptr { const p = this.mon_thousands_sep$p; return p === null ? this.mon_thousands_sep$v : p[0]; }
  set mon_thousands_sep(v: Ptr) { const p = this.mon_thousands_sep$p; if (p === null) this.mon_thousands_sep$v = v; else p[0] = v; }
  get mon_thousands_sep$(): Arr<Ptr> { return (this.mon_thousands_sep$p ??= fieldBox(this.mon_thousands_sep$v, "ptr")); }
  /** Like `grouping' element (above). */
  mon_grouping: Ptr = null;
  /** Sign for positive values. */
  positive_sign$v: Ptr = null;
  positive_sign$p: Arr<Ptr> = null;
  get positive_sign(): Ptr { const p = this.positive_sign$p; return p === null ? this.positive_sign$v : p[0]; }
  set positive_sign(v: Ptr) { const p = this.positive_sign$p; if (p === null) this.positive_sign$v = v; else p[0] = v; }
  get positive_sign$(): Arr<Ptr> { return (this.positive_sign$p ??= fieldBox(this.positive_sign$v, "ptr")); }
  /** Sign for negative values. */
  negative_sign$v: Ptr = null;
  negative_sign$p: Arr<Ptr> = null;
  get negative_sign(): Ptr { const p = this.negative_sign$p; return p === null ? this.negative_sign$v : p[0]; }
  set negative_sign(v: Ptr) { const p = this.negative_sign$p; if (p === null) this.negative_sign$v = v; else p[0] = v; }
  get negative_sign$(): Arr<Ptr> { return (this.negative_sign$p ??= fieldBox(this.negative_sign$v, "ptr")); }
  /** Int'l fractional digits. */
  int_frac_digits: number = 0;
  /** Local fractional digits. */
  frac_digits: number = 0;
  p_cs_precedes: number = 0;
  p_sep_by_space: number = 0;
  n_cs_precedes: number = 0;
  n_sep_by_space: number = 0;
  p_sign_posn: number = 0;
  n_sign_posn: number = 0;
  int_p_cs_precedes: number = 0;
  int_p_sep_by_space: number = 0;
  int_n_cs_precedes: number = 0;
  int_n_sep_by_space: number = 0;
  int_p_sign_posn: number = 0;
  int_n_sign_posn: number = 0;
  $copy(s: any): void { this.decimal_point = s.decimal_point; this.thousands_sep = s.thousands_sep; this.grouping = s.grouping; this.int_curr_symbol = s.int_curr_symbol; this.currency_symbol = s.currency_symbol; this.mon_decimal_point = s.mon_decimal_point; this.mon_thousands_sep = s.mon_thousands_sep; this.mon_grouping = s.mon_grouping; this.positive_sign = s.positive_sign; this.negative_sign = s.negative_sign; this.int_frac_digits = s.int_frac_digits; this.frac_digits = s.frac_digits; this.p_cs_precedes = s.p_cs_precedes; this.p_sep_by_space = s.p_sep_by_space; this.n_cs_precedes = s.n_cs_precedes; this.n_sep_by_space = s.n_sep_by_space; this.p_sign_posn = s.p_sign_posn; this.n_sign_posn = s.n_sign_posn; this.int_p_cs_precedes = s.int_p_cs_precedes; this.int_p_sep_by_space = s.int_p_sep_by_space; this.int_n_cs_precedes = s.int_n_cs_precedes; this.int_n_sep_by_space = s.int_n_sep_by_space; this.int_p_sign_posn = s.int_p_sign_posn; this.int_n_sign_posn = s.int_n_sign_posn; }
  $clear(): void { this.decimal_point = null; this.thousands_sep = null; this.grouping = null; this.int_curr_symbol = null; this.currency_symbol = null; this.mon_decimal_point = null; this.mon_thousands_sep = null; this.mon_grouping = null; this.positive_sign = null; this.negative_sign = null; this.int_frac_digits = 0; this.frac_digits = 0; this.p_cs_precedes = 0; this.p_sep_by_space = 0; this.n_cs_precedes = 0; this.n_sep_by_space = 0; this.p_sign_posn = 0; this.n_sign_posn = 0; this.int_p_cs_precedes = 0; this.int_p_sep_by_space = 0; this.int_n_cs_precedes = 0; this.int_n_sep_by_space = 0; this.int_p_sign_posn = 0; this.int_n_sign_posn = 0; }
  static at(p: lconv, i: number): lconv { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["decimal_point", 0, "ptr", 0], ["thousands_sep", 8, "ptr", 0], ["grouping", 16, "ptr", 0], ["int_curr_symbol", 24, "ptr", 0], ["currency_symbol", 32, "ptr", 0], ["mon_decimal_point", 40, "ptr", 0], ["mon_thousands_sep", 48, "ptr", 0], ["mon_grouping", 56, "ptr", 0], ["positive_sign", 64, "ptr", 0], ["negative_sign", 72, "ptr", 0], ["int_frac_digits", 80, "i8", 0], ["frac_digits", 81, "i8", 0], ["p_cs_precedes", 82, "i8", 0], ["p_sep_by_space", 83, "i8", 0], ["n_cs_precedes", 84, "i8", 0], ["n_sep_by_space", 85, "i8", 0], ["p_sign_posn", 86, "i8", 0], ["n_sign_posn", 87, "i8", 0], ["int_p_cs_precedes", 88, "i8", 0], ["int_p_sep_by_space", 89, "i8", 0], ["int_n_cs_precedes", 90, "i8", 0], ["int_n_sep_by_space", 91, "i8", 0], ["int_p_sign_posn", 92, "i8", 0], ["int_n_sign_posn", 93, "i8", 0]];
}

export class __pthread_list_t extends Struct {
  __prev: __pthread_list_t = null;
  __next: __pthread_list_t = null;
  $copy(s: any): void { this.__prev = s.__prev; this.__next = s.__next; }
  $clear(): void { this.__prev = null; this.__next = null; }
  static at(p: __pthread_list_t, i: number): __pthread_list_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["__prev", 0, "ptr", 0], ["__next", 8, "ptr", 0]];
}

/** Amount of data segment memory used (kilobyte-seconds). */
export class rusage_u4 extends Struct {
  ru_idrss: number = 0;
  get __ru_idrss_word(): number { return this.ru_idrss; }
  set __ru_idrss_word(v: number) { this.ru_idrss = v; }
  $copy(s: any): void { this.ru_idrss = s.ru_idrss; }
  $clear(): void { this.ru_idrss = 0; }
  static at(p: rusage_u4, i: number): rusage_u4 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_idrss", 0, "n64", 0]];
}

/** Amount of stack memory used (kilobyte-seconds). */
export class rusage_u5 extends Struct {
  ru_isrss: number = 0;
  get __ru_isrss_word(): number { return this.ru_isrss; }
  set __ru_isrss_word(v: number) { this.ru_isrss = v; }
  $copy(s: any): void { this.ru_isrss = s.ru_isrss; }
  $clear(): void { this.ru_isrss = 0; }
  static at(p: rusage_u5, i: number): rusage_u5 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_isrss", 0, "n64", 0]];
}

/**
 * Number of soft page faults (i.e. those serviced by reclaiming
 * a page from the list of pages awaiting reallocation.
 */
export class rusage_u6 extends Struct {
  ru_minflt: number = 0;
  get __ru_minflt_word(): number { return this.ru_minflt; }
  set __ru_minflt_word(v: number) { this.ru_minflt = v; }
  $copy(s: any): void { this.ru_minflt = s.ru_minflt; }
  $clear(): void { this.ru_minflt = 0; }
  static at(p: rusage_u6, i: number): rusage_u6 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_minflt", 0, "n64", 0]];
}

export class pthread_mutex_t extends Struct {
  $__data: __pthread_mutex_s = undefined;
  get __data(): __pthread_mutex_s { return (this.$__data ??= new __pthread_mutex_s()); }
  set __data(v: __pthread_mutex_s) { this.__data.$set(v); }
  __size: Ptr = newBytes(40);
  __align: number = 0;
  $copy(s: any): void { if (s.$__data !== undefined) this.__data.$set(s.$__data); setArr(this.__size, s.__size, 40); this.__align = s.__align; }
  $clear(): void { this.$__data = undefined; zeroArr(this.__size, "mem", 40, null); this.__align = 0; }
  static at(p: pthread_mutex_t, i: number): pthread_mutex_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["__data", 0, "lazy", 0], ["__size", 0, "mem[]", 40], ["__align", 0, "n64", 0]];
}

/** Number of hard page faults (i.e. those that required I/O). */
export class rusage_u7 extends Struct {
  ru_majflt: number = 0;
  get __ru_majflt_word(): number { return this.ru_majflt; }
  set __ru_majflt_word(v: number) { this.ru_majflt = v; }
  $copy(s: any): void { this.ru_majflt = s.ru_majflt; }
  $clear(): void { this.ru_majflt = 0; }
  static at(p: rusage_u7, i: number): rusage_u7 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_majflt", 0, "n64", 0]];
}

/** Number of times a process was swapped out of physical memory. */
export class rusage_u8 extends Struct {
  ru_nswap: number = 0;
  get __ru_nswap_word(): number { return this.ru_nswap; }
  set __ru_nswap_word(v: number) { this.ru_nswap = v; }
  $copy(s: any): void { this.ru_nswap = s.ru_nswap; }
  $clear(): void { this.ru_nswap = 0; }
  static at(p: rusage_u8, i: number): rusage_u8 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_nswap", 0, "n64", 0]];
}

export class __SOCKADDR_ARG extends Struct {
  __sockaddr__: sockaddr = null;
  __sockaddr_at__: sockaddr_at = null;
  __sockaddr_ax25__: sockaddr_ax25 = null;
  __sockaddr_dl__: sockaddr_dl = null;
  __sockaddr_eon__: sockaddr_eon = null;
  __sockaddr_in__: sockaddr_in = null;
  __sockaddr_in6__: sockaddr_in6 = null;
  __sockaddr_inarp__: sockaddr_inarp = null;
  __sockaddr_ipx__: sockaddr_ipx = null;
  __sockaddr_iso__: sockaddr_iso = null;
  __sockaddr_ns__: sockaddr_ns = null;
  __sockaddr_un__: sockaddr_un = null;
  __sockaddr_x25__: sockaddr_x25 = null;
  $copy(s: any): void { this.__sockaddr__ = s.__sockaddr__; this.__sockaddr_at__ = s.__sockaddr_at__; this.__sockaddr_ax25__ = s.__sockaddr_ax25__; this.__sockaddr_dl__ = s.__sockaddr_dl__; this.__sockaddr_eon__ = s.__sockaddr_eon__; this.__sockaddr_in__ = s.__sockaddr_in__; this.__sockaddr_in6__ = s.__sockaddr_in6__; this.__sockaddr_inarp__ = s.__sockaddr_inarp__; this.__sockaddr_ipx__ = s.__sockaddr_ipx__; this.__sockaddr_iso__ = s.__sockaddr_iso__; this.__sockaddr_ns__ = s.__sockaddr_ns__; this.__sockaddr_un__ = s.__sockaddr_un__; this.__sockaddr_x25__ = s.__sockaddr_x25__; }
  $clear(): void { this.__sockaddr__ = null; this.__sockaddr_at__ = null; this.__sockaddr_ax25__ = null; this.__sockaddr_dl__ = null; this.__sockaddr_eon__ = null; this.__sockaddr_in__ = null; this.__sockaddr_in6__ = null; this.__sockaddr_inarp__ = null; this.__sockaddr_ipx__ = null; this.__sockaddr_iso__ = null; this.__sockaddr_ns__ = null; this.__sockaddr_un__ = null; this.__sockaddr_x25__ = null; }
  static at(p: __SOCKADDR_ARG, i: number): __SOCKADDR_ARG { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["__sockaddr__", 0, "ptr", 0], ["__sockaddr_at__", 0, "ptr", 0], ["__sockaddr_ax25__", 0, "ptr", 0], ["__sockaddr_dl__", 0, "ptr", 0], ["__sockaddr_eon__", 0, "ptr", 0], ["__sockaddr_in__", 0, "ptr", 0], ["__sockaddr_in6__", 0, "ptr", 0], ["__sockaddr_inarp__", 0, "ptr", 0], ["__sockaddr_ipx__", 0, "ptr", 0], ["__sockaddr_iso__", 0, "ptr", 0], ["__sockaddr_ns__", 0, "ptr", 0], ["__sockaddr_un__", 0, "ptr", 0], ["__sockaddr_x25__", 0, "ptr", 0]];
}

export class __CONST_SOCKADDR_ARG extends Struct {
  __sockaddr__: sockaddr = null;
  __sockaddr_at__: sockaddr_at = null;
  __sockaddr_ax25__: sockaddr_ax25 = null;
  __sockaddr_dl__: sockaddr_dl = null;
  __sockaddr_eon__: sockaddr_eon = null;
  __sockaddr_in__: sockaddr_in = null;
  __sockaddr_in6__: sockaddr_in6 = null;
  __sockaddr_inarp__: sockaddr_inarp = null;
  __sockaddr_ipx__: sockaddr_ipx = null;
  __sockaddr_iso__: sockaddr_iso = null;
  __sockaddr_ns__: sockaddr_ns = null;
  __sockaddr_un__: sockaddr_un = null;
  __sockaddr_x25__: sockaddr_x25 = null;
  $copy(s: any): void { this.__sockaddr__ = s.__sockaddr__; this.__sockaddr_at__ = s.__sockaddr_at__; this.__sockaddr_ax25__ = s.__sockaddr_ax25__; this.__sockaddr_dl__ = s.__sockaddr_dl__; this.__sockaddr_eon__ = s.__sockaddr_eon__; this.__sockaddr_in__ = s.__sockaddr_in__; this.__sockaddr_in6__ = s.__sockaddr_in6__; this.__sockaddr_inarp__ = s.__sockaddr_inarp__; this.__sockaddr_ipx__ = s.__sockaddr_ipx__; this.__sockaddr_iso__ = s.__sockaddr_iso__; this.__sockaddr_ns__ = s.__sockaddr_ns__; this.__sockaddr_un__ = s.__sockaddr_un__; this.__sockaddr_x25__ = s.__sockaddr_x25__; }
  $clear(): void { this.__sockaddr__ = null; this.__sockaddr_at__ = null; this.__sockaddr_ax25__ = null; this.__sockaddr_dl__ = null; this.__sockaddr_eon__ = null; this.__sockaddr_in__ = null; this.__sockaddr_in6__ = null; this.__sockaddr_inarp__ = null; this.__sockaddr_ipx__ = null; this.__sockaddr_iso__ = null; this.__sockaddr_ns__ = null; this.__sockaddr_un__ = null; this.__sockaddr_x25__ = null; }
  static at(p: __CONST_SOCKADDR_ARG, i: number): __CONST_SOCKADDR_ARG { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["__sockaddr__", 0, "ptr", 0], ["__sockaddr_at__", 0, "ptr", 0], ["__sockaddr_ax25__", 0, "ptr", 0], ["__sockaddr_dl__", 0, "ptr", 0], ["__sockaddr_eon__", 0, "ptr", 0], ["__sockaddr_in__", 0, "ptr", 0], ["__sockaddr_in6__", 0, "ptr", 0], ["__sockaddr_inarp__", 0, "ptr", 0], ["__sockaddr_ipx__", 0, "ptr", 0], ["__sockaddr_iso__", 0, "ptr", 0], ["__sockaddr_ns__", 0, "ptr", 0], ["__sockaddr_un__", 0, "ptr", 0], ["__sockaddr_x25__", 0, "ptr", 0]];
}

/**
 * Number of input operations via the file system.  Note: This
 * and `ru_oublock' do not include operations with the cache.
 */
export class rusage_u9 extends Struct {
  ru_inblock: number = 0;
  get __ru_inblock_word(): number { return this.ru_inblock; }
  set __ru_inblock_word(v: number) { this.ru_inblock = v; }
  $copy(s: any): void { this.ru_inblock = s.ru_inblock; }
  $clear(): void { this.ru_inblock = 0; }
  static at(p: rusage_u9, i: number): rusage_u9 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_inblock", 0, "n64", 0]];
}

/** Number of output operations via the file system. */
export class rusage_u10 extends Struct {
  ru_oublock: number = 0;
  get __ru_oublock_word(): number { return this.ru_oublock; }
  set __ru_oublock_word(v: number) { this.ru_oublock = v; }
  $copy(s: any): void { this.ru_oublock = s.ru_oublock; }
  $clear(): void { this.ru_oublock = 0; }
  static at(p: rusage_u10, i: number): rusage_u10 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_oublock", 0, "n64", 0]];
}

/** Number of IPC messages sent. */
export class rusage_u11 extends Struct {
  ru_msgsnd: number = 0;
  get __ru_msgsnd_word(): number { return this.ru_msgsnd; }
  set __ru_msgsnd_word(v: number) { this.ru_msgsnd = v; }
  $copy(s: any): void { this.ru_msgsnd = s.ru_msgsnd; }
  $clear(): void { this.ru_msgsnd = 0; }
  static at(p: rusage_u11, i: number): rusage_u11 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_msgsnd", 0, "n64", 0]];
}

/** Number of IPC messages received. */
export class rusage_u12 extends Struct {
  ru_msgrcv: number = 0;
  get __ru_msgrcv_word(): number { return this.ru_msgrcv; }
  set __ru_msgrcv_word(v: number) { this.ru_msgrcv = v; }
  $copy(s: any): void { this.ru_msgrcv = s.ru_msgrcv; }
  $clear(): void { this.ru_msgrcv = 0; }
  static at(p: rusage_u12, i: number): rusage_u12 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_msgrcv", 0, "n64", 0]];
}

/** Number of signals delivered. */
export class rusage_u13 extends Struct {
  ru_nsignals: number = 0;
  get __ru_nsignals_word(): number { return this.ru_nsignals; }
  set __ru_nsignals_word(v: number) { this.ru_nsignals = v; }
  $copy(s: any): void { this.ru_nsignals = s.ru_nsignals; }
  $clear(): void { this.ru_nsignals = 0; }
  static at(p: rusage_u13, i: number): rusage_u13 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_nsignals", 0, "n64", 0]];
}

export class ifmap extends Struct {
  mem_start: number = 0;
  mem_end: number = 0;
  base_addr: number = 0;
  irq: number = 0;
  dma: number = 0;
  port: number = 0;
  $copy(s: any): void { this.mem_start = s.mem_start; this.mem_end = s.mem_end; this.base_addr = s.base_addr; this.irq = s.irq; this.dma = s.dma; this.port = s.port; }
  $clear(): void { this.mem_start = 0; this.mem_end = 0; this.base_addr = 0; this.irq = 0; this.dma = 0; this.port = 0; }
  static at(p: ifmap, i: number): ifmap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["mem_start", 0, "un64", 0], ["mem_end", 8, "un64", 0], ["base_addr", 16, "u16", 0], ["irq", 18, "u8", 0], ["dma", 19, "u8", 0], ["port", 20, "u8", 0]];
}

/**
 * Number of voluntary context switches, i.e. because the process
 * gave up the process before it had to (usually to wait for some
 * resource to be available).
 */
export class rusage_u14 extends Struct {
  ru_nvcsw: number = 0;
  get __ru_nvcsw_word(): number { return this.ru_nvcsw; }
  set __ru_nvcsw_word(v: number) { this.ru_nvcsw = v; }
  $copy(s: any): void { this.ru_nvcsw = s.ru_nvcsw; }
  $clear(): void { this.ru_nvcsw = 0; }
  static at(p: rusage_u14, i: number): rusage_u14 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_nvcsw", 0, "n64", 0]];
}

/**
 * Number of involuntary context switches, i.e. a higher priority process
 * became runnable or the current process used up its time slice.
 */
export class rusage_u15 extends Struct {
  ru_nivcsw: number = 0;
  get __ru_nivcsw_word(): number { return this.ru_nivcsw; }
  set __ru_nivcsw_word(v: number) { this.ru_nivcsw = v; }
  $copy(s: any): void { this.ru_nivcsw = s.ru_nivcsw; }
  $clear(): void { this.ru_nivcsw = 0; }
  static at(p: rusage_u15, i: number): rusage_u15 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ru_nivcsw", 0, "n64", 0]];
}

export class ifreq extends Struct {
  ifr_ifrn: ifreq_ifr_ifrn = new ifreq_ifr_ifrn();
  ifr_ifru: ifreq_ifr_ifru = new ifreq_ifr_ifru();
  $copy(s: any): void { this.ifr_ifrn.$set(s.ifr_ifrn); this.ifr_ifru.$set(s.ifr_ifru); }
  $clear(): void { this.ifr_ifrn.$zero(); this.ifr_ifru.$zero(); }
  static at(p: ifreq, i: number): ifreq { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["ifr_ifrn", 0, "obj", 0, () => ifreq_ifr_ifrn], ["ifr_ifru", 16, "obj", 0, () => ifreq_ifr_ifru]];
}

export class ifreq_ifr_ifrn extends Struct {
  /** Interface name, e.g. "en0". */
  ifrn_name: Ptr = newBytes(16);
  $copy(s: any): void { setArr(this.ifrn_name, s.ifrn_name, 16); }
  $clear(): void { zeroArr(this.ifrn_name, "mem", 16, null); }
  static at(p: ifreq_ifr_ifrn, i: number): ifreq_ifr_ifrn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ifrn_name", 0, "mem[]", 16]];
}

/**
 * Type of the second argument to `getitimer' and
 * the second and third arguments `setitimer'.
 */
export class itimerval extends bare(timeval) {
  it_value: timeval = new timeval();
  constructor() { super(); this.tv_sec = 0; this.tv_usec = 0; }
  $copy(s: any): void { super.$copy(s); this.it_value.$set(s.it_value); }
  $clear(): void { super.$clear(); this.it_value.$zero(); }
  static at(p: itimerval, i: number): itimerval { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["it_value", 16, "obj", 0, () => timeval]];
}

export class ifreq_ifr_ifru extends Struct {
  $ifru_addr: sockaddr = undefined;
  get ifru_addr(): sockaddr { return (this.$ifru_addr ??= sockaddr.alloc()); }
  set ifru_addr(v: sockaddr) { this.ifru_addr.$set(v); }
  $ifru_dstaddr: sockaddr = undefined;
  get ifru_dstaddr(): sockaddr { return (this.$ifru_dstaddr ??= sockaddr.alloc()); }
  set ifru_dstaddr(v: sockaddr) { this.ifru_dstaddr.$set(v); }
  $ifru_broadaddr: sockaddr = undefined;
  get ifru_broadaddr(): sockaddr { return (this.$ifru_broadaddr ??= sockaddr.alloc()); }
  set ifru_broadaddr(v: sockaddr) { this.ifru_broadaddr.$set(v); }
  $ifru_netmask: sockaddr = undefined;
  get ifru_netmask(): sockaddr { return (this.$ifru_netmask ??= sockaddr.alloc()); }
  set ifru_netmask(v: sockaddr) { this.ifru_netmask.$set(v); }
  $ifru_hwaddr: sockaddr = undefined;
  get ifru_hwaddr(): sockaddr { return (this.$ifru_hwaddr ??= sockaddr.alloc()); }
  set ifru_hwaddr(v: sockaddr) { this.ifru_hwaddr.$set(v); }
  ifru_flags$v: number = 0;
  ifru_flags$p: Arr<number> = null;
  get ifru_flags(): number { const p = this.ifru_flags$p; return p === null ? this.ifru_flags$v : p[0]; }
  set ifru_flags(v: number) { const p = this.ifru_flags$p; if (p === null) this.ifru_flags$v = v; else p[0] = v; }
  get ifru_flags$(): Arr<number> { return (this.ifru_flags$p ??= fieldBox(this.ifru_flags$v, "i16")); }
  ifru_ivalue$v: number = 0;
  ifru_ivalue$p: Arr<number> = null;
  get ifru_ivalue(): number { const p = this.ifru_ivalue$p; return p === null ? this.ifru_ivalue$v : p[0]; }
  set ifru_ivalue(v: number) { const p = this.ifru_ivalue$p; if (p === null) this.ifru_ivalue$v = v; else p[0] = v; }
  get ifru_ivalue$(): Arr<number> { return (this.ifru_ivalue$p ??= fieldBox(this.ifru_ivalue$v, "i32")); }
  get ifru_mtu(): number { return this.ifru_ivalue; }
  set ifru_mtu(v: number) { this.ifru_ivalue = v; }
  $ifru_map: ifmap = undefined;
  get ifru_map(): ifmap { return (this.$ifru_map ??= new ifmap()); }
  set ifru_map(v: ifmap) { this.ifru_map.$set(v); }
  /** Just fits the size */
  ifru_slave: Ptr = newBytes(16);
  ifru_newname: Ptr = newBytes(16);
  ifru_data$v: Ptr = null;
  ifru_data$p: Arr<Ptr> = null;
  get ifru_data(): Ptr { const p = this.ifru_data$p; return p === null ? this.ifru_data$v : p[0]; }
  set ifru_data(v: Ptr) { const p = this.ifru_data$p; if (p === null) this.ifru_data$v = v; else p[0] = v; }
  get ifru_data$(): Arr<Ptr> { return (this.ifru_data$p ??= fieldBox(this.ifru_data$v, "ptr")); }
  $copy(s: any): void { this.ifru_addr.$set(s.ifru_addr); this.ifru_dstaddr.$set(s.ifru_dstaddr); this.ifru_broadaddr.$set(s.ifru_broadaddr); this.ifru_netmask.$set(s.ifru_netmask); this.ifru_hwaddr.$set(s.ifru_hwaddr); this.ifru_flags = s.ifru_flags; this.ifru_ivalue = s.ifru_ivalue; if (s.$ifru_map !== undefined) this.ifru_map.$set(s.$ifru_map); setArr(this.ifru_slave, s.ifru_slave, 16); setArr(this.ifru_newname, s.ifru_newname, 16); this.ifru_data = s.ifru_data; }
  $clear(): void { this.$ifru_addr = undefined; this.$ifru_dstaddr = undefined; this.$ifru_broadaddr = undefined; this.$ifru_netmask = undefined; this.$ifru_hwaddr = undefined; this.ifru_flags = 0; this.ifru_ivalue = 0; this.$ifru_map = undefined; zeroArr(this.ifru_slave, "mem", 16, null); zeroArr(this.ifru_newname, "mem", 16, null); this.ifru_data = null; }
  static at(p: ifreq_ifr_ifru, i: number): ifreq_ifr_ifru { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ifru_addr", 0, "mem", 0], ["ifru_dstaddr", 0, "mem", 0], ["ifru_broadaddr", 0, "mem", 0], ["ifru_netmask", 0, "mem", 0], ["ifru_hwaddr", 0, "mem", 0], ["ifru_flags", 0, "i16", 0], ["ifru_ivalue", 0, "i32", 0], ["ifru_map", 0, "lazy", 0], ["ifru_slave", 0, "mem[]", 16], ["ifru_newname", 0, "mem[]", 16], ["ifru_data", 0, "ptr", 0]];
}

export class rlimit extends Struct {
  rlim_cur: number = 0;
  rlim_max: number = 0;
  $copy(s: any): void { this.rlim_cur = s.rlim_cur; this.rlim_max = s.rlim_max; }
  $clear(): void { this.rlim_cur = 0; this.rlim_max = 0; }
  static at(p: rlimit, i: number): rlimit { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rlim_cur", 0, "un64", 0], ["rlim_max", 8, "un64", 0]];
}

export class ifconf extends Struct {
  /** Size of buffer. */
  ifc_len: number = 0;
  ifc_ifcu: ifconf_ifc_ifcu = new ifconf_ifc_ifcu();
  $copy(s: any): void { this.ifc_len = s.ifc_len; this.ifc_ifcu.$set(s.ifc_ifcu); }
  $clear(): void { this.ifc_len = 0; this.ifc_ifcu.$zero(); }
  static at(p: ifconf, i: number): ifconf { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ifc_len", 0, "i32", 0], ["ifc_ifcu", 8, "obj", 0, () => ifconf_ifc_ifcu]];
}

export class ifconf_ifc_ifcu extends Struct {
  ifcu_buf: Ptr = null;
  ifcu_req: ifreq = null;
  $copy(s: any): void { this.ifcu_buf = s.ifcu_buf; this.ifcu_req = s.ifcu_req; }
  $clear(): void { this.ifcu_buf = null; this.ifcu_req = null; }
  static at(p: ifconf_ifc_ifcu, i: number): ifconf_ifc_ifcu { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ifcu_buf", 0, "ptr", 0], ["ifcu_req", 0, "ptr", 0]];
}

/** Structure describing a generic socket address. */
export class sockaddr extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Common data: address family and length. */
  get sa_family(): number { return this.$m.getU16(this.$o); }
  set sa_family(v: number) { this.$m.setU16(this.$o, v); }
  /** Address data. */
  sa_data$at(i: number): number { return this.$m.getI8(this.$o + 2 + i); }
  sa_data$put(i: number, v: number): number { this.$m.setI8(this.$o + 2 + i, v); return v; }
  get sa_data(): Ptr { return new Ptr(this.$m, this.$o + 2); }
  set sa_data(v: Ptr) { setArr(this.sa_data, v, 14); }
  static of(p: any): sockaddr { return p === null || p.constructor === sockaddr ? p : p.$m !== undefined ? new sockaddr(p.$m, p.$o) : asView(sockaddr, p); }
  static at(p: Ptr, i: number): sockaddr { return new sockaddr(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): sockaddr { return new sockaddr(p.$m, p.$o + n); }
  static alloc(n: number = 16): sockaddr { const o = reserve(n); return new sockaddr(reserved, o); }
  static palloc(n: number = 16): sockaddr { const o = allocator.take(allocator.current(), n); return new sockaddr(reserved, o); }
  static $size = 16;
}

export class sockaddr_storage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Address family, etc. */
  get ss_family(): number { return this.$m.getU16(this.$o); }
  set ss_family(v: number) { this.$m.setU16(this.$o, v); }
  __ss_padding$at(i: number): number { return this.$m.getI8(this.$o + 2 + i); }
  __ss_padding$put(i: number, v: number): number { this.$m.setI8(this.$o + 2 + i, v); return v; }
  get __ss_padding(): Ptr { return new Ptr(this.$m, this.$o + 2); }
  set __ss_padding(v: Ptr) { setArr(this.__ss_padding, v, 118); }
  /** Force desired alignment. */
  get __ss_align(): number { return this.$m.getUn64(this.$o + 120); }
  set __ss_align(v: number) { this.$m.setUn64(this.$o + 120, v); }
  static of(p: any): sockaddr_storage { return p === null || p.constructor === sockaddr_storage ? p : p.$m !== undefined ? new sockaddr_storage(p.$m, p.$o) : asView(sockaddr_storage, p); }
  static at(p: Ptr, i: number): sockaddr_storage { return new sockaddr_storage(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): sockaddr_storage { return new sockaddr_storage(p.$m, p.$o + n); }
  static alloc(n: number = 128): sockaddr_storage { const o = reserve(n); return new sockaddr_storage(reserved, o); }
  static palloc(n: number = 128): sockaddr_storage { const o = allocator.take(allocator.current(), n); return new sockaddr_storage(reserved, o); }
  static $size = 128;
}

/** IPv6 address */
export class in6_addr extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get __in6_u(): in6_addr___in6_u { return new in6_addr___in6_u(this.$m, this.$o); }
  set __in6_u(v: in6_addr___in6_u) { this.__in6_u.$set(v); }
  static of(p: any): in6_addr { return p === null || p.constructor === in6_addr ? p : p.$m !== undefined ? new in6_addr(p.$m, p.$o) : asView(in6_addr, p); }
  static at(p: Ptr, i: number): in6_addr { return new in6_addr(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): in6_addr { return new in6_addr(p.$m, p.$o + n); }
  static alloc(n: number = 16): in6_addr { const o = reserve(n); return new in6_addr(reserved, o); }
  static palloc(n: number = 16): in6_addr { const o = allocator.take(allocator.current(), n); return new in6_addr(reserved, o); }
  static $size = 16;
}

/** IPv6 address */
export class in6_addr___in6_u extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  __u6_addr8$at(i: number): number { return this.$m.getU8(this.$o + i); }
  __u6_addr8$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get __u6_addr8(): Ptr { return new Ptr(this.$m, this.$o); }
  set __u6_addr8(v: Ptr) { setArr(this.__u6_addr8, v, 16); }
  __u6_addr16$at(i: number): number { return this.$m.getU16(this.$o + i * 2); }
  __u6_addr16$put(i: number, v: number): number { this.$m.setU16(this.$o + i * 2, v); return v; }
  get __u6_addr16(): Arr<number> { return arrIn(this.$m, this.$o, "u16", 8) as any; }
  set __u6_addr16(v: Arr<number>) { setArr(this.__u6_addr16, v, 8); }
  __u6_addr32$at(i: number): number { return this.$m.getU32(this.$o + i * 4); }
  __u6_addr32$put(i: number, v: number): number { this.$m.setU32(this.$o + i * 4, v); return v; }
  get __u6_addr32(): Arr<number> { return arrIn(this.$m, this.$o, "u32", 4) as any; }
  set __u6_addr32(v: Arr<number>) { setArr(this.__u6_addr32, v, 4); }
  static of(p: any): in6_addr___in6_u { return p === null || p.constructor === in6_addr___in6_u ? p : p.$m !== undefined ? new in6_addr___in6_u(p.$m, p.$o) : asView(in6_addr___in6_u, p); }
  static at(p: Ptr, i: number): in6_addr___in6_u { return new in6_addr___in6_u(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): in6_addr___in6_u { return new in6_addr___in6_u(p.$m, p.$o + n); }
  static alloc(n: number = 16): in6_addr___in6_u { const o = reserve(n); return new in6_addr___in6_u(reserved, o); }
  static palloc(n: number = 16): in6_addr___in6_u { const o = allocator.take(allocator.current(), n); return new in6_addr___in6_u(reserved, o); }
  static $size = 16;
}

/** Structure describing an Internet socket address. */
export class sockaddr_in extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get sin_family(): number { return this.$m.getU16(this.$o); }
  set sin_family(v: number) { this.$m.setU16(this.$o, v); }
  /** Port number. */
  get sin_port(): number { return this.$m.getU16(this.$o + 2); }
  set sin_port(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** Internet address. */
  get sin_addr(): in_addr { return new in_addr(this.$m, this.$o + 4); }
  set sin_addr(v: in_addr) { this.sin_addr.$set(v); }
  sin_zero$at(i: number): number { return this.$m.getU8(this.$o + 8 + i); }
  sin_zero$put(i: number, v: number): number { this.$m.setU8(this.$o + 8 + i, v); return v; }
  get sin_zero(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set sin_zero(v: Ptr) { setArr(this.sin_zero, v, 8); }
  static of(p: any): sockaddr_in { return p === null || p.constructor === sockaddr_in ? p : p.$m !== undefined ? new sockaddr_in(p.$m, p.$o) : asView(sockaddr_in, p); }
  static at(p: Ptr, i: number): sockaddr_in { return new sockaddr_in(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): sockaddr_in { return new sockaddr_in(p.$m, p.$o + n); }
  static alloc(n: number = 16): sockaddr_in { const o = reserve(n); return new sockaddr_in(reserved, o); }
  static palloc(n: number = 16): sockaddr_in { const o = allocator.take(allocator.current(), n); return new sockaddr_in(reserved, o); }
  static $size = 16;
}

/** Ditto, for IPv6. */
export class sockaddr_in6 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get sin6_family(): number { return this.$m.getU16(this.$o); }
  set sin6_family(v: number) { this.$m.setU16(this.$o, v); }
  /** Transport layer port # */
  get sin6_port(): number { return this.$m.getU16(this.$o + 2); }
  set sin6_port(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** IPv6 flow information */
  get sin6_flowinfo(): number { return this.$m.getU32(this.$o + 4); }
  set sin6_flowinfo(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** IPv6 address */
  get sin6_addr(): in6_addr { return new in6_addr(this.$m, this.$o + 8); }
  set sin6_addr(v: in6_addr) { this.sin6_addr.$set(v); }
  /** IPv6 scope-id */
  get sin6_scope_id(): number { return this.$m.getU32(this.$o + 24); }
  set sin6_scope_id(v: number) { this.$m.setU32(this.$o + 24, v); }
  static of(p: any): sockaddr_in6 { return p === null || p.constructor === sockaddr_in6 ? p : p.$m !== undefined ? new sockaddr_in6(p.$m, p.$o) : asView(sockaddr_in6, p); }
  static at(p: Ptr, i: number): sockaddr_in6 { return new sockaddr_in6(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): sockaddr_in6 { return new sockaddr_in6(p.$m, p.$o + n); }
  static alloc(n: number = 28): sockaddr_in6 { const o = reserve(n); return new sockaddr_in6(reserved, o); }
  static palloc(n: number = 28): sockaddr_in6 { const o = allocator.take(allocator.current(), n); return new sockaddr_in6(reserved, o); }
  static $size = 28;
}

/** Structure to contain information about address of a service provider. */
export class addrinfo extends Struct {
  /** Input flags. */
  ai_flags: number = 0;
  /** Protocol family for socket. */
  ai_family: number = 0;
  /** Socket type. */
  ai_socktype: number = 0;
  /** Protocol for socket. */
  ai_protocol: number = 0;
  /** Length of socket address. */
  ai_addrlen: number = 0;
  /** Socket address for socket. */
  ai_addr: sockaddr = null;
  /** Canonical name for service location. */
  ai_canonname: Ptr = null;
  /** Pointer to next in list. */
  ai_next: addrinfo = null;
  $copy(s: any): void { this.ai_flags = s.ai_flags; this.ai_family = s.ai_family; this.ai_socktype = s.ai_socktype; this.ai_protocol = s.ai_protocol; this.ai_addrlen = s.ai_addrlen; this.ai_addr = s.ai_addr; this.ai_canonname = s.ai_canonname; this.ai_next = s.ai_next; }
  $clear(): void { this.ai_flags = 0; this.ai_family = 0; this.ai_socktype = 0; this.ai_protocol = 0; this.ai_addrlen = 0; this.ai_addr = null; this.ai_canonname = null; this.ai_next = null; }
  static at(p: addrinfo, i: number): addrinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["ai_flags", 0, "i32", 0], ["ai_family", 4, "i32", 0], ["ai_socktype", 8, "i32", 0], ["ai_protocol", 12, "i32", 0], ["ai_addrlen", 16, "u32", 0], ["ai_addr", 24, "ptr", 0], ["ai_canonname", 32, "ptr", 0], ["ai_next", 40, "ptr", 0]];
}
