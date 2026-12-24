// objectaddress.c
//   functions for working with ObjectAddresses
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/objectaddress.c
import { heap_copytuple, heap_form_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_openrv, relation_openrv_extended } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open, table_openrv_extended } from '../access/table/table.ts';
import { aclcheck_error, aclcheck_error_type, has_createrole_privilege, object_ownercheck } from './aclchk.ts';
import { IsSharedRelation } from './catalog.ts';
import { CollationIsVisible, ConversionIsVisible, NameListToString, OpclassIsVisible, OpfamilyIsVisible, RelationIsVisible, StatisticsObjIsVisible, TSConfigIsVisible, TSDictionaryIsVisible, TSParserIsVisible, TSTemplateIsVisible, get_collation_oid, get_conversion_oid, get_namespace_oid, get_statistics_object_oid, get_ts_config_oid, get_ts_dict_oid, get_ts_parser_oid, get_ts_template_oid, makeRangeVarFromNameList } from './namespace.ts';
import { GetAttrDefaultColumnAddress, GetAttrDefaultOid } from './pg_attrdef.ts';
import { get_domain_constraint_oid, get_relation_constraint_oid } from './pg_constraint.ts';
import { LargeObjectExists } from './pg_largeobject.ts';
import { ParameterAclLookup } from './pg_parameter_acl.ts';
import { GetPublicationByName } from './pg_publication.ts';
import { get_am_name, get_am_oid, get_index_am_oid } from '../commands/amcmds.ts';
import { get_database_oid } from '../commands/dbcommands.ts';
import { get_event_trigger_oid } from '../commands/event_trigger.ts';
import { get_extension_name, get_extension_oid } from '../commands/extension.ts';
import { get_transform_oid } from '../commands/functioncmds.ts';
import { get_opclass_oid, get_opfamily_oid } from '../commands/opclasscmds.ts';
import { get_relation_policy_oid } from '../commands/policy.ts';
import { get_language_oid } from '../commands/proclang.ts';
import { get_tablespace_name, get_tablespace_oid } from '../commands/tablespace.ts';
import { get_trigger_oid } from '../commands/trigger.ts';
import { GetForeignDataWrapperExtended, GetForeignServer, GetForeignServerByName, GetForeignServerExtended, get_foreign_data_wrapper_oid, get_foreign_server_oid } from '../foreign/foreign.ts';
import { lappend, lcons, list_copy_head, list_copy_tail, list_make1_impl, list_make2_impl, list_make3_impl } from '../nodes/list.ts';
import { makeFloat, makeString } from '../nodes/value.ts';
import { LookupFuncWithArgs } from '../parser/parse_func.ts';
import { LookupOperWithArgs } from '../parser/parse_oper.ts';
import { LookupTypeName, LookupTypeNameOid, TypeNameToString, typeStringToTypeName, typeTypeId, typenameTypeId } from '../parser/parse_type.ts';
import { get_rewrite_oid } from '../rewrite/rewriteSupport.ts';
import { SharedInvalidMessageCounter } from '../storage/ipc/sinval.ts';
import { lo_compat_privileges } from '../storage/large_object/inv_api.ts';
import { LockDatabaseObject, LockSharedObject, LockTuple, UnlockDatabaseObject, UnlockSharedObject } from '../storage/lmgr/lmgr.ts';
import { get_role_oid, is_admin_of_role } from '../utils/adt/acl.ts';
import { construct_empty_array, construct_md_array, deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be, format_type_be_qualified, format_type_extended } from '../utils/adt/format_type.ts';
import { oidparse } from '../utils/adt/oid.ts';
import { format_operator, format_operator_extended, format_operator_parts, format_procedure, format_procedure_extended, format_procedure_parts } from '../utils/adt/regproc.ts';
import { quote_identifier, quote_qualified_identifier } from '../utils/adt/ruleutils.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_attname, get_attnum, get_cast_oid, get_database_name, get_language_name, get_namespace_name, get_namespace_name_or_temp, get_publication_name, get_publication_oid, get_rel_relkind, get_subscription_name, get_subscription_oid } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCache3, SearchSysCache4, SearchSysCacheCopy, SearchSysCacheCopyAttNum, SearchSysCacheLockedCopy1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { get_call_result_type } from '../utils/fmgr/funcapi.ts';
import { GetUserNameFromId } from '../utils/init/miscinit.ts';
import { superuser_arg } from '../utils/misc/superuser.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_am } from '../../include/catalog/pg_am.ts';
import { AccessMethodRelationId, AmOidIndexId, Anum_pg_am_amname, Anum_pg_am_oid } from '../../include/catalog/pg_am_d.ts';
import { FormData_pg_amop } from '../../include/catalog/pg_amop.ts';
import { AccessMethodOperatorOidIndexId, AccessMethodOperatorRelationId, Anum_pg_amop_oid } from '../../include/catalog/pg_amop_d.ts';
import { FormData_pg_amproc } from '../../include/catalog/pg_amproc.ts';
import { AccessMethodProcedureOidIndexId, AccessMethodProcedureRelationId, Anum_pg_amproc_oid } from '../../include/catalog/pg_amproc_d.ts';
import { AttrDefaultRelationId } from '../../include/catalog/pg_attrdef_d.ts';
import { Anum_pg_attribute_attacl } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_auth_members } from '../../include/catalog/pg_auth_members.ts';
import { Anum_pg_auth_members_grantor, Anum_pg_auth_members_oid, AuthMemOidIndexId, AuthMemRelationId } from '../../include/catalog/pg_auth_members_d.ts';
import { FormData_pg_authid } from '../../include/catalog/pg_authid.ts';
import { Anum_pg_authid_oid, Anum_pg_authid_rolname, AuthIdOidIndexId, AuthIdRelationId } from '../../include/catalog/pg_authid_d.ts';
import { FormData_pg_cast } from '../../include/catalog/pg_cast.ts';
import { Anum_pg_cast_oid, CastOidIndexId, CastRelationId } from '../../include/catalog/pg_cast_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_oid, Anum_pg_class_relacl, Anum_pg_class_relname, Anum_pg_class_relnamespace, Anum_pg_class_relowner, ClassOidIndexId, RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_TOASTVALUE, RELKIND_VIEW, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_collation } from '../../include/catalog/pg_collation.ts';
import { Anum_pg_collation_collname, Anum_pg_collation_collnamespace, Anum_pg_collation_collowner, Anum_pg_collation_oid, CollationOidIndexId, CollationRelationId } from '../../include/catalog/pg_collation_d.ts';
import { FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conname, Anum_pg_constraint_connamespace, Anum_pg_constraint_oid, ConstraintOidIndexId, ConstraintRelationId } from '../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_conversion } from '../../include/catalog/pg_conversion.ts';
import { Anum_pg_conversion_conname, Anum_pg_conversion_connamespace, Anum_pg_conversion_conowner, Anum_pg_conversion_oid, ConversionOidIndexId, ConversionRelationId } from '../../include/catalog/pg_conversion_d.ts';
import { Anum_pg_database_datacl, Anum_pg_database_datdba, Anum_pg_database_datname, Anum_pg_database_oid, DatabaseOidIndexId, DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { FormData_pg_default_acl } from '../../include/catalog/pg_default_acl.ts';
import { Anum_pg_default_acl_oid, DEFACLOBJ_FUNCTION, DEFACLOBJ_LARGEOBJECT, DEFACLOBJ_NAMESPACE, DEFACLOBJ_RELATION, DEFACLOBJ_SEQUENCE, DEFACLOBJ_TYPE, DefaultAclOidIndexId, DefaultAclRelationId } from '../../include/catalog/pg_default_acl_d.ts';
import { FormData_pg_event_trigger } from '../../include/catalog/pg_event_trigger.ts';
import { Anum_pg_event_trigger_evtname, Anum_pg_event_trigger_evtowner, Anum_pg_event_trigger_oid, EventTriggerOidIndexId, EventTriggerRelationId } from '../../include/catalog/pg_event_trigger_d.ts';
import { Anum_pg_extension_extname, Anum_pg_extension_extowner, Anum_pg_extension_oid, ExtensionOidIndexId, ExtensionRelationId } from '../../include/catalog/pg_extension_d.ts';
import { Anum_pg_foreign_data_wrapper_fdwacl, Anum_pg_foreign_data_wrapper_fdwname, Anum_pg_foreign_data_wrapper_fdwowner, Anum_pg_foreign_data_wrapper_oid, ForeignDataWrapperOidIndexId, ForeignDataWrapperRelationId } from '../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { Anum_pg_foreign_server_oid, Anum_pg_foreign_server_srvacl, Anum_pg_foreign_server_srvname, Anum_pg_foreign_server_srvowner, ForeignServerOidIndexId, ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { FormData_pg_language } from '../../include/catalog/pg_language.ts';
import { Anum_pg_language_lanacl, Anum_pg_language_lanname, Anum_pg_language_lanowner, Anum_pg_language_oid, LanguageOidIndexId, LanguageRelationId } from '../../include/catalog/pg_language_d.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { Anum_pg_largeobject_metadata_lomacl, Anum_pg_largeobject_metadata_lomowner, Anum_pg_largeobject_metadata_oid, LargeObjectMetadataOidIndexId, LargeObjectMetadataRelationId } from '../../include/catalog/pg_largeobject_metadata_d.ts';
import { Anum_pg_namespace_nspacl, Anum_pg_namespace_nspname, Anum_pg_namespace_nspowner, Anum_pg_namespace_oid, NamespaceOidIndexId, NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { Anum_pg_opclass_oid, Anum_pg_opclass_opcname, Anum_pg_opclass_opcnamespace, Anum_pg_opclass_opcowner, OpclassOidIndexId, OperatorClassRelationId } from '../../include/catalog/pg_opclass_d.ts';
import { Anum_pg_operator_oid, Anum_pg_operator_oprname, Anum_pg_operator_oprnamespace, Anum_pg_operator_oprowner, OperatorOidIndexId, OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { FormData_pg_opfamily } from '../../include/catalog/pg_opfamily.ts';
import { Anum_pg_opfamily_oid, Anum_pg_opfamily_opfname, Anum_pg_opfamily_opfnamespace, Anum_pg_opfamily_opfowner, OperatorFamilyRelationId, OpfamilyOidIndexId } from '../../include/catalog/pg_opfamily_d.ts';
import { Anum_pg_parameter_acl_parname, ParameterAclRelationId } from '../../include/catalog/pg_parameter_acl_d.ts';
import { FormData_pg_policy } from '../../include/catalog/pg_policy.ts';
import { Anum_pg_policy_oid, Anum_pg_policy_polname, PolicyOidIndexId, PolicyRelationId } from '../../include/catalog/pg_policy_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_oid, Anum_pg_proc_proacl, Anum_pg_proc_proname, Anum_pg_proc_pronamespace, Anum_pg_proc_proowner, PROKIND_AGGREGATE, PROKIND_PROCEDURE, ProcedureOidIndexId, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { Anum_pg_publication_oid, Anum_pg_publication_pubname, Anum_pg_publication_pubowner, PublicationObjectIndexId, PublicationRelationId } from '../../include/catalog/pg_publication_d.ts';
import { FormData_pg_publication_namespace } from '../../include/catalog/pg_publication_namespace.ts';
import { PublicationNamespaceRelationId } from '../../include/catalog/pg_publication_namespace_d.ts';
import { FormData_pg_publication_rel } from '../../include/catalog/pg_publication_rel.ts';
import { PublicationRelRelationId } from '../../include/catalog/pg_publication_rel_d.ts';
import { FormData_pg_rewrite } from '../../include/catalog/pg_rewrite.ts';
import { Anum_pg_rewrite_oid, Anum_pg_rewrite_rulename, RewriteOidIndexId, RewriteRelationId } from '../../include/catalog/pg_rewrite_d.ts';
import { FormData_pg_statistic_ext } from '../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_oid, Anum_pg_statistic_ext_stxname, Anum_pg_statistic_ext_stxnamespace, Anum_pg_statistic_ext_stxowner, StatisticExtOidIndexId, StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { Anum_pg_subscription_oid, Anum_pg_subscription_subname, Anum_pg_subscription_subowner, SubscriptionObjectIndexId, SubscriptionRelationId } from '../../include/catalog/pg_subscription_d.ts';
import { Anum_pg_tablespace_oid, Anum_pg_tablespace_spcacl, Anum_pg_tablespace_spcname, Anum_pg_tablespace_spcowner, TableSpaceRelationId, TablespaceOidIndexId } from '../../include/catalog/pg_tablespace_d.ts';
import { FormData_pg_transform } from '../../include/catalog/pg_transform.ts';
import { Anum_pg_transform_oid, TransformOidIndexId, TransformRelationId } from '../../include/catalog/pg_transform_d.ts';
import { FormData_pg_trigger } from '../../include/catalog/pg_trigger.ts';
import { Anum_pg_trigger_oid, Anum_pg_trigger_tgname, TriggerOidIndexId, TriggerRelationId } from '../../include/catalog/pg_trigger_d.ts';
import { FormData_pg_ts_config } from '../../include/catalog/pg_ts_config.ts';
import { Anum_pg_ts_config_cfgname, Anum_pg_ts_config_cfgnamespace, Anum_pg_ts_config_cfgowner, Anum_pg_ts_config_oid, TSConfigOidIndexId, TSConfigRelationId } from '../../include/catalog/pg_ts_config_d.ts';
import { FormData_pg_ts_dict } from '../../include/catalog/pg_ts_dict.ts';
import { Anum_pg_ts_dict_dictname, Anum_pg_ts_dict_dictnamespace, Anum_pg_ts_dict_dictowner, Anum_pg_ts_dict_oid, TSDictionaryOidIndexId, TSDictionaryRelationId } from '../../include/catalog/pg_ts_dict_d.ts';
import { FormData_pg_ts_parser } from '../../include/catalog/pg_ts_parser.ts';
import { Anum_pg_ts_parser_oid, Anum_pg_ts_parser_prsname, Anum_pg_ts_parser_prsnamespace, TSParserOidIndexId, TSParserRelationId } from '../../include/catalog/pg_ts_parser_d.ts';
import { FormData_pg_ts_template } from '../../include/catalog/pg_ts_template.ts';
import { Anum_pg_ts_template_oid, Anum_pg_ts_template_tmplname, Anum_pg_ts_template_tmplnamespace, TSTemplateOidIndexId, TSTemplateRelationId } from '../../include/catalog/pg_ts_template_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { Anum_pg_type_oid, Anum_pg_type_typacl, Anum_pg_type_typname, Anum_pg_type_typnamespace, Anum_pg_type_typowner, TEXTOID, TYPALIGN_INT, TYPTYPE_DOMAIN, TypeOidIndexId, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { FormData_pg_user_mapping } from '../../include/catalog/pg_user_mapping.ts';
import { Anum_pg_user_mapping_oid, UserMappingOidIndexId, UserMappingRelationId } from '../../include/catalog/pg_user_mapping_d.ts';
import { AMNAME, AMOID, AMOPSTRATEGY, AMPROCNUM, ATTNUM, AUTHNAME, AUTHOID, CLAOID, COLLOID, CONNAMENSP, CONSTROID, CONVOID, DATABASEOID, DEFACLROLENSPOBJ, EVENTTRIGGERNAME, EVENTTRIGGEROID, FOREIGNDATAWRAPPERNAME, FOREIGNDATAWRAPPEROID, FOREIGNSERVERNAME, FOREIGNSERVEROID, LANGNAME, LANGOID, NAMESPACENAME, NAMESPACEOID, OPEROID, OPFAMILYOID, PARAMETERACLOID, PROCOID, PUBLICATIONNAME, PUBLICATIONNAMESPACE, PUBLICATIONNAMESPACEMAP, PUBLICATIONOID, PUBLICATIONREL, PUBLICATIONRELMAP, RELNAMENSP, RELOID, STATEXTNAMENSP, STATEXTOID, SUBSCRIPTIONNAME, SUBSCRIPTIONOID, SYSCACHEID_INVALID, TABLESPACEOID, TRFOID, TSCONFIGNAMENSP, TSCONFIGOID, TSDICTNAMENSP, TSDICTOID, TSPARSERNAMENSP, TSPARSEROID, TSTEMPLATENAMENSP, TSTEMPLATEOID, TYPENAMENSP, TYPEOID, USERMAPPINGOID, USERMAPPINGUSERSERVER } from '../../include/catalog/syscache_ids.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_List, T_ObjectWithArgs } from '../../include/nodes/nodes.ts';
import { OBJECT_ACCESS_METHOD, OBJECT_AGGREGATE, OBJECT_AMOP, OBJECT_AMPROC, OBJECT_ATTRIBUTE, OBJECT_CAST, OBJECT_COLLATION, OBJECT_COLUMN, OBJECT_CONVERSION, OBJECT_DATABASE, OBJECT_DEFACL, OBJECT_DEFAULT, OBJECT_DOMAIN, OBJECT_DOMCONSTRAINT, OBJECT_EVENT_TRIGGER, OBJECT_EXTENSION, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FOREIGN_TABLE, OBJECT_FUNCTION, OBJECT_INDEX, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_MATVIEW, OBJECT_OPCLASS, OBJECT_OPERATOR, OBJECT_OPFAMILY, OBJECT_PARAMETER_ACL, OBJECT_POLICY, OBJECT_PROCEDURE, OBJECT_PUBLICATION, OBJECT_PUBLICATION_EXCLUDED_REL, OBJECT_PUBLICATION_NAMESPACE, OBJECT_PUBLICATION_REL, OBJECT_ROLE, OBJECT_ROUTINE, OBJECT_RULE, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TRANSFORM, OBJECT_TRIGGER, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY, OBJECT_TSPARSER, OBJECT_TSTEMPLATE, OBJECT_TYPE, OBJECT_USER_MAPPING, OBJECT_VIEW, ObjectWithArgs } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, InplaceUpdateTupleLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { FORMAT_TYPE_ALLOW_INVALID, FORMAT_TYPE_FORCE_QUALIFY, FORMAT_TYPE_INVALID_AS_NULL } from '../../include/utils/builtins.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { FORMAT_OPERATOR_FORCE_QUALIFY, FORMAT_OPERATOR_INVALID_AS_NULL, FORMAT_PROC_FORCE_QUALIFY, FORMAT_PROC_INVALID_AS_NULL } from '../../include/utils/regproc.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, assignAs, elemAt, firstOf, makeNode, newArray, struct, structArray, toInt16 } from '../../runtime/c.ts';
import { CStringGetDatum, CharGetDatum, DatumGetInt32, DatumGetName, DatumGetObjectId, DatumGetPointer, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { atoi, strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Publication } from '../../include/catalog/pg_publication.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ForeignDataWrapper, ForeignServer } from '../../include/foreign/foreign.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ObjectType, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/**
 * ObjectProperty
 *
 * This array provides a common part of system object structure; to help
 * consolidate routines to handle various kind of object classes.
 */
export class ObjectPropertyType extends Struct {
  class_descr: Ptr = null;
  /** oid of catalog */
  class_oid: Oid = 0;
  /** oid of index on system oid column */
  oid_index_oid: Oid = 0;
  /** id of catcache on system oid column */
  oid_catcache_id: SysCacheIdentifier = 0;
  name_catcache_id: SysCacheIdentifier = 0;
  /** attribute number of oid column */
  attnum_oid: AttrNumber = 0;
  /** attnum of name field */
  attnum_name: AttrNumber = 0;
  /** attnum of namespace field */
  attnum_namespace: AttrNumber = 0;
  /** attnum of owner field */
  attnum_owner: AttrNumber = 0;
  /** attnum of acl field */
  attnum_acl: AttrNumber = 0;
  /** OBJECT_* of this object type */
  objtype: ObjectType = 0;
  is_nsp_name_unique: boolean = false;
  $copy(s: any): void { this.class_descr = s.class_descr; this.class_oid = s.class_oid; this.oid_index_oid = s.oid_index_oid; this.oid_catcache_id = s.oid_catcache_id; this.name_catcache_id = s.name_catcache_id; this.attnum_oid = s.attnum_oid; this.attnum_name = s.attnum_name; this.attnum_namespace = s.attnum_namespace; this.attnum_owner = s.attnum_owner; this.attnum_acl = s.attnum_acl; this.objtype = s.objtype; this.is_nsp_name_unique = s.is_nsp_name_unique; }
  $clear(): void { this.class_descr = null; this.class_oid = 0; this.oid_index_oid = 0; this.oid_catcache_id = 0; this.name_catcache_id = 0; this.attnum_oid = 0; this.attnum_name = 0; this.attnum_namespace = 0; this.attnum_owner = 0; this.attnum_acl = 0; this.objtype = 0; this.is_nsp_name_unique = false; }
  static at(p: ObjectPropertyType, i: number): ObjectPropertyType { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["class_descr", 0, "ptr", 0], ["class_oid", 8, "u32", 0], ["oid_index_oid", 12, "u32", 0], ["oid_catcache_id", 16, "e32", 0], ["name_catcache_id", 20, "e32", 0], ["attnum_oid", 24, "i16", 0], ["attnum_name", 26, "i16", 0], ["attnum_namespace", 28, "i16", 0], ["attnum_owner", 30, "i16", 0], ["attnum_acl", 32, "i16", 0], ["objtype", 36, "e32", 0], ["is_nsp_name_unique", 40, "bool", 0]];
}

/**
 * This struct maps the string object types as returned by
 * getObjectTypeDescription into ObjectType enum values.  Note that some enum
 * values can be obtained by different names, and that some string object types
 * do not have corresponding values in the output enum.  The user of this map
 * must be careful to test for invalid values being returned.
 *
 * To ease maintenance, this follows the order of getObjectTypeDescription.
 */
export class object_type_map extends Struct {
  tm_name: Ptr = null;
  tm_type: ObjectType = 0;
  $copy(s: any): void { this.tm_name = s.tm_name; this.tm_type = s.tm_type; }
  $clear(): void { this.tm_name = null; this.tm_type = 0; }
  static at(p: object_type_map, i: number): object_type_map { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tm_name", 0, "ptr", 0], ["tm_type", 8, "e32", 0]];
}

/** For error reports. */
const $c = 'objectaddress.c';

// ObjectProperty
//
// This array provides a common part of system object structure; to help
// consolidate routines to handle various kind of object classes.
// string describing the catalog, for internal
// error messages
// oid of catalog
// oid of index on system oid column
// id of catcache on system oid column
// id of catcache on
// (name,namespace), or (name) if
// the object does not live in a
// namespace
// attribute number of oid column
// attnum of name field
// attnum of namespace field
// attnum of owner field
// attnum of acl field
// OBJECT_* of this object type
// can the nsp/name combination (or name
// alone, if there's no namespace) be
// considered a unique identifier for an
// object of this class?
export const ObjectProperty: ObjectPropertyType[] = structArray(ObjectPropertyType, 37, [{ class_descr: $("access method"), class_oid: AccessMethodRelationId, oid_index_oid: AmOidIndexId, oid_catcache_id: AMOID, name_catcache_id: AMNAME, attnum_oid: Anum_pg_am_oid, attnum_name: Anum_pg_am_amname, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_ACCESS_METHOD, is_nsp_name_unique: true }, { class_descr: $("access method operator"), class_oid: AccessMethodOperatorRelationId, oid_index_oid: AccessMethodOperatorOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_amop_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_AMOP, is_nsp_name_unique: false }, { class_descr: $("access method procedure"), class_oid: AccessMethodProcedureRelationId, oid_index_oid: AccessMethodProcedureOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_amproc_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_AMPROC, is_nsp_name_unique: false }, { class_descr: $("cast"), class_oid: CastRelationId, oid_index_oid: CastOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_cast_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_CAST, is_nsp_name_unique: false }, { class_descr: $("collation"), class_oid: CollationRelationId, oid_index_oid: CollationOidIndexId, oid_catcache_id: COLLOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_collation_oid, attnum_name: Anum_pg_collation_collname, attnum_namespace: Anum_pg_collation_collnamespace, attnum_owner: Anum_pg_collation_collowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_COLLATION, is_nsp_name_unique: true }, { class_descr: $("constraint"), class_oid: ConstraintRelationId, oid_index_oid: ConstraintOidIndexId, oid_catcache_id: CONSTROID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_constraint_oid, attnum_name: Anum_pg_constraint_conname, attnum_namespace: Anum_pg_constraint_connamespace, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: 4294967295, is_nsp_name_unique: false }, { class_descr: $("conversion"), class_oid: ConversionRelationId, oid_index_oid: ConversionOidIndexId, oid_catcache_id: CONVOID, name_catcache_id: CONNAMENSP, attnum_oid: Anum_pg_conversion_oid, attnum_name: Anum_pg_conversion_conname, attnum_namespace: Anum_pg_conversion_connamespace, attnum_owner: Anum_pg_conversion_conowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_CONVERSION, is_nsp_name_unique: true }, { class_descr: $("database"), class_oid: DatabaseRelationId, oid_index_oid: DatabaseOidIndexId, oid_catcache_id: DATABASEOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_database_oid, attnum_name: Anum_pg_database_datname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_database_datdba, attnum_acl: Anum_pg_database_datacl, objtype: OBJECT_DATABASE, is_nsp_name_unique: true }, { class_descr: $("default ACL"), class_oid: DefaultAclRelationId, oid_index_oid: DefaultAclOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_default_acl_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_DEFACL, is_nsp_name_unique: false }, { class_descr: $("extension"), class_oid: ExtensionRelationId, oid_index_oid: ExtensionOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_extension_oid, attnum_name: Anum_pg_extension_extname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_extension_extowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_EXTENSION, is_nsp_name_unique: true }, { class_descr: $("foreign-data wrapper"), class_oid: ForeignDataWrapperRelationId, oid_index_oid: ForeignDataWrapperOidIndexId, oid_catcache_id: FOREIGNDATAWRAPPEROID, name_catcache_id: FOREIGNDATAWRAPPERNAME, attnum_oid: Anum_pg_foreign_data_wrapper_oid, attnum_name: Anum_pg_foreign_data_wrapper_fdwname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_foreign_data_wrapper_fdwowner, attnum_acl: Anum_pg_foreign_data_wrapper_fdwacl, objtype: OBJECT_FDW, is_nsp_name_unique: true }, { class_descr: $("foreign server"), class_oid: ForeignServerRelationId, oid_index_oid: ForeignServerOidIndexId, oid_catcache_id: FOREIGNSERVEROID, name_catcache_id: FOREIGNSERVERNAME, attnum_oid: Anum_pg_foreign_server_oid, attnum_name: Anum_pg_foreign_server_srvname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_foreign_server_srvowner, attnum_acl: Anum_pg_foreign_server_srvacl, objtype: OBJECT_FOREIGN_SERVER, is_nsp_name_unique: true }, { class_descr: $("function"), class_oid: ProcedureRelationId, oid_index_oid: ProcedureOidIndexId, oid_catcache_id: PROCOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_proc_oid, attnum_name: Anum_pg_proc_proname, attnum_namespace: Anum_pg_proc_pronamespace, attnum_owner: Anum_pg_proc_proowner, attnum_acl: Anum_pg_proc_proacl, objtype: OBJECT_FUNCTION, is_nsp_name_unique: false }, { class_descr: $("language"), class_oid: LanguageRelationId, oid_index_oid: LanguageOidIndexId, oid_catcache_id: LANGOID, name_catcache_id: LANGNAME, attnum_oid: Anum_pg_language_oid, attnum_name: Anum_pg_language_lanname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_language_lanowner, attnum_acl: Anum_pg_language_lanacl, objtype: OBJECT_LANGUAGE, is_nsp_name_unique: true }, { class_descr: $("large object metadata"), class_oid: LargeObjectMetadataRelationId, oid_index_oid: LargeObjectMetadataOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_largeobject_metadata_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_largeobject_metadata_lomowner, attnum_acl: Anum_pg_largeobject_metadata_lomacl, objtype: OBJECT_LARGEOBJECT, is_nsp_name_unique: false }, { class_descr: $("operator class"), class_oid: OperatorClassRelationId, oid_index_oid: OpclassOidIndexId, oid_catcache_id: CLAOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_opclass_oid, attnum_name: Anum_pg_opclass_opcname, attnum_namespace: Anum_pg_opclass_opcnamespace, attnum_owner: Anum_pg_opclass_opcowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_OPCLASS, is_nsp_name_unique: true }, { class_descr: $("operator"), class_oid: OperatorRelationId, oid_index_oid: OperatorOidIndexId, oid_catcache_id: OPEROID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_operator_oid, attnum_name: Anum_pg_operator_oprname, attnum_namespace: Anum_pg_operator_oprnamespace, attnum_owner: Anum_pg_operator_oprowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_OPERATOR, is_nsp_name_unique: false }, { class_descr: $("operator family"), class_oid: OperatorFamilyRelationId, oid_index_oid: OpfamilyOidIndexId, oid_catcache_id: OPFAMILYOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_opfamily_oid, attnum_name: Anum_pg_opfamily_opfname, attnum_namespace: Anum_pg_opfamily_opfnamespace, attnum_owner: Anum_pg_opfamily_opfowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_OPFAMILY, is_nsp_name_unique: true }, { class_descr: $("role"), class_oid: AuthIdRelationId, oid_index_oid: AuthIdOidIndexId, oid_catcache_id: AUTHOID, name_catcache_id: AUTHNAME, attnum_oid: Anum_pg_authid_oid, attnum_name: Anum_pg_authid_rolname, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_ROLE, is_nsp_name_unique: true }, { class_descr: $("role membership"), class_oid: AuthMemRelationId, oid_index_oid: AuthMemOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_auth_members_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_auth_members_grantor, attnum_acl: InvalidAttrNumber, objtype: 4294967295, is_nsp_name_unique: true }, { class_descr: $("rule"), class_oid: RewriteRelationId, oid_index_oid: RewriteOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_rewrite_oid, attnum_name: Anum_pg_rewrite_rulename, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_RULE, is_nsp_name_unique: false }, { class_descr: $("schema"), class_oid: NamespaceRelationId, oid_index_oid: NamespaceOidIndexId, oid_catcache_id: NAMESPACEOID, name_catcache_id: NAMESPACENAME, attnum_oid: Anum_pg_namespace_oid, attnum_name: Anum_pg_namespace_nspname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_namespace_nspowner, attnum_acl: Anum_pg_namespace_nspacl, objtype: OBJECT_SCHEMA, is_nsp_name_unique: true }, { class_descr: $("relation"), class_oid: RelationRelationId, oid_index_oid: ClassOidIndexId, oid_catcache_id: RELOID, name_catcache_id: RELNAMENSP, attnum_oid: Anum_pg_class_oid, attnum_name: Anum_pg_class_relname, attnum_namespace: Anum_pg_class_relnamespace, attnum_owner: Anum_pg_class_relowner, attnum_acl: Anum_pg_class_relacl, objtype: OBJECT_TABLE, is_nsp_name_unique: true }, { class_descr: $("tablespace"), class_oid: TableSpaceRelationId, oid_index_oid: TablespaceOidIndexId, oid_catcache_id: TABLESPACEOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_tablespace_oid, attnum_name: Anum_pg_tablespace_spcname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_tablespace_spcowner, attnum_acl: Anum_pg_tablespace_spcacl, objtype: OBJECT_TABLESPACE, is_nsp_name_unique: true }, { class_descr: $("transform"), class_oid: TransformRelationId, oid_index_oid: TransformOidIndexId, oid_catcache_id: TRFOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_transform_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_TRANSFORM, is_nsp_name_unique: false }, { class_descr: $("trigger"), class_oid: TriggerRelationId, oid_index_oid: TriggerOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_trigger_oid, attnum_name: Anum_pg_trigger_tgname, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_TRIGGER, is_nsp_name_unique: false }, { class_descr: $("policy"), class_oid: PolicyRelationId, oid_index_oid: PolicyOidIndexId, oid_catcache_id: 4294967295, name_catcache_id: 4294967295, attnum_oid: Anum_pg_policy_oid, attnum_name: Anum_pg_policy_polname, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_POLICY, is_nsp_name_unique: false }, { class_descr: $("event trigger"), class_oid: EventTriggerRelationId, oid_index_oid: EventTriggerOidIndexId, oid_catcache_id: EVENTTRIGGEROID, name_catcache_id: EVENTTRIGGERNAME, attnum_oid: Anum_pg_event_trigger_oid, attnum_name: Anum_pg_event_trigger_evtname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_event_trigger_evtowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_EVENT_TRIGGER, is_nsp_name_unique: true }, { class_descr: $("text search configuration"), class_oid: TSConfigRelationId, oid_index_oid: TSConfigOidIndexId, oid_catcache_id: TSCONFIGOID, name_catcache_id: TSCONFIGNAMENSP, attnum_oid: Anum_pg_ts_config_oid, attnum_name: Anum_pg_ts_config_cfgname, attnum_namespace: Anum_pg_ts_config_cfgnamespace, attnum_owner: Anum_pg_ts_config_cfgowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_TSCONFIGURATION, is_nsp_name_unique: true }, { class_descr: $("text search dictionary"), class_oid: TSDictionaryRelationId, oid_index_oid: TSDictionaryOidIndexId, oid_catcache_id: TSDICTOID, name_catcache_id: TSDICTNAMENSP, attnum_oid: Anum_pg_ts_dict_oid, attnum_name: Anum_pg_ts_dict_dictname, attnum_namespace: Anum_pg_ts_dict_dictnamespace, attnum_owner: Anum_pg_ts_dict_dictowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_TSDICTIONARY, is_nsp_name_unique: true }, { class_descr: $("text search parser"), class_oid: TSParserRelationId, oid_index_oid: TSParserOidIndexId, oid_catcache_id: TSPARSEROID, name_catcache_id: TSPARSERNAMENSP, attnum_oid: Anum_pg_ts_parser_oid, attnum_name: Anum_pg_ts_parser_prsname, attnum_namespace: Anum_pg_ts_parser_prsnamespace, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_TSPARSER, is_nsp_name_unique: true }, { class_descr: $("text search template"), class_oid: TSTemplateRelationId, oid_index_oid: TSTemplateOidIndexId, oid_catcache_id: TSTEMPLATEOID, name_catcache_id: TSTEMPLATENAMENSP, attnum_oid: Anum_pg_ts_template_oid, attnum_name: Anum_pg_ts_template_tmplname, attnum_namespace: Anum_pg_ts_template_tmplnamespace, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_TSTEMPLATE, is_nsp_name_unique: true }, { class_descr: $("type"), class_oid: TypeRelationId, oid_index_oid: TypeOidIndexId, oid_catcache_id: TYPEOID, name_catcache_id: TYPENAMENSP, attnum_oid: Anum_pg_type_oid, attnum_name: Anum_pg_type_typname, attnum_namespace: Anum_pg_type_typnamespace, attnum_owner: Anum_pg_type_typowner, attnum_acl: Anum_pg_type_typacl, objtype: OBJECT_TYPE, is_nsp_name_unique: true }, { class_descr: $("publication"), class_oid: PublicationRelationId, oid_index_oid: PublicationObjectIndexId, oid_catcache_id: PUBLICATIONOID, name_catcache_id: PUBLICATIONNAME, attnum_oid: Anum_pg_publication_oid, attnum_name: Anum_pg_publication_pubname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_publication_pubowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_PUBLICATION, is_nsp_name_unique: true }, { class_descr: $("subscription"), class_oid: SubscriptionRelationId, oid_index_oid: SubscriptionObjectIndexId, oid_catcache_id: SUBSCRIPTIONOID, name_catcache_id: SUBSCRIPTIONNAME, attnum_oid: Anum_pg_subscription_oid, attnum_name: Anum_pg_subscription_subname, attnum_namespace: InvalidAttrNumber, attnum_owner: Anum_pg_subscription_subowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_SUBSCRIPTION, is_nsp_name_unique: true }, { class_descr: $("extended statistics"), class_oid: StatisticExtRelationId, oid_index_oid: StatisticExtOidIndexId, oid_catcache_id: STATEXTOID, name_catcache_id: STATEXTNAMENSP, attnum_oid: Anum_pg_statistic_ext_oid, attnum_name: Anum_pg_statistic_ext_stxname, attnum_namespace: Anum_pg_statistic_ext_stxnamespace, attnum_owner: Anum_pg_statistic_ext_stxowner, attnum_acl: InvalidAttrNumber, objtype: OBJECT_STATISTIC_EXT, is_nsp_name_unique: true }, { class_descr: $("user mapping"), class_oid: UserMappingRelationId, oid_index_oid: UserMappingOidIndexId, oid_catcache_id: USERMAPPINGOID, name_catcache_id: 4294967295, attnum_oid: Anum_pg_user_mapping_oid, attnum_name: InvalidAttrNumber, attnum_namespace: InvalidAttrNumber, attnum_owner: InvalidAttrNumber, attnum_acl: InvalidAttrNumber, objtype: OBJECT_USER_MAPPING, is_nsp_name_unique: false }]);

// COLLNAMEENCNSP also takes encoding
// extension doesn't belong to extnamespace
// PROCNAMEARGSNSP also takes argument types
// CLAAMNAMENSP also takes opcmethod
// OPERNAMENSP also takes left and right type
// OPFAMILYAMNAMENSP also takes opfmethod
// no ACL (same as relation)
// This struct maps the string object types as returned by
// getObjectTypeDescription into ObjectType enum values.  Note that some enum
// values can be obtained by different names, and that some string object types
// do not have corresponding values in the output enum.  The user of this map
// must be careful to test for invalid values being returned.
//
// To ease maintenance, this follows the order of getObjectTypeDescription.
export const ObjectTypeMap: object_type_map[] = structArray(object_type_map, 60, [{ tm_name: $("table"), tm_type: OBJECT_TABLE }, { tm_name: $("index"), tm_type: OBJECT_INDEX }, { tm_name: $("sequence"), tm_type: OBJECT_SEQUENCE }, { tm_name: $("toast table"), tm_type: 4294967295 }, { tm_name: $("view"), tm_type: OBJECT_VIEW }, { tm_name: $("materialized view"), tm_type: OBJECT_MATVIEW }, { tm_name: $("composite type"), tm_type: 4294967295 }, { tm_name: $("foreign table"), tm_type: OBJECT_FOREIGN_TABLE }, { tm_name: $("table column"), tm_type: OBJECT_COLUMN }, { tm_name: $("index column"), tm_type: 4294967295 }, { tm_name: $("sequence column"), tm_type: 4294967295 }, { tm_name: $("toast table column"), tm_type: 4294967295 }, { tm_name: $("view column"), tm_type: 4294967295 }, { tm_name: $("materialized view column"), tm_type: 4294967295 }, { tm_name: $("composite type column"), tm_type: 4294967295 }, { tm_name: $("foreign table column"), tm_type: OBJECT_COLUMN }, { tm_name: $("aggregate"), tm_type: OBJECT_AGGREGATE }, { tm_name: $("function"), tm_type: OBJECT_FUNCTION }, { tm_name: $("procedure"), tm_type: OBJECT_PROCEDURE }, { tm_name: $("type"), tm_type: OBJECT_TYPE }, { tm_name: $("cast"), tm_type: OBJECT_CAST }, { tm_name: $("collation"), tm_type: OBJECT_COLLATION }, { tm_name: $("table constraint"), tm_type: OBJECT_TABCONSTRAINT }, { tm_name: $("domain constraint"), tm_type: OBJECT_DOMCONSTRAINT }, { tm_name: $("conversion"), tm_type: OBJECT_CONVERSION }, { tm_name: $("default value"), tm_type: OBJECT_DEFAULT }, { tm_name: $("language"), tm_type: OBJECT_LANGUAGE }, { tm_name: $("large object"), tm_type: OBJECT_LARGEOBJECT }, { tm_name: $("operator"), tm_type: OBJECT_OPERATOR }, { tm_name: $("operator class"), tm_type: OBJECT_OPCLASS }, { tm_name: $("operator family"), tm_type: OBJECT_OPFAMILY }, { tm_name: $("access method"), tm_type: OBJECT_ACCESS_METHOD }, { tm_name: $("operator of access method"), tm_type: OBJECT_AMOP }, { tm_name: $("function of access method"), tm_type: OBJECT_AMPROC }, { tm_name: $("rule"), tm_type: OBJECT_RULE }, { tm_name: $("trigger"), tm_type: OBJECT_TRIGGER }, { tm_name: $("schema"), tm_type: OBJECT_SCHEMA }, { tm_name: $("text search parser"), tm_type: OBJECT_TSPARSER }, { tm_name: $("text search dictionary"), tm_type: OBJECT_TSDICTIONARY }, { tm_name: $("text search template"), tm_type: OBJECT_TSTEMPLATE }, { tm_name: $("text search configuration"), tm_type: OBJECT_TSCONFIGURATION }, { tm_name: $("role"), tm_type: OBJECT_ROLE }, { tm_name: $("role membership"), tm_type: 4294967295 }, { tm_name: $("database"), tm_type: OBJECT_DATABASE }, { tm_name: $("tablespace"), tm_type: OBJECT_TABLESPACE }, { tm_name: $("foreign-data wrapper"), tm_type: OBJECT_FDW }, { tm_name: $("server"), tm_type: OBJECT_FOREIGN_SERVER }, { tm_name: $("user mapping"), tm_type: OBJECT_USER_MAPPING }, { tm_name: $("default acl"), tm_type: OBJECT_DEFACL }, { tm_name: $("extension"), tm_type: OBJECT_EXTENSION }, { tm_name: $("event trigger"), tm_type: OBJECT_EVENT_TRIGGER }, { tm_name: $("parameter ACL"), tm_type: OBJECT_PARAMETER_ACL }, { tm_name: $("policy"), tm_type: OBJECT_POLICY }, { tm_name: $("publication"), tm_type: OBJECT_PUBLICATION }, { tm_name: $("publication namespace"), tm_type: OBJECT_PUBLICATION_NAMESPACE }, { tm_name: $("publication relation"), tm_type: OBJECT_PUBLICATION_REL }, { tm_name: $("publication excluded relation"), tm_type: OBJECT_PUBLICATION_EXCLUDED_REL }, { tm_name: $("subscription"), tm_type: OBJECT_SUBSCRIPTION }, { tm_name: $("transform"), tm_type: OBJECT_TRANSFORM }, { tm_name: $("statistics object"), tm_type: OBJECT_STATISTIC_EXT }]);

// unmapped
// unmapped
// unmapped
// unmapped
// unmapped
// unmapped
// unmapped
// unmapped
// unmapped
export const InvalidObjectAddress: ObjectAddress = struct(ObjectAddress, { classId: InvalidOid, objectId: InvalidOid, objectSubId: 0 });

/**
 * Translate an object name and arguments (as passed by the parser) to an
 * ObjectAddress.
 *
 * The returned object will be locked using the specified lockmode.  If a
 * sub-object is looked up, the parent object will be locked instead.
 *
 * If the object is a relation or a child object of a relation (e.g. an
 * attribute or constraint), the relation is also opened and *relp receives
 * the open relcache entry pointer; otherwise, *relp is set to NULL.
 * (relp can be NULL if the caller never passes a relation-related object.)  This
 * is a bit grotty but it makes life simpler, since the caller will
 * typically need the relcache entry too.  Caller must close the relcache
 * entry when done with it.  The relation is locked with the specified lockmode
 * if the target object is the relation itself or an attribute, but for other
 * child objects, only AccessShareLock is acquired on the relation.
 *
 * If the object is not found, an error is thrown, unless missing_ok is
 * true.  In this case, no lock is acquired, relp is set to NULL, and the
 * returned address has objectId set to InvalidOid.
 *
 * We don't currently provide a function to release the locks acquired here;
 * typically, the lock must be held until commit to guard against a concurrent
 * drop operation.
 *
 * Note: If the object is not found, we don't give any indication of the
 * reason.  (It might have been a missing schema if the name was qualified, or
 * a nonexistent type name in case of a cast, function or operator; etc).
 * Currently there is only one caller that might be interested in such info, so
 * we don't spend much effort here.  If more callers start to care, it might be
 * better to add some support for that in this function.
 */
export function get_object_address(objtype: ObjectType, object: Node, relp: Arr<RelationData>, lockmode: LOCKMODE, missing_ok: boolean): ObjectAddress {
  const relation = [null] as Arr<RelationData>;
  let inval_count: bigint = 0n;
  // Some kind of lock must be taken.
  let old_address = new ObjectAddress();
  old_address.classId = InvalidOid;
  old_address.objectId = InvalidOid;
  let address = new ObjectAddress();
  address.classId = InvalidOid;
  address.objectId = InvalidOid;
  for (;;) {
    // Remember this value, so that, after looking up the object name and
    // locking it, we can check whether any invalidation messages have
    // been processed that might require a do-over.
    inval_count = SharedInvalidMessageCounter;
    // Look up object address.
    switch (objtype) {
      case OBJECT_INDEX:
      case OBJECT_SEQUENCE:
      case OBJECT_TABLE:
      case OBJECT_VIEW:
      case OBJECT_MATVIEW:
      case OBJECT_FOREIGN_TABLE:
        assignAs(ObjectAddress, address, get_relation_by_qualified_name(objtype, object as any as List, relation, lockmode, missing_ok));
        break;
      case OBJECT_ATTRIBUTE:
      case OBJECT_COLUMN:
        assignAs(ObjectAddress, address, get_object_address_attribute(objtype, object as any as List, relation, lockmode, missing_ok));
        break;
      case OBJECT_DEFAULT:
        assignAs(ObjectAddress, address, get_object_address_attrdef(objtype, object as any as List, relation, lockmode, missing_ok));
        break;
      case OBJECT_RULE:
      case OBJECT_TRIGGER:
      case OBJECT_TABCONSTRAINT:
      case OBJECT_POLICY:
        assignAs(ObjectAddress, address, get_object_address_relobject(objtype, object as any as List, relation, missing_ok));
        break;
      case OBJECT_DOMCONSTRAINT:
        {
          let objlist: List = null;
          let constrname: Ptr = null;
          objlist = object as any as List;
          let domaddr = new ObjectAddress();
          assignAs(ObjectAddress, domaddr, get_object_address_type(OBJECT_DOMAIN, list_nth_cell(objlist, 0).ptr_value, missing_ok));
          constrname = list_nth_cell(objlist, 1).ptr_value.sval;
          address.classId = ConstraintRelationId;
          address.objectId = get_domain_constraint_oid(domaddr.objectId, constrname, missing_ok);
          address.objectSubId = 0;
        }
        break;
      case OBJECT_DATABASE:
      case OBJECT_EXTENSION:
      case OBJECT_TABLESPACE:
      case OBJECT_ROLE:
      case OBJECT_SCHEMA:
      case OBJECT_LANGUAGE:
      case OBJECT_FDW:
      case OBJECT_FOREIGN_SERVER:
      case OBJECT_EVENT_TRIGGER:
      case OBJECT_PARAMETER_ACL:
      case OBJECT_ACCESS_METHOD:
      case OBJECT_PUBLICATION:
      case OBJECT_SUBSCRIPTION:
        assignAs(ObjectAddress, address, get_object_address_unqualified(objtype, object as any as String, missing_ok));
        break;
      case OBJECT_TYPE:
      case OBJECT_DOMAIN:
        assignAs(ObjectAddress, address, get_object_address_type(objtype, object as any as TypeName, missing_ok));
        break;
      case OBJECT_AGGREGATE:
      case OBJECT_FUNCTION:
      case OBJECT_PROCEDURE:
      case OBJECT_ROUTINE:
        address.classId = ProcedureRelationId;
        address.objectId = LookupFuncWithArgs(objtype, object as any as ObjectWithArgs, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_OPERATOR:
        address.classId = OperatorRelationId;
        address.objectId = LookupOperWithArgs(object as any as ObjectWithArgs, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_COLLATION:
        address.classId = CollationRelationId;
        address.objectId = get_collation_oid(object as any as List, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_CONVERSION:
        address.classId = ConversionRelationId;
        address.objectId = get_conversion_oid(object as any as List, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_OPCLASS:
      case OBJECT_OPFAMILY:
        assignAs(ObjectAddress, address, get_object_address_opcf(objtype, object as any as List, missing_ok));
        break;
      case OBJECT_AMOP:
      case OBJECT_AMPROC:
        assignAs(ObjectAddress, address, get_object_address_opf_member(objtype, object as any as List, missing_ok));
        break;
      case OBJECT_LARGEOBJECT:
        address.classId = LargeObjectRelationId;
        address.objectId = oidparse(object);
        address.objectSubId = 0;
        if (!LargeObjectExists(address.objectId)) {
          if (!missing_ok) {
            throw ereport(21, $c, 1060, 'get_object_address')(errcode(67137668), errmsg("large object %u does not exist", address.objectId));
          }
        }
        break;
      case OBJECT_CAST:
        {
          const sourcetype: TypeName = list_nth_cell(object as any as List, 0).ptr_value;
          const targettype: TypeName = list_nth_cell(object as any as List, 1).ptr_value;
          let sourcetypeid: Oid = 0;
          let targettypeid: Oid = 0;
          sourcetypeid = LookupTypeNameOid(null, sourcetype, missing_ok);
          targettypeid = LookupTypeNameOid(null, targettype, missing_ok);
          address.classId = CastRelationId;
          address.objectId = get_cast_oid(sourcetypeid, targettypeid, missing_ok);
          address.objectSubId = 0;
        }
        break;
      case OBJECT_TRANSFORM:
        {
          const typename: TypeName = list_nth_cell(object as any as List, 0).ptr_value;
          const langname: Ptr = list_nth_cell(object as any as List, 1).ptr_value.sval;
          const type_id: Oid = LookupTypeNameOid(null, typename, missing_ok);
          const lang_id: Oid = get_language_oid(langname, missing_ok);
          address.classId = TransformRelationId;
          address.objectId = get_transform_oid(type_id, lang_id, missing_ok);
          address.objectSubId = 0;
        }
        break;
      case OBJECT_TSPARSER:
        address.classId = TSParserRelationId;
        address.objectId = get_ts_parser_oid(object as any as List, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_TSDICTIONARY:
        address.classId = TSDictionaryRelationId;
        address.objectId = get_ts_dict_oid(object as any as List, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_TSTEMPLATE:
        address.classId = TSTemplateRelationId;
        address.objectId = get_ts_template_oid(object as any as List, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_TSCONFIGURATION:
        address.classId = TSConfigRelationId;
        address.objectId = get_ts_config_oid(object as any as List, missing_ok);
        address.objectSubId = 0;
        break;
      case OBJECT_USER_MAPPING:
        assignAs(ObjectAddress, address, get_object_address_usermapping(object as any as List, missing_ok));
        break;
      case OBJECT_PUBLICATION_NAMESPACE:
        assignAs(ObjectAddress, address, get_object_address_publication_schema(object as any as List, missing_ok));
        break;
      case OBJECT_PUBLICATION_EXCLUDED_REL:
      case OBJECT_PUBLICATION_REL:
        assignAs(ObjectAddress, address, get_object_address_publication_rel(objtype, object as any as List, relation, missing_ok));
        break;
      case OBJECT_DEFACL:
        assignAs(ObjectAddress, address, get_object_address_defacl(object as any as List, missing_ok));
        break;
      case OBJECT_STATISTIC_EXT:
        address.classId = StatisticExtRelationId;
        address.objectId = get_statistics_object_oid(object as any as List, missing_ok);
        address.objectSubId = 0;
        break;
    }
    // no default, to let compiler warn about missing case
    if (address.classId === 0) {
      throw elog(21, $c, 1143, 'get_object_address')("unrecognized object type: %d", objtype | 0);
    }
    // If we could not find the supplied object, return without locking.
    if (address.objectId === 0) {
      return address;
    }
    // If we're retrying, see if we got the same answer as last time.  If
    // so, we're done; if not, we locked the wrong thing, so give up our
    // lock.
    if (old_address.classId !== 0) {
      if (old_address.classId === address.classId && old_address.objectId === address.objectId && old_address.objectSubId === address.objectSubId) {
        break;
      }
      if (old_address.classId !== RelationRelationId) {
        if (IsSharedRelation(old_address.classId)) {
          UnlockSharedObject(old_address.classId, old_address.objectId, 0, lockmode);
        } else {
          UnlockDatabaseObject(old_address.classId, old_address.objectId, 0, lockmode);
        }
      }
    }
    // If we're dealing with a relation or attribute, then the relation is
    // already locked.  Otherwise, we lock it now.
    if (address.classId !== RelationRelationId) {
      if (IsSharedRelation(address.classId)) {
        LockSharedObject(address.classId, address.objectId, 0, lockmode);
      } else {
        LockDatabaseObject(address.classId, address.objectId, 0, lockmode);
      }
    }
    // At this point, we've resolved the name to an OID and locked the
    // corresponding database object.  However, it's possible that by the
    // time we acquire the lock on the object, concurrent DDL has modified
    // the database in such a way that the name we originally looked up no
    // longer resolves to that OID.
    //
    // We can be certain that this isn't an issue if (a) no shared
    // invalidation messages have been processed or (b) we've locked a
    // relation somewhere along the line.  All the relation name lookups
    // in this module ultimately use RangeVarGetRelid() to acquire a
    // relation lock, and that function protects against the same kinds of
    // races we're worried about here.  Even when operating on a
    // constraint, rule, or trigger, we still acquire AccessShareLock on
    // the relation, which is enough to freeze out any concurrent DDL.
    //
    // In all other cases, however, it's possible that the name we looked
    // up no longer refers to the object we locked, so we retry the lookup
    // and see whether we get the same answer.
    if (inval_count === SharedInvalidMessageCounter || relation[0] !== null) {
      break;
    }
    assignAs(ObjectAddress, old_address, address);
  }
  // relp must be given if it's a relation
  // Return the object address and the relation.
  if (relp) {
    relp[0] = relation[0];
  }
  return address;
}

/**
 * Return an ObjectAddress based on a RangeVar and an object name. The
 * name of the relation identified by the RangeVar is prepended to the
 * (possibly empty) list passed in as object. This is useful to find
 * the ObjectAddress of objects that depend on a relation. All other
 * considerations are exactly as for get_object_address above.
 */
export function get_object_address_rv(objtype: ObjectType, rel: RangeVar, object: List, relp: Arr<RelationData>, lockmode: LOCKMODE, missing_ok: boolean): ObjectAddress {
  if (rel) {
    object = lcons(makeString(rel.relname), object);
    if (rel.schemaname) {
      object = lcons(makeString(rel.schemaname), object);
    }
    if (rel.catalogname) {
      object = lcons(makeString(rel.catalogname), object);
    }
  }
  return get_object_address(objtype, object as any as Node, relp, lockmode, missing_ok);
}

/**
 * Find an ObjectAddress for a type of object that is identified by an
 * unqualified name.
 */
export function get_object_address_unqualified(objtype: ObjectType, strval: String, missing_ok: boolean): ObjectAddress {
  let name: Ptr = null;
  name = strval.sval;
  const address = new ObjectAddress();
  // Translate name to OID.
  switch (objtype) {
    case OBJECT_ACCESS_METHOD:
      address.classId = AccessMethodRelationId;
      address.objectId = get_am_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_DATABASE:
      address.classId = DatabaseRelationId;
      address.objectId = get_database_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_EXTENSION:
      address.classId = ExtensionRelationId;
      address.objectId = get_extension_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_TABLESPACE:
      address.classId = TableSpaceRelationId;
      address.objectId = get_tablespace_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_ROLE:
      address.classId = AuthIdRelationId;
      address.objectId = get_role_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_SCHEMA:
      address.classId = NamespaceRelationId;
      address.objectId = get_namespace_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_LANGUAGE:
      address.classId = LanguageRelationId;
      address.objectId = get_language_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_FDW:
      address.classId = ForeignDataWrapperRelationId;
      address.objectId = get_foreign_data_wrapper_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_FOREIGN_SERVER:
      address.classId = ForeignServerRelationId;
      address.objectId = get_foreign_server_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_EVENT_TRIGGER:
      address.classId = EventTriggerRelationId;
      address.objectId = get_event_trigger_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_PARAMETER_ACL:
      address.classId = ParameterAclRelationId;
      address.objectId = ParameterAclLookup(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_PUBLICATION:
      address.classId = PublicationRelationId;
      address.objectId = get_publication_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_SUBSCRIPTION:
      address.classId = SubscriptionRelationId;
      address.objectId = get_subscription_oid(name, missing_ok);
      address.objectSubId = 0;
      break;
    default:
      throw elog(21, $c, 1333, 'get_object_address_unqualified')("unrecognized object type: %d", objtype | 0);
      // placate compiler, which doesn't know elog won't return
      address.classId = InvalidOid;
      address.objectId = InvalidOid;
      address.objectSubId = 0;
  }
  return address;
}

/** Locate a relation by qualified name. */
export function get_relation_by_qualified_name(objtype: ObjectType, object: List, relp: Arr<RelationData>, lockmode: LOCKMODE, missing_ok: boolean): ObjectAddress {
  let relation: RelationData = null;
  const address = new ObjectAddress();
  address.classId = RelationRelationId;
  address.objectId = InvalidOid;
  address.objectSubId = 0;
  relation = relation_openrv_extended(makeRangeVarFromNameList(object), lockmode, missing_ok);
  if (relation === null) {
    return address;
  }
  switch (objtype) {
    case OBJECT_INDEX:
      if (relation.rd_rel.relkind !== RELKIND_INDEX && relation.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
        throw ereport(21, $c, 1368, 'get_relation_by_qualified_name')(errcode(151027844), errmsg("\"%s\" is not an index", relation.rd_rel.relname.data));
      }
      break;
    case OBJECT_SEQUENCE:
      if (relation.rd_rel.relkind !== RELKIND_SEQUENCE) {
        throw ereport(21, $c, 1375, 'get_relation_by_qualified_name')(errcode(151027844), errmsg("\"%s\" is not a sequence", relation.rd_rel.relname.data));
      }
      break;
    case OBJECT_TABLE:
      if (relation.rd_rel.relkind !== RELKIND_RELATION && relation.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
        throw ereport(21, $c, 1383, 'get_relation_by_qualified_name')(errcode(151027844), errmsg("\"%s\" is not a table", relation.rd_rel.relname.data));
      }
      break;
    case OBJECT_VIEW:
      if (relation.rd_rel.relkind !== RELKIND_VIEW) {
        throw ereport(21, $c, 1390, 'get_relation_by_qualified_name')(errcode(151027844), errmsg("\"%s\" is not a view", relation.rd_rel.relname.data));
      }
      break;
    case OBJECT_MATVIEW:
      if (relation.rd_rel.relkind !== RELKIND_MATVIEW) {
        throw ereport(21, $c, 1397, 'get_relation_by_qualified_name')(errcode(151027844), errmsg("\"%s\" is not a materialized view", relation.rd_rel.relname.data));
      }
      break;
    case OBJECT_FOREIGN_TABLE:
      if (relation.rd_rel.relkind !== RELKIND_FOREIGN_TABLE) {
        throw ereport(21, $c, 1404, 'get_relation_by_qualified_name')(errcode(151027844), errmsg("\"%s\" is not a foreign table", relation.rd_rel.relname.data));
      }
      break;
    default:
      throw elog(21, $c, 1410, 'get_relation_by_qualified_name')("unrecognized object type: %d", objtype | 0);
      break;
  }
  // Done.
  address.objectId = relation.rd_id;
  relp[0] = relation;
  return address;
}

/**
 * Find object address for an object that is attached to a relation.
 *
 * Note that we take only an AccessShareLock on the relation.  We need not
 * pass down the LOCKMODE from get_object_address(), because that is the lock
 * mode for the object itself, not the relation to which it is attached.
 */
export function get_object_address_relobject(objtype: ObjectType, object: List, relp: Arr<RelationData>, missing_ok: boolean): ObjectAddress {
  let relation: RelationData = null;
  let nnames: number = 0;
  let depname: Ptr = null;
  let relname: List = null;
  let reloid: Oid = 0;
  // Extract name of dependent object.
  depname = list_last_cell(object).ptr_value.sval;
  // Separate relation name from dependent object name.
  nnames = list_length(object);
  if (nnames < 2) {
    throw ereport(21, $c, 1445, 'get_object_address_relobject')(errcode(16801924), errmsg("must specify relation and object name"));
  }
  // Extract relation name and open relation.
  relname = list_copy_head(object, nnames - 1);
  relation = table_openrv_extended(makeRangeVarFromNameList(relname), AccessShareLock, missing_ok);
  reloid = relation ? relation.rd_id : InvalidOid;
  const address = new ObjectAddress();
  switch (objtype) {
    case OBJECT_RULE:
      address.classId = RewriteRelationId;
      address.objectId = relation ? get_rewrite_oid(reloid, depname, missing_ok) : InvalidOid;
      address.objectSubId = 0;
      break;
    case OBJECT_TRIGGER:
      address.classId = TriggerRelationId;
      address.objectId = relation ? get_trigger_oid(reloid, depname, missing_ok) : InvalidOid;
      address.objectSubId = 0;
      break;
    case OBJECT_TABCONSTRAINT:
      address.classId = ConstraintRelationId;
      address.objectId = relation ? get_relation_constraint_oid(reloid, depname, missing_ok) : InvalidOid;
      address.objectSubId = 0;
      break;
    case OBJECT_POLICY:
      address.classId = PolicyRelationId;
      address.objectId = relation ? get_relation_policy_oid(reloid, depname, missing_ok) : InvalidOid;
      address.objectSubId = 0;
      break;
    default:
      throw elog(21, $c, 1486, 'get_object_address_relobject')("unrecognized object type: %d", objtype | 0);
  }
  // Avoid relcache leak when object not found.
  if (address.objectId === 0) {
    if (relation !== null) {
      table_close(relation, AccessShareLock);
    }
    relation = null; // department of accident prevention
    return address;
  }
  // Done.
  relp[0] = relation;
  return address;
}

/** Find the ObjectAddress for an attribute. */
export function get_object_address_attribute(objtype: ObjectType, object: List, relp: Arr<RelationData>, lockmode: LOCKMODE, missing_ok: boolean): ObjectAddress {
  let relname: List = null;
  let reloid: Oid = 0;
  let relation: RelationData = null;
  let attname: Ptr = null;
  let attnum: AttrNumber = 0;
  // Extract relation name and open relation.
  if (list_length(object) < 2) {
    throw ereport(21, $c, 1521, 'get_object_address_attribute')(errcode(16801924), errmsg("column name must be qualified"));
  }
  attname = list_last_cell(object).ptr_value.sval;
  relname = list_copy_head(object, list_length(object) - 1);
  // XXX no missing_ok support here
  relation = relation_openrv(makeRangeVarFromNameList(relname), lockmode);
  reloid = relation.rd_id;
  // Look up attribute and construct return value.
  attnum = get_attnum(reloid, attname);
  const address = new ObjectAddress();
  if (attnum === InvalidAttrNumber) {
    if (!missing_ok) {
      throw ereport(21, $c, 1535, 'get_object_address_attribute')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", attname, NameListToString(relname)));
    }
    address.classId = RelationRelationId;
    address.objectId = InvalidOid;
    address.objectSubId = InvalidAttrNumber;
    relation_close(relation, lockmode);
    return address;
  }
  address.classId = RelationRelationId;
  address.objectId = reloid;
  address.objectSubId = attnum;
  relp[0] = relation;
  return address;
}

/** Find the ObjectAddress for an attribute's default value. */
export function get_object_address_attrdef(objtype: ObjectType, object: List, relp: Arr<RelationData>, lockmode: LOCKMODE, missing_ok: boolean): ObjectAddress {
  let relname: List = null;
  let reloid: Oid = 0;
  let relation: RelationData = null;
  let attname: Ptr = null;
  let attnum: AttrNumber = 0;
  let tupdesc: TupleDescData = null;
  let defoid: Oid = 0;
  // Extract relation name and open relation.
  if (list_length(object) < 2) {
    throw ereport(21, $c, 1574, 'get_object_address_attrdef')(errcode(16801924), errmsg("column name must be qualified"));
  }
  attname = list_last_cell(object).ptr_value.sval;
  relname = list_copy_head(object, list_length(object) - 1);
  // XXX no missing_ok support here
  relation = relation_openrv(makeRangeVarFromNameList(relname), lockmode);
  reloid = relation.rd_id;
  tupdesc = relation.rd_att;
  // Look up attribute number and fetch the pg_attrdef OID
  attnum = get_attnum(reloid, attname);
  defoid = InvalidOid;
  if (attnum !== InvalidAttrNumber && tupdesc.constr !== null) {
    defoid = GetAttrDefaultOid(reloid, attnum);
  }
  const address = new ObjectAddress();
  if (defoid === 0) {
    if (!missing_ok) {
      throw ereport(21, $c, 1593, 'get_object_address_attrdef')(errcode(50360452), errmsg("default value for column \"%s\" of relation \"%s\" does not exist", attname, NameListToString(relname)));
    }
    address.classId = AttrDefaultRelationId;
    address.objectId = InvalidOid;
    address.objectSubId = InvalidAttrNumber;
    relation_close(relation, lockmode);
    return address;
  }
  address.classId = AttrDefaultRelationId;
  address.objectId = defoid;
  address.objectSubId = 0;
  relp[0] = relation;
  return address;
}

/** Find the ObjectAddress for a type or domain */
export function get_object_address_type(objtype: ObjectType, typename: TypeName, missing_ok: boolean): ObjectAddress {
  let tup: HeapTupleData = null;
  const address = new ObjectAddress();
  address.classId = TypeRelationId;
  address.objectId = InvalidOid;
  address.objectSubId = 0;
  tup = LookupTypeName(null, typename, null, missing_ok);
  if (tup === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 1630, 'get_object_address_type')(errcode(67137668), errmsg("type \"%s\" does not exist", TypeNameToString(typename)));
    }
    return address;
  }
  address.objectId = typeTypeId(tup);
  if (objtype === OBJECT_DOMAIN) {
    if (FormData_pg_type.of(GETSTRUCT(tup)).typtype !== TYPTYPE_DOMAIN) {
      throw ereport(21, $c, 1641, 'get_object_address_type')(errcode(151027844), errmsg("\"%s\" is not a domain", TypeNameToString(typename)));
    }
  }
  ReleaseSysCache(tup);
  return address;
}

/** Find the ObjectAddress for an opclass or opfamily. */
export function get_object_address_opcf(objtype: ObjectType, object: List, missing_ok: boolean): ObjectAddress {
  let amoid: Oid = 0;
  // XXX no missing_ok support here
  amoid = get_index_am_oid(list_nth_cell(object, 0).ptr_value.sval, false);
  object = list_copy_tail(object, 1);
  const address = new ObjectAddress();
  switch (objtype) {
    case OBJECT_OPCLASS:
      address.classId = OperatorClassRelationId;
      address.objectId = get_opclass_oid(amoid, object, missing_ok);
      address.objectSubId = 0;
      break;
    case OBJECT_OPFAMILY:
      address.classId = OperatorFamilyRelationId;
      address.objectId = get_opfamily_oid(amoid, object, missing_ok);
      address.objectSubId = 0;
      break;
    default:
      throw elog(21, $c, 1678, 'get_object_address_opcf')("unrecognized object type: %d", objtype | 0);
      // placate compiler, which doesn't know elog won't return
      address.classId = InvalidOid;
      address.objectId = InvalidOid;
      address.objectSubId = 0;
  }
  return address;
}

/**
 * Find the ObjectAddress for an opclass/opfamily member.
 *
 * (The returned address corresponds to a pg_amop/pg_amproc object).
 */
export function get_object_address_opf_member(objtype: ObjectType, object: List, missing_ok: boolean): ObjectAddress {
  let cell: ListCell = null;
  let copy: List = null;
  let membernum: number = 0;
  let i: number = 0;
  // The last element of the object list contains the strategy or procedure
  // number.  We need to strip that out before getting the opclass/family
  // address.  The rest can be used directly by get_object_address_opcf().
  membernum = atoi(list_last_cell(list_nth_cell(object, 0).ptr_value).ptr_value.sval);
  copy = list_copy_head(list_nth_cell(object, 0).ptr_value, list_length(list_nth_cell(object, 0).ptr_value) - 1);
  let famaddr = new ObjectAddress();
  // no missing_ok support here
  assignAs(ObjectAddress, famaddr, get_object_address_opcf(OBJECT_OPFAMILY, copy, false));
  const typenames: Arr<TypeName> = newArray(2, null);
  // find out left/right type names and OIDs
  typenames[0] = typenames[1] = null;
  const typeoids = [0, 0];
  typeoids[0] = typeoids[1] = InvalidOid;
  i = 0;
  for (let cell__state = { l: list_nth_cell(object, 1).ptr_value, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    typenames[i] = cell.ptr_value;
    let typaddr = new ObjectAddress();
    assignAs(ObjectAddress, typaddr, get_object_address_type(OBJECT_TYPE, typenames[i], missing_ok));
    typeoids[i] = typaddr.objectId;
    if (++i >= 2) {
      break;
    }
  }
  const address = new ObjectAddress();
  switch (objtype) {
    case OBJECT_AMOP:
      {
        let tp: HeapTupleData = null;
        address.classId = 2602;
        address.objectId = 0;
        address.objectSubId = 0;
        tp = SearchSysCache4(AMOPSTRATEGY, ObjectIdGetDatum(famaddr.objectId), ObjectIdGetDatum(typeoids[0]), ObjectIdGetDatum(typeoids[1]), Int16GetDatum(toInt16(membernum)));
        if (tp === null) {
          if (!missing_ok) {
            throw ereport(21, $c, 1749, 'get_object_address_opf_member')(errcode(67137668), errmsg("operator %d (%s, %s) of %s does not exist", membernum, TypeNameToString(typenames[0]), TypeNameToString(typenames[1]), getObjectDescription(famaddr, false)));
          }
        } else {
          address.objectId = FormData_pg_amop.of(GETSTRUCT(tp)).oid;
          ReleaseSysCache(tp);
        }
      }
      break;
    case OBJECT_AMPROC:
      {
        let tp: HeapTupleData = null;
        address.classId = 2603;
        address.objectId = 0;
        address.objectSubId = 0;
        tp = SearchSysCache4(AMPROCNUM, ObjectIdGetDatum(famaddr.objectId), ObjectIdGetDatum(typeoids[0]), ObjectIdGetDatum(typeoids[1]), Int16GetDatum(toInt16(membernum)));
        if (tp === null) {
          if (!missing_ok) {
            throw ereport(21, $c, 1780, 'get_object_address_opf_member')(errcode(67137668), errmsg("function %d (%s, %s) of %s does not exist", membernum, TypeNameToString(typenames[0]), TypeNameToString(typenames[1]), getObjectDescription(famaddr, false)));
          }
        } else {
          address.objectId = FormData_pg_amproc.of(GETSTRUCT(tp)).oid;
          ReleaseSysCache(tp);
        }
      }
      break;
    default:
      throw elog(21, $c, 1796, 'get_object_address_opf_member')("unrecognized object type: %d", objtype | 0);
  }
  return address;
}

/** Find the ObjectAddress for a user mapping. */
export function get_object_address_usermapping(object: List, missing_ok: boolean): ObjectAddress {
  let userid: Oid = 0;
  let username: Ptr = null;
  let servername: Ptr = null;
  let server: ForeignServer = null;
  let tp: HeapTupleData = null;
  const address = new ObjectAddress();
  address.classId = 1418;
  address.objectId = 0;
  address.objectSubId = 0;
  // fetch string names from input lists, for error messages
  username = list_nth_cell(object, 0).ptr_value.sval;
  servername = list_nth_cell(object, 1).ptr_value.sval;
  // look up pg_authid OID of mapped user; InvalidOid if PUBLIC
  if (strcmp(username, $("public")) === 0) {
    userid = InvalidOid;
  } else {
    tp = SearchSysCache1(AUTHNAME, CStringGetDatum(username));
    if (tp === null) {
      if (!missing_ok) {
        throw ereport(21, $c, 1831, 'get_object_address_usermapping')(errcode(67137668), errmsg("user mapping for user \"%s\" on server \"%s\" does not exist", username, servername));
      }
      return address;
    }
    userid = FormData_pg_authid.of(GETSTRUCT(tp)).oid;
    ReleaseSysCache(tp);
  }
  // Now look up the pg_user_mapping tuple
  server = GetForeignServerByName(servername, true);
  if (server === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 1846, 'get_object_address_usermapping')(errcode(67137668), errmsg("server \"%s\" does not exist", servername));
    }
    return address;
  }
  tp = SearchSysCache2(USERMAPPINGUSERSERVER, ObjectIdGetDatum(userid), ObjectIdGetDatum(server.serverid));
  if (tp === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 1857, 'get_object_address_usermapping')(errcode(67137668), errmsg("user mapping for user \"%s\" on server \"%s\" does not exist", username, servername));
    }
    return address;
  }
  address.objectId = FormData_pg_user_mapping.of(GETSTRUCT(tp)).oid;
  ReleaseSysCache(tp);
  return address;
}

/**
 * Find the ObjectAddress for a published or excluded publication relation.
 * The first element of the object parameter is the relation name, the second
 * is the publication name.
 */
export function get_object_address_publication_rel(objtype: ObjectType, object: List, relp: Arr<RelationData>, missing_ok: boolean): ObjectAddress {
  let relation: RelationData = null;
  let relname: List = null;
  let pubname: Ptr = null;
  let pub: Publication = null;
  let prform: FormData_pg_publication_rel = null;
  let tup: HeapTupleData = null;
  let isexcept: boolean = false;
  const address = new ObjectAddress();
  address.classId = 6106;
  address.objectId = 0;
  address.objectSubId = 0;
  relname = list_nth_cell(object, 0).ptr_value;
  relation = relation_openrv_extended(makeRangeVarFromNameList(relname), AccessShareLock, missing_ok);
  if (relation === null) {
    return address;
  }
  // fetch publication name from input list
  pubname = list_nth_cell(object, 1).ptr_value.sval;
  // Now look up the pg_publication tuple
  pub = GetPublicationByName(pubname, missing_ok);
  if (pub === null) {
    relation_close(relation, AccessShareLock);
    return address;
  }
  // Find the publication relation mapping in syscache.  Fetch the tuple
  // rather than just its OID, so that prexcept can be checked without a
  // second lookup.
  tup = SearchSysCache2(PUBLICATIONRELMAP, ObjectIdGetDatum(relation.rd_id), ObjectIdGetDatum(pub.oid));
  if (tup === null) {
    if (!missing_ok) {
      if (objtype === OBJECT_PUBLICATION_EXCLUDED_REL) {
        throw ereport(21, $c, 1924, 'get_object_address_publication_rel')(errcode(67137668), errmsg("publication excluded relation \"%s\" in publication \"%s\" does not exist", relation.rd_rel.relname.data, pubname));
      } else {
        throw ereport(21, $c, 1929, 'get_object_address_publication_rel')(errcode(67137668), errmsg("publication relation \"%s\" in publication \"%s\" does not exist", relation.rd_rel.relname.data, pubname));
      }
    }
    relation_close(relation, AccessShareLock);
    return address;
  }
  prform = FormData_pg_publication_rel.of(GETSTRUCT(tup));
  address.objectId = prform.oid;
  isexcept = prform.prexcept;
  ReleaseSysCache(tup);
  // The same relation and publication pair identifies either a published or
  // an excluded relation, so reject an entry of the kind that was not asked
  // for.
  if (objtype === OBJECT_PUBLICATION_EXCLUDED_REL && !isexcept) {
    throw ereport(21, $c, 1949, 'get_object_address_publication_rel')(errcode(151027844), errmsg("\"%s\" is not an excluded relation of publication \"%s\"", relation.rd_rel.relname.data, pubname));
  } else if (objtype === OBJECT_PUBLICATION_REL && isexcept) {
    throw ereport(21, $c, 1954, 'get_object_address_publication_rel')(errcode(151027844), errmsg("\"%s\" is not a published relation of publication \"%s\"", relation.rd_rel.relname.data, pubname));
  }
  relp[0] = relation;
  return address;
}

/**
 * Find the ObjectAddress for a publication schema. The first element of the
 * object parameter is the schema name, the second is the publication name.
 */
export function get_object_address_publication_schema(object: List, missing_ok: boolean): ObjectAddress {
  let pub: Publication = null;
  let pubname: Ptr = null;
  let schemaname: Ptr = null;
  let schemaid: Oid = 0;
  const address = new ObjectAddress();
  address.classId = 6237;
  address.objectId = 0;
  address.objectSubId = 0;
  // Fetch schema name and publication name from input list
  schemaname = list_nth_cell(object, 0).ptr_value.sval;
  pubname = list_nth_cell(object, 1).ptr_value.sval;
  schemaid = get_namespace_oid(schemaname, missing_ok);
  if (schemaid === 0) {
    return address;
  }
  // Now look up the pg_publication tuple
  pub = GetPublicationByName(pubname, missing_ok);
  if (pub === null) {
    return address;
  }
  // Find the publication schema mapping in syscache
  address.objectId = GetSysCacheOid(PUBLICATIONNAMESPACEMAP, 1, ObjectIdGetDatum(schemaid), ObjectIdGetDatum(pub.oid), 0, 0);
  if (address.objectId === 0 && !missing_ok) {
    throw ereport(21, $c, 1998, 'get_object_address_publication_schema')(errcode(67137668), errmsg("publication schema \"%s\" in publication \"%s\" does not exist", schemaname, pubname));
  }
  return address;
}

/** Find the ObjectAddress for a default ACL. */
export function get_object_address_defacl(object: List, missing_ok: boolean): ObjectAddress {
  let tp: HeapTupleData = null;
  let userid: Oid = 0;
  let schemaid: Oid = 0;
  let username: Ptr = null;
  let schema: Ptr = null;
  let objtype: number = 0;
  let objtype_str: Ptr = null;
  let address: ObjectAddress;
  not_found: {
    address = new ObjectAddress();
    address.classId = 826;
    address.objectId = 0;
    address.objectSubId = 0;
    // First figure out the textual attributes so that they can be used for
    // error reporting.
    username = list_nth_cell(object, 1).ptr_value.sval;
    if (list_length(object) >= 3) {
      schema = list_nth_cell(object, 2).ptr_value.sval;
    } else {
      schema = null;
    }
    // Decode defaclobjtype.  Only first char is considered; the rest of the
    // string, if any, is blissfully ignored.
    objtype = list_nth_cell(object, 0).ptr_value.sval.$i8(0);
    switch (objtype) {
      case DEFACLOBJ_RELATION:
        objtype_str = $("tables");
        break;
      case DEFACLOBJ_SEQUENCE:
        objtype_str = $("sequences");
        break;
      case DEFACLOBJ_FUNCTION:
        objtype_str = $("functions");
        break;
      case DEFACLOBJ_TYPE:
        objtype_str = $("types");
        break;
      case DEFACLOBJ_NAMESPACE:
        objtype_str = $("schemas");
        break;
      case DEFACLOBJ_LARGEOBJECT:
        objtype_str = $("large objects");
        break;
      default:
        throw ereport(21, $c, 2059, 'get_object_address_defacl')(errcode(50856066), errmsg("unrecognized default ACL object type \"%c\"", objtype), errhint("Valid object types are \"%c\", \"%c\", \"%c\", \"%c\", \"%c\", \"%c\".", 114 /* 'r' */, 83 /* 'S' */, 102 /* 'f' */, 84 /* 'T' */, 110 /* 'n' */, 76 /* 'L' */));
    }
    // Look up user ID.  Behave as "default ACL not found" if the user doesn't
    // exist.
    tp = SearchSysCache1(AUTHNAME, CStringGetDatum(username));
    if (tp === null) {
      break not_found;
    }
    userid = FormData_pg_authid.of(GETSTRUCT(tp)).oid;
    ReleaseSysCache(tp);
    // If a schema name was given, look up its OID.  If it doesn't exist,
    // behave as "default ACL not found".
    if (schema) {
      schemaid = get_namespace_oid(schema, true);
      if (schemaid === InvalidOid) {
        break not_found;
      }
    } else {
      schemaid = InvalidOid;
    }
    // Finally, look up the pg_default_acl object
    tp = SearchSysCache3(DEFACLROLENSPOBJ, ObjectIdGetDatum(userid), ObjectIdGetDatum(schemaid), CharGetDatum(objtype));
    if (tp === null) {
      break not_found;
    }
    address.objectId = FormData_pg_default_acl.of(GETSTRUCT(tp)).oid;
    ReleaseSysCache(tp);
    return address;
  }
  if (!missing_ok) {
    if (schema) {
      throw ereport(21, $c, 2112, 'get_object_address_defacl')(errcode(67137668), errmsg("default ACL for user \"%s\" in schema \"%s\" on %s does not exist", username, schema, objtype_str));
    } else {
      throw ereport(21, $c, 2117, 'get_object_address_defacl')(errcode(67137668), errmsg("default ACL for user \"%s\" on %s does not exist", username, objtype_str));
    }
  }
  return address;
}

/**
 * Convert an array of TEXT into a List of string Values, as emitted by the
 * parser, which is what get_object_address uses as input.
 */
export function textarray_to_strvaluelist(arr: ArrayType): List {
  const elems = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const nelems = [0];
  let list: List = null;
  let i: number = 0;
  deconstruct_array_builtin(arr, TEXTOID, elems, nulls, nelems);
  for (i = 0; i < nelems[0]; i++) {
    if (nulls[0][i]) {
      throw ereport(21, $c, 2143, 'textarray_to_strvaluelist')(errcode(50856066), errmsg("name or argument lists may not contain nulls"));
    }
    list = lappend(list, makeString(text_to_cstring(DatumGetPointer(elems[0][i]))));
  }
  return list;
}

/** SQL-callable version of get_object_address */
export function pg_get_object_address(fcinfo: FunctionCallInfoBaseData): Datum {
  const ttype: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  const namearr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const argsarr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[2].value)));
  let itype: number = 0;
  let type: ObjectType = 0;
  let name: List = null;
  let typename: TypeName = null;
  let args: List = null;
  let objnode: Node = null;
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  const relation = [null] as Arr<RelationData>;
  // Decode object type, raise error if unknown
  itype = read_objtype_from_string(ttype);
  if (itype < 0) {
    throw ereport(21, $c, 2177, 'pg_get_object_address')(errcode(50856066), errmsg("unsupported object type \"%s\"", ttype));
  }
  type = itype >>> 0;
  // Convert the text array to the representation appropriate for the given
  // object type.  Most use a simple string Values list, but there are some
  // exceptions.
  if (type === OBJECT_TYPE || type === OBJECT_DOMAIN || type === OBJECT_CAST || type === OBJECT_TRANSFORM || type === OBJECT_DOMCONSTRAINT) {
    const elems = [null] as Arr<Arr<Datum>>;
    const nulls = [null] as Arr<Arr<boolean>>;
    const nelems = [0];
    deconstruct_array_builtin(namearr, TEXTOID, elems, nulls, nelems);
    if (nelems[0] !== 1) {
      throw ereport(21, $c, 2196, 'pg_get_object_address')(errcode(50856066), errmsg("name list length must be exactly %d", 1));
    }
    if (nulls[0][0]) {
      throw ereport(21, $c, 2200, 'pg_get_object_address')(errcode(50856066), errmsg("name or argument lists may not contain nulls"));
    }
    typename = typeStringToTypeName(text_to_cstring(DatumGetPointer(elems[0][0])), null);
  } else if (type === OBJECT_LARGEOBJECT) {
    const elems = [null] as Arr<Arr<Datum>>;
    const nulls = [null] as Arr<Arr<boolean>>;
    const nelems = [0];
    deconstruct_array_builtin(namearr, TEXTOID, elems, nulls, nelems);
    if (nelems[0] !== 1) {
      throw ereport(21, $c, 2213, 'pg_get_object_address')(errcode(50856066), errmsg("name list length must be exactly %d", 1));
    }
    if (nulls[0][0]) {
      throw ereport(21, $c, 2217, 'pg_get_object_address')(errcode(50856066), errmsg("large object OID may not be null"));
    }
    objnode = makeFloat(text_to_cstring(DatumGetPointer(elems[0][0]))) as any as Node;
  } else {
    name = textarray_to_strvaluelist(namearr);
    if (name === null) {
      throw ereport(21, $c, 2226, 'pg_get_object_address')(errcode(50856066), errmsg("name list length must be at least %d", 1));
    }
  }
  // If args are given, decode them according to the object type.
  if (type === OBJECT_AGGREGATE || type === OBJECT_FUNCTION || type === OBJECT_PROCEDURE || type === OBJECT_ROUTINE || type === OBJECT_OPERATOR || type === OBJECT_CAST || type === OBJECT_AMOP || type === OBJECT_AMPROC) {
    // in these cases, the args list must be of TypeName
    const elems = [null] as Arr<Arr<Datum>>;
    const nulls = [null] as Arr<Arr<boolean>>;
    const nelems = [0];
    let i: number = 0;
    deconstruct_array_builtin(argsarr, TEXTOID, elems, nulls, nelems);
    args = null;
    for (i = 0; i < nelems[0]; i++) {
      if (nulls[0][i]) {
        throw ereport(21, $c, 2255, 'pg_get_object_address')(errcode(50856066), errmsg("name or argument lists may not contain nulls"));
      }
      args = lappend(args, typeStringToTypeName(text_to_cstring(DatumGetPointer(elems[0][i])), null));
    }
  } else {
    // For all other object types, use string Values
    args = textarray_to_strvaluelist(argsarr);
  }
  // get_object_address is pretty sensitive to the length of its input
  // lists; check that they're what it wants.
  switch (type) {
    case OBJECT_PUBLICATION_NAMESPACE:
    case OBJECT_USER_MAPPING:
      if (list_length(name) !== 1) {
        throw ereport(21, $c, 2278, 'pg_get_object_address')(errcode(50856066), errmsg("name list length must be exactly %d", 1));
      }
      // fall through to check args length
    case OBJECT_DOMCONSTRAINT:
    case OBJECT_CAST:
    case OBJECT_PUBLICATION_EXCLUDED_REL:
    case OBJECT_PUBLICATION_REL:
    case OBJECT_DEFACL:
    case OBJECT_TRANSFORM:
      if (list_length(args) !== 1) {
        throw ereport(21, $c, 2290, 'pg_get_object_address')(errcode(50856066), errmsg("argument list length must be exactly %d", 1));
      }
      break;
    case OBJECT_OPFAMILY:
    case OBJECT_OPCLASS:
      if (list_length(name) < 2) {
        throw ereport(21, $c, 2297, 'pg_get_object_address')(errcode(50856066), errmsg("name list length must be at least %d", 2));
      }
      break;
    case OBJECT_AMOP:
    case OBJECT_AMPROC:
      if (list_length(name) < 3) {
        throw ereport(21, $c, 2304, 'pg_get_object_address')(errcode(50856066), errmsg("name list length must be at least %d", 3));
      }
      // fall through to check args length
    case OBJECT_OPERATOR:
      if (list_length(args) !== 2) {
        throw ereport(21, $c, 2311, 'pg_get_object_address')(errcode(50856066), errmsg("argument list length must be exactly %d", 2));
      }
      break;
    default:
      break;
  }
  // Now build the Node type that get_object_address() expects for the given
  // type.
  switch (type) {
    case OBJECT_TABLE:
    case OBJECT_SEQUENCE:
    case OBJECT_VIEW:
    case OBJECT_MATVIEW:
    case OBJECT_INDEX:
    case OBJECT_FOREIGN_TABLE:
    case OBJECT_COLUMN:
    case OBJECT_ATTRIBUTE:
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_TSPARSER:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSTEMPLATE:
    case OBJECT_TSCONFIGURATION:
    case OBJECT_DEFAULT:
    case OBJECT_POLICY:
    case OBJECT_RULE:
    case OBJECT_TRIGGER:
    case OBJECT_TABCONSTRAINT:
    case OBJECT_OPCLASS:
    case OBJECT_OPFAMILY:
      objnode = name as any as Node;
      break;
    case OBJECT_ACCESS_METHOD:
    case OBJECT_DATABASE:
    case OBJECT_EVENT_TRIGGER:
    case OBJECT_EXTENSION:
    case OBJECT_FDW:
    case OBJECT_FOREIGN_SERVER:
    case OBJECT_LANGUAGE:
    case OBJECT_PARAMETER_ACL:
    case OBJECT_PUBLICATION:
    case OBJECT_ROLE:
    case OBJECT_SCHEMA:
    case OBJECT_SUBSCRIPTION:
    case OBJECT_TABLESPACE:
      if (list_length(name) !== 1) {
        throw ereport(21, $c, 2363, 'pg_get_object_address')(errcode(50856066), errmsg("name list length must be exactly %d", 1));
      }
      objnode = list_nth_cell(name, 0).ptr_value;
      break;
    case OBJECT_TYPE:
    case OBJECT_DOMAIN:
      objnode = typename as any as Node;
      break;
    case OBJECT_CAST:
    case OBJECT_DOMCONSTRAINT:
    case OBJECT_TRANSFORM:
      objnode = list_make2_impl(T_List, list_make_ptr_cell(typename), list_make_ptr_cell(list_nth_cell(args, 0).ptr_value)) as any as Node;
      break;
    case OBJECT_PUBLICATION_EXCLUDED_REL:
    case OBJECT_PUBLICATION_REL:
      objnode = list_make2_impl(T_List, list_make_ptr_cell(name), list_make_ptr_cell(list_nth_cell(args, 0).ptr_value)) as any as Node;
      break;
    case OBJECT_PUBLICATION_NAMESPACE:
    case OBJECT_USER_MAPPING:
      objnode = list_make2_impl(T_List, list_make_ptr_cell(list_nth_cell(name, 0).ptr_value), list_make_ptr_cell(list_nth_cell(args, 0).ptr_value)) as any as Node;
      break;
    case OBJECT_DEFACL:
      objnode = lcons(list_nth_cell(args, 0).ptr_value, name) as any as Node;
      break;
    case OBJECT_AMOP:
    case OBJECT_AMPROC:
      objnode = list_make2_impl(T_List, list_make_ptr_cell(name), list_make_ptr_cell(args)) as any as Node;
      break;
    case OBJECT_FUNCTION:
    case OBJECT_PROCEDURE:
    case OBJECT_ROUTINE:
    case OBJECT_AGGREGATE:
    case OBJECT_OPERATOR:
      {
        const owa: ObjectWithArgs = makeNode(ObjectWithArgs, T_ObjectWithArgs);
        owa.objname = name;
        owa.objargs = args;
        objnode = owa as any as Node;
        break;
      }
    case OBJECT_LARGEOBJECT:
      // already handled above
      break;
  }
  // no default, to let compiler warn about missing case
  if (objnode === null) {
    throw elog(21, $c, 2412, 'pg_get_object_address')("unrecognized object type: %d", type);
  }
  let addr = new ObjectAddress();
  assignAs(ObjectAddress, addr, get_object_address(type, objnode, relation, AccessShareLock, false));
  // We don't need the relcache entry, thank you very much
  if (relation[0]) {
    relation_close(relation[0], AccessShareLock);
  }
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 2422, 'pg_get_object_address')("return type must be a row type");
  }
  const values = newArray<Datum>(3, 0);
  values[0] = ObjectIdGetDatum(addr.classId);
  values[1] = ObjectIdGetDatum(addr.objectId);
  values[2] = Int32GetDatum(addr.objectSubId);
  const nulls = newArray(3, false);
  nulls[0] = false;
  nulls[1] = false;
  nulls[2] = false;
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

/** Check ownership of an object previously identified by get_object_address. */
export function check_object_ownership(roleid: Oid, objtype: ObjectType, address: ObjectAddress, object: Node, relation: RelationData): void {
  switch (objtype) {
    case OBJECT_INDEX:
    case OBJECT_SEQUENCE:
    case OBJECT_TABLE:
    case OBJECT_VIEW:
    case OBJECT_MATVIEW:
    case OBJECT_FOREIGN_TABLE:
    case OBJECT_COLUMN:
    case OBJECT_RULE:
    case OBJECT_TRIGGER:
    case OBJECT_POLICY:
    case OBJECT_TABCONSTRAINT:
      if (!object_ownercheck(RelationRelationId, relation.rd_id, roleid)) {
        aclcheck_error(ACLCHECK_NOT_OWNER, objtype, relation.rd_rel.relname.data);
      }
      break;
    case OBJECT_TYPE:
    case OBJECT_DOMAIN:
    case OBJECT_ATTRIBUTE:
      if (!object_ownercheck(address.classId, address.objectId, roleid)) {
        aclcheck_error_type(ACLCHECK_NOT_OWNER, address.objectId);
      }
      break;
    case OBJECT_DOMCONSTRAINT:
      {
        let tuple: HeapTupleData = null;
        let contypid: Oid = 0;
        tuple = SearchSysCache1(CONSTROID, ObjectIdGetDatum(address.objectId));
        if (tuple === null) {
          throw elog(21, $c, 2474, 'check_object_ownership')("constraint with OID %u does not exist", address.objectId);
        }
        contypid = FormData_pg_constraint.of(GETSTRUCT(tuple)).contypid;
        ReleaseSysCache(tuple);
        // Fallback to type ownership check in this case as this is
        // what domain constraints rely on.
        if (!object_ownercheck(TypeRelationId, contypid, roleid)) {
          aclcheck_error_type(ACLCHECK_NOT_OWNER, contypid);
        }
      }
      break;
    case OBJECT_AGGREGATE:
    case OBJECT_FUNCTION:
    case OBJECT_PROCEDURE:
    case OBJECT_ROUTINE:
    case OBJECT_OPERATOR:
      if (!object_ownercheck(address.classId, address.objectId, roleid)) {
        aclcheck_error(ACLCHECK_NOT_OWNER, objtype, NameListToString((object as any as ObjectWithArgs).objname));
      }
      break;
    case OBJECT_DATABASE:
    case OBJECT_EVENT_TRIGGER:
    case OBJECT_EXTENSION:
    case OBJECT_FDW:
    case OBJECT_FOREIGN_SERVER:
    case OBJECT_LANGUAGE:
    case OBJECT_PUBLICATION:
    case OBJECT_SCHEMA:
    case OBJECT_SUBSCRIPTION:
    case OBJECT_TABLESPACE:
      if (!object_ownercheck(address.classId, address.objectId, roleid)) {
        aclcheck_error(ACLCHECK_NOT_OWNER, objtype, (object as any as String).sval);
      }
      break;
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_OPCLASS:
    case OBJECT_OPFAMILY:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSCONFIGURATION:
      if (!object_ownercheck(address.classId, address.objectId, roleid)) {
        aclcheck_error(ACLCHECK_NOT_OWNER, objtype, NameListToString(object as any as List));
      }
      break;
    case OBJECT_LARGEOBJECT:
      if (!lo_compat_privileges && !object_ownercheck(address.classId, address.objectId, roleid)) {
        throw ereport(21, $c, 2526, 'check_object_ownership')(errcode(16797828), errmsg("must be owner of large object %u", address.objectId));
      }
      break;
    case OBJECT_CAST:
      {
        // We can only check permissions on the source/target types
        const sourcetype: TypeName = list_nth_cell(object as any as List, 0).ptr_value;
        const targettype: TypeName = list_nth_cell(object as any as List, 1).ptr_value;
        const sourcetypeid: Oid = typenameTypeId(null, sourcetype);
        const targettypeid: Oid = typenameTypeId(null, targettype);
        if (!object_ownercheck(TypeRelationId, sourcetypeid, roleid) && !object_ownercheck(TypeRelationId, targettypeid, roleid)) {
          throw ereport(21, $c, 2541, 'check_object_ownership')(errcode(16797828), errmsg("must be owner of type %s or type %s", format_type_be(sourcetypeid), format_type_be(targettypeid)));
        }
      }
      break;
    case OBJECT_TRANSFORM:
      {
        const typename: TypeName = list_nth_cell(object as any as List, 0).ptr_value;
        const typeid: Oid = typenameTypeId(null, typename);
        if (!object_ownercheck(TypeRelationId, typeid, roleid)) {
          aclcheck_error_type(ACLCHECK_NOT_OWNER, typeid);
        }
      }
      break;
    case OBJECT_ROLE:
      // We treat roles as being "owned" by those with CREATEROLE priv,
      // provided that they also have admin option on the role.
      //
      // However, superusers are only owned by superusers.
      if (superuser_arg(address.objectId)) {
        if (!superuser_arg(roleid)) {
          throw ereport(21, $c, 2568, 'check_object_ownership')(errcode(16797828), errmsg("permission denied"), errdetail("The current user must have the %s attribute.", "SUPERUSER"));
        }
      } else {
        if (!has_createrole_privilege(roleid)) {
          throw ereport(21, $c, 2577, 'check_object_ownership')(errcode(16797828), errmsg("permission denied"), errdetail("The current user must have the %s attribute.", "CREATEROLE"));
        }
        if (!is_admin_of_role(roleid, address.objectId)) {
          throw ereport(21, $c, 2583, 'check_object_ownership')(errcode(16797828), errmsg("permission denied"), errdetail("The current user must have the %s option on role \"%s\".", "ADMIN", GetUserNameFromId(address.objectId, true)));
        }
      }
      break;
    case OBJECT_TSPARSER:
    case OBJECT_TSTEMPLATE:
    case OBJECT_ACCESS_METHOD:
    case OBJECT_PARAMETER_ACL:
      // We treat these object types as being owned by superusers
      if (!superuser_arg(roleid)) {
        throw ereport(21, $c, 2598, 'check_object_ownership')(errcode(16797828), errmsg("must be superuser"));
      }
      break;
    case OBJECT_AMOP:
    case OBJECT_AMPROC:
    case OBJECT_DEFAULT:
    case OBJECT_DEFACL:
    case OBJECT_PUBLICATION_EXCLUDED_REL:
    case OBJECT_PUBLICATION_NAMESPACE:
    case OBJECT_PUBLICATION_REL:
    case OBJECT_USER_MAPPING:
      // These are currently not supported or don't make sense here.
      throw elog(21, $c, 2611, 'check_object_ownership')("unsupported object type: %d", objtype | 0);
      break;
  }
}

/**
 * get_object_namespace
 *
 * Find the schema containing the specified object.  For non-schema objects,
 * this function returns InvalidOid.
 */
export function get_object_namespace(address: ObjectAddress): Oid {
  let cache: SysCacheIdentifier = 0;
  let tuple: HeapTupleData = null;
  let oid: Oid = 0;
  let property: ObjectPropertyType = null;
  // If not owned by a namespace, just return InvalidOid.
  property = get_object_property_data(address.classId);
  if (property.attnum_namespace === InvalidAttrNumber) {
    return InvalidOid;
  }
  // Currently, we can only handle object types with system caches.
  cache = property.oid_catcache_id;
  // Fetch tuple from syscache and extract namespace attribute.
  tuple = SearchSysCache1(cache, ObjectIdGetDatum(address.objectId));
  if (tuple === null) {
    throw elog(21, $c, 2642, 'get_object_namespace')("cache lookup failed for cache %d oid %u", cache | 0, address.objectId);
  }
  oid = DatumGetObjectId(SysCacheGetAttrNotNull(cache, tuple, property.attnum_namespace));
  ReleaseSysCache(tuple);
  return oid;
}

/**
 * Return ObjectType for the given object type as given by
 * getObjectTypeDescription; if no valid ObjectType code exists, but it's a
 * possible output type from getObjectTypeDescription, return -1.
 * Otherwise, an error is thrown.
 */
export function read_objtype_from_string(objtype: Ptr): number {
  let i: number = 0;
  for (i = 0; i < 60; i++) {
    if (strcmp(ObjectTypeMap[i].tm_name, objtype) === 0) {
      return ObjectTypeMap[i].tm_type | 0;
    }
  }
  throw ereport(21, $c, 2668, 'read_objtype_from_string')(errcode(50856066), errmsg("unrecognized object type \"%s\"", objtype));
  return -1; // keep compiler quiet
}

/** Interfaces to reference fields of ObjectPropertyType */
export function get_object_class_descr(class_id: Oid): Ptr {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.class_descr;
}

export function get_object_oid_index(class_id: Oid): Oid {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.oid_index_oid;
}

export function get_object_catcache_oid(class_id: Oid): SysCacheIdentifier {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.oid_catcache_id;
}

export function get_object_catcache_name(class_id: Oid): SysCacheIdentifier {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.name_catcache_id;
}

export function get_object_attnum_oid(class_id: Oid): AttrNumber {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.attnum_oid;
}

export function get_object_attnum_name(class_id: Oid): AttrNumber {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.attnum_name;
}

export function get_object_attnum_namespace(class_id: Oid): AttrNumber {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.attnum_namespace;
}

export function get_object_attnum_owner(class_id: Oid): AttrNumber {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.attnum_owner;
}

export function get_object_attnum_acl(class_id: Oid): AttrNumber {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.attnum_acl;
}

/**
 * get_object_type
 *
 * Return the object type associated with a given object.  This routine
 * is primarily used to determine the object type to mention in ACL check
 * error messages, so it's desirable for it to avoid failing.
 */
export function get_object_type(class_id: Oid, object_id: Oid): ObjectType {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  if (prop.objtype === OBJECT_TABLE) {
    // If the property data says it's a table, dig a little deeper to get
    // the real relation kind, so that callers can produce more precise
    // error messages.
    return get_relkind_objtype(get_rel_relkind(object_id));
  } else {
    return prop.objtype;
  }
}

export function get_object_namensp_unique(class_id: Oid): boolean {
  const prop: ObjectPropertyType = get_object_property_data(class_id);
  return prop.is_nsp_name_unique;
}

/**
 * Return whether we have useful data for the given object class in the
 * ObjectProperty table.
 */
export function is_objectclass_supported(class_id: Oid): boolean {
  let index: number = 0;
  for (index = 0; index < 37; index++) {
    if (ObjectProperty[index].class_oid === class_id) {
      return true;
    }
  }
  return false;
}

/** Find ObjectProperty structure by class_id. */
let get_object_property_data$prop_last: ObjectPropertyType = null;

export function get_object_property_data(class_id: Oid): ObjectPropertyType {
  let index: number = 0;
  // A shortcut to speed up multiple consecutive lookups of a particular
  // object class.
  if (get_object_property_data$prop_last !== null && get_object_property_data$prop_last.class_oid === class_id) {
    return get_object_property_data$prop_last;
  }
  for (index = 0; index < 37; index++) {
    if (ObjectProperty[index].class_oid === class_id) {
      get_object_property_data$prop_last = ObjectProperty[index];
      return ObjectProperty[index];
    }
  }
  throw ereport(21, $c, 2826, 'get_object_property_data')(errmsg_internal("unrecognized class ID: %u", class_id));
  return null; // keep MSC compiler happy
}

/**
 * Return a copy of the tuple for the object with the given object OID, from
 * the given catalog (which must have been opened by the caller and suitably
 * locked).  NULL is returned if the OID is not found.
 *
 * We try a syscache first, if available.
 */
export function get_catalog_object_by_oid(catalog: RelationData, oidcol: AttrNumber, objectId: Oid): HeapTupleData {
  return get_catalog_object_by_oid_extended(catalog, oidcol, objectId, false);
}

/**
 * Same as get_catalog_object_by_oid(), but with an additional "locktup"
 * argument controlling whether to acquire a LOCKTAG_TUPLE at mode
 * InplaceUpdateTupleLock.  See README.tuplock section "Locking to write
 * inplace-updated tables".
 */
export function get_catalog_object_by_oid_extended(catalog: RelationData, oidcol: AttrNumber, objectId: Oid, locktup: boolean): HeapTupleData {
  let tuple: HeapTupleData = null;
  const classId: Oid = catalog.rd_id;
  const oidCacheId: SysCacheIdentifier = get_object_catcache_oid(classId);
  if ((oidCacheId | 0) >= 0) {
    if (locktup) {
      tuple = SearchSysCacheLockedCopy1(oidCacheId, ObjectIdGetDatum(objectId));
    } else {
      tuple = SearchSysCacheCopy(oidCacheId, ObjectIdGetDatum(objectId), 0, 0, 0);
    }
    if (tuple === null) { // should not happen
      return null;
    }
  } else {
    const oidIndexId: Oid = get_object_oid_index(classId);
    let scan: SysScanDescData = null;
    const skey = new ScanKeyData();
    ScanKeyInit(skey, oidcol, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objectId));
    scan = systable_beginscan(catalog, oidIndexId, true, null, 1, skey);
    tuple = systable_getnext(scan);
    if (tuple === null) {
      systable_endscan(scan);
      return null;
    }
    if (locktup) {
      LockTuple(catalog, tuple.t_self, InplaceUpdateTupleLock);
    }
    tuple = heap_copytuple(tuple);
    systable_endscan(scan);
  }
  return tuple;
}

/**
 * getPublicationSchemaInfo
 *
 * Get publication name and schema name from the object address into pubname and
 * nspname. Both pubname and nspname are palloc'd strings which will be freed by
 * the caller.
 */
export function getPublicationSchemaInfo(object: ObjectAddress, missing_ok: boolean, pubname: Arr<Ptr>, nspname: Arr<Ptr>): boolean {
  let tup: HeapTupleData = null;
  let pnform: FormData_pg_publication_namespace = null;
  tup = SearchSysCache1(PUBLICATIONNAMESPACE, ObjectIdGetDatum(object.objectId));
  if (tup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 2925, 'getPublicationSchemaInfo')("cache lookup failed for publication schema %u", object.objectId);
    }
    return false;
  }
  pnform = FormData_pg_publication_namespace.of(GETSTRUCT(tup));
  pubname[0] = get_publication_name(pnform.pnpubid, missing_ok);
  if (pubname[0] === null) {
    ReleaseSysCache(tup);
    return false;
  }
  nspname[0] = get_namespace_name(pnform.pnnspid);
  if (nspname[0] === null) {
    const schemaid: Oid = pnform.pnnspid;
    pfree(pubname[0]);
    ReleaseSysCache(tup);
    if (!missing_ok) {
      throw elog(21, $c, 2946, 'getPublicationSchemaInfo')("cache lookup failed for schema %u", schemaid);
    }
    return false;
  }
  ReleaseSysCache(tup);
  return true;
}

