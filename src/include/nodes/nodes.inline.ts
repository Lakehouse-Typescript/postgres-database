import { Node } from './nodes.ts';
import { allocSome } from '../../runtime/c.ts';
import type { NodeTag } from './nodes.ts';

/**
 * newNode -
 *   create a new node of the specified size and tag the node with the
 *   specified tag.
 *
 * !WARNING!: Avoid using newNode directly. You should be using the
 *   macro makeNode.  eg. to create a Query node, use makeNode(Query)
 */
export function newNode(size: number, tag: NodeTag): Node {
  let result: Node = null;
  result = allocSome(Node, size);
  result.type = tag;
  return result;
}
