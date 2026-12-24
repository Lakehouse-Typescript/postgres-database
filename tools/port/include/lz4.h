/* The LZ4 functions that Postgres calls; src/runtime/lz4.ts has them. */
#ifndef PORT_LZ4_H
#define PORT_LZ4_H

#define LZ4_COMPRESSBOUND(size) ((size) + (size) / 255 + 16)

extern int	LZ4_versionNumber(void);
extern int	LZ4_compressBound(int size);
extern int	LZ4_compress_default(const char *src, char *dst, int size, int room);
extern int	LZ4_decompress_safe(const char *src, char *dst, int size, int room);
extern int	LZ4_decompress_safe_partial(const char *src, char *dst, int size, int wanted, int room);

#endif
