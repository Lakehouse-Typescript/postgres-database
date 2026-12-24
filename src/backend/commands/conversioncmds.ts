// conversioncmds.c
//   conversion creation command support code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/conversioncmds.c
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { NameListToString, QualifiedNameGetCreationNamespace } from '../catalog/namespace.ts';
import { ConversionCreate } from '../catalog/pg_conversion.ts';
import { LookupFuncName } from '../parser/parse_func.ts';
import { get_func_rettype, get_namespace_name } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { OidFunctionCall6Coll } from '../utils/fmgr/fmgr.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pg_char_to_encoding_private } from '../../common/encnames.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { BOOLOID, CSTRINGOID, INT4OID, INTERNALOID } from '../../include/catalog/pg_type_d.ts';
import { PG_SQL_ASCII } from '../../include/mb/pg_wchar.ts';
import { ACL_CREATE, ACL_EXECUTE, OBJECT_FUNCTION, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { $, Arr, Datum, Ptr, newBytes } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetInt32, Int32GetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import type { CreateConversionStmt } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';

/** For error reports. */
const $c = 'conversioncmds.c';

/** CREATE CONVERSION */
let CreateConversionCommand$funcargs: Arr<Oid> = new Uint32Array([INT4OID, INT4OID, CSTRINGOID, INTERNALOID, INT4OID, BOOLOID]);

export function CreateConversionCommand(stmt: CreateConversionStmt): ObjectAddress {
  let namespaceId: Oid = 0;
  const conversion_name = [null] as Arr<Ptr>;
  let aclresult: AclResult = 0;
  let from_encoding: number = 0;
  let to_encoding: number = 0;
  let funcoid: Oid = 0;
  const from_encoding_name: Ptr = stmt.for_encoding_name;
  const to_encoding_name: Ptr = stmt.to_encoding_name;
  const func_name: List = stmt.func_name;
  let funcresult: Datum = 0;
  // Convert list of names to a name and namespace
  namespaceId = QualifiedNameGetCreationNamespace(stmt.conversion_name, conversion_name);
  // Check we have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, namespaceId, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceId));
  }
  // Check the encoding names
  from_encoding = pg_char_to_encoding_private(from_encoding_name);
  if (from_encoding < 0) {
    throw ereport(21, $c, 61, 'CreateConversionCommand')(errcode(67137668), errmsg("source encoding \"%s\" does not exist", from_encoding_name));
  }
  to_encoding = pg_char_to_encoding_private(to_encoding_name);
  if (to_encoding < 0) {
    throw ereport(21, $c, 68, 'CreateConversionCommand')(errcode(67137668), errmsg("destination encoding \"%s\" does not exist", to_encoding_name));
  }
  // We consider conversions to or from SQL_ASCII to be meaningless.  (If
  // you wish to change this, note that pg_do_encoding_conversion() and its
  // sister functions have hard-wired fast paths for any conversion in which
  // the source or target encoding is SQL_ASCII, so that an encoding
  // conversion function declared for such a case will never be used.)
  if (from_encoding === PG_SQL_ASCII || to_encoding === PG_SQL_ASCII) {
    throw ereport(21, $c, 81, 'CreateConversionCommand')(errcode(117833860), errmsg("encoding conversion to or from \"SQL_ASCII\" is not supported"));
  }
  // Check the existence of the conversion function. Function name could be
  // a qualified name.
  funcoid = LookupFuncName(func_name, 6, CreateConversionCommand$funcargs, false);
  // Check it returns int4, else it's probably the wrong function
  if (get_func_rettype(funcoid) !== INT4OID) {
    throw ereport(21, $c, 94, 'CreateConversionCommand')(errcode(117833860), errmsg("encoding conversion function %s must return type %s", NameListToString(func_name), "integer"));
  }
  // Check we have EXECUTE rights for the function
  aclresult = object_aclcheck(ProcedureRelationId, funcoid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, NameListToString(func_name));
  }
  const result = newBytes(1);
  // Check that the conversion function is suitable for the requested source
  // and target encodings. We do that by calling the function with an empty
  // string; the conversion function should throw an error if it can't
  // perform the requested conversion.
  funcresult = OidFunctionCall6Coll(funcoid, 0, Int32GetDatum(from_encoding), Int32GetDatum(to_encoding), CStringGetDatum($("")), CStringGetDatum(result), Int32GetDatum(0), BoolGetDatum(false));
  // The function should return 0 for empty input. Might as well check that,
  // too.
  if (DatumGetInt32(funcresult) !== 0) {
    throw ereport(21, $c, 124, 'CreateConversionCommand')(errcode(117833860), errmsg("encoding conversion function %s returned incorrect result for empty input", NameListToString(func_name)));
  }
  // All seem ok, go ahead (possible failure would be a duplicate conversion
  // name)
  return ConversionCreate(conversion_name[0], namespaceId, GetUserId(), from_encoding, to_encoding, funcoid, stmt.def);
}
