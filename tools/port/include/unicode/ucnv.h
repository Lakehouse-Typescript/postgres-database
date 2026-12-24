#ifndef PORT_UCNV_H
#define PORT_UCNV_H

#include <unicode/utypes.h>

extern UConverter *ucnv_open(const char *name, UErrorCode *status);
extern int32_t ucnv_toUChars(UConverter *c, UChar *dest, int32_t room, const char *src, int32_t length, UErrorCode *status);
extern int32_t ucnv_fromUChars(UConverter *c, char *dest, int32_t room, const UChar *src, int32_t length, UErrorCode *status);

#endif
