import { Ptr } from '../../runtime/c.ts';
import type { ScanKeywordList } from './kwlookup.ts';

/** Code that wants to retrieve the text of the N'th keyword should use this. */
export function GetScanKeyword(n: number, keywords: ScanKeywordList): Ptr {
  return keywords.kw_string.$add(keywords.kw_offsets[n]);
}
