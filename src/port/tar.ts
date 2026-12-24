import { TAR_BLOCK_SIZE, TAR_FILETYPE_DIRECTORY, TAR_FILETYPE_PLAIN, TAR_FILETYPE_SYMLINK, TAR_NAME_TOO_LONG, TAR_OFFSET_CHECKSUM, TAR_OFFSET_DEVMAJOR, TAR_OFFSET_DEVMINOR, TAR_OFFSET_GID, TAR_OFFSET_GNAME, TAR_OFFSET_LINKNAME, TAR_OFFSET_MAGIC, TAR_OFFSET_MODE, TAR_OFFSET_MTIME, TAR_OFFSET_NAME, TAR_OFFSET_SIZE, TAR_OFFSET_TYPEFLAG, TAR_OFFSET_UID, TAR_OFFSET_UNAME, TAR_OFFSET_VERSION, TAR_OK, TAR_SYMLINK_TOO_LONG } from '../include/pgtar.ts';
import { $, Ptr, memOf, memcmp, memcpy, memset, offOf } from '../runtime/c.ts';
import { strcpy, strlcpy, strlen } from '../runtime/libc.ts';

/**
 * Print a numeric field in a tar header.  The field starts at *s and is of
 * length len; val is the value to be written.
 *
 * Per POSIX, the way to write a number is in octal with leading zeroes and
 * one trailing space (or NUL, but we use space) at the end of the specified
 * field width.
 *
 * However, the given value may not fit in the available space in octal form.
 * If that's true, we use the GNU extension of writing \200 followed by the
 * number in base-256 form (ie, stored in binary MSB-first).  (Note: here we
 * support only non-negative numbers, so we don't worry about the GNU rules
 * for handling negative numbers.)
 */
export function print_tar_number(s: Ptr, len: number, val: bigint): void {
  if (val < BigInt.asUintN(64, 1n << BigInt((len - 1) * 3 & 63))) {
    // Use octal with trailing space
    s.$m.i8[s.$o + --len] = 32 /* ' ' */;
    while (len) {
      s.$m.i8[s.$o + --len] = Number(BigInt.asIntN(8, BigInt.asUintN(64, (val & 7n) + 48n)));
      val = val >> 3n;
    }
  } else {
    // Use base-256 with leading \200
    s.$m.i8[s.$o] = -128 /* \x80 */;
    while (len > 1) {
      s.$m.i8[s.$o + --len] = Number(BigInt.asIntN(8, val & 255n));
      val = val >> 8n;
    }
  }
}

/**
 * Read a numeric field in a tar header.  The field starts at *s and is of
 * length len.
 *
 * The POSIX-approved format for a number is octal, ending with a space or
 * NUL.  However, for values that don't fit, we recognize the GNU extension
 * of \200 followed by the number in base-256 form (ie, stored in binary
 * MSB-first).  (Note: here we support only non-negative numbers, so we don't
 * worry about the GNU rules for handling negative numbers.)
 */
export function read_tar_number(s_in: Ptr, len: number): bigint {
  let s$ = memOf(s_in), s = offOf(s_in);
  let result: bigint = 0n;
  if (s$.i8[s] === -128 /* \x80 */) {
    // base-256
    while (--len) {
      result = BigInt.asUintN(64, result << 8n);
      result = result | BigInt(s$.i8[++s] & 0xff);
    }
  } else {
    // octal
    while (len-- !== 0 && s$.i8[s] >= 48 /* '0' */ && s$.i8[s] <= 55 /* '7' */) {
      result = BigInt.asUintN(64, result << 3n);
      result = result | BigInt.asUintN(64, BigInt(s$.i8[s] - 48 /* '0' */));
      s++;
    }
  }
  return result;
}

/**
 * Calculate the tar checksum for a header. The header is assumed to always
 * be 512 bytes, per the tar standard.
 */
export function tarChecksum(header: Ptr): number {
  let i: number = 0;
  let sum: number = 0;
  // Per POSIX, the checksum is the simple sum of all bytes in the header,
  // treating the bytes as unsigned, and treating the checksum field (at
  // offset TAR_OFFSET_CHECKSUM) as though it contained 8 spaces.
  sum = 256; // presumed value for checksum field
  for (i = 0; i < TAR_BLOCK_SIZE; i++) {
    if (i < TAR_OFFSET_CHECKSUM || i >= TAR_OFFSET_CHECKSUM + 8) {
      sum += 0xff & header.$m.i8[header.$o + i];
    }
  }
  return sum;
}

/**
 * Check validity of a tar header (assumed to be 512 bytes long).
 * We verify the checksum and the magic number / version.
 */
