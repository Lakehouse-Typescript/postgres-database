// help_config.c
//
// Displays available options under grand unified configuration scheme
//
// Options whose flag bits are set to GUC_NO_SHOW_ALL, GUC_NOT_IN_SAMPLE,
// or GUC_DISALLOW_IN_FILE are not displayed, unless the user specifically
// requests that variable by name
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/misc/help_config.c
import { write_stderr } from '../error/elog.ts';
import { build_guc_variables, config_enum_lookup_by_value, get_guc_variables } from './guc.ts';
import { GucContext_Names, config_group_names } from './guc_tables.ts';
import { GUC_DISALLOW_IN_FILE, GUC_NOT_IN_SAMPLE, GUC_NO_SHOW_ALL } from '../../../include/utils/guc.ts';
import { PGC_BOOL, PGC_ENUM, PGC_INT, PGC_REAL, PGC_STRING } from '../../../include/utils/guc_tables.ts';
import { $, Arr } from '../../../runtime/c.ts';
import { exit } from '../../../runtime/process.ts';
import { pg_printf } from '../../../runtime/stdio.ts';
import type { config_handle } from '../../../include/utils/guc_tables.ts';

export function GucInfoMain(): never {
  let guc_vars: Arr<config_handle> = null;
  const numOpts = [0];
  // Initialize the GUC hash table
  build_guc_variables();
  guc_vars = get_guc_variables(numOpts);
  for (let i: number = 0; i < numOpts[0]; i++) {
    const var_: config_handle = guc_vars[i];
    if (displayStruct(var_)) {
      printMixedStruct(var_);
    }
  }
  exit(0);
  throw new Error('unreachable');
}

/**
 * This function will return true if the struct passed to it
 * should be displayed to the user.
 */
export function displayStruct(structToDisplay: config_handle): boolean {
  return (structToDisplay.flags & (GUC_NO_SHOW_ALL | GUC_NOT_IN_SAMPLE | GUC_DISALLOW_IN_FILE)) === 0;
}

/**
 * This function prints out the generic struct passed to it. It will print out
 * a different format, depending on what the user wants to see.
 */
export function printMixedStruct(structToPrint: config_handle): void {
  pg_printf("%s\t%s\t%s\t", structToPrint.name, GucContext_Names[structToPrint.context], config_group_names[structToPrint.group]);
  switch (structToPrint.vartype) {
    case PGC_BOOL:
      pg_printf("BOOLEAN\t%s\t\t\t", structToPrint._bool.reset_val === false ? $("FALSE") : $("TRUE"));
      break;
    case PGC_INT:
      pg_printf("INTEGER\t%d\t%d\t%d\t", structToPrint._int.reset_val, structToPrint._int.min, structToPrint._int.max);
      break;
    case PGC_REAL:
      pg_printf("REAL\t%g\t%g\t%g\t", structToPrint._real.reset_val, structToPrint._real.min, structToPrint._real.max);
      break;
    case PGC_STRING:
      pg_printf("STRING\t%s\t\t\t", structToPrint._string.boot_val ? structToPrint._string.boot_val : $(""));
      break;
    case PGC_ENUM:
      pg_printf("ENUM\t%s\t\t\t", config_enum_lookup_by_value(structToPrint, structToPrint._enum.boot_val));
      break;
    default:
      write_stderr("internal error: unrecognized run-time parameter type\n");
      break;
  }
  pg_printf("%s\t%s\n", structToPrint.short_desc === null ? $("") : structToPrint.short_desc, structToPrint.long_desc === null ? $("") : structToPrint.long_desc);
}
