// What the engine needs from the place it runs in. Node.js and the browser each
// provide one Host; everything below it is the same code.

/** File functions return a negative errno on failure, as system calls do. */
export interface FileSystem {
  open(path: string, flags: number, mode: number): number;
  close(fd: number): number;
  read(fd: number, buf: Uint8Array, pos: number): number;
  write(fd: number, buf: Uint8Array, pos: number): number;
  size(fd: number): number;
  truncate(fd: number, size: number): number;
  sync(fd: number): number;
  fstat(fd: number): FileStat | number;
  stat(path: string): FileStat | number;
  lstat(path: string): FileStat | number;
  readdir(path: string): DirEntry[] | number;
  mkdir(path: string, mode: number): number;
  rmdir(path: string): number;
  unlink(path: string): number;
  rename(from: string, to: string): number;
  link(from: string, to: string): number;
  symlink(target: string, path: string): number;
  readlink(path: string): string | number;
  chmod(path: string, mode: number): number;
  /** Set access and modification time to now. */
  touch(path: string): number;
}
export interface FileStat { mode: number; size: number; ino: number; dev: number; nlink: number; uid: number; gid: number; atimeMs: number; mtimeMs: number; ctimeMs: number }
export interface DirEntry { name: string; type: 'file' | 'dir' | 'link' | 'other' }

export interface Host {
  fs: FileSystem;
  env: Map<string, string>;
  cwd: string;
  user: string;
  uid: number;
  /** Fill with random bytes. */
  random(buf: Uint8Array): void;
  /** Bytes the server writes to its standard output (1) and error (2). */
  print(fd: number, bytes: Uint8Array): void;
  /** Next bytes of standard input, or null at its end. */
  input(): Uint8Array | null;
  /** Run a shell command; the status is what waitpid reports. */
  run?(command: string, input: Uint8Array | null, captured: boolean): { status: number; output: Uint8Array };
  /** Encryption of connections. */
  tls?: Tls;
  /** A locale of the operating system. */
  locale?(name: string): SystemLocale | null;
  /** What the order of texts depends on: the version of the GNU C library, if there is one, and that of the JavaScript engine's rules. */
  libcVersion?(): string | null;
  intlVersion?: string;
  /** The next piece of a deflate stream, after the bytes `before`. */
  deflate?(b: Uint8Array, level: number, before?: Uint8Array): Uint8Array;
  /** A whole zstd file. */
  zstd?(b: Uint8Array, level: number, long: boolean): Uint8Array;
  /** Processor time used so far, in microseconds. */
  cpu?(): { user: number; system: number };
  /** Path of the postgres program; its folder's neighbours are share and lib. */
  program: string;
  /** Whether a process outside of this server exists, for lock files. */
  alive?(pid: number): boolean;
  /** Tell the thread that owns sockets and workers something. */
  post(message: any): void;
  /** Process table shared by all processes of one server. */
  procs: Int32Array;
  /** There are no other processes: a program that runs as itself, or an embedded database. */
  alone: boolean;
  /** Row of this process in the table. */
  slot: number;
}

/** The files of a locale by category, or 'bytes' when the C library just compares bytes. */
export type SystemLocale = ((category: number) => Uint8Array | null) | 'bytes';

/** Settings of an encrypted connection, all as text in PEM format. */
export interface TlsOptions { cert?: string; key?: string; passphrase?: string; ca?: string; /** One list each. */ crl?: string[]; minVersion?: string; maxVersion?: string; ciphers?: string; ecdhCurve?: string; dhparam?: string; secureOptions?: number }
export interface TlsRequest { server: boolean; options: TlsOptions; /** Check the other side's certificate. */ verify: boolean; /** Revocation has to be checked, but there is no list. */ noCrl: boolean; /** Host name to ask for. */ name: string; protocols: string[]; keylog: boolean; /** Trust the certificates of the operating system. */ system: boolean }
/** An error as OpenSSL numbers it; 0 has no text. */
export interface TlsError { code: number; reason: string }
/** How a handshake ended. Certificates are in base64. */
export interface TlsReport { /** Code 0 is a connection that ended. */ error?: TlsError; version?: string; cipher?: string; protocol?: string; peer?: string; /** Why the other side's certificate is not good. */ verify?: { code: string; depth: number; cert: string }; keylog?: string[] }
export interface Tls {
  /** What is wrong with these settings, if anything. */
  check(options: TlsOptions): TlsError | null;
  digest(name: string, bytes: Uint8Array): Uint8Array;
  isPrime(n: bigint): boolean;
}

export let host: Host = null as any;
export function setHost(h: Host): void { host = h; }

/** Linux error numbers, which the server and its tools know by name. */
export const ERRNO: Record<string, number> = {
  EPERM: 1, ENOENT: 2, ESRCH: 3, EINTR: 4, EIO: 5, ENXIO: 6, EBADF: 9, ECHILD: 10, EAGAIN: 11, ENOMEM: 12, EACCES: 13, EBUSY: 16, EEXIST: 17, EXDEV: 18, ENOTDIR: 20, EISDIR: 21, EINVAL: 22, ENFILE: 23, EMFILE: 24, EFBIG: 27, ENOSPC: 28, ESPIPE: 29, EROFS: 30, EMLINK: 31, EPIPE: 32, ERANGE: 34, ENAMETOOLONG: 36, ENOSYS: 38, ENOTEMPTY: 39, ELOOP: 40, ENOTSUP: 95, EAFNOSUPPORT: 97, EADDRINUSE: 98, EADDRNOTAVAIL: 99, ENETUNREACH: 101, ECONNABORTED: 103, ECONNRESET: 104, ENOTCONN: 107, ETIMEDOUT: 110, ECONNREFUSED: 111, EHOSTUNREACH: 113,
};
export const ERROR_TEXT: Record<number, string> = {
  0: 'Success', 1: 'Operation not permitted', 2: 'No such file or directory', 3: 'No such process', 4: 'Interrupted system call', 5: 'Input/output error', 6: 'No such device or address', 9: 'Bad file descriptor', 10: 'No child processes', 11: 'Resource temporarily unavailable', 12: 'Cannot allocate memory', 13: 'Permission denied', 16: 'Device or resource busy', 17: 'File exists', 18: 'Invalid cross-device link', 20: 'Not a directory', 21: 'Is a directory', 22: 'Invalid argument', 23: 'Too many open files in system', 24: 'Too many open files', 27: 'File too large', 28: 'No space left on device', 29: 'Illegal seek', 30: 'Read-only file system', 31: 'Too many links', 32: 'Broken pipe', 33: 'Numerical argument out of domain', 34: 'Numerical result out of range', 36: 'File name too long', 38: 'Function not implemented', 39: 'Directory not empty', 40: 'Too many levels of symbolic links', 75: 'Value too large for defined data type', 90: 'Message too long', 95: 'Operation not supported', 97: 'Address family not supported by protocol', 98: 'Address already in use', 99: 'Cannot assign requested address', 101: 'Network is unreachable', 103: 'Software caused connection abort', 104: 'Connection reset by peer', 107: 'Transport endpoint is not connected', 110: 'Connection timed out', 111: 'Connection refused', 113: 'No route to host',
};
