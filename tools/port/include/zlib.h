/* The part of zlib that Postgres calls; src/runtime/zlib.ts has the functions. */
#ifndef PORT_ZLIB_H
#define PORT_ZLIB_H

#define Z_NO_FLUSH 0
#define Z_FINISH 4
#define Z_OK 0
#define Z_STREAM_END 1
#define Z_STREAM_ERROR (-2)
#define Z_DEFAULT_COMPRESSION (-1)
#define Z_DEFAULT_STRATEGY 0
#define Z_DEFLATED 8

typedef void *(*alloc_func) (void *opaque, unsigned items, unsigned size);
typedef void (*free_func) (void *opaque, void *address);
struct internal_state;
typedef struct z_stream
{
	unsigned char *next_in;
	unsigned	avail_in;
	unsigned char *next_out;
	unsigned	avail_out;
	const char *msg;
	struct internal_state *state;
	alloc_func	zalloc;
	free_func	zfree;
	void	   *opaque;
} z_stream;

extern int	deflateInit2(z_stream *zs, int level, int method, int window, int memory, int strategy);
extern int	deflate(z_stream *zs, int flush);
extern int	deflateEnd(z_stream *zs);

#endif