/**
 * getObjectDescription: build an object description for messages
 *
 * The result is a palloc'd string.  NULL is returned for an undefined
 * object if missing_ok is true, else an error is generated.
 */
export function getObjectDescription(object: ObjectAddress, missing_ok: boolean): Ptr {
  const buffer = new StringInfoData();
  initStringInfo(buffer);
  switch (object.classId) {
    case RelationRelationId:
      if (object.objectSubId === 0) {
        getRelationDescription(buffer, object.objectId, missing_ok);
      } else {
        // column, not whole relation
        const attname: Ptr = get_attname(object.objectId, toInt16(object.objectSubId), missing_ok);
        if (attname === null) {
          break;
        }
        const rel = new StringInfoData();
        initStringInfo(rel);
        getRelationDescription(rel, object.objectId, missing_ok);
        // translator: second %s is, e.g., "table %s"
        appendStringInfo(buffer, "column %s of %s", attname, rel.data);
        pfree(rel.data);
      }
      break;
    case ProcedureRelationId:
      {
        const flags: number = FORMAT_PROC_INVALID_AS_NULL;
        const proname: Ptr = format_procedure_extended(object.objectId, flags);
        if (proname === null) {
          break;
        }
        appendStringInfo(buffer, "function %s", proname);
        break;
      }
    case TypeRelationId:
      {
        const flags: number = FORMAT_TYPE_INVALID_AS_NULL;
        const typname: Ptr = format_type_extended(object.objectId, -1, flags);
        if (typname === null) {
          break;
        }
        appendStringInfo(buffer, "type %s", typname);
        break;
      }
    case CastRelationId:
      {
        let castDesc: RelationData = null;
        let rcscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let castForm: FormData_pg_cast = null;
        castDesc = table_open(CastRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_cast_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        rcscan = systable_beginscan(castDesc, CastOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(rcscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3042, 'getObjectDescription')("could not find tuple for cast %u", object.objectId);
          }
          systable_endscan(rcscan);
          table_close(castDesc, AccessShareLock);
          break;
        }
        castForm = FormData_pg_cast.of(GETSTRUCT(tup));
        appendStringInfo(buffer, "cast from %s to %s", format_type_be(castForm.castsource), format_type_be(castForm.casttarget));
        systable_endscan(rcscan);
        table_close(castDesc, AccessShareLock);
        break;
      }
    case CollationRelationId:
      {
        let collTup: HeapTupleData = null;
        let coll: FormData_pg_collation = null;
        let nspname: Ptr = null;
        collTup = SearchSysCache1(COLLOID, ObjectIdGetDatum(object.objectId));
        if (collTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3072, 'getObjectDescription')("cache lookup failed for collation %u", object.objectId);
          }
          break;
        }
        coll = FormData_pg_collation.of(GETSTRUCT(collTup));
        // Qualify the name if not visible in search path
        if (CollationIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(coll.collnamespace);
        }
        appendStringInfo(buffer, "collation %s", quote_qualified_identifier(nspname, coll.collname.data));
        ReleaseSysCache(collTup);
        break;
      }
    case ConstraintRelationId:
      {
        let conTup: HeapTupleData = null;
        let con: FormData_pg_constraint = null;
        conTup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(object.objectId));
        if (conTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3102, 'getObjectDescription')("cache lookup failed for constraint %u", object.objectId);
          }
          break;
        }
        con = FormData_pg_constraint.of(GETSTRUCT(conTup));
        if (con.conrelid !== 0) {
          const rel = new StringInfoData();
          initStringInfo(rel);
          getRelationDescription(rel, con.conrelid, false);
          // translator: second %s is, e.g., "table %s"
          appendStringInfo(buffer, "constraint %s on %s", con.conname.data, rel.data);
          pfree(rel.data);
        } else {
          appendStringInfo(buffer, "constraint %s", con.conname.data);
        }
        ReleaseSysCache(conTup);
        break;
      }
    case ConversionRelationId:
      {
        let conTup: HeapTupleData = null;
        let conv: FormData_pg_conversion = null;
        let nspname: Ptr = null;
        conTup = SearchSysCache1(CONVOID, ObjectIdGetDatum(object.objectId));
        if (conTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3141, 'getObjectDescription')("cache lookup failed for conversion %u", object.objectId);
          }
          break;
        }
        conv = FormData_pg_conversion.of(GETSTRUCT(conTup));
        // Qualify the name if not visible in search path
        if (ConversionIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(conv.connamespace);
        }
        appendStringInfo(buffer, "conversion %s", quote_qualified_identifier(nspname, conv.conname.data));
        ReleaseSysCache(conTup);
        break;
      }
    case AttrDefaultRelationId:
      {
        let colobject = new ObjectAddress();
        assignAs(ObjectAddress, colobject, GetAttrDefaultColumnAddress(object.objectId));
        if (colobject.objectId === 0) {
          if (!missing_ok) {
            throw elog(21, $c, 3170, 'getObjectDescription')("could not find tuple for attrdef %u", object.objectId);
          }
          break;
        }
        // translator: %s is typically "column %s of table %s"
        appendStringInfo(buffer, "default value for %s", getObjectDescription(colobject, false));
        break;
      }
    case LanguageRelationId:
      {
        const langname: Ptr = get_language_name(object.objectId, missing_ok);
        if (langname) {
          appendStringInfo(buffer, "language %s", get_language_name(object.objectId, false));
        }
        break;
      }
    case LargeObjectRelationId:
      if (!LargeObjectExists(object.objectId)) {
        break;
      }
      appendStringInfo(buffer, "large object %u", object.objectId);
      break;
    case OperatorRelationId:
      {
        const flags: number = FORMAT_OPERATOR_INVALID_AS_NULL;
        const oprname: Ptr = format_operator_extended(object.objectId, flags);
        if (oprname === null) {
          break;
        }
        appendStringInfo(buffer, "operator %s", oprname);
        break;
      }
    case OperatorClassRelationId:
      {
        let opcTup: HeapTupleData = null;
        let opcForm: FormData_pg_opclass = null;
        let amTup: HeapTupleData = null;
        let amForm: FormData_pg_am = null;
        let nspname: Ptr = null;
        opcTup = SearchSysCache1(CLAOID, ObjectIdGetDatum(object.objectId));
        if (opcTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3225, 'getObjectDescription')("cache lookup failed for opclass %u", object.objectId);
          }
          break;
        }
        opcForm = FormData_pg_opclass.of(GETSTRUCT(opcTup));
        amTup = SearchSysCache1(AMOID, ObjectIdGetDatum(opcForm.opcmethod));
        if (amTup === null) {
          throw elog(21, $c, 3235, 'getObjectDescription')("cache lookup failed for access method %u", opcForm.opcmethod);
        }
        amForm = FormData_pg_am.of(GETSTRUCT(amTup));
        // Qualify the name if not visible in search path
        if (OpclassIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(opcForm.opcnamespace);
        }
        appendStringInfo(buffer, "operator class %s for access method %s", quote_qualified_identifier(nspname, opcForm.opcname.data), amForm.amname.data);
        ReleaseSysCache(amTup);
        ReleaseSysCache(opcTup);
        break;
      }
    case OperatorFamilyRelationId:
      getOpFamilyDescription(buffer, object.objectId, missing_ok);
      break;
    case AccessMethodRelationId:
      {
        let tup: HeapTupleData = null;
        tup = SearchSysCache1(AMOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3268, 'getObjectDescription')("cache lookup failed for access method %u", object.objectId);
          }
          break;
        }
        appendStringInfo(buffer, "access method %s", FormData_pg_am.of(GETSTRUCT(tup)).amname.data);
        ReleaseSysCache(tup);
        break;
      }
    case AccessMethodOperatorRelationId:
      {
        let amopDesc: RelationData = null;
        let tup: HeapTupleData = null;
        let amscan: SysScanDescData = null;
        let amopForm: FormData_pg_amop = null;
        amopDesc = table_open(AccessMethodOperatorRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_amop_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        amscan = systable_beginscan(amopDesc, AccessMethodOperatorOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(amscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3304, 'getObjectDescription')("could not find tuple for amop entry %u", object.objectId);
          }
          systable_endscan(amscan);
          table_close(amopDesc, AccessShareLock);
          break;
        }
        amopForm = FormData_pg_amop.of(GETSTRUCT(tup));
        const opfam = new StringInfoData();
        initStringInfo(opfam);
        getOpFamilyDescription(opfam, amopForm.amopfamily, false);
        // We use FORMAT_TYPE_ALLOW_INVALID here so as not to fail
        // completely if the type links are dangling, which is a form
        // of catalog corruption that could occur due to old bugs.
        // translator: %d is the operator strategy (a number), the
        // first two %s's are data type names, the third %s is the
        // description of the operator family, and the last %s is the
        // textual form of the operator with arguments.
        appendStringInfo(buffer, "operator %d (%s, %s) of %s: %s", amopForm.amopstrategy, format_type_extended(amopForm.amoplefttype, -1, FORMAT_TYPE_ALLOW_INVALID), format_type_extended(amopForm.amoprighttype, -1, FORMAT_TYPE_ALLOW_INVALID), opfam.data, format_operator(amopForm.amopopr));
        pfree(opfam.data);
        systable_endscan(amscan);
        table_close(amopDesc, AccessShareLock);
        break;
      }
    case AccessMethodProcedureRelationId:
      {
        let amprocDesc: RelationData = null;
        let amscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let amprocForm: FormData_pg_amproc = null;
        amprocDesc = table_open(AccessMethodProcedureRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_amproc_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        amscan = systable_beginscan(amprocDesc, AccessMethodProcedureOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(amscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3369, 'getObjectDescription')("could not find tuple for amproc entry %u", object.objectId);
          }
          systable_endscan(amscan);
          table_close(amprocDesc, AccessShareLock);
          break;
        }
        amprocForm = FormData_pg_amproc.of(GETSTRUCT(tup));
        const opfam = new StringInfoData();
        initStringInfo(opfam);
        getOpFamilyDescription(opfam, amprocForm.amprocfamily, false);
        // We use FORMAT_TYPE_ALLOW_INVALID here so as not to fail
        // completely if the type links are dangling, which is a form
        // of catalog corruption that could occur due to old bugs.
        // translator: %d is the function number, the first two %s's
        // are data type names, the third %s is the description of the
        // operator family, and the last %s is the textual form of the
        // function with arguments.
        appendStringInfo(buffer, "function %d (%s, %s) of %s: %s", amprocForm.amprocnum, format_type_extended(amprocForm.amproclefttype, -1, FORMAT_TYPE_ALLOW_INVALID), format_type_extended(amprocForm.amprocrighttype, -1, FORMAT_TYPE_ALLOW_INVALID), opfam.data, format_procedure(amprocForm.amproc));
        pfree(opfam.data);
        systable_endscan(amscan);
        table_close(amprocDesc, AccessShareLock);
        break;
      }
    case RewriteRelationId:
      {
        let ruleDesc: RelationData = null;
        let rcscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let rule_: FormData_pg_rewrite = null;
        ruleDesc = table_open(RewriteRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_rewrite_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        rcscan = systable_beginscan(ruleDesc, RewriteOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(rcscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3433, 'getObjectDescription')("could not find tuple for rule %u", object.objectId);
          }
          systable_endscan(rcscan);
          table_close(ruleDesc, AccessShareLock);
          break;
        }
        rule_ = FormData_pg_rewrite.of(GETSTRUCT(tup));
        const rel = new StringInfoData();
        initStringInfo(rel);
        getRelationDescription(rel, rule_.ev_class, false);
        // translator: second %s is, e.g., "table %s"
        appendStringInfo(buffer, "rule %s on %s", rule_.rulename.data, rel.data);
        pfree(rel.data);
        systable_endscan(rcscan);
        table_close(ruleDesc, AccessShareLock);
        break;
      }
    case TriggerRelationId:
      {
        let trigDesc: RelationData = null;
        let tgscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let trig: FormData_pg_trigger = null;
        trigDesc = table_open(TriggerRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_trigger_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        tgscan = systable_beginscan(trigDesc, TriggerOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(tgscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3479, 'getObjectDescription')("could not find tuple for trigger %u", object.objectId);
          }
          systable_endscan(tgscan);
          table_close(trigDesc, AccessShareLock);
          break;
        }
        trig = FormData_pg_trigger.of(GETSTRUCT(tup));
        const rel = new StringInfoData();
        initStringInfo(rel);
        getRelationDescription(rel, trig.tgrelid, false);
        // translator: second %s is, e.g., "table %s"
        appendStringInfo(buffer, "trigger %s on %s", trig.tgname.data, rel.data);
        pfree(rel.data);
        systable_endscan(tgscan);
        table_close(trigDesc, AccessShareLock);
        break;
      }
    case NamespaceRelationId:
      {
        let nspname: Ptr = null;
        nspname = get_namespace_name(object.objectId);
        if (nspname === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3509, 'getObjectDescription')("cache lookup failed for namespace %u", object.objectId);
          }
          break;
        }
        appendStringInfo(buffer, "schema %s", nspname);
        break;
      }
    case StatisticExtRelationId:
      {
        let stxTup: HeapTupleData = null;
        let stxForm: FormData_pg_statistic_ext = null;
        let nspname: Ptr = null;
        stxTup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(object.objectId));
        if (stxTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3528, 'getObjectDescription')("could not find tuple for statistics object %u", object.objectId);
          }
          break;
        }
        stxForm = FormData_pg_statistic_ext.of(GETSTRUCT(stxTup));
        // Qualify the name if not visible in search path
        if (StatisticsObjIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(stxForm.stxnamespace);
        }
        appendStringInfo(buffer, "statistics object %s", quote_qualified_identifier(nspname, stxForm.stxname.data));
        ReleaseSysCache(stxTup);
        break;
      }
    case TSParserRelationId:
      {
        let tup: HeapTupleData = null;
        let prsForm: FormData_pg_ts_parser = null;
        let nspname: Ptr = null;
        tup = SearchSysCache1(TSPARSEROID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3560, 'getObjectDescription')("cache lookup failed for text search parser %u", object.objectId);
          }
          break;
        }
        prsForm = FormData_pg_ts_parser.of(GETSTRUCT(tup));
        // Qualify the name if not visible in search path
        if (TSParserIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(prsForm.prsnamespace);
        }
        appendStringInfo(buffer, "text search parser %s", quote_qualified_identifier(nspname, prsForm.prsname.data));
        ReleaseSysCache(tup);
        break;
      }
    case TSDictionaryRelationId:
      {
        let tup: HeapTupleData = null;
        let dictForm: FormData_pg_ts_dict = null;
        let nspname: Ptr = null;
        tup = SearchSysCache1(TSDICTOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3590, 'getObjectDescription')("cache lookup failed for text search dictionary %u", object.objectId);
          }
          break;
        }
        dictForm = FormData_pg_ts_dict.of(GETSTRUCT(tup));
        // Qualify the name if not visible in search path
        if (TSDictionaryIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(dictForm.dictnamespace);
        }
        appendStringInfo(buffer, "text search dictionary %s", quote_qualified_identifier(nspname, dictForm.dictname.data));
        ReleaseSysCache(tup);
        break;
      }
    case TSTemplateRelationId:
      {
        let tup: HeapTupleData = null;
        let tmplForm: FormData_pg_ts_template = null;
        let nspname: Ptr = null;
        tup = SearchSysCache1(TSTEMPLATEOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3621, 'getObjectDescription')("cache lookup failed for text search template %u", object.objectId);
          }
          break;
        }
        tmplForm = FormData_pg_ts_template.of(GETSTRUCT(tup));
        // Qualify the name if not visible in search path
        if (TSTemplateIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(tmplForm.tmplnamespace);
        }
        appendStringInfo(buffer, "text search template %s", quote_qualified_identifier(nspname, tmplForm.tmplname.data));
        ReleaseSysCache(tup);
        break;
      }
    case TSConfigRelationId:
      {
        let tup: HeapTupleData = null;
        let cfgForm: FormData_pg_ts_config = null;
        let nspname: Ptr = null;
        tup = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3652, 'getObjectDescription')("cache lookup failed for text search configuration %u", object.objectId);
          }
          break;
        }
        cfgForm = FormData_pg_ts_config.of(GETSTRUCT(tup));
        // Qualify the name if not visible in search path
        if (TSConfigIsVisible(object.objectId)) {
          nspname = null;
        } else {
          nspname = get_namespace_name(cfgForm.cfgnamespace);
        }
        appendStringInfo(buffer, "text search configuration %s", quote_qualified_identifier(nspname, cfgForm.cfgname.data));
        ReleaseSysCache(tup);
        break;
      }
    case AuthIdRelationId:
      {
        const username: Ptr = GetUserNameFromId(object.objectId, missing_ok);
        if (username) {
          appendStringInfo(buffer, "role %s", username);
        }
        break;
      }
    case AuthMemRelationId:
      {
        let amDesc: RelationData = null;
        let rcscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let amForm: FormData_pg_auth_members = null;
        amDesc = table_open(AuthMemRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_auth_members_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        rcscan = systable_beginscan(amDesc, AuthMemOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(rcscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3705, 'getObjectDescription')("could not find tuple for role membership %u", object.objectId);
          }
          systable_endscan(rcscan);
          table_close(amDesc, AccessShareLock);
          break;
        }
        amForm = FormData_pg_auth_members.of(GETSTRUCT(tup));
        appendStringInfo(buffer, "membership of role %s in role %s", GetUserNameFromId(amForm.member, false), GetUserNameFromId(amForm.roleid, false));
        systable_endscan(rcscan);
        table_close(amDesc, AccessShareLock);
        break;
      }
    case DatabaseRelationId:
      {
        let datname: Ptr = null;
        datname = get_database_name(object.objectId);
        if (datname === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3732, 'getObjectDescription')("cache lookup failed for database %u", object.objectId);
          }
          break;
        }
        appendStringInfo(buffer, "database %s", datname);
        break;
      }
    case TableSpaceRelationId:
      {
        let tblspace: Ptr = null;
        tblspace = get_tablespace_name(object.objectId);
        if (tblspace === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3748, 'getObjectDescription')("cache lookup failed for tablespace %u", object.objectId);
          }
          break;
        }
        appendStringInfo(buffer, "tablespace %s", tblspace);
        break;
      }
    case ForeignDataWrapperRelationId:
      {
        let fdw: ForeignDataWrapper = null;
        fdw = GetForeignDataWrapperExtended(object.objectId, +missing_ok);
        if (fdw) {
          appendStringInfo(buffer, "foreign-data wrapper %s", fdw.fdwname);
        }
        break;
      }
    case ForeignServerRelationId:
      {
        let srv: ForeignServer = null;
        srv = GetForeignServerExtended(object.objectId, +missing_ok);
        if (srv) {
          appendStringInfo(buffer, "server %s", srv.servername);
        }
        break;
      }
    case UserMappingRelationId:
      {
        let tup: HeapTupleData = null;
        let useid: Oid = 0;
        let usename: Ptr = null;
        let umform: FormData_pg_user_mapping = null;
        let srv: ForeignServer = null;
        tup = SearchSysCache1(USERMAPPINGOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3790, 'getObjectDescription')("cache lookup failed for user mapping %u", object.objectId);
          }
          break;
        }
        umform = FormData_pg_user_mapping.of(GETSTRUCT(tup));
        useid = umform.umuser;
        srv = GetForeignServer(umform.umserver);
        ReleaseSysCache(tup);
        if (useid !== 0) {
          usename = GetUserNameFromId(useid, false);
        } else {
          usename = $("public");
        }
        appendStringInfo(buffer, "user mapping for %s on server %s", usename, srv.servername);
        break;
      }
    case DefaultAclRelationId:
      {
        let defaclrel: RelationData = null;
        let rcscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let defacl: FormData_pg_default_acl = null;
        let rolename: Ptr = null;
        let nspname: Ptr = null;
        defaclrel = table_open(DefaultAclRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_default_acl_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        rcscan = systable_beginscan(defaclrel, DefaultAclOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(rcscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3836, 'getObjectDescription')("could not find tuple for default ACL %u", object.objectId);
          }
          systable_endscan(rcscan);
          table_close(defaclrel, AccessShareLock);
          break;
        }
        defacl = FormData_pg_default_acl.of(GETSTRUCT(tup));
        rolename = GetUserNameFromId(defacl.defaclrole, false);
        if (defacl.defaclnamespace !== 0) {
          nspname = get_namespace_name(defacl.defaclnamespace);
        } else {
          nspname = null;
        }
        switch (defacl.defaclobjtype) {
          case DEFACLOBJ_RELATION:
            if (nspname) {
              appendStringInfo(buffer, "default privileges on new relations belonging to role %s in schema %s", rolename, nspname);
            } else {
              appendStringInfo(buffer, "default privileges on new relations belonging to role %s", rolename);
            }
            break;
          case DEFACLOBJ_SEQUENCE:
            if (nspname) {
              appendStringInfo(buffer, "default privileges on new sequences belonging to role %s in schema %s", rolename, nspname);
            } else {
              appendStringInfo(buffer, "default privileges on new sequences belonging to role %s", rolename);
            }
            break;
          case DEFACLOBJ_FUNCTION:
            if (nspname) {
              appendStringInfo(buffer, "default privileges on new functions belonging to role %s in schema %s", rolename, nspname);
            } else {
              appendStringInfo(buffer, "default privileges on new functions belonging to role %s", rolename);
            }
            break;
          case DEFACLOBJ_TYPE:
            if (nspname) {
              appendStringInfo(buffer, "default privileges on new types belonging to role %s in schema %s", rolename, nspname);
            } else {
              appendStringInfo(buffer, "default privileges on new types belonging to role %s", rolename);
            }
            break;
          case DEFACLOBJ_NAMESPACE:
            appendStringInfo(buffer, "default privileges on new schemas belonging to role %s", rolename);
            break;
          case DEFACLOBJ_LARGEOBJECT:
            appendStringInfo(buffer, "default privileges on new large objects belonging to role %s", rolename);
            break;
          default:
            // shouldn't get here
            if (nspname) {
              appendStringInfo(buffer, "default privileges belonging to role %s in schema %s", rolename, nspname);
            } else {
              appendStringInfo(buffer, "default privileges belonging to role %s", rolename);
            }
            break;
        }
        systable_endscan(rcscan);
        table_close(defaclrel, AccessShareLock);
        break;
      }
    case ExtensionRelationId:
      {
        let extname: Ptr = null;
        extname = get_extension_name(object.objectId);
        if (extname === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3933, 'getObjectDescription')("cache lookup failed for extension %u", object.objectId);
          }
          break;
        }
        appendStringInfo(buffer, "extension %s", extname);
        break;
      }
    case EventTriggerRelationId:
      {
        let tup: HeapTupleData = null;
        tup = SearchSysCache1(EVENTTRIGGEROID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3950, 'getObjectDescription')("cache lookup failed for event trigger %u", object.objectId);
          }
          break;
        }
        appendStringInfo(buffer, "event trigger %s", FormData_pg_event_trigger.of(GETSTRUCT(tup)).evtname.data);
        ReleaseSysCache(tup);
        break;
      }
    case ParameterAclRelationId:
      {
        let tup: HeapTupleData = null;
        let nameDatum: Datum = 0;
        let parname: Ptr = null;
        tup = SearchSysCache1(PARAMETERACLOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 3971, 'getObjectDescription')("cache lookup failed for parameter ACL %u", object.objectId);
          }
          break;
        }
        nameDatum = SysCacheGetAttrNotNull(PARAMETERACLOID, tup, Anum_pg_parameter_acl_parname);
        parname = text_to_cstring(DatumGetPointer(nameDatum));
        appendStringInfo(buffer, "parameter %s", parname);
        ReleaseSysCache(tup);
        break;
      }
    case PolicyRelationId:
      {
        let policy_rel: RelationData = null;
        let sscan: SysScanDescData = null;
        let tuple: HeapTupleData = null;
        let form_policy: FormData_pg_policy = null;
        policy_rel = table_open(PolicyRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_policy_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        sscan = systable_beginscan(policy_rel, PolicyOidIndexId, true, null, 1, firstOf(skey));
        tuple = systable_getnext(sscan);
        if (tuple === null) {
          if (!missing_ok) {
            throw elog(21, $c, 4007, 'getObjectDescription')("could not find tuple for policy %u", object.objectId);
          }
          systable_endscan(sscan);
          table_close(policy_rel, AccessShareLock);
          break;
        }
        form_policy = FormData_pg_policy.of(GETSTRUCT(tuple));
        const rel = new StringInfoData();
        initStringInfo(rel);
        getRelationDescription(rel, form_policy.polrelid, false);
        // translator: second %s is, e.g., "table %s"
        appendStringInfo(buffer, "policy %s on %s", form_policy.polname.data, rel.data);
        pfree(rel.data);
        systable_endscan(sscan);
        table_close(policy_rel, AccessShareLock);
        break;
      }
    case PublicationRelationId:
      {
        const pubname: Ptr = get_publication_name(object.objectId, missing_ok);
        if (pubname) {
          appendStringInfo(buffer, "publication %s", pubname);
        }
        break;
      }
    case PublicationNamespaceRelationId:
      {
        const pubname = [null] as Arr<Ptr>;
        const nspname = [null] as Arr<Ptr>;
        if (!getPublicationSchemaInfo(object, missing_ok, pubname, nspname)) {
          break;
        }
        appendStringInfo(buffer, "publication of schema %s in publication %s", nspname[0], pubname[0]);
        pfree(pubname[0]);
        pfree(nspname[0]);
        break;
      }
    case PublicationRelRelationId:
      {
        let tup: HeapTupleData = null;
        let pubname: Ptr = null;
        let prform: FormData_pg_publication_rel = null;
        tup = SearchSysCache1(PUBLICATIONREL, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 4067, 'getObjectDescription')("cache lookup failed for publication table %u", object.objectId);
          }
          break;
        }
        prform = FormData_pg_publication_rel.of(GETSTRUCT(tup));
        pubname = get_publication_name(prform.prpubid, false);
        const rel = new StringInfoData();
        initStringInfo(rel);
        getRelationDescription(rel, prform.prrelid, false);
        if (prform.prexcept) {
          // translator: first %s is, e.g., "table %s"
          appendStringInfo(buffer, "exclusion of %s from publication %s", rel.data, pubname);
        } else {
          // translator: first %s is, e.g., "table %s"
          appendStringInfo(buffer, "publication of %s in publication %s", rel.data, pubname);
        }
        pfree(rel.data);
        ReleaseSysCache(tup);
        break;
      }
    case SubscriptionRelationId:
      {
        const subname: Ptr = get_subscription_name(object.objectId, missing_ok);
        if (subname) {
          appendStringInfo(buffer, "subscription %s", subname);
        }
        break;
      }
    case TransformRelationId:
      {
        let trfTup: HeapTupleData = null;
        let trfForm: FormData_pg_transform = null;
        trfTup = SearchSysCache1(TRFOID, ObjectIdGetDatum(object.objectId));
        if (trfTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 4115, 'getObjectDescription')("could not find tuple for transform %u", object.objectId);
          }
          break;
        }
        trfForm = FormData_pg_transform.of(GETSTRUCT(trfTup));
        appendStringInfo(buffer, "transform for %s language %s", format_type_be(trfForm.trftype), get_language_name(trfForm.trflang, false));
        ReleaseSysCache(trfTup);
        break;
      }
    default:
      throw elog(21, $c, 4131, 'getObjectDescription')("unsupported object class: %u", object.classId);
  }
  // an empty buffer is equivalent to no object found
  if (buffer.len === 0) {
    return null;
  }
  return buffer.data;
}