export function isValidTarHeader(header: Ptr): boolean {
  let sum: number = 0;
  const chk: number = tarChecksum(header);
  sum = Number(BigInt.asIntN(32, read_tar_number(header.$add(TAR_OFFSET_CHECKSUM), 8)));
  if (sum !== chk) {
    return false;
  }
  // POSIX tar format
  if (memcmp(header.$add(TAR_OFFSET_MAGIC), $("ustar\u0000"), 6) === 0 && memcmp(header.$add(TAR_OFFSET_VERSION), $("00"), 2) === 0) {
    return true;
  }
  // GNU tar format
  if (memcmp(header.$add(TAR_OFFSET_MAGIC), $("ustar  \u0000"), 8) === 0) {
    return true;
  }
  // not-quite-POSIX format written by pre-9.3 pg_dump
  if (memcmp(header.$add(TAR_OFFSET_MAGIC), $("ustar00\u0000"), 8) === 0) {
    return true;
  }
  return false;
}

/**
 * Fill in the buffer pointed to by h with a tar format header. This buffer
 * must always have space for 512 characters, which is a requirement of
 * the tar format.
 */
export function tarCreateHeader(h: Ptr, filename: Ptr, linktarget: Ptr, size: number, mode: number, uid: number, gid: number, mtime: number): number {
  if (strlen(filename) > 99) {
    return TAR_NAME_TOO_LONG;
  }
  if (linktarget !== null && strlen(linktarget) > 99) {
    return TAR_SYMLINK_TOO_LONG;
  }
  memset(h, 0, TAR_BLOCK_SIZE);
  // Name 100
  strlcpy(h, filename, 100);
  if (linktarget !== null || (mode & 61440) === 16384) {
    // We only support symbolic links to directories, and this is
    // indicated in the tar format by adding a slash at the end of the
    // name, the same as for regular directories.
    let flen: number = strlen(filename) | 0;
    flen = flen < 99 ? flen : 99;
    h.$m.i8[h.$o + flen] = 47 /* \x2f */;
    h.$m.i8[h.$o + (flen + 1)] = 0 /* \x0 */;
  }
  // Mode 8 - this doesn't include the file type bits (S_IFMT)
  print_tar_number(h.$add(TAR_OFFSET_MODE), 8, BigInt(mode & 4095));
  // User ID 8
  print_tar_number(h.$add(TAR_OFFSET_UID), 8, BigInt(uid));
  // Group 8
  print_tar_number(h.$add(TAR_OFFSET_GID), 8, BigInt(gid));
  // File size 12
  if (linktarget !== null || (mode & 61440) === 16384) {
    // Symbolic link or directory has size zero
    print_tar_number(h.$add(TAR_OFFSET_SIZE), 12, 0n);
  } else {
    print_tar_number(h.$add(TAR_OFFSET_SIZE), 12, BigInt.asUintN(64, BigInt(size)));
  }
  // Mod Time 12
  print_tar_number(h.$add(TAR_OFFSET_MTIME), 12, BigInt.asUintN(64, BigInt(mtime)));
  // Checksum 8 cannot be calculated until we've filled all other fields
  if (linktarget !== null) {
    // Type - Symbolic link
    h.$m.i8[h.$o + TAR_OFFSET_TYPEFLAG] = TAR_FILETYPE_SYMLINK;
    // Link Name 100
    strlcpy(h.$add(TAR_OFFSET_LINKNAME), linktarget, 100);
  } else if ((mode & 61440) === 16384) {
    // Type - directory
    h.$m.i8[h.$o + TAR_OFFSET_TYPEFLAG] = TAR_FILETYPE_DIRECTORY;
  } else {
    // Type - regular file
    h.$m.i8[h.$o + TAR_OFFSET_TYPEFLAG] = TAR_FILETYPE_PLAIN;
  }
  // Magic 6
  strcpy(h.$add(TAR_OFFSET_MAGIC), $("ustar"));
  // Version 2
  memcpy(h.$add(TAR_OFFSET_VERSION), $("00"), 2);
  // User 32
  // XXX: Do we need to care about setting correct username?
  strlcpy(h.$add(TAR_OFFSET_UNAME), $("postgres"), 32);
  // Group 32
  // XXX: Do we need to care about setting correct group name?
  strlcpy(h.$add(TAR_OFFSET_GNAME), $("postgres"), 32);
  // Major Dev 8
  print_tar_number(h.$add(TAR_OFFSET_DEVMAJOR), 8, 0n);
  // Minor Dev 8
  print_tar_number(h.$add(TAR_OFFSET_DEVMINOR), 8, 0n);
  // Prefix 155 - not used, leave as nulls
  // Finally, compute and insert the checksum
  print_tar_number(h.$add(TAR_OFFSET_CHECKSUM), 8, BigInt.asUintN(64, BigInt(tarChecksum(h))));
  return TAR_OK;
}
