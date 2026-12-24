import type { Port } from './libpq-be.ts';

export const PG_MAX_AUTH_TOKEN_LENGTH = 65535;
export type ClientAuthentication_hook_type = (a0: Port, a1: number) => void;