/** getObjectDescriptionOids: as above, except the object is specified by Oids */
export function getObjectDescriptionOids(classid: Oid, objid: Oid): Ptr {
  const address = new ObjectAddress();
  address.classId = classid;
  address.objectId = objid;
  address.objectSubId = 0;
  return getObjectDescription(address, false);
}

/**
 * subroutine for getObjectDescription: describe a relation
 *
 * The result is appended to "buffer".
 */
export function getRelationDescription(buffer: StringInfoData, relid: Oid, missing_ok: boolean): void {
  let relTup: HeapTupleData = null;
  let relForm: FormData_pg_class = null;
  let nspname: Ptr = null;
  let relname: Ptr = null;
  relTup = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (relTup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 4174, 'getRelationDescription')("cache lookup failed for relation %u", relid);
    }
    return;
  }
  relForm = FormData_pg_class.of(GETSTRUCT(relTup));
  // Qualify the name if not visible in search path
  if (RelationIsVisible(relid)) {
    nspname = null;
  } else {
    nspname = get_namespace_name(relForm.relnamespace);
  }
  relname = quote_qualified_identifier(nspname, relForm.relname.data);
  switch (relForm.relkind) {
    case RELKIND_RELATION:
    case RELKIND_PARTITIONED_TABLE:
      appendStringInfo(buffer, "table %s", relname);
      break;
    case RELKIND_INDEX:
    case RELKIND_PARTITIONED_INDEX:
      appendStringInfo(buffer, "index %s", relname);
      break;
    case RELKIND_SEQUENCE:
      appendStringInfo(buffer, "sequence %s", relname);
      break;
    case RELKIND_TOASTVALUE:
      appendStringInfo(buffer, "toast table %s", relname);
      break;
    case RELKIND_VIEW:
      appendStringInfo(buffer, "view %s", relname);
      break;
    case RELKIND_MATVIEW:
      appendStringInfo(buffer, "materialized view %s", relname);
      break;
    case RELKIND_COMPOSITE_TYPE:
      appendStringInfo(buffer, "composite type %s", relname);
      break;
    case RELKIND_FOREIGN_TABLE:
      appendStringInfo(buffer, "foreign table %s", relname);
      break;
    default:
      // shouldn't get here
      appendStringInfo(buffer, "relation %s", relname);
      break;
  }
  ReleaseSysCache(relTup);
}

