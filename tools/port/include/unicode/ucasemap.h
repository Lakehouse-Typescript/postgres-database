#ifndef PORT_UCASEMAP_H
#define PORT_UCASEMAP_H

#include <unicode/utypes.h>

extern UCaseMap *ucasemap_open(const char *locale, uint32_t options, UErrorCode *status);
extern int32_t ucasemap_utf8ToLower(const UCaseMap *m, char *dest, int32_t room, const char *src, int32_t length, UErrorCode *status);
extern int32_t ucasemap_utf8ToUpper(const UCaseMap *m, char *dest, int32_t room, const char *src, int32_t length, UErrorCode *status);
extern int32_t ucasemap_utf8ToTitle(UCaseMap *m, char *dest, int32_t room, const char *src, int32_t length, UErrorCode *status);
extern int32_t ucasemap_utf8FoldCase(const UCaseMap *m, char *dest, int32_t room, const char *src, int32_t length, UErrorCode *status);

#endif
