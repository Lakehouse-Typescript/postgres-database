import { Ptr } from '../../runtime/c.ts';
import type { ObjectAddress } from '../catalog/objectaddress.ts';

export type check_object_relabel_type = (a0: ObjectAddress, a1: Ptr) => void;
