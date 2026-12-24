

/** Fold a character to upper case, following C/POSIX locale rules. */
export function pg_ascii_toupper(ch: number): number {
  if (ch >= 97 /* 'a' */ && ch <= 122 /* 'z' */) {
    ch = ch + -32 & 0xff;
  }
  return ch;
}

/** Fold a character to lower case, following C/POSIX locale rules. */
export function pg_ascii_tolower(ch: number): number {
  if (ch >= 65 /* 'A' */ && ch <= 90 /* 'Z' */) {
    ch = ch + 32 & 0xff;
  }
  return ch;
}