/** subroutine for getObjectDescription: describe an operator family */
export function getOpFamilyDescription(buffer: StringInfoData, opfid: Oid, missing_ok: boolean): void {
  let opfTup: HeapTupleData = null;
  let opfForm: FormData_pg_opfamily = null;
  let amTup: HeapTupleData = null;
  let amForm: FormData_pg_am = null;
  let nspname: Ptr = null;
  opfTup = SearchSysCache1(OPFAMILYOID, ObjectIdGetDatum(opfid));
  if (opfTup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 4249, 'getOpFamilyDescription')("cache lookup failed for opfamily %u", opfid);
    }
    return;
  }
  opfForm = FormData_pg_opfamily.of(GETSTRUCT(opfTup));
  amTup = SearchSysCache1(AMOID, ObjectIdGetDatum(opfForm.opfmethod));
  if (amTup === null) {
    throw elog(21, $c, 4256, 'getOpFamilyDescription')("cache lookup failed for access method %u", opfForm.opfmethod);
  }
  amForm = FormData_pg_am.of(GETSTRUCT(amTup));
  // Qualify the name if not visible in search path
  if (OpfamilyIsVisible(opfid)) {
    nspname = null;
  } else {
    nspname = get_namespace_name(opfForm.opfnamespace);
  }
  appendStringInfo(buffer, "operator family %s for access method %s", quote_qualified_identifier(nspname, opfForm.opfname.data), amForm.amname.data);
  ReleaseSysCache(amTup);
  ReleaseSysCache(opfTup);
}

