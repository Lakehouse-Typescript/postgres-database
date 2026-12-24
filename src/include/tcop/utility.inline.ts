import { GetCommandTagName } from '../../backend/tcop/cmdtag.ts';
import { CreateCommandTag } from '../../backend/tcop/utility.ts';
import { Ptr } from '../../runtime/c.ts';
import type { Node } from '../nodes/nodes.ts';

export function CreateCommandName(parsetree: Node): Ptr {
  return GetCommandTagName(CreateCommandTag(parsetree));
}
