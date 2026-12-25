// The real file system, with errors as negative numbers.
import fs from 'node:fs';
import path from 'node:path';
import type { FileSystem, FileStat, DirEntry } from '../runtime/host.ts';
import { ERRNO } from '../runtime/host.ts';

const code = (e: any): number => (typeof e?.errno === 'number' && e.errno < 0 && e.errno > -4000 ? e.errno : -(ERRNO[e?.code] ?? ERRNO.EIO));
function attempt<T>(f: () => T): T | number { try { return f(); } catch (e) { return code(e); } }
const done = (f: () => void): number => { try { f(); return 0; } catch (e) { return code(e); } };
const statOf = (s: fs.Stats): FileStat => ({ mode: s.mode, size: s.size, ino: s.ino, dev: s.dev, nlink: s.nlink, uid: s.uid, gid: s.gid, atimeMs: s.atimeMs, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs });

/** A PID from before this process started can belong to an earlier use of the same PID. */
export function lockedHere(file: string): boolean {
  let lines: string[];
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch { return false; }
  return Math.abs(Number(lines[0])) === process.pid && Number(lines[2]) >= Math.floor(Date.now() / 1000 - process.uptime());
}

export class NodeFiles implements FileSystem {
  open(file: string, flags: number, mode: number): number {
    try { return fs.openSync(file, flags, mode); } catch (e) {
      const result = code(e);
      // PostgreSQL treats its own PID as stale. Another thread can own this
      // folder, even if it acquired the lock after our initial check.
      if (result === -ERRNO.EEXIST && (flags & fs.constants.O_EXCL) && path.basename(file) === 'postmaster.pid' && lockedHere(file)) return -ERRNO.EBUSY;
      return result;
    }
  }
  close(fd: number): number { return done(() => fs.closeSync(fd)); }
  read(fd: number, buf: Uint8Array, pos: number): number { try { return fs.readSync(fd, buf, 0, buf.length, pos); } catch (e) { return code(e); } }
  write(fd: number, buf: Uint8Array, pos: number): number { try { return fs.writeSync(fd, buf, 0, buf.length, pos); } catch (e) { return code(e); } }
  size(fd: number): number { try { return fs.fstatSync(fd).size; } catch (e) { return code(e); } }
  truncate(fd: number, size: number): number { return done(() => fs.ftruncateSync(fd, size)); }
  sync(fd: number): number { return done(() => fs.fdatasyncSync(fd)); }
  fstat(fd: number): FileStat | number { return attempt(() => statOf(fs.fstatSync(fd))); }
  stat(path: string): FileStat | number { try { const s = fs.statSync(path, { throwIfNoEntry: false }); return s ? statOf(s) : -ERRNO.ENOENT; } catch (e) { return code(e); } }
  lstat(path: string): FileStat | number { try { const s = fs.lstatSync(path, { throwIfNoEntry: false }); return s ? statOf(s) : -ERRNO.ENOENT; } catch (e) { return code(e); } }
  readdir(path: string): DirEntry[] | number { return attempt(() => fs.readdirSync(path, { withFileTypes: true }).map((e) => ({ name: e.name, type: e.isFile() ? 'file' as const : e.isDirectory() ? 'dir' as const : e.isSymbolicLink() ? 'link' as const : 'other' as const }))); }
  mkdir(path: string, mode: number): number { return done(() => { fs.mkdirSync(path, { mode }); }); }
  rmdir(path: string): number { return done(() => fs.rmdirSync(path)); }
  unlink(path: string): number { return done(() => fs.unlinkSync(path)); }
  rename(from: string, to: string): number { return done(() => fs.renameSync(from, to)); }
  link(from: string, to: string): number { return done(() => fs.linkSync(from, to)); }
  symlink(target: string, path: string): number { return done(() => fs.symlinkSync(target, path)); }
  readlink(path: string): string | number { return attempt(() => fs.readlinkSync(path)); }
  chmod(path: string, mode: number): number { return done(() => fs.chmodSync(path, mode)); }
  touch(path: string): number { return done(() => { const now = new Date(); fs.utimesSync(path, now, now); }); }
}