/** SQL-level callable version of getObjectDescription */
export function pg_describe_object(fcinfo: FunctionCallInfoBaseData): Datum {
  const classid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const objid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const objsubid: number = DatumGetInt32(fcinfo.args[2].value);
  let description: Ptr = null;
  // for "pinned" items in pg_depend, return null
  if (classid === 0 && objid === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  const address = new ObjectAddress();
  address.classId = classid;
  address.objectId = objid;
  address.objectSubId = objsubid;
  description = getObjectDescription(address, true);
  if (description === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return cstring_to_text(description) ?? 0;
}

/** SQL-level callable function to obtain object type + identity */
export function pg_identify_object(fcinfo: FunctionCallInfoBaseData): Datum {
  const classid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const objid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const objsubid: number = DatumGetInt32(fcinfo.args[2].value);
  let schema_oid: Oid = InvalidOid;
  let objname: Ptr = null;
  let objidentity: Ptr = null;
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  const address = new ObjectAddress();
  address.classId = classid;
  address.objectId = objid;
  address.objectSubId = objsubid;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 4326, 'pg_identify_object')("return type must be a row type");
  }
  if (is_objectclass_supported(address.classId)) {
    let objtup: HeapTupleData = null;
    const catalog: RelationData = table_open(address.classId, AccessShareLock);
    objtup = get_catalog_object_by_oid(catalog, get_object_attnum_oid(address.classId), address.objectId);
    if (objtup !== null) {
      const isnull = [false];
      let nspAttnum: AttrNumber = 0;
      let nameAttnum: AttrNumber = 0;
      nspAttnum = get_object_attnum_namespace(address.classId);
      if (nspAttnum !== InvalidAttrNumber) {
        schema_oid = DatumGetObjectId(heap_getattr(objtup, nspAttnum, catalog.rd_att, isnull));
        if (isnull[0]) {
          throw elog(21, $c, 4348, 'pg_identify_object')("invalid null namespace in object %u/%u/%d", address.classId, address.objectId, address.objectSubId);
        }
      }
      // We only return the object name if it can be used (together with
      // the schema name, if any) as a unique identifier.
      if (get_object_namensp_unique(address.classId)) {
        nameAttnum = get_object_attnum_name(address.classId);
        if (nameAttnum !== InvalidAttrNumber) {
          let nameDatum: Datum = 0;
          nameDatum = heap_getattr(objtup, nameAttnum, catalog.rd_att, isnull);
          if (isnull[0]) {
            throw elog(21, $c, 4366, 'pg_identify_object')("invalid null name in object %u/%u/%d", address.classId, address.objectId, address.objectSubId);
          }
          objname = quote_identifier(DatumGetName(nameDatum).data);
        }
      }
    }
    table_close(catalog, AccessShareLock);
  }
  const values = newArray<Datum>(4, 0);
  // object type, which can never be NULL
  values[0] = cstring_to_text(getObjectTypeDescription(address, true)) ?? 0;
  const nulls = newArray(4, false);
  nulls[0] = false;
  // Before doing anything, extract the object identity.  If the identity
  // could not be found, set all the fields except the object type to NULL.
  objidentity = getObjectIdentity(address, true);
  // schema name
  nulls[1] = true;
  if (schema_oid !== 0 && objidentity !== null) {
    const nspname: Ptr = get_namespace_name(schema_oid);
    // The schema may have been dropped concurrently; report it as NULL
    if (nspname !== null) {
      values[1] = cstring_to_text(quote_identifier(nspname)) ?? 0;
      nulls[1] = false;
    }
  }
  // object name
  if (objname !== null && objidentity !== null) {
    values[2] = cstring_to_text(objname) ?? 0;
    nulls[2] = false;
  } else {
    nulls[2] = true;
  }
  // object identity
  if (objidentity) {
    values[3] = cstring_to_text(objidentity) ?? 0;
    nulls[3] = false;
  } else {
    nulls[3] = true;
  }
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

/** SQL-level callable function to obtain object type + identity */
export function pg_identify_object_as_address(fcinfo: FunctionCallInfoBaseData): Datum {
  const classid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const objid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const objsubid: number = DatumGetInt32(fcinfo.args[2].value);
  let identity: Ptr = null;
  const names = [null] as Arr<List>;
  const args = [null] as Arr<List>;
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  const address = new ObjectAddress();
  address.classId = classid;
  address.objectId = objid;
  address.objectSubId = objsubid;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 4446, 'pg_identify_object_as_address')("return type must be a row type");
  }
  const values = newArray<Datum>(3, 0);
  // object type, which can never be NULL
  values[0] = cstring_to_text(getObjectTypeDescription(address, true)) ?? 0;
  const nulls = newArray(3, false);
  nulls[0] = false;
  // object identity
  identity = getObjectIdentityParts(address, names, args, true);
  if (identity === null) {
    nulls[1] = true;
    nulls[2] = true;
  } else {
    pfree(identity);
    // object_names
    if (names[0] !== null) {
      values[1] = strlist_to_textarray(names[0]) ?? 0;
    } else {
      values[1] = construct_empty_array(25) ?? 0;
    }
    nulls[1] = false;
    // object_args
    if (args[0]) {
      values[2] = strlist_to_textarray(args[0]) ?? 0;
    } else {
      values[2] = construct_empty_array(25) ?? 0;
    }
    nulls[2] = false;
  }
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

