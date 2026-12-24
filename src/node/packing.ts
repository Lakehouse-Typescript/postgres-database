// Compression by the libraries that come with Node.js.
import zlib from 'node:zlib';

/** A piece of a longer deflate stream, up to a whole byte. `before` is what the reader has already unpacked. */
export const deflate = (b: Uint8Array, level: number, before?: Uint8Array): Uint8Array => zlib.deflateRawSync(b, { level, finishFlush: zlib.constants.Z_SYNC_FLUSH, dictionary: before });

const c = zlib.constants as Record<string, number>, pack = (zlib as { zstdCompressSync?: (b: Uint8Array, o: object) => Uint8Array }).zstdCompressSync;
/** Missing before Node.js 22.15. */
export const zstd = pack && ((b: Uint8Array, level: number, long: boolean): Uint8Array => pack(b, { params: { [c.ZSTD_c_compressionLevel]: level, [c.ZSTD_c_enableLongDistanceMatching]: long ? 1 : 0 } }));
