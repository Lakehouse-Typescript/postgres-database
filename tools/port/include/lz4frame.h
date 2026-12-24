/* LZ4 files, for base backups; src/runtime/lz4.ts has the functions. */
#ifndef PORT_LZ4FRAME_H
#define PORT_LZ4FRAME_H

#include <stddef.h>

#define LZ4F_VERSION 100
#define LZ4F_max256KB 5

typedef size_t LZ4F_errorCode_t;
typedef struct LZ4F_cctx LZ4F_cctx;
typedef LZ4F_cctx *LZ4F_compressionContext_t;
typedef struct LZ4F_frameInfo_t { int blockSizeID; } LZ4F_frameInfo_t;
typedef struct LZ4F_preferences_t { LZ4F_frameInfo_t frameInfo; int compressionLevel; } LZ4F_preferences_t;

extern unsigned LZ4F_isError(LZ4F_errorCode_t code);
extern const char *LZ4F_getErrorName(LZ4F_errorCode_t code);
extern size_t LZ4F_compressBound(size_t size, const LZ4F_preferences_t *prefs);
extern LZ4F_errorCode_t LZ4F_createCompressionContext(LZ4F_cctx **ctx, unsigned version);
extern LZ4F_errorCode_t LZ4F_freeCompressionContext(LZ4F_cctx *ctx);
extern size_t LZ4F_compressBegin(LZ4F_cctx *ctx, void *dst, size_t room, const LZ4F_preferences_t *prefs);
extern size_t LZ4F_compressUpdate(LZ4F_cctx *ctx, void *dst, size_t room, const void *src, size_t size, const void *options);
extern size_t LZ4F_compressEnd(LZ4F_cctx *ctx, void *dst, size_t room, const void *options);

#endif
