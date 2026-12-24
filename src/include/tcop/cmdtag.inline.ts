import type { CommandTag, QueryCompletion } from './cmdtag.ts';

export function SetQueryCompletion(qc: QueryCompletion, commandTag: CommandTag, nprocessed: bigint): void {
  qc.commandTag = commandTag;
  qc.nprocessed = nprocessed;
}

export function CopyQueryCompletion(dst: QueryCompletion, src: QueryCompletion): void {
  dst.commandTag = src.commandTag;
  dst.nprocessed = src.nprocessed;
}
