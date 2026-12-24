#ifndef PORT_UCOL_H
#define PORT_UCOL_H

#include <unicode/utypes.h>

/* attributes and their values, as far as Postgres names them */
typedef enum UColAttribute
{
	UCOL_FRENCH_COLLATION,
	UCOL_ALTERNATE_HANDLING,
	UCOL_CASE_FIRST,
	UCOL_CASE_LEVEL,
	UCOL_NORMALIZATION_MODE,
	UCOL_STRENGTH,
	UCOL_HIRAGANA_QUATERNARY_MODE,
	UCOL_NUMERIC_COLLATION
} UColAttribute;

typedef enum UColAttributeValue
{
	UCOL_DEFAULT = -1,
	UCOL_PRIMARY = 0,
	UCOL_SECONDARY = 1,
	UCOL_TERTIARY = 2,
	UCOL_QUATERNARY = 3,
	UCOL_IDENTICAL = 15,
	UCOL_OFF = 16,
	UCOL_ON = 17,
	UCOL_SHIFTED = 20,
	UCOL_NON_IGNORABLE = 21,
	UCOL_LOWER_FIRST = 24,
	UCOL_UPPER_FIRST = 25
} UColAttributeValue;

/* A text to make a sort key of. */
typedef struct UCharIterator
{
	const char *utf8;
	const UChar *utf16;
	int32_t		length;
} UCharIterator;

extern UCollator *ucol_open(const char *locale, UErrorCode *status);
extern UCollator *ucol_openRules(const UChar *rules, int32_t length, UColAttributeValue normalization, UColAttributeValue strength, void *error, UErrorCode *status);
extern void ucol_close(UCollator *c);
extern const UChar *ucol_getRules(const UCollator *c, int32_t *length);
extern void ucol_getVersion(const UCollator *c, uint8_t *version);
extern void ucol_setAttribute(UCollator *c, UColAttribute a, UColAttributeValue v, UErrorCode *status);
extern int	ucol_strcoll(const UCollator *c, const UChar *a, int32_t alen, const UChar *b, int32_t blen);
extern int	ucol_strcollUTF8(const UCollator *c, const char *a, int32_t alen, const char *b, int32_t blen, UErrorCode *status);
extern int32_t ucol_getSortKey(const UCollator *c, const UChar *s, int32_t length, uint8_t *dest, int32_t room);
extern int32_t ucol_nextSortKeyPart(const UCollator *c, UCharIterator *iter, uint32_t *state, uint8_t *dest, int32_t count, UErrorCode *status);
extern void uiter_setUTF8(UCharIterator *iter, const char *s, int32_t length);
extern void uiter_setString(UCharIterator *iter, const UChar *s, int32_t length);

#endif
