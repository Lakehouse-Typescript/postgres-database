// Functions and variables that still need a hand-written version.
import { notPorted } from './runtime/c.ts';

export function __builtin_ia32_rdtsc(...args: any[]): any { return notPorted('__builtin_ia32_rdtsc'); } // instr_time.inline
export function __builtin_ia32_rdtscp(...args: any[]): any { return notPorted('__builtin_ia32_rdtscp'); } // instr_time.inline
