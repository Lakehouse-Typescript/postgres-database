/*
 * What Postgres uses of ICU 76; src/runtime/icu.ts has the functions.  Names
 * and values are those of ICU's own headers.
 */
#ifndef PORT_UTYPES_H
#define PORT_UTYPES_H

#include <stdint.h>

#define U_ICU_VERSION_MAJOR_NUM 76
#define U_ICU_VERSION "76.1"
#define U_UNICODE_VERSION "16.0"
#define U_MAX_VERSION_LENGTH 4
#define U_MAX_VERSION_STRING_LENGTH 20
#define ULOC_LANG_CAPACITY 12

typedef uint16_t UChar;
typedef int32_t UChar32;
typedef int8_t UBool;
typedef uint8_t UVersionInfo[U_MAX_VERSION_LENGTH];

typedef enum UErrorCode
{
	U_STRING_NOT_TERMINATED_WARNING = -124,
	U_ZERO_ERROR = 0,
	U_ILLEGAL_ARGUMENT_ERROR = 1,
	U_BUFFER_OVERFLOW_ERROR = 15
} UErrorCode;

#define U_SUCCESS(x) ((x) <= U_ZERO_ERROR)
#define U_FAILURE(x) ((x) > U_ZERO_ERROR)

typedef struct UCollator UCollator;
typedef struct UCaseMap UCaseMap;
typedef struct UConverter UConverter;
typedef struct UBreakIterator UBreakIterator;

extern const char *u_errorName(UErrorCode code);
extern void u_versionToString(const uint8_t *version, char *dest);

extern int32_t uloc_getLanguage(const char *id, char *dest, int32_t room, UErrorCode *status);
extern int32_t uloc_canonicalize(const char *id, char *dest, int32_t room, UErrorCode *status);
extern int32_t uloc_toLanguageTag(const char *id, char *dest, int32_t room, UBool strict, UErrorCode *status);
extern int32_t uloc_getDisplayName(const char *id, const char *in, UChar *dest, int32_t room, UErrorCode *status);
extern int32_t uloc_countAvailable(void);
extern const char *uloc_getAvailable(int32_t n);

#endif
