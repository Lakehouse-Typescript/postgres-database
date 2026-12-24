import { Datum, Ptr } from '../../runtime/c.ts';
import type { PasswordType } from '../libpq/crypt.ts';

export type check_password_hook_type = (a0: Ptr, a1: Ptr, a2: PasswordType, a3: Datum, a4: boolean) => void;
