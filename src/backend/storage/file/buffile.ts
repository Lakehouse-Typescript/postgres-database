// buffile.c
//   Management of large buffered temporary files.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/file/buffile.c
//
// NOTES:
//
// BufFiles provide a very incomplete emulation of stdio atop virtual Files
// (as managed by fd.c).  Currently, we only support the buffered-I/O
// aspect of stdio: a read or write of the low-level File occurs only
// when the buffer is filled or emptied.  This is an even bigger win
// for virtual Files than for ordinary kernel files, since reducing the
// frequency with which a virtual File is touched reduces "thrashing"
// of opening/closing file descriptors.
//
// Note that BufFile structs are allocated with palloc(), and therefore
// will go away automatically at query/transaction end.  Since the underlying
// virtual Files are made with OpenTemporaryFile, all resources for
// the file are certain to be cleaned up even if processing is aborted
// by ereport(ERROR).  The data structures required are made in the
// palloc context that was current when the BufFile was created, and
// any external resources such as temp files are owned by the ResourceOwner
// that was current at that time.
//
// BufFile also supports temporary files that exceed the OS file size limit
// (by opening multiple fd.c temporary files).  This is an essential feature
// for sorts and hashjoins on large amounts of data.
//
// BufFile supports temporary files that can be shared with other backends, as
// infrastructure for parallel execution.  Such files need to be created as a
// member of a SharedFileSet that all participants are attached to.
//
// BufFile also supports temporary files that can be used by the single backend
// when the corresponding files need to be survived across the transaction and
// need to be opened and closed multiple times.  Such files need to be created
// as a member of a FileSet.
import { PrepareTempTablespaces } from '../../commands/tablespace.ts';
import { pgBufferUsage } from '../../executor/instrument.ts';
import { track_io_timing } from '../buffer/bufmgr.ts';
import { FileClose, FilePathName, FileSize, FileTruncate, OpenTemporaryFile } from './fd.ts';
import { FileSetCreate, FileSetDelete, FileSetOpen } from './fileset.ts';
import { errcode_for_file_access, errmsg } from '../../utils/error/elog.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, set_CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { PGAlignedBlock } from '../../../include/c.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { FileRead, FileWrite } from '../../../include/storage/fd.inline.ts';
import { O_RDONLY, SEEK_CUR, SEEK_END, SEEK_SET } from '../../../include/system.ts';
import { WAIT_EVENT_BUFFILE_READ, WAIT_EVENT_BUFFILE_TRUNCATE, WAIT_EVENT_BUFFILE_WRITE } from '../../../include/utils/wait_event_types.ts';
import { Arr, Layout, Ptr, Struct, copyAs, elemAt, memset, newBytes, numbers, putBlock, reallocArr, takeBlock, typed, wordCode } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { pg_get_ticks } from '../../../runtime/sys.ts';
import type { PgStat_Counter } from '../../../include/pgstat.ts';
import type { File } from '../../../include/storage/fd.ts';
import type { FileSet } from '../../../include/storage/fileset.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

export const MAX_PHYSICAL_FILESIZE = 1073741824;
export const BUFFILE_SEG_SIZE = 131072;

/**
 * This data structure represents a buffered file that consists of one or
 * more physical files (each accessed through a virtual file descriptor
 * managed by fd.c).
 */
