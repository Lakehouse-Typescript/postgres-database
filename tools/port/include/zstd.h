/* The zstd functions that Postgres calls; src/runtime/zstd.ts has them. */
#ifndef PORT_ZSTD_H
#define PORT_ZSTD_H

#include <stddef.h>

#define ZSTD_CLEVEL_DEFAULT 3
#define ZSTD_COMPRESSBOUND(size) ((size) + ((size) >> 8) + ((size) < (128 << 10) ? ((128 << 10) - (size)) >> 11 : 0))

typedef struct ZSTD_CCtx ZSTD_CCtx;
typedef struct ZSTD_inBuffer { const void *src; size_t size; size_t pos; } ZSTD_inBuffer;
typedef struct ZSTD_outBuffer { void *dst; size_t size; size_t pos; } ZSTD_outBuffer;
typedef enum { ZSTD_c_compressionLevel = 100, ZSTD_c_enableLongDistanceMatching = 160, ZSTD_c_nbWorkers = 400 } ZSTD_cParameter;
typedef enum { ZSTD_e_continue = 0, ZSTD_e_flush = 1, ZSTD_e_end = 2 } ZSTD_EndDirective;
typedef enum { ZSTD_reset_session_only = 1 } ZSTD_ResetDirective;

extern unsigned ZSTD_isError(size_t code);
extern const char *ZSTD_getErrorName(size_t code);
extern int	ZSTD_minCLevel(void);
extern int	ZSTD_maxCLevel(void);
extern size_t ZSTD_compressBound(size_t size);
extern size_t ZSTD_compress(void *dst, size_t room, const void *src, size_t size, int level);
extern size_t ZSTD_decompress(void *dst, size_t room, const void *src, size_t size);
extern ZSTD_CCtx *ZSTD_createCCtx(void);
extern size_t ZSTD_freeCCtx(ZSTD_CCtx *cctx);
extern size_t ZSTD_CCtx_setParameter(ZSTD_CCtx *cctx, ZSTD_cParameter parameter, int value);
extern size_t ZSTD_CCtx_reset(ZSTD_CCtx *cctx, ZSTD_ResetDirective reset);
extern size_t ZSTD_compressStream2(ZSTD_CCtx *cctx, ZSTD_outBuffer *out, ZSTD_inBuffer *in, ZSTD_EndDirective end);

#endif
