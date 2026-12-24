#ifndef PORT_USTRING_H
#define PORT_USTRING_H

#include <unicode/utypes.h>

#define U_FOLD_CASE_DEFAULT 0
#define U_FOLD_CASE_EXCLUDE_SPECIAL_I 1

typedef enum UProperty
{
	UCHAR_CASED = 49
} UProperty;

extern UBool u_isdigit(UChar32 c);
extern UBool u_isalpha(UChar32 c);
extern UBool u_isalnum(UChar32 c);
extern UBool u_isupper(UChar32 c);
extern UBool u_islower(UChar32 c);
extern UBool u_isgraph(UChar32 c);
extern UBool u_isprint(UChar32 c);
extern UBool u_ispunct(UChar32 c);
extern UBool u_isspace(UChar32 c);
extern UBool u_isxdigit(UChar32 c);
extern UBool u_hasBinaryProperty(UChar32 c, UProperty which);
extern UChar32 u_toupper(UChar32 c);
extern UChar32 u_tolower(UChar32 c);

extern int32_t u_strlen(const UChar *s);
extern UChar *u_strcpy(UChar *dst, const UChar *src);
extern UChar *u_strcat(UChar *dst, const UChar *src);
extern int32_t u_strToLower(UChar *dest, int32_t room, const UChar *src, int32_t length, const char *locale, UErrorCode *status);
extern int32_t u_strToUpper(UChar *dest, int32_t room, const UChar *src, int32_t length, const char *locale, UErrorCode *status);
extern int32_t u_strToTitle(UChar *dest, int32_t room, const UChar *src, int32_t length, UBreakIterator *words, const char *locale, UErrorCode *status);
extern int32_t u_strFoldCase(UChar *dest, int32_t room, const UChar *src, int32_t length, uint32_t options, UErrorCode *status);

#endif
