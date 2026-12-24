// pg_config.c
//   Expose same output as pg_config except as an SRF
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/misc/pg_config.c
import { cstring_to_text } from '../adt/varlena.ts';
import { InitMaterializedSRF } from '../fmgr/funcapi.ts';
import { my_exec_path } from '../init/globals.ts';
import { tuplestore_putvalues } from '../sort/tuplestore.ts';
import { get_configdata } from '../../../common/config_info.ts';
import { ConfigData } from '../../../include/common/config_info.ts';
import { Arr, Datum, fillAs, newArray } from '../../../runtime/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';

export function pg_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let configdata: ConfigData = null;
  const configdata_len = [0];
  let i: number = 0;
  // initialize our tuplestore
  InitMaterializedSRF(fcinfo, 0);
  configdata = get_configdata(my_exec_path, configdata_len);
  for (i = 0; i < configdata_len[0]; i++) {
    const values = newArray<Datum>(2, 0);
    fillAs(values, "datum", 0, 16);
    const nulls = newArray(2, false);
    fillAs(nulls, "bool", 0, 2);
    values[0] = cstring_to_text(ConfigData.at(configdata, i).name) ?? 0;
    values[1] = cstring_to_text(ConfigData.at(configdata, i).setting) ?? 0;
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}