/**
 * SQL-level callable function to obtain the ACL of a specified object, given
 * its catalog OID, object OID and sub-object ID.
 */
export function pg_get_acl(fcinfo: FunctionCallInfoBaseData): Datum {
  const classId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const objectId: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const objsubid: number = DatumGetInt32(fcinfo.args[2].value);
  let catalogId: Oid = 0;
  let Anum_acl: AttrNumber = 0;
  let datum: Datum = 0;
  const isnull = [false];
  let tup: HeapTupleData = null;
  // for "pinned" items in pg_depend, return null
  if (classId === 0 && objectId === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  // for large objects, the catalog to look at is pg_largeobject_metadata
  catalogId = classId === LargeObjectRelationId ? LargeObjectMetadataRelationId : classId;
  Anum_acl = get_object_attnum_acl(catalogId);
  // return NULL if no ACL field for this catalog
  if (Anum_acl === InvalidAttrNumber) {
    fcinfo.isnull = true;
    return 0;
  }
  // If dealing with a relation's attribute (objsubid is set), the ACL is
  // retrieved from pg_attribute.
  if (classId === RelationRelationId && objsubid !== 0) {
    const attnum: AttrNumber = toInt16(objsubid);
    tup = SearchSysCacheCopyAttNum(objectId, attnum);
    if (tup === null) {
      fcinfo.isnull = true;
      return 0;
    }
    datum = SysCacheGetAttr(ATTNUM, tup, Anum_pg_attribute_attacl, isnull);
  } else {
    let rel: RelationData = null;
    rel = table_open(catalogId, AccessShareLock);
    tup = get_catalog_object_by_oid(rel, get_object_attnum_oid(catalogId), objectId);
    if (tup === null) {
      table_close(rel, AccessShareLock);
      fcinfo.isnull = true;
      return 0;
    }
    datum = heap_getattr(tup, Anum_acl, rel.rd_att, isnull);
    table_close(rel, AccessShareLock);
  }
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return datum;
}

/**
 * Return a palloc'ed string that describes the type of object that the
 * passed address is for.
 *
 * Keep ObjectTypeMap in sync with this.
 */
export function getObjectTypeDescription(object: ObjectAddress, missing_ok: boolean): Ptr {
  const buffer = new StringInfoData();
  initStringInfo(buffer);
  switch (object.classId) {
    case RelationRelationId:
      getRelationTypeDescription(buffer, object.objectId, object.objectSubId, missing_ok);
      break;
    case ProcedureRelationId:
      getProcedureTypeDescription(buffer, object.objectId, missing_ok);
      break;
    case TypeRelationId:
      appendStringInfoString(buffer, $("type"));
      break;
    case CastRelationId:
      appendStringInfoString(buffer, $("cast"));
      break;
    case CollationRelationId:
      appendStringInfoString(buffer, $("collation"));
      break;
    case ConstraintRelationId:
      getConstraintTypeDescription(buffer, object.objectId, missing_ok);
      break;
    case ConversionRelationId:
      appendStringInfoString(buffer, $("conversion"));
      break;
    case AttrDefaultRelationId:
      appendStringInfoString(buffer, $("default value"));
      break;
    case LanguageRelationId:
      appendStringInfoString(buffer, $("language"));
      break;
    case LargeObjectRelationId:
      appendStringInfoString(buffer, $("large object"));
      break;
    case OperatorRelationId:
      appendStringInfoString(buffer, $("operator"));
      break;
    case OperatorClassRelationId:
      appendStringInfoString(buffer, $("operator class"));
      break;
    case OperatorFamilyRelationId:
      appendStringInfoString(buffer, $("operator family"));
      break;
    case AccessMethodRelationId:
      appendStringInfoString(buffer, $("access method"));
      break;
    case AccessMethodOperatorRelationId:
      appendStringInfoString(buffer, $("operator of access method"));
      break;
    case AccessMethodProcedureRelationId:
      appendStringInfoString(buffer, $("function of access method"));
      break;
    case RewriteRelationId:
      appendStringInfoString(buffer, $("rule"));
      break;
    case TriggerRelationId:
      appendStringInfoString(buffer, $("trigger"));
      break;
    case NamespaceRelationId:
      appendStringInfoString(buffer, $("schema"));
      break;
    case StatisticExtRelationId:
      appendStringInfoString(buffer, $("statistics object"));
      break;
    case TSParserRelationId:
      appendStringInfoString(buffer, $("text search parser"));
      break;
    case TSDictionaryRelationId:
      appendStringInfoString(buffer, $("text search dictionary"));
      break;
    case TSTemplateRelationId:
      appendStringInfoString(buffer, $("text search template"));
      break;
    case TSConfigRelationId:
      appendStringInfoString(buffer, $("text search configuration"));
      break;
    case AuthIdRelationId:
      appendStringInfoString(buffer, $("role"));
      break;
    case AuthMemRelationId:
      appendStringInfoString(buffer, $("role membership"));
      break;
    case DatabaseRelationId:
      appendStringInfoString(buffer, $("database"));
      break;
    case TableSpaceRelationId:
      appendStringInfoString(buffer, $("tablespace"));
      break;
    case ForeignDataWrapperRelationId:
      appendStringInfoString(buffer, $("foreign-data wrapper"));
      break;
    case ForeignServerRelationId:
      appendStringInfoString(buffer, $("server"));
      break;
    case UserMappingRelationId:
      appendStringInfoString(buffer, $("user mapping"));
      break;
    case DefaultAclRelationId:
      appendStringInfoString(buffer, $("default acl"));
      break;
    case ExtensionRelationId:
      appendStringInfoString(buffer, $("extension"));
      break;
    case EventTriggerRelationId:
      appendStringInfoString(buffer, $("event trigger"));
      break;
    case ParameterAclRelationId:
      appendStringInfoString(buffer, $("parameter ACL"));
      break;
    case PolicyRelationId:
      appendStringInfoString(buffer, $("policy"));
      break;
    case PublicationRelationId:
      appendStringInfoString(buffer, $("publication"));
      break;
    case PublicationNamespaceRelationId:
      appendStringInfoString(buffer, $("publication namespace"));
      break;
    case PublicationRelRelationId:
      getPublicationRelationTypeDescription(buffer, object.objectId, missing_ok);
      break;
    case SubscriptionRelationId:
      appendStringInfoString(buffer, $("subscription"));
      break;
    case TransformRelationId:
      appendStringInfoString(buffer, $("transform"));
      break;
    default:
      throw elog(21, $c, 4737, 'getObjectTypeDescription')("unsupported object class: %u", object.classId);
  }
  // the result can never be empty
  return buffer.data;
}

/** subroutine for getObjectTypeDescription: describe a relation type */
export function getRelationTypeDescription(buffer: StringInfoData, relid: Oid, objectSubId: number, missing_ok: boolean): void {
  let relTup: HeapTupleData = null;
  let relForm: FormData_pg_class = null;
  relTup = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (relTup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 4761, 'getRelationTypeDescription')("cache lookup failed for relation %u", relid);
    }
    // fallback to "relation" for an undefined object
    appendStringInfoString(buffer, $("relation"));
    return;
  }
  relForm = FormData_pg_class.of(GETSTRUCT(relTup));
  switch (relForm.relkind) {
    case RELKIND_RELATION:
    case RELKIND_PARTITIONED_TABLE:
      appendStringInfoString(buffer, $("table"));
      break;
    case RELKIND_INDEX:
    case RELKIND_PARTITIONED_INDEX:
      appendStringInfoString(buffer, $("index"));
      break;
    case RELKIND_SEQUENCE:
      appendStringInfoString(buffer, $("sequence"));
      break;
    case RELKIND_TOASTVALUE:
      appendStringInfoString(buffer, $("toast table"));
      break;
    case RELKIND_VIEW:
      appendStringInfoString(buffer, $("view"));
      break;
    case RELKIND_MATVIEW:
      appendStringInfoString(buffer, $("materialized view"));
      break;
    case RELKIND_COMPOSITE_TYPE:
      appendStringInfoString(buffer, $("composite type"));
      break;
    case RELKIND_FOREIGN_TABLE:
      appendStringInfoString(buffer, $("foreign table"));
      break;
    default:
      // shouldn't get here
      appendStringInfoString(buffer, $("relation"));
      break;
  }
  if (objectSubId !== 0) {
    appendStringInfoString(buffer, $(" column"));
  }
  ReleaseSysCache(relTup);
}

