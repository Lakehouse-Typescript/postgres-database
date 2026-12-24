import { Ptr } from '../../runtime/c.ts';

/**
 * A host that looks either like an absolute path or starts with @ is
 * interpreted as a Unix-domain socket address.
 */
export function is_unixsock_path(path: Ptr): boolean {
  return path.$m.i8[path.$o] === 47 /* \x2f */ || path.$m.i8[path.$o] === 64 /* '@' */;
}
