import type { Query } from '../nodes/parsenodes.ts';
import type { JumbleState } from '../nodes/queryjumble.ts';
import type { ParseState } from './parse_node.ts';

export type post_parse_analyze_hook_type = (a0: ParseState, a1: Query, a2: JumbleState) => void;
