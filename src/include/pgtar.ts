

export const TAR_BLOCK_SIZE = 512;
export type tarError = number;
export const TAR_OK: number = 0;
export const TAR_NAME_TOO_LONG: number = 1;
export const TAR_SYMLINK_TOO_LONG: number = 2;

/**
 * Offsets of fields within a 512-byte tar header.
 *
 * "tar number" values should be generated using print_tar_number() and can be
 * read using read_tar_number(). Fields that contain strings are generally
 * both filled and read using strlcpy().
 *
 * The value for the checksum field can be computed using tarChecksum().
 *
 * Some fields are not used by PostgreSQL; see tarCreateHeader().
 */

export type tarHeaderOffset = number;
export const TAR_OFFSET_NAME: number = 0;
export const TAR_OFFSET_MODE: number = 100;
export const TAR_OFFSET_UID: number = 108;
export const TAR_OFFSET_GID: number = 116;
export const TAR_OFFSET_SIZE: number = 124;
export const TAR_OFFSET_MTIME: number = 136;
export const TAR_OFFSET_CHECKSUM: number = 148;
export const TAR_OFFSET_TYPEFLAG: number = 156;
export const TAR_OFFSET_LINKNAME: number = 157;
export const TAR_OFFSET_MAGIC: number = 257;
export const TAR_OFFSET_VERSION: number = 263;
export const TAR_OFFSET_UNAME: number = 265;
export const TAR_OFFSET_GNAME: number = 297;
export const TAR_OFFSET_DEVMAJOR: number = 329;
export const TAR_OFFSET_DEVMINOR: number = 337;
export const TAR_OFFSET_PREFIX: number = 345;

/** See POSIX (not all the standard file type codes are listed here) */

export type tarFileType = number;
export const TAR_FILETYPE_PLAIN: number = 48;
export const TAR_FILETYPE_PLAIN_OLD: number = 0;
export const TAR_FILETYPE_SYMLINK: number = 50;
export const TAR_FILETYPE_DIRECTORY: number = 53;
export const TAR_FILETYPE_PAX_EXTENDED: number = 120;
export const TAR_FILETYPE_PAX_EXTENDED_GLOBAL: number = 103;