/** subroutine for getObjectTypeDescription: describe a constraint type */
export function getConstraintTypeDescription(buffer: StringInfoData, constroid: Oid, missing_ok: boolean): void {
  let constrRel: RelationData = null;
  let constrTup: HeapTupleData = null;
  let constrForm: FormData_pg_constraint = null;
  constrRel = table_open(ConstraintRelationId, AccessShareLock);
  constrTup = get_catalog_object_by_oid(constrRel, Anum_pg_constraint_oid, constroid);
  if (constrTup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 4825, 'getConstraintTypeDescription')("cache lookup failed for constraint %u", constroid);
    }
    table_close(constrRel, AccessShareLock);
    // fallback to "constraint" for an undefined object
    appendStringInfoString(buffer, $("constraint"));
    return;
  }
  constrForm = FormData_pg_constraint.of(GETSTRUCT(constrTup));
  if (constrForm.conrelid !== 0) {
    appendStringInfoString(buffer, $("table constraint"));
  } else if (constrForm.contypid !== 0) {
    appendStringInfoString(buffer, $("domain constraint"));
  } else {
    throw elog(21, $c, 4841, 'getConstraintTypeDescription')("invalid constraint %u", constrForm.oid);
  }
  table_close(constrRel, AccessShareLock);
}

/** subroutine for getObjectTypeDescription: describe a procedure type */
export function getProcedureTypeDescription(buffer: StringInfoData, procid: Oid, missing_ok: boolean): void {
  let procTup: HeapTupleData = null;
  let procForm: FormData_pg_proc = null;
  procTup = SearchSysCache1(PROCOID, ObjectIdGetDatum(procid));
  if (procTup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 4861, 'getProcedureTypeDescription')("cache lookup failed for procedure %u", procid);
    }
    // fallback to "procedure" for an undefined object
    appendStringInfoString(buffer, $("routine"));
    return;
  }
  procForm = FormData_pg_proc.of(GETSTRUCT(procTup));
  if (procForm.prokind === PROKIND_AGGREGATE) {
    appendStringInfoString(buffer, $("aggregate"));
  } else if (procForm.prokind === PROKIND_PROCEDURE) {
    appendStringInfoString(buffer, $("procedure"));
  } else {
    // function or window function
    appendStringInfoString(buffer, $("function"));
  }
  ReleaseSysCache(procTup);
}

/**
 * subroutine for getObjectTypeDescription: describe a publication relation
 *
 * Appends "publication excluded relation" for EXCEPT entries, or
 * "publication relation" for published relations, to buffer.
 */
export function getPublicationRelationTypeDescription(buffer: StringInfoData, pubreloid: Oid, missing_ok: boolean): void {
  let tup: HeapTupleData = null;
  let prform: FormData_pg_publication_rel = null;
  tup = SearchSysCache1(PUBLICATIONREL, ObjectIdGetDatum(pubreloid));
  if (tup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 4896, 'getPublicationRelationTypeDescription')("cache lookup failed for publication table %u", pubreloid);
    }
    // fallback to "publication relation" for an undefined object
    appendStringInfoString(buffer, $("publication relation"));
    return;
  }
  prform = FormData_pg_publication_rel.of(GETSTRUCT(tup));
  if (prform.prexcept) {
    appendStringInfoString(buffer, $("publication excluded relation"));
  } else {
    appendStringInfoString(buffer, $("publication relation"));
  }
  ReleaseSysCache(tup);
}

/**
 * Obtain a given object's identity, as a palloc'ed string.
 *
 * This is for machine consumption, so it's not translated.  All elements are
 * schema-qualified when appropriate.  Returns NULL if the object could not
 * be found.
 */
export function getObjectIdentity(object: ObjectAddress, missing_ok: boolean): Ptr {
  return getObjectIdentityParts(object, null, null, missing_ok);
}

/**
 * As above, but more detailed.
 *
 * There are two sets of return values: the identity itself as a palloc'd
 * string is returned.  objname and objargs, if not NULL, are output parameters
 * that receive lists of C-strings that are useful to give back to
 * get_object_address() to reconstruct the ObjectAddress.  Returns NULL if
 * the object could not be found.
 */
