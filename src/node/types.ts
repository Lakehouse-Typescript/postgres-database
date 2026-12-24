// Options of the public functions on Node.js.

export interface InitdbOptions {
  /** The new data folder. */
  dataDir: string;
  username?: string;
  password?: string;
  /** Defaults to UTF8, or to what the chosen locale asks for. */
  encoding?: string;
  /** Default is the builtin provider with C.UTF-8, which sorts the same way everywhere. */
  localeProvider?: 'builtin' | 'libc' | 'icu';
  /** Locale of the builtin or ICU provider. */
  datLocale?: string;
  icuRules?: string;
  locale?: string; collate?: string; ctype?: string; messages?: string; monetary?: string; numeric?: string; time?: string;
  authLocal?: string;
  authHost?: string;
  textSearchConfig?: string;
  timezone?: string;
  checksums?: boolean;
  walSegmentMb?: number;
  walDir?: string;
  groupAccess?: boolean;
  settings?: Record<string, string> | [string, string][];
  /** Wait until everything is safely on disk. */
  sync?: boolean;
  /** Keep what was made when something goes wrong. */
  keep?: boolean;
  /** Extra switches for the server steps. */
  serverArgs?: string[];
  debug?: boolean;
  share?: string;
  /** Told about each step. */
  onProgress?: (text: string) => void;
}