export class BufFile extends Struct {
  /** number of physical files in set */
  numFiles: number = 0;
  /** palloc'd array with numFiles entries */
  files: Arr<File> = null;
  /** keep open over transactions? */
  isInterXact: boolean = false;
  /** does buffer need to be written? */
  dirty: boolean = false;
  /** has the file been set to read only? */
  readOnly: boolean = false;
  /** space for fileset based segment files */
  fileset: FileSet = null;
  /** name of fileset based BufFile */
  name: Ptr = null;
  resowner: ResourceOwnerData = null;
  /** file index (0..n) part of current pos */
  curFile: number = 0;
  /** offset part of current pos */
  curOffset: number = 0;
  /** next read/write position in buffer */
  pos: PgStat_Counter = 0;
  /** total # of valid bytes in buffer */
  nbytes: PgStat_Counter = 0;
  buffer: PGAlignedBlock = PGAlignedBlock.alloc();
  $copy(s: any): void { this.numFiles = s.numFiles; this.files = s.files; this.isInterXact = s.isInterXact; this.dirty = s.dirty; this.readOnly = s.readOnly; this.fileset = s.fileset; this.name = s.name; this.resowner = s.resowner; this.curFile = s.curFile; this.curOffset = s.curOffset; this.pos = s.pos; this.nbytes = s.nbytes; this.buffer.$set(s.buffer); }
  $clear(): void { this.numFiles = 0; this.files = null; this.isInterXact = false; this.dirty = false; this.readOnly = false; this.fileset = null; this.name = null; this.resowner = null; this.curFile = 0; this.curOffset = 0; this.pos = 0; this.nbytes = 0; memset(this.buffer, 0, PGAlignedBlock.$size); }
  static at(p: BufFile, i: number): BufFile { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8272;
  static $layout: Layout = [["numFiles", 0, "i32", 0], ["files", 8, "ptr", 0], ["isInterXact", 16, "bool", 0], ["dirty", 17, "bool", 0], ["readOnly", 18, "bool", 0], ["fileset", 24, "ptr", 0], ["name", 32, "ptr", 0], ["resowner", 40, "ptr", 0], ["curFile", 48, "i32", 0], ["curOffset", 56, "n64", 0], ["pos", 64, "n64", 0], ["nbytes", 72, "n64", 0], ["buffer", 80, "mem", 0, () => PGAlignedBlock]];
}

/** For error reports. */
const $c = 'buffile.c';

// We break BufFiles into gigabyte-sized segments, regardless of RELSEG_SIZE.
// The reason is that we'd like large BufFiles to be spread across multiple
// tablespaces when available.

// This data structure represents a buffered file that consists of one or
// more physical files (each accessed through a virtual file descriptor
// managed by fd.c).

// number of physical files in set

// all files except the last have length exactly MAX_PHYSICAL_FILESIZE

// palloc'd array with numFiles entries

// keep open over transactions?

// does buffer need to be written?

// has the file been set to read only?

// space for fileset based segment files

// name of fileset based BufFile

// resowner is the ResourceOwner to use for underlying temp files.  (We
// don't need to remember the memory context we're using explicitly,
// because after creation we only repalloc our arrays larger.)

// "current pos" is position of start of buffer within the logical file.
// Position as seen by user of BufFile is (curFile, curOffset + pos).

// file index (0..n) part of current pos

// offset part of current pos

// next read/write position in buffer

// total # of valid bytes in buffer

// XXX Should ideally use PGIOAlignedBlock, but might need a way to avoid
// wasting per-file alignment padding when some users create many files.

/** Create BufFile and perform the common initialization. */
export function makeBufFileCommon(nfiles: number): BufFile {
  const file: BufFile = new BufFile();
  file.numFiles = nfiles;
  file.isInterXact = false;
  file.dirty = false;
  file.resowner = CurrentResourceOwner;
  file.curFile = 0;
  file.curOffset = 0;
  file.pos = 0;
  file.nbytes = 0;
  return file;
}

/**
 * Create a BufFile given the first underlying physical file.
 * NOTE: caller must set isInterXact if appropriate.
 */
export function makeBufFile(firstfile: File): BufFile {
  const file: BufFile = makeBufFileCommon(1);
  file.files = numbers(Int32Array, 1);
  file.files[0] = firstfile;
  file.readOnly = false;
  file.fileset = null;
  file.name = null;
  return file;
}

/** Add another component temp file. */
export function extendBufFile(file: BufFile): void {
  let pfile: File = 0;
  let oldowner: ResourceOwnerData = null;
  // Be sure to associate the file with the BufFile's resource owner
  oldowner = CurrentResourceOwner;
  set_CurrentResourceOwner(file.resowner);
  if (file.fileset === null) {
    pfile = OpenTemporaryFile(file.isInterXact);
  } else {
    pfile = MakeNewFileSetSegment(file, file.numFiles);
  }
  set_CurrentResourceOwner(oldowner);
  file.files = reallocArr(file.files, "i32", (file.numFiles + 1) * 4);
  file.files[file.numFiles] = pfile;
  file.numFiles++;
}

/**
 * Create a BufFile for a new temporary file (which will expand to become
 * multiple temporary files if more than MAX_PHYSICAL_FILESIZE bytes are
 * written to it).
 *
 * If interXact is true, the temp file will not be automatically deleted
 * at end of transaction.
 *
 * Note: if interXact is true, the caller had better be calling us in a
 * memory context, and with a resource owner, that will survive across
 * transaction boundaries.
 */
export function BufFileCreateTemp(interXact: boolean): BufFile {
  let file: BufFile = null;
  let pfile: File = 0;
  // Ensure that temp tablespaces are set up for OpenTemporaryFile to use.
  // Possibly the caller will have done this already, but it seems useful to
  // double-check here.  Failure to do this at all would result in the temp
  // files always getting placed in the default tablespace, which is a
  // pretty hard-to-detect bug.  Callers may prefer to do it earlier if they
  // want to be sure that any required catalog access is done in some other
  // resource context.
  PrepareTempTablespaces();
  pfile = OpenTemporaryFile(interXact);
  file = makeBufFile(pfile);
  file.isInterXact = interXact;
  return file;
}

/** Build the name for a given segment of a given BufFile. */
export function FileSetSegmentName(name: Ptr, buffile_name: Ptr, segment: number): void {
  pg_snprintf(name, MAXPGPATH, "%s.%d", buffile_name, segment);
}

/** Create a new segment file backing a fileset based BufFile. */
export function MakeNewFileSetSegment(buffile: BufFile, segment: number): File {
  let file: File = 0;
  const name = newBytes(1024);
  // It is possible that there are files left over from before a crash
  // restart with the same name.  In order for BufFileOpenFileSet() not to
  // get confused about how many segments there are, we'll unlink the next
  // segment number if it already exists.
  FileSetSegmentName(name, buffile.name, segment + 1);
  FileSetDelete(buffile.fileset, name, true);
  // Create the new segment.
  FileSetSegmentName(name, buffile.name, segment);
  file = FileSetCreate(buffile.fileset, name);
  // FileSetCreate would've errored out
  return file;
}

/**
 * Create a BufFile that can be discovered and opened read-only by other
 * backends that are attached to the same SharedFileSet using the same name.
 *
 * The naming scheme for fileset based BufFiles is left up to the calling code.
 * The name will appear as part of one or more filenames on disk, and might
 * provide clues to administrators about which subsystem is generating
 * temporary file data.  Since each SharedFileSet object is backed by one or
 * more uniquely named temporary directory, names don't conflict with
 * unrelated SharedFileSet objects.
 */
export function BufFileCreateFileSet(fileset: FileSet, name: Ptr): BufFile {
  let file: BufFile = null;
  file = makeBufFileCommon(1);
  file.fileset = fileset;
  file.name = pstrdup(name);
  file.files = numbers(Int32Array, 1);
  file.files[0] = MakeNewFileSetSegment(file, 0);
  file.readOnly = false;
  return file;
}

/**
 * Open a file that was previously created in another backend (or this one)
 * with BufFileCreateFileSet in the same FileSet using the same name.
 * The backend that created the file must have called BufFileClose() or
 * BufFileExportFileSet() to make sure that it is ready to be opened by other
 * backends and render it read-only.  If missing_ok is true, which indicates
 * that missing files can be safely ignored, then return NULL if the BufFile
 * with the given name is not found, otherwise, throw an error.
 */
export function BufFileOpenFileSet(fileset: FileSet, name: Ptr, mode: number, missing_ok: boolean): BufFile {
  let file: BufFile = null;
  let capacity: number = 16;
  let files: Arr<File> = null;
  let nfiles: number = 0;
  files = numbers(Int32Array, capacity);
  const segment_name = newBytes(1024);
  // We don't know how many segments there are, so we'll probe the
  // filesystem to find out.
  for (;;) {
    // See if we need to expand our file segment array.
    if (nfiles + 1 > capacity) {
      capacity *= 2;
      files = reallocArr(files, "i32", 4 * capacity);
    }
    // Try to load a segment.
    FileSetSegmentName(segment_name, name, nfiles);
    files[nfiles] = FileSetOpen(fileset, segment_name, mode);
    if (files[nfiles] <= 0) {
      break;
    }
    ++nfiles;
    CHECK_FOR_INTERRUPTS();
  }
  // If we didn't find any files at all, then no BufFile exists with this
  // name.
  if (nfiles === 0) {
    // free the memory
    pfree(typed(files, "i32"));
    if (missing_ok) {
      return null;
    }
    throw ereport(21, $c, 337, 'BufFileOpenFileSet')(errcode_for_file_access(), errmsg("could not open temporary file \"%s\" from BufFile \"%s\": %m", segment_name, name));
  }
  file = makeBufFileCommon(nfiles);
  file.files = files;
  file.readOnly = mode === O_RDONLY;
  file.fileset = fileset;
  file.name = pstrdup(name);
  return file;
}

/**
 * Delete a BufFile that was created by BufFileCreateFileSet in the given
 * FileSet using the given name.
 *
 * It is not necessary to delete files explicitly with this function.  It is
 * provided only as a way to delete files proactively, rather than waiting for
 * the FileSet to be cleaned up.
 *
 * Only one backend should attempt to delete a given name, and should know
 * that it exists and has been exported or closed otherwise missing_ok should
 * be passed true.
 */
export function BufFileDeleteFileSet(fileset: FileSet, name: Ptr, missing_ok: boolean): void {
  let segment: number = 0;
  let found: boolean = false;
  const segment_name = newBytes(1024);
  // We don't know how many segments the file has.  We'll keep deleting
  // until we run out.  If we don't manage to find even an initial segment,
  // raise an error.
  for (;;) {
    FileSetSegmentName(segment_name, name, segment);
    if (!FileSetDelete(fileset, segment_name, true)) {
      break;
    }
    found = true;
    ++segment;
    CHECK_FOR_INTERRUPTS();
  }
  if (!found && !missing_ok) {
    throw elog(21, $c, 388, 'BufFileDeleteFileSet')("could not delete unknown BufFile \"%s\"", name);
  }
}

/** BufFileExportFileSet --- flush and make read-only, in preparation for sharing. */
export function BufFileExportFileSet(file: BufFile): void {
  // Must be a file belonging to a FileSet.
  // It's probably a bug if someone calls this twice.
  BufFileFlush(file);
  file.readOnly = true;
}

/**
 * Close a BufFile
 *
 * Like fclose(), this also implicitly FileCloses the underlying File.
 */
export function BufFileClose(file: BufFile): void {
  let i: number = 0;
  // flush any unwritten data
  BufFileFlush(file);
  // close and delete the underlying file(s)
  for (i = 0; i < file.numFiles; i++) {
    FileClose(file.files[i]);
  }
  // release the buffer space
  pfree(typed(file.files, "i32"));
  pfree(file);
}

/**
 * BufFileLoadBuffer
 *
 * Load some data into buffer, if possible, starting from curOffset.
 * At call, must have dirty = false, pos and nbytes = 0.
 * On exit, nbytes is number of bytes loaded.
 */
export function BufFileLoadBuffer(file: BufFile): void {
  let thisfile: File = 0;
  // Advance to next component file if necessary and possible.
  if (file.curOffset >= MAX_PHYSICAL_FILESIZE && file.curFile + 1 < file.numFiles) {
    file.curFile++;
    file.curOffset = 0;
  }
  thisfile = file.files[file.curFile];
  let io_start = new instr_time();
  if (track_io_timing) {
    io_start.$set(pg_get_ticks());
  } else {
    io_start.ticks = 0n;
  }
  // Read whatever we can get, up to a full bufferload.
  file.nbytes = FileRead(thisfile, file.buffer.data, 8192, file.curOffset, WAIT_EVENT_BUFFILE_READ);
  if (file.nbytes < 0) {
    file.nbytes = 0;
    throw ereport(21, $c, 469, 'BufFileLoadBuffer')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", FilePathName(thisfile)));
  }
  if (track_io_timing) {
    let io_time = new instr_time();
    io_time.$set(pg_get_ticks());
    pgBufferUsage.temp_blk_read_time.ticks = BigInt.asIntN(64, pgBufferUsage.temp_blk_read_time.ticks + BigInt.asIntN(64, io_time.ticks - io_start.ticks));
  }
  // we choose not to advance curOffset here
  if (file.nbytes > 0) {
    pgBufferUsage.temp_blks_read++;
  }
}

/**
 * BufFileDumpBuffer
 *
 * Dump buffer contents starting at curOffset.
 * At call, should have dirty = true, nbytes > 0.
 * On exit, dirty is cleared if successful write, and curOffset is advanced.
 */
export function BufFileDumpBuffer(file: BufFile): void {
  let wpos: bigint = 0n;
  let bytestowrite: bigint = 0n;
  let thisfile: File = 0;
  // Unlike BufFileLoadBuffer, we must dump the whole buffer even if it
  // crosses a component-file boundary; so we need a loop.
  while (wpos < BigInt(file.nbytes)) {
    let availbytes: bigint = 0n;
    // Advance to next component file if necessary and possible.
    if (file.curOffset >= MAX_PHYSICAL_FILESIZE) {
      while (file.curFile + 1 >= file.numFiles) {
        extendBufFile(file);
      }
      file.curFile++;
      file.curOffset = 0;
    }
    // Determine how much we need to write into this file.
    bytestowrite = BigInt.asIntN(64, BigInt(file.nbytes) - wpos);
    availbytes = BigInt(MAX_PHYSICAL_FILESIZE - file.curOffset);
    if (bytestowrite > availbytes) {
      bytestowrite = availbytes;
    }
    thisfile = file.files[file.curFile];
    let io_start = new instr_time();
    if (track_io_timing) {
      io_start.$set(pg_get_ticks());
    } else {
      io_start.ticks = 0n;
    }
    bytestowrite = BigInt(FileWrite(thisfile, file.buffer.data.$add(Number(wpos)), Number(bytestowrite), file.curOffset, WAIT_EVENT_BUFFILE_WRITE));
    if (bytestowrite <= 0n) {
      throw ereport(21, $c, 544, 'BufFileDumpBuffer')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", FilePathName(thisfile)));
    }
    if (track_io_timing) {
      let io_time = new instr_time();
      io_time.$set(pg_get_ticks());
      pgBufferUsage.temp_blk_write_time.ticks = BigInt.asIntN(64, pgBufferUsage.temp_blk_write_time.ticks + BigInt.asIntN(64, io_time.ticks - io_start.ticks));
    }
    file.curOffset += Number(bytestowrite);
    wpos = BigInt.asIntN(64, wpos + bytestowrite);
    pgBufferUsage.temp_blks_written++;
  }
  file.dirty = false;
  // At this point, curOffset has been advanced to the end of the buffer,
  // ie, its original value + nbytes.  We need to make it point to the
  // logical file position, ie, original value + pos, in case that is less
  // (as could happen due to a small backwards seek in a dirty buffer!)
  file.curOffset -= Number(BigInt.asIntN(64, BigInt(file.nbytes) - BigInt(file.pos)));
  if (file.curOffset < 0) {
    // handle possible segment crossing
    file.curFile--;
    file.curOffset += 1073741824;
  }
  // Now we can set the buffer empty without changing the logical position
  file.pos = 0;
  file.nbytes = 0;
}

/**
 * BufFileRead variants
 *
 * Like fread() except we assume 1-byte element size and report I/O errors via
 * ereport().
 *
 * If 'exact' is true, then an error is also raised if the number of bytes
 * read is not exactly 'size' (no short reads).  If 'exact' and 'eofOK' are
 * true, then reading zero bytes is ok.
 */
export function BufFileReadCommon(file: BufFile, ptr: any, size: number, exact: boolean, eofOK: boolean): number {
  if (size > 0 && !file.dirty && file.pos + size <= file.nbytes && takeBlock(file.buffer, file.pos, ptr, size)) {
    file.pos += size;
    return size;
  }
  if (!(ptr instanceof Ptr)) {
    const bytes = newBytes(size), got = BufFileReadCommon(file, bytes, size, exact, eofOK);
    if (got > 0) {
      copyAs(ptr, wordCode(ptr, size), bytes, 'mem', got);
    }
    return got;
  }
  const start_size: number = size;
  let nread: number = 0;
  let nthistime: number = 0;
  BufFileFlush(file);
  while (size > 0) {
    if (file.pos >= file.nbytes) {
      // Try to load more data into buffer.
      file.curOffset += file.pos;
      file.pos = 0;
      file.nbytes = 0;
      BufFileLoadBuffer(file);
      if (file.nbytes <= 0) {
        break;
      }
      // no more data available
    }
    nthistime = Number(BigInt.asIntN(64, BigInt(file.nbytes) - BigInt(file.pos)));
    if (nthistime > size) {
      nthistime = size;
    }
    copyAs(ptr, "any", file.buffer.data.$add(file.pos), "mem", nthistime);
    file.pos += nthistime;
    ptr = ptr.$add(nthistime);
    size -= nthistime;
    nread += nthistime;
  }
  if (exact && (nread !== start_size && !(nread === 0 && eofOK))) {
    throw ereport(21, $c, 630, 'BufFileReadCommon')(errcode_for_file_access(), file.name ? errmsg("could not read from file set \"%s\": read only %zu of %zu bytes", file.name, nread, start_size) : errmsg("could not read from temporary file: read only %zu of %zu bytes", nread, start_size));
  }
  return nread;
}

/**
 * Legacy interface where the caller needs to check for end of file or short
 * reads.
 */
export function BufFileRead(file: BufFile, ptr: any, size: number): number {
  return BufFileReadCommon(file, ptr, size, false, false);
}

/** Require read of exactly the specified size. */
export function BufFileReadExact(file: BufFile, ptr: any, size: number): void {
  BufFileReadCommon(file, ptr, size, true, false);
}

/**
 * Require read of exactly the specified size, but optionally allow end of
 * file (in which case 0 is returned).
 */
export function BufFileReadMaybeEOF(file: BufFile, ptr: any, size: number, eofOK: boolean): number {
  return BufFileReadCommon(file, ptr, size, true, eofOK);
}

/**
 * BufFileWrite
 *
 * Like fwrite() except we assume 1-byte element size and report errors via
 * ereport().
 */
export function BufFileWrite(file: BufFile, ptr: any, size: number): void {
  if (size > 0 && file.pos + size <= BLCKSZ && putBlock(file.buffer, file.pos, ptr, size)) {
    file.dirty = true;
    file.pos += size;
    if (file.nbytes < file.pos) {
      file.nbytes = file.pos;
    }
    return;
  }
  let nthistime: number = 0;
  if (!(ptr instanceof Ptr)) {
    const bytes = newBytes(size);
    copyAs(bytes, "mem", ptr, wordCode(ptr, size), size);
    ptr = bytes;
  }
  while (size > 0) {
    if (file.pos >= BLCKSZ) {
      // Buffer full, dump it out
      if (file.dirty) {
        BufFileDumpBuffer(file);
      } else {
        // Hmm, went directly from reading to writing?
        file.curOffset += file.pos;
        file.pos = 0;
        file.nbytes = 0;
      }
    }
    nthistime = Number(BigInt.asIntN(64, 8192n - BigInt(file.pos)));
    if (nthistime > size) {
      nthistime = size;
    }
    copyAs(file.buffer.data.$add(file.pos), "mem", ptr, "any", nthistime);
    file.dirty = true;
    file.pos += nthistime;
    if (file.nbytes < file.pos) {
      file.nbytes = file.pos;
    }
    ptr = ptr.$add(nthistime);
    size -= nthistime;
  }
}

/**
 * BufFileFlush
 *
 * Like fflush(), except that I/O errors are reported with ereport().
 */
export function BufFileFlush(file: BufFile): void {
  if (file.dirty) {
    BufFileDumpBuffer(file);
  }
}

/**
 * BufFileSeek
 *
 * Like fseek(), except that target position needs two values in order to
 * work when logical filesize exceeds maximum value representable by pgoff_t.
 * We do not support relative seeks across more than that, however.
 * I/O errors are reported by ereport().
 *
 * Result is 0 if OK, EOF if not.  Logical position is not moved if an
 * impossible seek is attempted.
 */
export function BufFileSeek(file: BufFile, fileno: number, offset: number, whence: number): number {
  let newFile: number = 0;
  let newOffset: number = 0;
  switch (whence) {
    case SEEK_SET:
      if (fileno < 0) {
        return -1;
      }
      newFile = fileno;
      newOffset = offset;
      break;
    case SEEK_CUR:
      // Relative seek considers only the signed offset, ignoring
      // fileno.
      newFile = file.curFile;
      newOffset = file.curOffset + file.pos + offset;
      break;
    case SEEK_END:
      // The file size of the last file gives us the end offset of that
      // file.
      newFile = file.numFiles - 1;
      newOffset = FileSize(file.files[file.numFiles - 1]);
      if (newOffset < 0) {
        throw ereport(21, $c, 772, 'BufFileSeek')(errcode_for_file_access(), errmsg("could not determine size of temporary file \"%s\" from BufFile \"%s\": %m", FilePathName(file.files[file.numFiles - 1]), file.name));
      }
      break;
    default:
      throw elog(21, $c, 779, 'BufFileSeek')("invalid whence: %d", whence);
      return -1;
  }
  while (newOffset < 0) {
    if (--newFile < 0) {
      return -1;
    }
    newOffset += 1073741824;
  }
  if (newFile === file.curFile && newOffset >= file.curOffset && newOffset <= file.curOffset + file.nbytes) {
    // Seek is to a point within existing buffer; we can just adjust
    // pos-within-buffer, without flushing buffer.  Note this is OK
    // whether reading or writing, but buffer remains dirty if we were
    // writing.
    file.pos = Number(BigInt(newOffset - file.curOffset));
    return 0;
  }
  // Otherwise, must reposition buffer, so flush any dirty data
  BufFileFlush(file);
  // At this point and no sooner, check for seek past last segment. The
  // above flush could have created a new segment, so checking sooner would
  // not work (at least not with this code).
  // convert seek to "start of next seg" to "end of last seg"
  if (newFile === file.numFiles && newOffset === 0) {
    newFile--;
    newOffset = MAX_PHYSICAL_FILESIZE;
  }
  while (newOffset > MAX_PHYSICAL_FILESIZE) {
    if (++newFile >= file.numFiles) {
      return -1;
    }
    newOffset -= 1073741824;
  }
  if (newFile >= file.numFiles) {
    return -1;
  }
  // Seek is OK!
  file.curFile = newFile;
  file.curOffset = newOffset;
  file.pos = 0;
  file.nbytes = 0;
  return 0;
}

export function BufFileTell(file: BufFile, fileno: Arr<number>, offset: Arr<number>): void {
  fileno[0] = file.curFile;
  offset[0] = file.curOffset + file.pos;
}

/**
 * BufFileSeekBlock --- block-oriented seek
 *
 * Performs absolute seek to the start of the n'th BLCKSZ-sized block of
 * the file.  Note that users of this interface will fail if their files
 * exceed BLCKSZ * PG_INT64_MAX bytes, but that is quite a lot; we don't
 * work with tables bigger than that, either...
 *
 * Result is 0 if OK, EOF if not.  Logical position is not moved if an
 * impossible seek is attempted.
 */
export function BufFileSeekBlock(file: BufFile, blknum: bigint): number {
  return BufFileSeek(file, Number(BigInt.asIntN(32, blknum / 131072n)), Number(blknum % 131072n) * BLCKSZ, SEEK_SET);
}

/**
 * Returns the amount of data in the given BufFile, in bytes.
 *
 * Returned value includes the size of any holes left behind by BufFileAppend.
 * ereport()s on failure.
 */
export function BufFileSize(file: BufFile): bigint {
  let lastFileSize: bigint = 0n;
  // Get the size of the last physical file.
  lastFileSize = BigInt(FileSize(file.files[file.numFiles - 1]));
  if (lastFileSize < 0n) {
    throw ereport(21, $c, 873, 'BufFileSize')(errcode_for_file_access(), errmsg("could not determine size of temporary file \"%s\" from BufFile \"%s\": %m", FilePathName(file.files[file.numFiles - 1]), file.name));
  }
  return BigInt.asIntN(64, BigInt.asIntN(64, BigInt(file.numFiles - 1) * 1073741824n) + lastFileSize);
}

/**
 * Append the contents of the source file to the end of the target file.
 *
 * Note that operation subsumes ownership of underlying resources from
 * "source".  Caller should never call BufFileClose against source having
 * called here first.  Resource owners for source and target must match,
 * too.
 *
 * This operation works by manipulating lists of segment files, so the
 * file content is always appended at a MAX_PHYSICAL_FILESIZE-aligned
 * boundary, typically creating empty holes before the boundary.  These
 * areas do not contain any interesting data, and cannot be read from by
 * caller.
 *
 * Returns the block number within target where the contents of source
 * begins.  Caller should apply this as an offset when working off block
 * positions that are in terms of the original BufFile space.
 */
export function BufFileAppend(target: BufFile, source: BufFile): bigint {
  const startBlock: bigint = BigInt.asIntN(64, BigInt(target.numFiles) * 131072n);
  const newNumFiles: number = target.numFiles + source.numFiles;
  let i: number = 0;
  if (target.resowner !== source.resowner) {
    throw elog(21, $c, 912, 'BufFileAppend')("could not append BufFile with non-matching resource owner");
  }
  target.files = reallocArr(target.files, "i32", 4 * newNumFiles);
  for (i = target.numFiles; i < newNumFiles; i++) {
    target.files[i] = source.files[i - target.numFiles];
  }
  target.numFiles = newNumFiles;
  return startBlock;
}

/**
 * Truncate a BufFile created by BufFileCreateFileSet up to the given fileno
 * and the offset.
 */
export function BufFileTruncateFileSet(file: BufFile, fileno: number, offset: number): void {
  let numFiles: number = file.numFiles;
  let newFile: number = fileno;
  let newOffset: number = file.curOffset;
  let i: number = 0;
  const segment_name = newBytes(1024);
  // Loop over all the files up to the given fileno and remove the files
  // that are greater than the fileno and truncate the given file up to the
  // offset. Note that we also remove the given fileno if the offset is 0
  // provided it is not the first file in which we truncate it.
  for (i = file.numFiles - 1; i >= fileno; i--) {
    if ((i !== fileno || offset === 0) && i !== 0) {
      FileSetSegmentName(segment_name, file.name, i);
      FileClose(file.files[i]);
      if (!FileSetDelete(file.fileset, segment_name, true)) {
        throw ereport(21, $c, 949, 'BufFileTruncateFileSet')(errcode_for_file_access(), errmsg("could not delete fileset \"%s\": %m", segment_name));
      }
      numFiles--;
      newOffset = MAX_PHYSICAL_FILESIZE;
      // This is required to indicate that we have deleted the given
      // fileno.
      if (i === fileno) {
        newFile--;
      }
    } else {
      if (FileTruncate(file.files[i], offset, WAIT_EVENT_BUFFILE_TRUNCATE) < 0) {
        throw ereport(21, $c, 967, 'BufFileTruncateFileSet')(errcode_for_file_access(), errmsg("could not truncate file \"%s\": %m", FilePathName(file.files[i])));
      }
      newOffset = offset;
    }
  }
  file.numFiles = numFiles;
  // If the truncate point is within existing buffer then we can just adjust
  // pos within buffer.
  if (newFile === file.curFile && newOffset >= file.curOffset && newOffset <= file.curOffset + file.nbytes) {
    // No need to reset the current pos if the new pos is greater.
    if (newOffset <= file.curOffset + file.pos) {
      file.pos = Number(BigInt.asIntN(64, BigInt(newOffset) - BigInt(file.curOffset)));
    }
    // Adjust the nbytes for the current buffer.
    file.nbytes = Number(BigInt.asIntN(64, BigInt(newOffset) - BigInt(file.curOffset)));
  } else if (newFile === file.curFile && newOffset < file.curOffset) {
    // The truncate point is within the existing file but prior to the
    // current position, so we can forget the current buffer and reset the
    // current position.
    file.curOffset = newOffset;
    file.pos = 0;
    file.nbytes = 0;
  } else if (newFile < file.curFile) {
    // The truncate point is prior to the current file, so need to reset
    // the current position accordingly.
    file.curFile = newFile;
    file.curOffset = newOffset;
    file.pos = 0;
    file.nbytes = 0;
  }
  // Nothing to do, if the truncate point is beyond current file.
}