export function getObjectIdentityParts(object: ObjectAddress, objname: Arr<List>, objargs: Arr<List>, missing_ok: boolean): Ptr {
  const buffer = new StringInfoData();
  initStringInfo(buffer);
  // Make sure that both objname and objargs were passed, or none was; and
  // initialize them to empty lists.  For objname this is useless because it
  // will be initialized in all cases inside the switch; but we do it anyway
  // so that we can test below that no branch leaves it unset.
  if (objname) {
    objname[0] = null;
    objargs[0] = null;
  }
  switch (object.classId) {
    case RelationRelationId:
      {
        let attr: Ptr = null;
        // Check for the attribute first, so as if it is missing we
        // can skip the entire relation description.
        if (object.objectSubId !== 0) {
          attr = get_attname(object.objectId, toInt16(object.objectSubId), missing_ok);
          if (missing_ok && attr === null) {
            break;
          }
        }
        getRelationIdentity(buffer, object.objectId, objname, missing_ok);
        if (objname !== null && objname[0] === null) {
          break;
        }
        if (attr) {
          appendStringInfo(buffer, ".%s", quote_identifier(attr));
          if (objname) {
            objname[0] = lappend(objname[0], attr);
          }
        }
      }
      break;
    case ProcedureRelationId:
      {
        const flags: number = FORMAT_PROC_FORCE_QUALIFY | FORMAT_PROC_INVALID_AS_NULL;
        const proname: Ptr = format_procedure_extended(object.objectId, flags);
        if (proname === null) {
          break;
        }
        appendStringInfoString(buffer, proname);
        if (objname) {
          format_procedure_parts(object.objectId, objname, objargs, missing_ok);
        }
        break;
      }
    case TypeRelationId:
      {
        const flags: number = FORMAT_TYPE_INVALID_AS_NULL | FORMAT_TYPE_FORCE_QUALIFY;
        let typeout: Ptr = null;
        typeout = format_type_extended(object.objectId, -1, flags);
        if (typeout === null) {
          break;
        }
        appendStringInfoString(buffer, typeout);
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(typeout));
        }
      }
      break;
    case CastRelationId:
      {
        let castRel: RelationData = null;
        let tup: HeapTupleData = null;
        let castForm: FormData_pg_cast = null;
        castRel = table_open(CastRelationId, AccessShareLock);
        tup = get_catalog_object_by_oid(castRel, Anum_pg_cast_oid, object.objectId);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5039, 'getObjectIdentityParts')("could not find tuple for cast %u", object.objectId);
          }
          table_close(castRel, AccessShareLock);
          break;
        }
        castForm = FormData_pg_cast.of(GETSTRUCT(tup));
        appendStringInfo(buffer, "(%s AS %s)", format_type_be_qualified(castForm.castsource), format_type_be_qualified(castForm.casttarget));
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(format_type_be_qualified(castForm.castsource)));
          objargs[0] = list_make1_impl(T_List, list_make_ptr_cell(format_type_be_qualified(castForm.casttarget)));
        }
        table_close(castRel, AccessShareLock);
        break;
      }
    case CollationRelationId:
      {
        let collTup: HeapTupleData = null;
        let coll: FormData_pg_collation = null;
        let schema: Ptr = null;
        collTup = SearchSysCache1(COLLOID, ObjectIdGetDatum(object.objectId));
        if (collTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5073, 'getObjectIdentityParts')("cache lookup failed for collation %u", object.objectId);
          }
          break;
        }
        coll = FormData_pg_collation.of(GETSTRUCT(collTup));
        schema = get_namespace_name_or_temp(coll.collnamespace);
        appendStringInfoString(buffer, quote_qualified_identifier(schema, coll.collname.data));
        if (objname) {
          objname[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(coll.collname.data)));
        }
        ReleaseSysCache(collTup);
        break;
      }
    case ConstraintRelationId:
      {
        let conTup: HeapTupleData = null;
        let con: FormData_pg_constraint = null;
        conTup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(object.objectId));
        if (conTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5099, 'getObjectIdentityParts')("cache lookup failed for constraint %u", object.objectId);
          }
          break;
        }
        con = FormData_pg_constraint.of(GETSTRUCT(conTup));
        if (con.conrelid !== 0) {
          appendStringInfo(buffer, "%s on ", quote_identifier(con.conname.data));
          getRelationIdentity(buffer, con.conrelid, objname, false);
          if (objname) {
            objname[0] = lappend(objname[0], pstrdup(con.conname.data));
          }
        } else {
          const domain = new ObjectAddress();
          domain.classId = TypeRelationId;
          domain.objectId = con.contypid;
          domain.objectSubId = 0;
          appendStringInfo(buffer, "%s on %s", quote_identifier(con.conname.data), getObjectIdentityParts(domain, objname, objargs, false));
          if (objname) {
            objargs[0] = lappend(objargs[0], pstrdup(con.conname.data));
          }
        }
        ReleaseSysCache(conTup);
        break;
      }
    case ConversionRelationId:
      {
        let conTup: HeapTupleData = null;
        let conForm: FormData_pg_conversion = null;
        let schema: Ptr = null;
        conTup = SearchSysCache1(CONVOID, ObjectIdGetDatum(object.objectId));
        if (conTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5147, 'getObjectIdentityParts')("cache lookup failed for conversion %u", object.objectId);
          }
          break;
        }
        conForm = FormData_pg_conversion.of(GETSTRUCT(conTup));
        schema = get_namespace_name_or_temp(conForm.connamespace);
        appendStringInfoString(buffer, quote_qualified_identifier(schema, conForm.conname.data));
        if (objname) {
          objname[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(conForm.conname.data)));
        }
        ReleaseSysCache(conTup);
        break;
      }
    case AttrDefaultRelationId:
      {
        let colobject = new ObjectAddress();
        assignAs(ObjectAddress, colobject, GetAttrDefaultColumnAddress(object.objectId));
        if (colobject.objectId === 0) {
          if (!missing_ok) {
            throw elog(21, $c, 5172, 'getObjectIdentityParts')("could not find tuple for attrdef %u", object.objectId);
          }
          break;
        }
        appendStringInfo(buffer, "for %s", getObjectIdentityParts(colobject, objname, objargs, false));
        break;
      }
    case LanguageRelationId:
      {
        let langTup: HeapTupleData = null;
        let langForm: FormData_pg_language = null;
        langTup = SearchSysCache1(LANGOID, ObjectIdGetDatum(object.objectId));
        if (langTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5194, 'getObjectIdentityParts')("cache lookup failed for language %u", object.objectId);
          }
          break;
        }
        langForm = FormData_pg_language.of(GETSTRUCT(langTup));
        appendStringInfoString(buffer, quote_identifier(langForm.lanname.data));
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(pstrdup(langForm.lanname.data)));
        }
        ReleaseSysCache(langTup);
        break;
      }
    case LargeObjectRelationId:
      if (!LargeObjectExists(object.objectId)) {
        break;
      }
      appendStringInfo(buffer, "%u", object.objectId);
      if (objname) {
        objname[0] = list_make1_impl(T_List, list_make_ptr_cell(psprintf("%u", object.objectId)));
      }
      break;
    case OperatorRelationId:
      {
        const flags: number = FORMAT_OPERATOR_FORCE_QUALIFY | FORMAT_OPERATOR_INVALID_AS_NULL;
        const oprname: Ptr = format_operator_extended(object.objectId, flags);
        if (oprname === null) {
          break;
        }
        appendStringInfoString(buffer, oprname);
        if (objname) {
          format_operator_parts(object.objectId, objname, objargs, missing_ok);
        }
        break;
      }
    case OperatorClassRelationId:
      {
        let opcTup: HeapTupleData = null;
        let opcForm: FormData_pg_opclass = null;
        let amTup: HeapTupleData = null;
        let amForm: FormData_pg_am = null;
        let schema: Ptr = null;
        opcTup = SearchSysCache1(CLAOID, ObjectIdGetDatum(object.objectId));
        if (opcTup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5244, 'getObjectIdentityParts')("cache lookup failed for opclass %u", object.objectId);
          }
          break;
        }
        opcForm = FormData_pg_opclass.of(GETSTRUCT(opcTup));
        schema = get_namespace_name_or_temp(opcForm.opcnamespace);
        amTup = SearchSysCache1(AMOID, ObjectIdGetDatum(opcForm.opcmethod));
        if (amTup === null) {
          throw elog(21, $c, 5254, 'getObjectIdentityParts')("cache lookup failed for access method %u", opcForm.opcmethod);
        }
        amForm = FormData_pg_am.of(GETSTRUCT(amTup));
        appendStringInfo(buffer, "%s USING %s", quote_qualified_identifier(schema, opcForm.opcname.data), quote_identifier(amForm.amname.data));
        if (objname) {
          objname[0] = list_make3_impl(T_List, list_make_ptr_cell(pstrdup(amForm.amname.data)), list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(opcForm.opcname.data)));
        }
        ReleaseSysCache(amTup);
        ReleaseSysCache(opcTup);
        break;
      }
    case OperatorFamilyRelationId:
      getOpFamilyIdentity(buffer, object.objectId, objname, missing_ok);
      break;
    case AccessMethodRelationId:
      {
        let amname: Ptr = null;
        amname = get_am_name(object.objectId);
        if (amname === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5285, 'getObjectIdentityParts')("cache lookup failed for access method %u", object.objectId);
          }
          break;
        }
        appendStringInfoString(buffer, quote_identifier(amname));
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(amname));
        }
      }
      break;
    case AccessMethodOperatorRelationId:
      {
        let amopDesc: RelationData = null;
        let tup: HeapTupleData = null;
        let amscan: SysScanDescData = null;
        let amopForm: FormData_pg_amop = null;
        let ltype: Ptr = null;
        let rtype: Ptr = null;
        amopDesc = table_open(AccessMethodOperatorRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_amop_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        amscan = systable_beginscan(amopDesc, AccessMethodOperatorOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(amscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5322, 'getObjectIdentityParts')("could not find tuple for amop entry %u", object.objectId);
          }
          systable_endscan(amscan);
          table_close(amopDesc, AccessShareLock);
          break;
        }
        amopForm = FormData_pg_amop.of(GETSTRUCT(tup));
        const opfam = new StringInfoData();
        initStringInfo(opfam);
        getOpFamilyIdentity(opfam, amopForm.amopfamily, objname, false);
        ltype = format_type_be_qualified(amopForm.amoplefttype);
        rtype = format_type_be_qualified(amopForm.amoprighttype);
        if (objname) {
          objname[0] = lappend(objname[0], psprintf("%d", amopForm.amopstrategy));
          objargs[0] = list_make2_impl(T_List, list_make_ptr_cell(ltype), list_make_ptr_cell(rtype));
        }
        appendStringInfo(buffer, "operator %d (%s, %s) of %s", amopForm.amopstrategy, ltype, rtype, opfam.data);
        pfree(opfam.data);
        systable_endscan(amscan);
        table_close(amopDesc, AccessShareLock);
        break;
      }
    case AccessMethodProcedureRelationId:
      {
        let amprocDesc: RelationData = null;
        let amscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let amprocForm: FormData_pg_amproc = null;
        let ltype: Ptr = null;
        let rtype: Ptr = null;
        amprocDesc = table_open(AccessMethodProcedureRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_amproc_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        amscan = systable_beginscan(amprocDesc, AccessMethodProcedureOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(amscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5384, 'getObjectIdentityParts')("could not find tuple for amproc entry %u", object.objectId);
          }
          systable_endscan(amscan);
          table_close(amprocDesc, AccessShareLock);
          break;
        }
        amprocForm = FormData_pg_amproc.of(GETSTRUCT(tup));
        const opfam = new StringInfoData();
        initStringInfo(opfam);
        getOpFamilyIdentity(opfam, amprocForm.amprocfamily, objname, false);
        ltype = format_type_be_qualified(amprocForm.amproclefttype);
        rtype = format_type_be_qualified(amprocForm.amprocrighttype);
        if (objname) {
          objname[0] = lappend(objname[0], psprintf("%d", amprocForm.amprocnum));
          objargs[0] = list_make2_impl(T_List, list_make_ptr_cell(ltype), list_make_ptr_cell(rtype));
        }
        appendStringInfo(buffer, "function %d (%s, %s) of %s", amprocForm.amprocnum, ltype, rtype, opfam.data);
        pfree(opfam.data);
        systable_endscan(amscan);
        table_close(amprocDesc, AccessShareLock);
        break;
      }
    case RewriteRelationId:
      {
        let ruleDesc: RelationData = null;
        let tup: HeapTupleData = null;
        let rule_: FormData_pg_rewrite = null;
        ruleDesc = table_open(RewriteRelationId, AccessShareLock);
        tup = get_catalog_object_by_oid(ruleDesc, Anum_pg_rewrite_oid, object.objectId);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5433, 'getObjectIdentityParts')("could not find tuple for rule %u", object.objectId);
          }
          table_close(ruleDesc, AccessShareLock);
          break;
        }
        rule_ = FormData_pg_rewrite.of(GETSTRUCT(tup));
        appendStringInfo(buffer, "%s on ", quote_identifier(rule_.rulename.data));
        getRelationIdentity(buffer, rule_.ev_class, objname, false);
        if (objname) {
          objname[0] = lappend(objname[0], pstrdup(rule_.rulename.data));
        }
        table_close(ruleDesc, AccessShareLock);
        break;
      }
    case TriggerRelationId:
      {
        let trigDesc: RelationData = null;
        let tup: HeapTupleData = null;
        let trig: FormData_pg_trigger = null;
        trigDesc = table_open(TriggerRelationId, AccessShareLock);
        tup = get_catalog_object_by_oid(trigDesc, Anum_pg_trigger_oid, object.objectId);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5466, 'getObjectIdentityParts')("could not find tuple for trigger %u", object.objectId);
          }
          table_close(trigDesc, AccessShareLock);
          break;
        }
        trig = FormData_pg_trigger.of(GETSTRUCT(tup));
        appendStringInfo(buffer, "%s on ", quote_identifier(trig.tgname.data));
        getRelationIdentity(buffer, trig.tgrelid, objname, false);
        if (objname) {
          objname[0] = lappend(objname[0], pstrdup(trig.tgname.data));
        }
        table_close(trigDesc, AccessShareLock);
        break;
      }
    case NamespaceRelationId:
      {
        let nspname: Ptr = null;
        nspname = get_namespace_name_or_temp(object.objectId);
        if (nspname === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5493, 'getObjectIdentityParts')("cache lookup failed for namespace %u", object.objectId);
          }
          break;
        }
        appendStringInfoString(buffer, quote_identifier(nspname));
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(nspname));
        }
        break;
      }
    case StatisticExtRelationId:
      {
        let tup: HeapTupleData = null;
        let formStatistic: FormData_pg_statistic_ext = null;
        let schema: Ptr = null;
        tup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5515, 'getObjectIdentityParts')("cache lookup failed for statistics object %u", object.objectId);
          }
          break;
        }
        formStatistic = FormData_pg_statistic_ext.of(GETSTRUCT(tup));
        schema = get_namespace_name_or_temp(formStatistic.stxnamespace);
        appendStringInfoString(buffer, quote_qualified_identifier(schema, formStatistic.stxname.data));
        if (objname) {
          objname[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(formStatistic.stxname.data)));
        }
        ReleaseSysCache(tup);
      }
      break;
    case TSParserRelationId:
      {
        let tup: HeapTupleData = null;
        let formParser: FormData_pg_ts_parser = null;
        let schema: Ptr = null;
        tup = SearchSysCache1(TSPARSEROID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5542, 'getObjectIdentityParts')("cache lookup failed for text search parser %u", object.objectId);
          }
          break;
        }
        formParser = FormData_pg_ts_parser.of(GETSTRUCT(tup));
        schema = get_namespace_name_or_temp(formParser.prsnamespace);
        appendStringInfoString(buffer, quote_qualified_identifier(schema, formParser.prsname.data));
        if (objname) {
          objname[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(formParser.prsname.data)));
        }
        ReleaseSysCache(tup);
        break;
      }
    case TSDictionaryRelationId:
      {
        let tup: HeapTupleData = null;
        let formDict: FormData_pg_ts_dict = null;
        let schema: Ptr = null;
        tup = SearchSysCache1(TSDICTOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5569, 'getObjectIdentityParts')("cache lookup failed for text search dictionary %u", object.objectId);
          }
          break;
        }
        formDict = FormData_pg_ts_dict.of(GETSTRUCT(tup));
        schema = get_namespace_name_or_temp(formDict.dictnamespace);
        appendStringInfoString(buffer, quote_qualified_identifier(schema, formDict.dictname.data));
        if (objname) {
          objname[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(formDict.dictname.data)));
        }
        ReleaseSysCache(tup);
        break;
      }
    case TSTemplateRelationId:
      {
        let tup: HeapTupleData = null;
        let formTmpl: FormData_pg_ts_template = null;
        let schema: Ptr = null;
        tup = SearchSysCache1(TSTEMPLATEOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5596, 'getObjectIdentityParts')("cache lookup failed for text search template %u", object.objectId);
          }
          break;
        }
        formTmpl = FormData_pg_ts_template.of(GETSTRUCT(tup));
        schema = get_namespace_name_or_temp(formTmpl.tmplnamespace);
        appendStringInfoString(buffer, quote_qualified_identifier(schema, formTmpl.tmplname.data));
        if (objname) {
          objname[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(formTmpl.tmplname.data)));
        }
        ReleaseSysCache(tup);
        break;
      }
    case TSConfigRelationId:
      {
        let tup: HeapTupleData = null;
        let formCfg: FormData_pg_ts_config = null;
        let schema: Ptr = null;
        tup = SearchSysCache1(TSCONFIGOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5623, 'getObjectIdentityParts')("cache lookup failed for text search configuration %u", object.objectId);
          }
          break;
        }
        formCfg = FormData_pg_ts_config.of(GETSTRUCT(tup));
        schema = get_namespace_name_or_temp(formCfg.cfgnamespace);
        appendStringInfoString(buffer, quote_qualified_identifier(schema, formCfg.cfgname.data));
        if (objname) {
          objname[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(formCfg.cfgname.data)));
        }
        ReleaseSysCache(tup);
        break;
      }
    case AuthIdRelationId:
      {
        let username: Ptr = null;
        username = GetUserNameFromId(object.objectId, missing_ok);
        if (username === null) {
          break;
        }
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(username));
        }
        appendStringInfoString(buffer, quote_identifier(username));
        break;
      }
    case AuthMemRelationId:
      {
        let authMemDesc: RelationData = null;
        let amscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let amForm: FormData_pg_auth_members = null;
        authMemDesc = table_open(AuthMemRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_auth_members_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        amscan = systable_beginscan(authMemDesc, AuthMemOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(amscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5677, 'getObjectIdentityParts')("could not find tuple for pg_auth_members entry %u", object.objectId);
          }
          systable_endscan(amscan);
          table_close(authMemDesc, AccessShareLock);
          break;
        }
        amForm = FormData_pg_auth_members.of(GETSTRUCT(tup));
        appendStringInfo(buffer, "membership of role %s in role %s", GetUserNameFromId(amForm.member, false), GetUserNameFromId(amForm.roleid, false));
        systable_endscan(amscan);
        table_close(authMemDesc, AccessShareLock);
        break;
      }
    case DatabaseRelationId:
      {
        let datname: Ptr = null;
        datname = get_database_name(object.objectId);
        if (datname === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5704, 'getObjectIdentityParts')("cache lookup failed for database %u", object.objectId);
          }
          break;
        }
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(datname));
        }
        appendStringInfoString(buffer, quote_identifier(datname));
        break;
      }
    case TableSpaceRelationId:
      {
        let tblspace: Ptr = null;
        tblspace = get_tablespace_name(object.objectId);
        if (tblspace === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5723, 'getObjectIdentityParts')("cache lookup failed for tablespace %u", object.objectId);
          }
          break;
        }
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(tblspace));
        }
        appendStringInfoString(buffer, quote_identifier(tblspace));
        break;
      }
    case ForeignDataWrapperRelationId:
      {
        let fdw: ForeignDataWrapper = null;
        fdw = GetForeignDataWrapperExtended(object.objectId, +missing_ok);
        if (fdw) {
          appendStringInfoString(buffer, quote_identifier(fdw.fdwname));
          if (objname) {
            objname[0] = list_make1_impl(T_List, list_make_ptr_cell(pstrdup(fdw.fdwname)));
          }
        }
        break;
      }
    case ForeignServerRelationId:
      {
        let srv: ForeignServer = null;
        srv = GetForeignServerExtended(object.objectId, +missing_ok);
        if (srv) {
          appendStringInfoString(buffer, quote_identifier(srv.servername));
          if (objname) {
            objname[0] = list_make1_impl(T_List, list_make_ptr_cell(pstrdup(srv.servername)));
          }
        }
        break;
      }
    case UserMappingRelationId:
      {
        let tup: HeapTupleData = null;
        let useid: Oid = 0;
        let umform: FormData_pg_user_mapping = null;
        let srv: ForeignServer = null;
        let usename: Ptr = null;
        tup = SearchSysCache1(USERMAPPINGOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5778, 'getObjectIdentityParts')("cache lookup failed for user mapping %u", object.objectId);
          }
          break;
        }
        umform = FormData_pg_user_mapping.of(GETSTRUCT(tup));
        useid = umform.umuser;
        srv = GetForeignServer(umform.umserver);
        ReleaseSysCache(tup);
        if (useid !== 0) {
          usename = GetUserNameFromId(useid, false);
        } else {
          usename = $("public");
        }
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(pstrdup(usename)));
          objargs[0] = list_make1_impl(T_List, list_make_ptr_cell(pstrdup(srv.servername)));
        }
        appendStringInfo(buffer, "%s on server %s", quote_identifier(usename), srv.servername);
        break;
      }
    case DefaultAclRelationId:
      {
        let defaclrel: RelationData = null;
        let rcscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        let defacl: FormData_pg_default_acl = null;
        let schema: Ptr = null;
        let username: Ptr = null;
        defaclrel = table_open(DefaultAclRelationId, AccessShareLock);
        const skey = allocArray(ScanKeyData, 1);
        ScanKeyInit(skey[0], Anum_pg_default_acl_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
        rcscan = systable_beginscan(defaclrel, DefaultAclOidIndexId, true, null, 1, firstOf(skey));
        tup = systable_getnext(rcscan);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5830, 'getObjectIdentityParts')("could not find tuple for default ACL %u", object.objectId);
          }
          systable_endscan(rcscan);
          table_close(defaclrel, AccessShareLock);
          break;
        }
        defacl = FormData_pg_default_acl.of(GETSTRUCT(tup));
        username = GetUserNameFromId(defacl.defaclrole, false);
        appendStringInfo(buffer, "for role %s", quote_identifier(username));
        if (defacl.defaclnamespace !== 0) {
          schema = get_namespace_name_or_temp(defacl.defaclnamespace);
          appendStringInfo(buffer, " in schema %s", quote_identifier(schema));
        } else {
          schema = null;
        }
        switch (defacl.defaclobjtype) {
          case DEFACLOBJ_RELATION:
            appendStringInfoString(buffer, $(" on tables"));
            break;
          case DEFACLOBJ_SEQUENCE:
            appendStringInfoString(buffer, $(" on sequences"));
            break;
          case DEFACLOBJ_FUNCTION:
            appendStringInfoString(buffer, $(" on functions"));
            break;
          case DEFACLOBJ_TYPE:
            appendStringInfoString(buffer, $(" on types"));
            break;
          case DEFACLOBJ_NAMESPACE:
            appendStringInfoString(buffer, $(" on schemas"));
            break;
          case DEFACLOBJ_LARGEOBJECT:
            appendStringInfoString(buffer, $(" on large objects"));
            break;
        }
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(username));
          if (schema) {
            objname[0] = lappend(objname[0], schema);
          }
          objargs[0] = list_make1_impl(T_List, list_make_ptr_cell(psprintf("%c", defacl.defaclobjtype)));
        }
        systable_endscan(rcscan);
        table_close(defaclrel, AccessShareLock);
        break;
      }
    case ExtensionRelationId:
      {
        let extname: Ptr = null;
        extname = get_extension_name(object.objectId);
        if (extname === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5904, 'getObjectIdentityParts')("cache lookup failed for extension %u", object.objectId);
          }
          break;
        }
        appendStringInfoString(buffer, quote_identifier(extname));
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(extname));
        }
        break;
      }
    case EventTriggerRelationId:
      {
        let tup: HeapTupleData = null;
        let trigForm: FormData_pg_event_trigger = null;
        let evtname: Ptr = null;
        tup = SearchSysCache1(EVENTTRIGGEROID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5925, 'getObjectIdentityParts')("cache lookup failed for event trigger %u", object.objectId);
          }
          break;
        }
        trigForm = FormData_pg_event_trigger.of(GETSTRUCT(tup));
        evtname = pstrdup(trigForm.evtname.data);
        appendStringInfoString(buffer, quote_identifier(evtname));
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(evtname));
        }
        ReleaseSysCache(tup);
        break;
      }
    case ParameterAclRelationId:
      {
        let tup: HeapTupleData = null;
        let nameDatum: Datum = 0;
        let parname: Ptr = null;
        tup = SearchSysCache1(PARAMETERACLOID, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5949, 'getObjectIdentityParts')("cache lookup failed for parameter ACL %u", object.objectId);
          }
          break;
        }
        nameDatum = SysCacheGetAttrNotNull(PARAMETERACLOID, tup, Anum_pg_parameter_acl_parname);
        parname = text_to_cstring(DatumGetPointer(nameDatum));
        appendStringInfoString(buffer, parname);
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(parname));
        }
        ReleaseSysCache(tup);
        break;
      }
    case PolicyRelationId:
      {
        let polDesc: RelationData = null;
        let tup: HeapTupleData = null;
        let policy: FormData_pg_policy = null;
        polDesc = table_open(PolicyRelationId, AccessShareLock);
        tup = get_catalog_object_by_oid(polDesc, Anum_pg_policy_oid, object.objectId);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 5977, 'getObjectIdentityParts')("could not find tuple for policy %u", object.objectId);
          }
          table_close(polDesc, AccessShareLock);
          break;
        }
        policy = FormData_pg_policy.of(GETSTRUCT(tup));
        appendStringInfo(buffer, "%s on ", quote_identifier(policy.polname.data));
        getRelationIdentity(buffer, policy.polrelid, objname, false);
        if (objname) {
          objname[0] = lappend(objname[0], pstrdup(policy.polname.data));
        }
        table_close(polDesc, AccessShareLock);
        break;
      }
    case PublicationRelationId:
      {
        let pubname: Ptr = null;
        pubname = get_publication_name(object.objectId, missing_ok);
        if (pubname) {
          appendStringInfoString(buffer, quote_identifier(pubname));
          if (objname) {
            objname[0] = list_make1_impl(T_List, list_make_ptr_cell(pubname));
          }
        }
        break;
      }
    case PublicationNamespaceRelationId:
      {
        const pubname = [null] as Arr<Ptr>;
        const nspname = [null] as Arr<Ptr>;
        if (!getPublicationSchemaInfo(object, missing_ok, pubname, nspname)) {
          break;
        }
        appendStringInfo(buffer, "%s in publication %s", nspname[0], pubname[0]);
        if (objargs) {
          objargs[0] = list_make1_impl(T_List, list_make_ptr_cell(pubname[0]));
        } else {
          pfree(pubname[0]);
        }
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(nspname[0]));
        } else {
          pfree(nspname[0]);
        }
        break;
      }
    case PublicationRelRelationId:
      {
        let tup: HeapTupleData = null;
        let pubname: Ptr = null;
        let prform: FormData_pg_publication_rel = null;
        tup = SearchSysCache1(PUBLICATIONREL, ObjectIdGetDatum(object.objectId));
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 6046, 'getObjectIdentityParts')("cache lookup failed for publication table %u", object.objectId);
          }
          break;
        }
        prform = FormData_pg_publication_rel.of(GETSTRUCT(tup));
        pubname = get_publication_name(prform.prpubid, false);
        getRelationIdentity(buffer, prform.prrelid, objname, false);
        if (prform.prexcept) {
          appendStringInfo(buffer, " excluded from publication %s", pubname);
        } else {
          appendStringInfo(buffer, " in publication %s", pubname);
        }
        if (objargs) {
          objargs[0] = list_make1_impl(T_List, list_make_ptr_cell(pubname));
        }
        ReleaseSysCache(tup);
        break;
      }
    case SubscriptionRelationId:
      {
        let subname: Ptr = null;
        subname = get_subscription_name(object.objectId, missing_ok);
        if (subname) {
          appendStringInfoString(buffer, quote_identifier(subname));
          if (objname) {
            objname[0] = list_make1_impl(T_List, list_make_ptr_cell(subname));
          }
        }
        break;
      }
    case TransformRelationId:
      {
        let transformDesc: RelationData = null;
        let tup: HeapTupleData = null;
        let transform: FormData_pg_transform = null;
        let transformLang: Ptr = null;
        let transformType: Ptr = null;
        transformDesc = table_open(TransformRelationId, AccessShareLock);
        tup = get_catalog_object_by_oid(transformDesc, Anum_pg_transform_oid, object.objectId);
        if (tup === null) {
          if (!missing_ok) {
            throw elog(21, $c, 6100, 'getObjectIdentityParts')("could not find tuple for transform %u", object.objectId);
          }
          table_close(transformDesc, AccessShareLock);
          break;
        }
        transform = FormData_pg_transform.of(GETSTRUCT(tup));
        transformType = format_type_be_qualified(transform.trftype);
        transformLang = get_language_name(transform.trflang, false);
        appendStringInfo(buffer, "for %s language %s", transformType, transformLang);
        if (objname) {
          objname[0] = list_make1_impl(T_List, list_make_ptr_cell(transformType));
          objargs[0] = list_make1_impl(T_List, list_make_ptr_cell(pstrdup(transformLang)));
        }
        table_close(transformDesc, AccessShareLock);
      }
      break;
    default:
      throw elog(21, $c, 6126, 'getObjectIdentityParts')("unsupported object class: %u", object.classId);
  }
  if (!missing_ok) {
    // If a get_object_address() representation was requested, make sure
    // we are providing one.  We don't check objargs, because many of the
    // cases above leave it as NIL.
    if (objname !== null && objname[0] === null) {
      throw elog(21, $c, 6137, 'getObjectIdentityParts')("requested object address for unsupported object class %u: text result \"%s\"", object.classId, buffer.data);
    }
  } else {
    // an empty buffer is equivalent to no object found
    if (buffer.len === 0) {
      return null;
    }
  }
  return buffer.data;
}

export function getOpFamilyIdentity(buffer: StringInfoData, opfid: Oid, object: Arr<List>, missing_ok: boolean): void {
  let opfTup: HeapTupleData = null;
  let opfForm: FormData_pg_opfamily = null;
  let amTup: HeapTupleData = null;
  let amForm: FormData_pg_am = null;
  let schema: Ptr = null;
  opfTup = SearchSysCache1(OPFAMILYOID, ObjectIdGetDatum(opfid));
  if (opfTup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 6168, 'getOpFamilyIdentity')("cache lookup failed for opfamily %u", opfid);
    }
    return;
  }
  opfForm = FormData_pg_opfamily.of(GETSTRUCT(opfTup));
  amTup = SearchSysCache1(AMOID, ObjectIdGetDatum(opfForm.opfmethod));
  if (amTup === null) {
    throw elog(21, $c, 6175, 'getOpFamilyIdentity')("cache lookup failed for access method %u", opfForm.opfmethod);
  }
  amForm = FormData_pg_am.of(GETSTRUCT(amTup));
  schema = get_namespace_name_or_temp(opfForm.opfnamespace);
  appendStringInfo(buffer, "%s USING %s", quote_qualified_identifier(schema, opfForm.opfname.data), amForm.amname.data);
  if (object) {
    object[0] = list_make3_impl(T_List, list_make_ptr_cell(pstrdup(amForm.amname.data)), list_make_ptr_cell(pstrdup(schema)), list_make_ptr_cell(pstrdup(opfForm.opfname.data)));
  }
  ReleaseSysCache(amTup);
  ReleaseSysCache(opfTup);
}

/**
 * Append the relation identity (quoted qualified name) to the given
 * StringInfo.
 */
export function getRelationIdentity(buffer: StringInfoData, relid: Oid, object: Arr<List>, missing_ok: boolean): void {
  let relTup: HeapTupleData = null;
  let relForm: FormData_pg_class = null;
  let schema: Ptr = null;
  relTup = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (relTup === null) {
    if (!missing_ok) {
      throw elog(21, $c, 6211, 'getRelationIdentity')("cache lookup failed for relation %u", relid);
    }
    if (object) {
      object[0] = null;
    }
    return;
  }
  relForm = FormData_pg_class.of(GETSTRUCT(relTup));
  schema = get_namespace_name_or_temp(relForm.relnamespace);
  appendStringInfoString(buffer, quote_qualified_identifier(schema, relForm.relname.data));
  if (object) {
    object[0] = list_make2_impl(T_List, list_make_ptr_cell(schema), list_make_ptr_cell(pstrdup(relForm.relname.data)));
  }
  ReleaseSysCache(relTup);
}

/** Auxiliary function to build a TEXT array out of a list of C-strings. */
export function strlist_to_textarray(list: List): ArrayType {
  let arr: ArrayType = null;
  let datums: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  const j = [0];
  let cell: ListCell = null;
  let memcxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  // Work in a temp context; easier than individually pfree'ing the Datums
  memcxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("strlist to array"), 0, 8192, 8388608);
  oldcxt = MemoryContextSwitchTo(memcxt);
  datums = newArray<Datum>(list_length(list), 0);
  nulls = newArray(list_length(list), false);
  for (let cell__state = { l: list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const name: Ptr = cell.ptr_value;
    if (name) {
      nulls[j[0]] = false;
      datums[j[0]++] = cstring_to_text(name) ?? 0;
    } else {
      nulls[j[0]] = true;
    }
  }
  MemoryContextSwitchTo(oldcxt);
  const lb = new Int32Array(1);
  lb[0] = 1;
  arr = construct_md_array(datums, nulls, 1, j, lb, TEXTOID, -1, false, TYPALIGN_INT);
  MemoryContextDelete(memcxt);
  return arr;
}

/**
 * get_relkind_objtype
 *
 * Return the object type for the relkind given by the caller.
 *
 * If an unexpected relkind is passed, we say OBJECT_TABLE rather than
 * failing.  That's because this is mostly used for generating error messages
 * for failed ACL checks on relations, and we'd rather produce a generic
 * message saying "table" than fail entirely.
 */
export function get_relkind_objtype(relkind: number): ObjectType {
  switch (relkind) {
    case RELKIND_RELATION:
    case RELKIND_PARTITIONED_TABLE:
      return OBJECT_TABLE;
    case RELKIND_INDEX:
    case RELKIND_PARTITIONED_INDEX:
      return OBJECT_INDEX;
    case RELKIND_SEQUENCE:
      return OBJECT_SEQUENCE;
    case RELKIND_VIEW:
      return OBJECT_VIEW;
    case RELKIND_MATVIEW:
      return OBJECT_MATVIEW;
    case RELKIND_FOREIGN_TABLE:
      return OBJECT_FOREIGN_TABLE;
    case RELKIND_TOASTVALUE:
      return OBJECT_TABLE;
    default:
      // Per above, don't raise an error
      return OBJECT_TABLE;
  }
}
