import { Layout, Ptr, Struct, bare, elemAt, fieldBox } from '../../runtime/c.ts';
import type { Index, SubTransactionId } from '../c.ts';
import type { RelFileNumber } from '../common/relpath.ts';
import type { Bitmapset } from './bitmapset.ts';
import type { LockClauseStrength, LockWaitPolicy } from './lockoptions.ts';
import type { Cardinality, CmdType, JoinType, LimitOption, Node, NodeTag, OnConflictAction, ParseLoc } from './nodes.ts';
import type { List } from './pg_list.ts';
import type { Alias, CoercionContext, CoercionForm, Expr, FromExpr, FuncExpr, IntoClause, JsonBehavior, JsonExprOp, JsonFormat, JsonReturning, JsonValueExpr, JsonWrapper, MergeMatchKind, OnCommitAction, OnConflictExpr, OverridingKind, RangeVar, TableFunc, XmlOptionType } from './primnodes.ts';
import type { String } from './value.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const ACL_SELECT = 2;
export const ACL_NO_RIGHTS = 0;
export const ACL_INSERT = 1;
export const ACL_UPDATE = 4;
export const ACL_DELETE = 8;
export const ACL_TRUNCATE = 16;
export const ACL_REFERENCES = 32;
export const ACL_TRIGGER = 64;
export const ACL_EXECUTE = 128;
export const ACL_USAGE = 256;
export const ACL_CREATE = 512;
export const ACL_CREATE_TEMP = 1024;
export const ACL_CONNECT = 2048;
export const ACL_SET = 4096;
export const ACL_ALTER_SYSTEM = 8192;
export const ACL_MAINTAIN = 16384;
export const CURSOR_OPT_PARALLEL_OK = 2048;
export const FRAMEOPTION_NONDEFAULT = 1;
export const OPCLASS_ITEM_OPERATOR = 1;
export const OPCLASS_ITEM_FUNCTION = 2;
export const OPCLASS_ITEM_STORAGETYPE = 3;
export const CURSOR_OPT_HOLD = 32;
export const CURSOR_OPT_SCROLL = 2;
export const CURSOR_OPT_NO_SCROLL = 4;
export const FETCH_ALL = 9223372036854775807n;
export const FKCONSTR_ACTION_SETNULL = 110;
export const FKCONSTR_ACTION_SETDEFAULT = 100;
export const FKCONSTR_ACTION_CASCADE = 99;
export const FKCONSTR_ACTION_RESTRICT = 114;
export const FKCONSTR_ACTION_NOACTION = 97;
export const FRAMEOPTION_END_UNBOUNDED_FOLLOWING = 256;
export const FRAMEOPTION_END_CURRENT_ROW = 1024;
export const FRAMEOPTION_EXCLUSION = 229376;
export const FRAMEOPTION_START_UNBOUNDED_PRECEDING = 32;
export const FRAMEOPTION_RANGE = 2;
export const FRAMEOPTION_GROUPS = 8;
export const FRAMEOPTION_START_CURRENT_ROW = 512;
export const FRAMEOPTION_START_OFFSET = 10240;
export const FRAMEOPTION_END_OFFSET = 20480;
export const FRAMEOPTION_EXCLUDE_GROUP = 65536;
export const FRAMEOPTION_EXCLUDE_TIES = 131072;
export const FRAMEOPTION_ROWS = 4;
export const FRAMEOPTION_END_OFFSET_PRECEDING = 4096;
export const FRAMEOPTION_EXCLUDE_CURRENT_ROW = 32768;
export const FRAMEOPTION_START_OFFSET_PRECEDING = 2048;
export const FRAMEOPTION_END_OFFSET_FOLLOWING = 16384;
export const CURSOR_OPT_FAST_PLAN = 256;
export const CURSOR_OPT_ASENSITIVE = 16;
export const CURSOR_OPT_INSENSITIVE = 8;
export const ACL_SELECT_FOR_UPDATE = 4;
export const FKCONSTR_MATCH_FULL = 102;
export const FKCONSTR_MATCH_PARTIAL = 112;
export const FKCONSTR_MATCH_SIMPLE = 115;
export const CURSOR_OPT_BINARY = 1;
export const FRAMEOPTION_DEFAULTS = 1058;
export const FRAMEOPTION_START_UNBOUNDED_FOLLOWING = 128;
export const FRAMEOPTION_START_OFFSET_FOLLOWING = 8192;
export const FRAMEOPTION_BETWEEN = 16;
export const FRAMEOPTION_END_UNBOUNDED_PRECEDING = 64;
export const N_ACL_RIGHTS = 15;
export const CURSOR_OPT_GENERIC_PLAN = 512;
export const CURSOR_OPT_CUSTOM_PLAN = 1024;
export const OBJECT_ACCESS_METHOD: number = 0;
export const OBJECT_AGGREGATE: number = 1;
export const OBJECT_AMOP: number = 2;
export const OBJECT_AMPROC: number = 3;
export const OBJECT_ATTRIBUTE: number = 4;
export const OBJECT_CAST: number = 5;
export const OBJECT_COLUMN: number = 6;
export const OBJECT_COLLATION: number = 7;
export const OBJECT_CONVERSION: number = 8;
export const OBJECT_DATABASE: number = 9;
export const OBJECT_DEFAULT: number = 10;
export const OBJECT_DEFACL: number = 11;
export const OBJECT_DOMAIN: number = 12;
export const OBJECT_DOMCONSTRAINT: number = 13;
export const OBJECT_EVENT_TRIGGER: number = 14;
export const OBJECT_EXTENSION: number = 15;
export const OBJECT_FDW: number = 16;
export const OBJECT_FOREIGN_SERVER: number = 17;
export const OBJECT_FOREIGN_TABLE: number = 18;
export const OBJECT_FUNCTION: number = 19;
export const OBJECT_INDEX: number = 20;
export const OBJECT_LANGUAGE: number = 21;
export const OBJECT_LARGEOBJECT: number = 22;
export const OBJECT_MATVIEW: number = 23;
export const OBJECT_OPCLASS: number = 24;
export const OBJECT_OPERATOR: number = 25;
export const OBJECT_OPFAMILY: number = 26;
export const OBJECT_PARAMETER_ACL: number = 27;
export const OBJECT_POLICY: number = 28;
export const OBJECT_PROCEDURE: number = 29;
export const OBJECT_PUBLICATION: number = 30;
export const OBJECT_PUBLICATION_EXCLUDED_REL: number = 31;
export const OBJECT_PUBLICATION_NAMESPACE: number = 32;
export const OBJECT_PUBLICATION_REL: number = 33;
export const OBJECT_ROLE: number = 34;
export const OBJECT_ROUTINE: number = 35;
export const OBJECT_RULE: number = 36;
export const OBJECT_SCHEMA: number = 37;
export const OBJECT_SEQUENCE: number = 38;
export const OBJECT_SUBSCRIPTION: number = 39;
export const OBJECT_STATISTIC_EXT: number = 40;
export const OBJECT_TABCONSTRAINT: number = 41;
export const OBJECT_TABLE: number = 42;
export const OBJECT_TABLESPACE: number = 43;
export const OBJECT_TRANSFORM: number = 44;
export const OBJECT_TRIGGER: number = 45;
export const OBJECT_TSCONFIGURATION: number = 46;
export const OBJECT_TSDICTIONARY: number = 47;
export const OBJECT_TSPARSER: number = 48;
export const OBJECT_TSTEMPLATE: number = 49;
export const OBJECT_TYPE: number = 50;
export const OBJECT_USER_MAPPING: number = 51;
export const OBJECT_VIEW: number = 52;
export const CTEMaterializeDefault: number = 0;
export const CTEMaterializeAlways: number = 1;
export const CTEMaterializeNever: number = 2;

/**
 * RangeTblEntry -
 *   A range table is a List of RangeTblEntry nodes.
 *
 *   A range table entry may represent a plain relation, a sub-select in
 *   FROM, or the result of a JOIN clause.  (Only explicit JOIN syntax
 *   produces an RTE, not the implicit join resulting from multiple FROM
 *   items.  This is because we only need the RTE to deal with SQL features
 *   like outer joins and join-output-column aliasing.)  Other special
 *   RTE types also exist, as indicated by RTEKind.
 *
 *   Note that we consider RTE_RELATION to cover anything that has a pg_class
 *   entry.  relkind distinguishes the sub-cases.
 *
 *   alias is an Alias node representing the AS alias-clause attached to the
 *   FROM expression, or NULL if no clause.
 *
 *   eref is the table reference name and column reference names (either
 *   real or aliases).  Note that system columns (OID etc) are not included
 *   in the column list.
 *   eref->aliasname is required to be present, and should generally be used
 *   to identify the RTE for error messages etc.
 *
 *   In RELATION RTEs, the colnames in both alias and eref are indexed by
 *   physical attribute number; this means there must be colname entries for
 *   dropped columns.  When building an RTE we insert empty strings ("") for
 *   dropped columns.  Note however that a stored rule may have nonempty
 *   colnames for columns dropped since the rule was created (and for that
 *   matter the colnames might be out of date due to column renamings).
 *   The same comments apply to FUNCTION RTEs when a function's return type
 *   is a named composite type.
 *
 *   In JOIN RTEs, the colnames in both alias and eref are one-to-one with
 *   joinaliasvars entries.  A JOIN RTE will omit columns of its inputs when
 *   those columns are known to be dropped at parse time.  Again, however,
 *   a stored rule might contain entries for columns dropped since the rule
 *   was created.  (This is only possible for columns not actually referenced
 *   in the rule.)  When loading a stored rule, we replace the joinaliasvars
 *   items for any such columns with null pointers.  (We can't simply delete
 *   them from the joinaliasvars list, because that would affect the attnums
 *   of Vars referencing the rest of the list.)
 *
 *   inFromCl marks those range variables that are listed in the FROM clause.
 *   It's false for RTEs that are added to a query behind the scenes, such
 *   as the NEW and OLD variables for a rule, or the subqueries of a UNION.
 *   This flag is not used during parsing (except in transformLockingClause,
 *   q.v.); the parser now uses a separate "namespace" data structure to
 *   control visibility.  But it is needed by ruleutils.c to determine
 *   whether RTEs should be shown in decompiled queries.
 *
 *   securityQuals is a list of security barrier quals (boolean expressions),
 *   to be tested in the listed order before returning a row from the
 *   relation.  It is always NIL in parser output.  Entries are added by the
 *   rewriter to implement security-barrier views and/or row-level security.
 *   Note that the planner turns each boolean expression into an implicitly
 *   AND'ed sublist, as is its usual habit with qualification expressions.
 */

export const RTE_RELATION: number = 0;
export const RTE_SUBQUERY: number = 1;
export const RTE_JOIN: number = 2;
export const RTE_FUNCTION: number = 3;
export const RTE_TABLEFUNC: number = 4;
export const RTE_VALUES: number = 5;
export const RTE_CTE: number = 6;
export const RTE_NAMEDTUPLESTORE: number = 7;
export const RTE_RESULT: number = 8;
export const RTE_GROUP: number = 9;

/** Possible sources of a Query */

export const QSRC_ORIGINAL: number = 0;
export const QSRC_PARSER: number = 1;
export const QSRC_INSTEAD_RULE: number = 2;
export const QSRC_QUAL_INSTEAD_RULE: number = 3;
export const QSRC_NON_INSTEAD_RULE: number = 4;

/**
 * DefElem - a generic "name = value" option definition
 *
 * In some contexts the name can be qualified.  Also, certain SQL commands
 * allow a SET/ADD/DROP action to be attached to option settings, so it's
 * convenient to carry a field for that too.  (Note: currently, it is our
 * practice that the grammar allows namespace and action only in statements
 * where they are relevant; C code can just ignore those fields in other
 * statements.)
 */

export const DEFELEM_UNSPEC: number = 0;
export const DEFELEM_SET: number = 1;
export const DEFELEM_ADD: number = 2;
export const DEFELEM_DROP: number = 3;

/** Sort ordering options for ORDER BY and CREATE INDEX */

export const SORTBY_DEFAULT: number = 0;
export const SORTBY_ASC: number = 1;
export const SORTBY_DESC: number = 2;
export const SORTBY_USING: number = 3;
export const SORTBY_NULLS_DEFAULT: number = 0;
export const SORTBY_NULLS_FIRST: number = 1;
export const SORTBY_NULLS_LAST: number = 2;
export const DROP_RESTRICT: number = 0;
export const DROP_CASCADE: number = 1;

/** Grant|Revoke Statement */

export const ACL_TARGET_OBJECT: number = 0;
export const ACL_TARGET_ALL_IN_SCHEMA: number = 1;
export const ACL_TARGET_DEFAULTS: number = 2;

/** RoleSpec - a role name or one of a few special values. */

export const ROLESPEC_CSTRING: number = 0;
export const ROLESPEC_CURRENT_ROLE: number = 1;
export const ROLESPEC_CURRENT_USER: number = 2;
export const ROLESPEC_SESSION_USER: number = 3;
export const ROLESPEC_PUBLIC: number = 4;

/**
 *   Select Statement
 *
 * A "simple" SELECT is represented in the output of gram.y by a single
 * SelectStmt node; so is a VALUES construct.  A query containing set
 * operators (UNION, INTERSECT, EXCEPT) is represented by a tree of SelectStmt
 * nodes, in which the leaf nodes are component SELECTs and the internal nodes
 * represent UNION, INTERSECT, or EXCEPT operators.  Using the same node
 * type for both leaf and internal nodes allows gram.y to stick ORDER BY,
 * LIMIT, etc, clause values into a SELECT statement without worrying
 * whether it is a simple or compound SELECT.
 */

export const SETOP_NONE: number = 0;
export const SETOP_UNION: number = 1;
export const SETOP_INTERSECT: number = 2;
export const SETOP_EXCEPT: number = 3;
export const CONSTR_NULL: number = 0;
export const CONSTR_NOTNULL: number = 1;
export const CONSTR_DEFAULT: number = 2;
export const CONSTR_IDENTITY: number = 3;
export const CONSTR_GENERATED: number = 4;
export const CONSTR_CHECK: number = 5;
export const CONSTR_PRIMARY: number = 6;
export const CONSTR_UNIQUE: number = 7;
export const CONSTR_EXCLUSION: number = 8;
export const CONSTR_FOREIGN: number = 9;
export const CONSTR_ATTR_DEFERRABLE: number = 10;
export const CONSTR_ATTR_NOT_DEFERRABLE: number = 11;
export const CONSTR_ATTR_DEFERRED: number = 12;
export const CONSTR_ATTR_IMMEDIATE: number = 13;
export const CONSTR_ATTR_ENFORCED: number = 14;
export const CONSTR_ATTR_NOT_ENFORCED: number = 15;

/** REINDEX Statement */

export const REINDEX_OBJECT_INDEX: number = 0;
export const REINDEX_OBJECT_TABLE: number = 1;
export const REINDEX_OBJECT_SCHEMA: number = 2;
export const REINDEX_OBJECT_SYSTEM: number = 3;
export const REINDEX_OBJECT_DATABASE: number = 4;
export const FUNC_PARAM_IN: number = 105;
export const FUNC_PARAM_OUT: number = 111;
export const FUNC_PARAM_INOUT: number = 98;
export const FUNC_PARAM_VARIADIC: number = 118;
export const FUNC_PARAM_TABLE: number = 116;
export const FUNC_PARAM_DEFAULT: number = 100;
export const PARTITION_STRATEGY_LIST: number = 108;
export const PARTITION_STRATEGY_RANGE: number = 114;
export const PARTITION_STRATEGY_HASH: number = 104;

/**
 * SET Statement (includes RESET)
 *
 * "SET var TO DEFAULT" and "RESET var" are semantically equivalent, but we
 * preserve the distinction in VariableSetKind for CreateCommandTag().
 */

export const VAR_SET_VALUE: number = 0;
export const VAR_SET_DEFAULT: number = 1;
export const VAR_SET_CURRENT: number = 2;
export const VAR_SET_MULTI: number = 3;
export const VAR_RESET: number = 4;
export const VAR_RESET_ALL: number = 5;
export const AP_AddObjects: number = 0;
export const AP_DropObjects: number = 1;
export const AP_SetObjects: number = 2;
export const FDW_IMPORT_SCHEMA_ALL: number = 0;
export const FDW_IMPORT_SCHEMA_LIMIT_TO: number = 1;
export const FDW_IMPORT_SCHEMA_EXCEPT: number = 2;
export const DISCARD_ALL: number = 0;
export const DISCARD_PLANS: number = 1;
export const DISCARD_SEQUENCES: number = 2;
export const DISCARD_TEMP: number = 3;

/** TS Configuration stmts: DefineStmt, RenameStmt and DropStmt are default */

export const ALTER_TSCONFIG_ADD_MAPPING: number = 0;
export const ALTER_TSCONFIG_ALTER_MAPPING_FOR_TOKEN: number = 1;
export const ALTER_TSCONFIG_REPLACE_DICT: number = 2;
export const ALTER_TSCONFIG_REPLACE_DICT_FOR_TOKEN: number = 3;
export const ALTER_TSCONFIG_DROP_MAPPING: number = 4;

/** Fetch Statement (also Move) */

export const FETCH_FORWARD: number = 0;
export const FETCH_BACKWARD: number = 1;
export const FETCH_ABSOLUTE: number = 2;
export const FETCH_RELATIVE: number = 3;
export const FETCH_KEYWORD_NONE: number = 0;
export const FETCH_KEYWORD_NEXT: number = 1;
export const FETCH_KEYWORD_PRIOR: number = 2;
export const FETCH_KEYWORD_FIRST: number = 3;
export const FETCH_KEYWORD_LAST: number = 4;
export const FETCH_KEYWORD_ABSOLUTE: number = 5;
export const FETCH_KEYWORD_RELATIVE: number = 6;
export const FETCH_KEYWORD_ALL: number = 7;
export const FETCH_KEYWORD_FORWARD: number = 8;
export const FETCH_KEYWORD_FORWARD_ALL: number = 9;
export const FETCH_KEYWORD_BACKWARD: number = 10;
export const FETCH_KEYWORD_BACKWARD_ALL: number = 11;

/** Publication object type */

export const PUBLICATIONOBJ_TABLE: number = 0;
export const PUBLICATIONOBJ_EXCEPT_TABLE: number = 1;
export const PUBLICATIONOBJ_TABLES_IN_SCHEMA: number = 2;
export const PUBLICATIONOBJ_TABLES_IN_CUR_SCHEMA: number = 3;
export const PUBLICATIONOBJ_CONTINUATION: number = 4;

/** Repack Statement */

export const REPACK_COMMAND_CLUSTER: number = 1;
export const REPACK_COMMAND_REPACK: number = 2;
export const REPACK_COMMAND_VACUUMFULL: number = 3;
export const ALTER_SUBSCRIPTION_OPTIONS: number = 0;
export const ALTER_SUBSCRIPTION_SERVER: number = 1;
export const ALTER_SUBSCRIPTION_CONNECTION: number = 2;
export const ALTER_SUBSCRIPTION_SET_PUBLICATION: number = 3;
export const ALTER_SUBSCRIPTION_ADD_PUBLICATION: number = 4;
export const ALTER_SUBSCRIPTION_DROP_PUBLICATION: number = 5;
export const ALTER_SUBSCRIPTION_REFRESH_PUBLICATION: number = 6;
export const ALTER_SUBSCRIPTION_REFRESH_SEQUENCES: number = 7;
export const ALTER_SUBSCRIPTION_ENABLED: number = 8;
export const ALTER_SUBSCRIPTION_SKIP: number = 9;
export const AT_AddColumn: number = 0;
export const AT_AddColumnToView: number = 1;
export const AT_ColumnDefault: number = 2;
export const AT_CookedColumnDefault: number = 3;
export const AT_DropNotNull: number = 4;
export const AT_SetNotNull: number = 5;
export const AT_SetExpression: number = 6;
export const AT_DropExpression: number = 7;
export const AT_SetStatistics: number = 8;
export const AT_SetOptions: number = 9;
export const AT_ResetOptions: number = 10;
export const AT_SetStorage: number = 11;
export const AT_SetCompression: number = 12;
export const AT_DropColumn: number = 13;
export const AT_AddIndex: number = 14;
export const AT_ReAddIndex: number = 15;
export const AT_AddConstraint: number = 16;
export const AT_ReAddConstraint: number = 17;
export const AT_ReAddDomainConstraint: number = 18;
export const AT_AlterConstraint: number = 19;
export const AT_ValidateConstraint: number = 20;
export const AT_AddIndexConstraint: number = 21;
export const AT_DropConstraint: number = 22;
export const AT_ReAddComment: number = 23;
export const AT_AlterColumnType: number = 24;
export const AT_AlterColumnGenericOptions: number = 25;
export const AT_ChangeOwner: number = 26;
export const AT_ClusterOn: number = 27;
export const AT_DropCluster: number = 28;
export const AT_SetLogged: number = 29;
export const AT_SetUnLogged: number = 30;
export const AT_DropOids: number = 31;
export const AT_SetAccessMethod: number = 32;
export const AT_SetTableSpace: number = 33;
export const AT_SetRelOptions: number = 34;
export const AT_ResetRelOptions: number = 35;
export const AT_ReplaceRelOptions: number = 36;
export const AT_EnableTrig: number = 37;
export const AT_EnableAlwaysTrig: number = 38;
export const AT_EnableReplicaTrig: number = 39;
export const AT_DisableTrig: number = 40;
export const AT_EnableTrigAll: number = 41;
export const AT_DisableTrigAll: number = 42;
export const AT_EnableTrigUser: number = 43;
export const AT_DisableTrigUser: number = 44;
export const AT_EnableRule: number = 45;
export const AT_EnableAlwaysRule: number = 46;
export const AT_EnableReplicaRule: number = 47;
export const AT_DisableRule: number = 48;
export const AT_AddInherit: number = 49;
export const AT_DropInherit: number = 50;
export const AT_AddOf: number = 51;
export const AT_DropOf: number = 52;
export const AT_ReplicaIdentity: number = 53;
export const AT_EnableRowSecurity: number = 54;
export const AT_DisableRowSecurity: number = 55;
export const AT_ForceRowSecurity: number = 56;
export const AT_NoForceRowSecurity: number = 57;
export const AT_GenericOptions: number = 58;
export const AT_AttachPartition: number = 59;
export const AT_DetachPartition: number = 60;
export const AT_DetachPartitionFinalize: number = 61;
export const AT_AddIdentity: number = 62;
export const AT_SetIdentity: number = 63;
export const AT_DropIdentity: number = 64;
export const AT_ReAddStatistics: number = 65;

/**
 * Alter Domain
 *
 * The fields are used in different ways by the different variants of
 * this command.
 */

export const AD_AlterDefault: number = 84;
export const AD_DropNotNull: number = 78;
export const AD_SetNotNull: number = 79;
export const AD_AddConstraint: number = 67;
export const AD_DropConstraint: number = 88;
export const AD_ValidateConstraint: number = 86;

/**
 * PartitionRangeDatum - one of the values in a range partition bound
 *
 * This can be MINVALUE, MAXVALUE or a specific bounded value.
 */

export const PARTITION_RANGE_DATUM_MINVALUE: number = -1;
export const PARTITION_RANGE_DATUM_VALUE: number = 0;
export const PARTITION_RANGE_DATUM_MAXVALUE: number = 1;

/**
 * Create/Alter/Drop Role Statements
 *
 * Note: these node types are also used for the backwards-compatible
 * Create/Alter/Drop User/Group statements.  In the ALTER and DROP cases
 * there's really no need to distinguish what the original spelling was,
 * but for CREATE we mark the type because the defaults vary.
 */

export const ROLESTMT_ROLE: number = 0;
export const ROLESTMT_USER: number = 1;
export const ROLESTMT_GROUP: number = 2;

/** Create View Statement */

export const NO_CHECK_OPTION: number = 0;
export const LOCAL_CHECK_OPTION: number = 1;
export const CASCADED_CHECK_OPTION: number = 2;

/**
 * WithCheckOption -
 *   representation of WITH CHECK OPTION checks to be applied to new tuples
 *   when inserting/updating an auto-updatable view, or RLS WITH CHECK
 *   policies to be applied when inserting/updating a relation with RLS.
 */

export const WCO_VIEW_CHECK: number = 0;
export const WCO_RLS_INSERT_CHECK: number = 1;
export const WCO_RLS_UPDATE_CHECK: number = 2;
export const WCO_RLS_CONFLICT_CHECK: number = 3;
export const WCO_RLS_MERGE_UPDATE_CHECK: number = 4;
export const WCO_RLS_MERGE_DELETE_CHECK: number = 5;
export const WCO_VIEW_CONFLICT_CHECK: number = 6;

/** A_Expr - infix, prefix, and postfix expressions */

export const AEXPR_OP: number = 0;
export const AEXPR_OP_ANY: number = 1;
export const AEXPR_OP_ALL: number = 2;
export const AEXPR_DISTINCT: number = 3;
export const AEXPR_NOT_DISTINCT: number = 4;
export const AEXPR_NULLIF: number = 5;
export const AEXPR_IN: number = 6;
export const AEXPR_LIKE: number = 7;
export const AEXPR_ILIKE: number = 8;
export const AEXPR_SIMILAR: number = 9;
export const AEXPR_BETWEEN: number = 10;
export const AEXPR_NOT_BETWEEN: number = 11;
export const AEXPR_BETWEEN_SYM: number = 12;
export const AEXPR_NOT_BETWEEN_SYM: number = 13;

/**
 * GroupingSet -
 *   representation of CUBE, ROLLUP and GROUPING SETS clauses
 *
 * In a Query with grouping sets, the groupClause contains a flat list of
 * SortGroupClause nodes for each distinct expression used.  The actual
 * structure of the GROUP BY clause is given by the groupingSets tree.
 *
 * In the raw parser output, GroupingSet nodes (of all types except SIMPLE
 * which is not used) are potentially mixed in with the expressions in the
 * groupClause of the SelectStmt.  (An expression can't contain a GroupingSet,
 * but a list may mix GroupingSet and expression nodes.)  At this stage, the
 * content of each node is a list of expressions, some of which may be RowExprs
 * which represent sublists rather than actual row constructors, and nested
 * GroupingSet nodes where legal in the grammar.  The structure directly
 * reflects the query syntax.
 *
 * In parse analysis, the transformed expressions are used to build the tlist
 * and groupClause list (of SortGroupClause nodes), and the groupingSets tree
 * is eventually reduced to a fixed format:
 *
 * EMPTY nodes represent (), and obviously have no content
 *
 * SIMPLE nodes represent a list of one or more expressions to be treated as an
 * atom by the enclosing structure; the content is an integer list of
 * ressortgroupref values (see SortGroupClause)
 *
 * CUBE and ROLLUP nodes contain a list of one or more SIMPLE nodes.
 *
 * SETS nodes contain a list of EMPTY, SIMPLE, CUBE or ROLLUP nodes, but after
 * parse analysis they cannot contain more SETS nodes; enough of the syntactic
 * transforms of the spec have been applied that we no longer have arbitrarily
 * deep nesting (though we still preserve the use of cube/rollup).
 *
 * Note that if the groupingSets tree contains no SIMPLE nodes (only EMPTY
 * nodes at the leaves), then the groupClause will be empty, but this is still
 * an aggregation query (similar to using aggs or HAVING without GROUP BY).
 *
 * As an example, the following clause:
 *
 * GROUP BY GROUPING SETS ((a,b), CUBE(c,(d,e)))
 *
 * looks like this after raw parsing:
 *
 * SETS( RowExpr(a,b) , CUBE( c, RowExpr(d,e) ) )
 *
 * and parse analysis converts it to:
 *
 * SETS( SIMPLE(1,2), CUBE( SIMPLE(3), SIMPLE(4,5) ) )
 */

export const GROUPING_SET_EMPTY: number = 0;
export const GROUPING_SET_SIMPLE: number = 1;
export const GROUPING_SET_ROLLUP: number = 2;
export const GROUPING_SET_CUBE: number = 3;
export const GROUPING_SET_SETS: number = 4;

/**
 * ReturningOptionKind -
 *   Possible kinds of option in RETURNING WITH(...) list
 *
 * Currently, this is used only for specifying OLD/NEW aliases.
 */

export const RETURNING_OPTION_OLD: number = 0;
export const RETURNING_OPTION_NEW: number = 1;

/**
 * JsonQuotes -
 *   representation of [KEEP|OMIT] QUOTES clause for JSON_QUERY()
 */

export const JS_QUOTES_UNSPEC: number = 0;
export const JS_QUOTES_KEEP: number = 1;
export const JS_QUOTES_OMIT: number = 2;

/**
 * JsonTableColumnType -
 *   enumeration of JSON_TABLE column types
 */

export const JTC_FOR_ORDINALITY: number = 0;
export const JTC_REGULAR: number = 1;
export const JTC_EXISTS: number = 2;
export const JTC_FORMATTED: number = 3;
export const JTC_NESTED: number = 4;

/** {Begin|Commit|Rollback} Transaction Statement */

export const TRANS_STMT_BEGIN: number = 0;
export const TRANS_STMT_START: number = 1;
export const TRANS_STMT_COMMIT: number = 2;
export const TRANS_STMT_ROLLBACK: number = 3;
export const TRANS_STMT_SAVEPOINT: number = 4;
export const TRANS_STMT_RELEASE: number = 5;
export const TRANS_STMT_ROLLBACK_TO: number = 6;
export const TRANS_STMT_PREPARE: number = 7;
export const TRANS_STMT_COMMIT_PREPARED: number = 8;
export const TRANS_STMT_ROLLBACK_PREPARED: number = 9;

/** Types of objects supported by FOR ALL publications */

export const PUBLICATION_ALL_TABLES: number = 0;
export const PUBLICATION_ALL_SEQUENCES: number = 1;
export type TableLikeOption = number;
export const CREATE_TABLE_LIKE_COMMENTS: number = 1;
export const CREATE_TABLE_LIKE_COMPRESSION: number = 2;
export const CREATE_TABLE_LIKE_CONSTRAINTS: number = 4;
export const CREATE_TABLE_LIKE_DEFAULTS: number = 8;
export const CREATE_TABLE_LIKE_GENERATED: number = 16;
export const CREATE_TABLE_LIKE_IDENTITY: number = 32;
export const CREATE_TABLE_LIKE_INDEXES: number = 64;
export const CREATE_TABLE_LIKE_STATISTICS: number = 128;
export const CREATE_TABLE_LIKE_STORAGE: number = 256;
export const CREATE_TABLE_LIKE_ALL: number = 2147483647;

/** Options for [ ALL | DISTINCT ] */

export const SET_QUANTIFIER_DEFAULT: number = 0;
export const SET_QUANTIFIER_ALL: number = 1;
export const SET_QUANTIFIER_DISTINCT: number = 2;
export type ObjectType = number;
export type CTEMaterialize = number;
export type RTEKind = number;
export type AclMode = bigint;
export type QuerySource = number;
export type DefElemAction = number;
export type SortByDir = number;
export type SortByNulls = number;
export type DropBehavior = number;
export type GrantTargetType = number;
export type RoleSpecType = number;
export type SetOperation = number;
export type ConstrType = number;
export type ReindexObjectType = number;
export type PartitionStrategy = number;
export type VariableSetKind = number;
export type AlterPublicationAction = number;
export type ImportForeignSchemaType = number;
export type DiscardMode = number;
export type AlterTSConfigType = number;
export type FunctionParameterMode = number;
export type FetchDirection = number;
export type FetchDirectionKeywords = number;
export type PublicationObjSpecType = number;
export type RepackCommand = number;
export type AlterSubscriptionType = number;
export type AlterTableType = number;
export type AlterDomainType = number;
export type PartitionRangeDatumKind = number;
export type RoleStmtType = number;
export type ViewCheckOption = number;
export type WCOKind = number;
export type A_Expr_Kind = number;
export type GroupingSetKind = number;
export type ReturningOptionKind = number;
export type JsonQuotes = number;
export type JsonTableColumnType = number;
export type TransactionStmtKind = number;
export type PublicationAllObjType = number;
export type SetQuantifier = number;

/**
 * Query -
 *   Parse analysis turns all statements into a Query tree
 *   for further processing by the rewriter and planner.
 *
 *   Utility statements (i.e. non-optimizable statements) have the
 *   utilityStmt field set, and the rest of the Query is mostly dummy.
 *
 *   Planning converts a Query tree into a Plan tree headed by a PlannedStmt
 *   node --- the Query structure is not used by the executor.
 *
 *   We ignore fields for query jumbling if they are not semantically
 *   significant (such as alias names).  We also ignore anything that can
 *   be deduced from other fields or child nodes, else we'd just be
 *   double-hashing that piece of information.  In some places query jumbling
 *   deliberately ignores fields that are semantically significant, such as
 *   Const values, because we have made a policy decision to combine queries
 *   that differ only in those respects.
 */
export class Query extends Struct {
  type: NodeTag = 0;
  /** select|insert|update|delete|merge|utility */
  commandType$v: CmdType = 0;
  commandType$p: Arr<CmdType> = null;
  get commandType(): CmdType { const p = this.commandType$p; return p === null ? this.commandType$v : p[0]; }
  set commandType(v: CmdType) { const p = this.commandType$p; if (p === null) this.commandType$v = v; else p[0] = v; }
  get commandType$(): Arr<CmdType> { return (this.commandType$p ??= fieldBox(this.commandType$v, "e32")); }
  querySource: QuerySource = 0;
  queryId: bigint = 0n;
  canSetTag: boolean = false;
  /** non-null if commandType == CMD_UTILITY */
  utilityStmt: Node = null;
  resultRelation: number = 0;
  hasAggs: boolean = false;
  hasWindowFuncs: boolean = false;
  hasTargetSRFs: boolean = false;
  hasSubLinks$v: boolean = false;
  hasSubLinks$p: Arr<boolean> = null;
  get hasSubLinks(): boolean { const p = this.hasSubLinks$p; return p === null ? this.hasSubLinks$v : p[0]; }
  set hasSubLinks(v: boolean) { const p = this.hasSubLinks$p; if (p === null) this.hasSubLinks$v = v; else p[0] = v; }
  get hasSubLinks$(): Arr<boolean> { return (this.hasSubLinks$p ??= fieldBox(this.hasSubLinks$v, "bool")); }
  hasDistinctOn: boolean = false;
  hasRecursive: boolean = false;
  hasModifyingCTE: boolean = false;
  hasForUpdate: boolean = false;
  hasRowSecurity: boolean = false;
  hasGroupRTE: boolean = false;
  isReturn: boolean = false;
  /** WITH list (of CommonTableExpr's) */
  cteList: List = null;
  /** list of range table entries */
  rtable$v: List = null;
  rtable$p: Arr<List> = null;
  get rtable(): List { const p = this.rtable$p; return p === null ? this.rtable$v : p[0]; }
  set rtable(v: List) { const p = this.rtable$p; if (p === null) this.rtable$v = v; else p[0] = v; }
  get rtable$(): Arr<List> { return (this.rtable$p ??= fieldBox(this.rtable$v, "ptr")); }
  rteperminfos$v: List = null;
  rteperminfos$p: Arr<List> = null;
  get rteperminfos(): List { const p = this.rteperminfos$p; return p === null ? this.rteperminfos$v : p[0]; }
  set rteperminfos(v: List) { const p = this.rteperminfos$p; if (p === null) this.rteperminfos$v = v; else p[0] = v; }
  get rteperminfos$(): Arr<List> { return (this.rteperminfos$p ??= fieldBox(this.rteperminfos$v, "ptr")); }
  jointree: FromExpr = null;
  /** list of actions for MERGE (only) */
  mergeActionList: List = null;
  mergeTargetRelation: number = 0;
  mergeJoinCondition: Node = null;
  /** target list (of TargetEntry) */
  targetList$v: List = null;
  targetList$p: Arr<List> = null;
  get targetList(): List { const p = this.targetList$p; return p === null ? this.targetList$v : p[0]; }
  set targetList(v: List) { const p = this.targetList$p; if (p === null) this.targetList$v = v; else p[0] = v; }
  get targetList$(): Arr<List> { return (this.targetList$p ??= fieldBox(this.targetList$v, "ptr")); }
  override: OverridingKind = 0;
  /** ON CONFLICT DO NOTHING/SELECT/UPDATE */
  onConflict: OnConflictExpr = null;
  returningOldAlias: Ptr = null;
  returningNewAlias: Ptr = null;
  /** return-values list (of TargetEntry) */
  returningList: List = null;
  /** a list of SortGroupClause's */
  groupClause: List = null;
  /** was GROUP BY DISTINCT used? */
  groupDistinct$v: boolean = false;
  groupDistinct$p: Arr<boolean> = null;
  get groupDistinct(): boolean { const p = this.groupDistinct$p; return p === null ? this.groupDistinct$v : p[0]; }
  set groupDistinct(v: boolean) { const p = this.groupDistinct$p; if (p === null) this.groupDistinct$v = v; else p[0] = v; }
  get groupDistinct$(): Arr<boolean> { return (this.groupDistinct$p ??= fieldBox(this.groupDistinct$v, "bool")); }
  /** a list of GroupingSet's if present */
  groupingSets$v: List = null;
  groupingSets$p: Arr<List> = null;
  get groupingSets(): List { const p = this.groupingSets$p; return p === null ? this.groupingSets$v : p[0]; }
  set groupingSets(v: List) { const p = this.groupingSets$p; if (p === null) this.groupingSets$v = v; else p[0] = v; }
  get groupingSets$(): Arr<List> { return (this.groupingSets$p ??= fieldBox(this.groupingSets$v, "ptr")); }
  /** qualifications applied to groups */
  havingQual: Node = null;
  /** a list of WindowClause's */
  windowClause: List = null;
  /** a list of SortGroupClause's */
  distinctClause: List = null;
  /** a list of SortGroupClause's */
  sortClause: List = null;
  /** # of result tuples to skip (int8 expr) */
  limitOffset: Node = null;
  /** # of result tuples to return (int8 expr) */
  limitCount: Node = null;
  /** limit type */
  limitOption$v: LimitOption = 0;
  limitOption$p: Arr<LimitOption> = null;
  get limitOption(): LimitOption { const p = this.limitOption$p; return p === null ? this.limitOption$v : p[0]; }
  set limitOption(v: LimitOption) { const p = this.limitOption$p; if (p === null) this.limitOption$v = v; else p[0] = v; }
  get limitOption$(): Arr<LimitOption> { return (this.limitOption$p ??= fieldBox(this.limitOption$v, "e32")); }
  /** a list of RowMarkClause's */
  rowMarks: List = null;
  setOperations: Node = null;
  constraintDeps$v: List = null;
  constraintDeps$p: Arr<List> = null;
  get constraintDeps(): List { const p = this.constraintDeps$p; return p === null ? this.constraintDeps$v : p[0]; }
  set constraintDeps(v: List) { const p = this.constraintDeps$p; if (p === null) this.constraintDeps$v = v; else p[0] = v; }
  get constraintDeps$(): Arr<List> { return (this.constraintDeps$p ??= fieldBox(this.constraintDeps$v, "ptr")); }
  withCheckOptions: List = null;
  stmt_location: ParseLoc = 0;
  stmt_len: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.commandType = s.commandType; this.querySource = s.querySource; this.queryId = s.queryId; this.canSetTag = s.canSetTag; this.utilityStmt = s.utilityStmt; this.resultRelation = s.resultRelation; this.hasAggs = s.hasAggs; this.hasWindowFuncs = s.hasWindowFuncs; this.hasTargetSRFs = s.hasTargetSRFs; this.hasSubLinks = s.hasSubLinks; this.hasDistinctOn = s.hasDistinctOn; this.hasRecursive = s.hasRecursive; this.hasModifyingCTE = s.hasModifyingCTE; this.hasForUpdate = s.hasForUpdate; this.hasRowSecurity = s.hasRowSecurity; this.hasGroupRTE = s.hasGroupRTE; this.isReturn = s.isReturn; this.cteList = s.cteList; this.rtable = s.rtable; this.rteperminfos = s.rteperminfos; this.jointree = s.jointree; this.mergeActionList = s.mergeActionList; this.mergeTargetRelation = s.mergeTargetRelation; this.mergeJoinCondition = s.mergeJoinCondition; this.targetList = s.targetList; this.override = s.override; this.onConflict = s.onConflict; this.returningOldAlias = s.returningOldAlias; this.returningNewAlias = s.returningNewAlias; this.returningList = s.returningList; this.groupClause = s.groupClause; this.groupDistinct = s.groupDistinct; this.groupingSets = s.groupingSets; this.havingQual = s.havingQual; this.windowClause = s.windowClause; this.distinctClause = s.distinctClause; this.sortClause = s.sortClause; this.limitOffset = s.limitOffset; this.limitCount = s.limitCount; this.limitOption = s.limitOption; this.rowMarks = s.rowMarks; this.setOperations = s.setOperations; this.constraintDeps = s.constraintDeps; this.withCheckOptions = s.withCheckOptions; this.stmt_location = s.stmt_location; this.stmt_len = s.stmt_len; }
  $clear(): void { this.type = 0; this.commandType = 0; this.querySource = 0; this.queryId = 0n; this.canSetTag = false; this.utilityStmt = null; this.resultRelation = 0; this.hasAggs = false; this.hasWindowFuncs = false; this.hasTargetSRFs = false; this.hasSubLinks = false; this.hasDistinctOn = false; this.hasRecursive = false; this.hasModifyingCTE = false; this.hasForUpdate = false; this.hasRowSecurity = false; this.hasGroupRTE = false; this.isReturn = false; this.cteList = null; this.rtable = null; this.rteperminfos = null; this.jointree = null; this.mergeActionList = null; this.mergeTargetRelation = 0; this.mergeJoinCondition = null; this.targetList = null; this.override = 0; this.onConflict = null; this.returningOldAlias = null; this.returningNewAlias = null; this.returningList = null; this.groupClause = null; this.groupDistinct = false; this.groupingSets = null; this.havingQual = null; this.windowClause = null; this.distinctClause = null; this.sortClause = null; this.limitOffset = null; this.limitCount = null; this.limitOption = 0; this.rowMarks = null; this.setOperations = null; this.constraintDeps = null; this.withCheckOptions = null; this.stmt_location = 0; this.stmt_len = 0; }
  static at(p: Query, i: number): Query { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 280;
  static $layout: Layout = [["type", 0, "e32", 0], ["commandType", 4, "e32", 0], ["querySource", 8, "e32", 0], ["queryId", 16, "i64", 0], ["canSetTag", 24, "bool", 0], ["utilityStmt", 32, "ptr", 0], ["resultRelation", 40, "i32", 0], ["hasAggs", 44, "bool", 0], ["hasWindowFuncs", 45, "bool", 0], ["hasTargetSRFs", 46, "bool", 0], ["hasSubLinks", 47, "bool", 0], ["hasDistinctOn", 48, "bool", 0], ["hasRecursive", 49, "bool", 0], ["hasModifyingCTE", 50, "bool", 0], ["hasForUpdate", 51, "bool", 0], ["hasRowSecurity", 52, "bool", 0], ["hasGroupRTE", 53, "bool", 0], ["isReturn", 54, "bool", 0], ["cteList", 56, "ptr", 0], ["rtable", 64, "ptr", 0], ["rteperminfos", 72, "ptr", 0], ["jointree", 80, "ptr", 0], ["mergeActionList", 88, "ptr", 0], ["mergeTargetRelation", 96, "i32", 0], ["mergeJoinCondition", 104, "ptr", 0], ["targetList", 112, "ptr", 0], ["override", 120, "e32", 0], ["onConflict", 128, "ptr", 0], ["returningOldAlias", 136, "ptr", 0], ["returningNewAlias", 144, "ptr", 0], ["returningList", 152, "ptr", 0], ["groupClause", 160, "ptr", 0], ["groupDistinct", 168, "bool", 0], ["groupingSets", 176, "ptr", 0], ["havingQual", 184, "ptr", 0], ["windowClause", 192, "ptr", 0], ["distinctClause", 200, "ptr", 0], ["sortClause", 208, "ptr", 0], ["limitOffset", 216, "ptr", 0], ["limitCount", 224, "ptr", 0], ["limitOption", 232, "e32", 0], ["rowMarks", 240, "ptr", 0], ["setOperations", 248, "ptr", 0], ["constraintDeps", 256, "ptr", 0], ["withCheckOptions", 264, "ptr", 0], ["stmt_location", 272, "i32", 0], ["stmt_len", 276, "i32", 0]];
}

/**
 * TypeName - specifies a type in definitions
 *
 * For TypeName structures generated internally, it is often easier to
 * specify the type by OID than by name.  If "names" is NIL then the
 * actual type OID is given by typeOid, otherwise typeOid is unused.
 * Similarly, if "typmods" is NIL then the actual typmod is expected to
 * be prespecified in typemod, otherwise typemod is unused.
 *
 * If pct_type is true, then names is actually a field name and we look up
 * the type of that field.  Otherwise (the normal case), names is a type
 * name possibly qualified with schema and database name.
 */
export class TypeName extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String nodes) */
  names: List = null;
  /** type identified by OID */
  typeOid$v: Oid = 0;
  typeOid$p: Arr<Oid> = null;
  get typeOid(): Oid { const p = this.typeOid$p; return p === null ? this.typeOid$v : p[0]; }
  set typeOid(v: Oid) { const p = this.typeOid$p; if (p === null) this.typeOid$v = v; else p[0] = v; }
  get typeOid$(): Arr<Oid> { return (this.typeOid$p ??= fieldBox(this.typeOid$v, "u32")); }
  /** is a set? */
  setof$v: boolean = false;
  setof$p: Arr<boolean> = null;
  get setof(): boolean { const p = this.setof$p; return p === null ? this.setof$v : p[0]; }
  set setof(v: boolean) { const p = this.setof$p; if (p === null) this.setof$v = v; else p[0] = v; }
  get setof$(): Arr<boolean> { return (this.setof$p ??= fieldBox(this.setof$v, "bool")); }
  /** %TYPE specified? */
  pct_type$v: boolean = false;
  pct_type$p: Arr<boolean> = null;
  get pct_type(): boolean { const p = this.pct_type$p; return p === null ? this.pct_type$v : p[0]; }
  set pct_type(v: boolean) { const p = this.pct_type$p; if (p === null) this.pct_type$v = v; else p[0] = v; }
  get pct_type$(): Arr<boolean> { return (this.pct_type$p ??= fieldBox(this.pct_type$v, "bool")); }
  /** type modifier expression(s) */
  typmods: List = null;
  /** prespecified type modifier */
  typemod$v: number = 0;
  typemod$p: Arr<number> = null;
  get typemod(): number { const p = this.typemod$p; return p === null ? this.typemod$v : p[0]; }
  set typemod(v: number) { const p = this.typemod$p; if (p === null) this.typemod$v = v; else p[0] = v; }
  get typemod$(): Arr<number> { return (this.typemod$p ??= fieldBox(this.typemod$v, "i32")); }
  /** array bounds */
  arrayBounds: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.names = s.names; this.typeOid = s.typeOid; this.setof = s.setof; this.pct_type = s.pct_type; this.typmods = s.typmods; this.typemod = s.typemod; this.arrayBounds = s.arrayBounds; this.location = s.location; }
  $clear(): void { this.type = 0; this.names = null; this.typeOid = 0; this.setof = false; this.pct_type = false; this.typmods = null; this.typemod = 0; this.arrayBounds = null; this.location = 0; }
  static at(p: TypeName, i: number): TypeName { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["names", 8, "ptr", 0], ["typeOid", 16, "u32", 0], ["setof", 20, "bool", 0], ["pct_type", 21, "bool", 0], ["typmods", 24, "ptr", 0], ["typemod", 32, "i32", 0], ["arrayBounds", 40, "ptr", 0], ["location", 48, "i32", 0]];
}

/**
 * ColumnRef - specifies a reference to a column, or possibly a whole tuple
 *
 * The "fields" list must be nonempty.  It can contain String nodes
 * (representing names) and A_Star nodes (representing occurrence of a '*').
 * Currently, A_Star must appear only as the last list element --- the grammar
 * is responsible for enforcing this!
 *
 * Note: any container subscripting or selection of fields from composite columns
 * is represented by an A_Indirection node above the ColumnRef.  However,
 * for simplicity in the normal case, initial field selection from a table
 * name is represented within ColumnRef and not by adding A_Indirection.
 */
export class ColumnRef extends Struct {
  type: NodeTag = 0;
  /** field names (String nodes) or A_Star */
  fields: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.fields = s.fields; this.location = s.location; }
  $clear(): void { this.type = 0; this.fields = null; this.location = 0; }
  static at(p: ColumnRef, i: number): ColumnRef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["fields", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

/** ParamRef - specifies a $n parameter reference */
export class ParamRef extends Struct {
  type: NodeTag = 0;
  /** the number of the parameter */
  number$v: number = 0;
  number$p: Arr<number> = null;
  get number(): number { const p = this.number$p; return p === null ? this.number$v : p[0]; }
  set number(v: number) { const p = this.number$p; if (p === null) this.number$v = v; else p[0] = v; }
  get number$(): Arr<number> { return (this.number$p ??= fieldBox(this.number$v, "i32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.number = s.number; this.location = s.location; }
  $clear(): void { this.type = 0; this.number = 0; this.location = 0; }
  static at(p: ParamRef, i: number): ParamRef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["type", 0, "e32", 0], ["number", 4, "i32", 0], ["location", 8, "i32", 0]];
}

export class A_Expr extends Struct {
  type: NodeTag = 0;
  /** see above */
  kind$v: A_Expr_Kind = 0;
  kind$p: Arr<A_Expr_Kind> = null;
  get kind(): A_Expr_Kind { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: A_Expr_Kind) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<A_Expr_Kind> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  /** possibly-qualified name of operator */
  name: List = null;
  /** left argument, or NULL if none */
  lexpr: Node = null;
  /** right argument, or NULL if none */
  rexpr: Node = null;
  rexpr_list_start: ParseLoc = 0;
  rexpr_list_end: ParseLoc = 0;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.name = s.name; this.lexpr = s.lexpr; this.rexpr = s.rexpr; this.rexpr_list_start = s.rexpr_list_start; this.rexpr_list_end = s.rexpr_list_end; this.location = s.location; }
  $clear(): void { this.type = 0; this.kind = 0; this.name = null; this.lexpr = null; this.rexpr = null; this.rexpr_list_start = 0; this.rexpr_list_end = 0; this.location = 0; }
  static at(p: A_Expr, i: number): A_Expr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["name", 8, "ptr", 0], ["lexpr", 16, "ptr", 0], ["rexpr", 24, "ptr", 0], ["rexpr_list_start", 32, "i32", 0], ["rexpr_list_end", 36, "i32", 0], ["location", 40, "i32", 0]];
}

/**
 * A_Const - a literal constant
 *
 * Value nodes are inline for performance.  You can treat 'val' as a node,
 * as in IsA(&val, Integer).  'val' is not valid if isnull is true.
 */
export class ValUnion extends Struct {
  type: NodeTag = 0;
  ival$v: number = 0;
  ival$p: Arr<number> = null;
  get ival(): number { const p = this.ival$p; return p === null ? this.ival$v : p[0]; }
  set ival(v: number) { const p = this.ival$p; if (p === null) this.ival$v = v; else p[0] = v; }
  get ival$(): Arr<number> { return (this.ival$p ??= fieldBox(this.ival$v, "i32")); }
  fval: Ptr = null;
  boolval$v: boolean = false;
  boolval$p: Arr<boolean> = null;
  get boolval(): boolean { const p = this.boolval$p; return p === null ? this.boolval$v : p[0]; }
  set boolval(v: boolean) { const p = this.boolval$p; if (p === null) this.boolval$v = v; else p[0] = v; }
  get boolval$(): Arr<boolean> { return (this.boolval$p ??= fieldBox(this.boolval$v, "bool")); }
  sval: Ptr = null;
  bsval: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.ival = s.ival; this.fval = s.fval; this.boolval = s.boolval; this.sval = s.sval; this.bsval = s.bsval; }
  $clear(): void { this.type = 0; this.ival = 0; this.fval = null; this.boolval = false; this.sval = null; this.bsval = null; }
  static at(p: ValUnion, i: number): ValUnion { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["ival", 4, "i32", 0], ["fval", 8, "ptr", 0], ["boolval", 4, "bool", 0], ["sval", 8, "ptr", 0], ["bsval", 8, "ptr", 0]];
}

export class A_Const extends Struct {
  type: NodeTag = 0;
  val: ValUnion = new ValUnion();
  /** SQL NULL constant */
  isnull$v: boolean = false;
  isnull$p: Arr<boolean> = null;
  get isnull(): boolean { const p = this.isnull$p; return p === null ? this.isnull$v : p[0]; }
  set isnull(v: boolean) { const p = this.isnull$p; if (p === null) this.isnull$v = v; else p[0] = v; }
  get isnull$(): Arr<boolean> { return (this.isnull$p ??= fieldBox(this.isnull$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.val.$set(s.val); this.isnull = s.isnull; this.location = s.location; }
  $clear(): void { this.type = 0; this.val.$zero(); this.isnull = false; this.location = 0; }
  static at(p: A_Const, i: number): A_Const { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["val", 8, "obj", 0, () => ValUnion], ["isnull", 24, "bool", 0], ["location", 28, "i32", 0]];
}

/** TypeCast - a CAST expression */
export class TypeCast extends Struct {
  type: NodeTag = 0;
  /** the expression being casted */
  arg: Node = null;
  /** the target type */
  typeName: TypeName = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.arg = s.arg; this.typeName = s.typeName; this.location = s.location; }
  $clear(): void { this.type = 0; this.arg = null; this.typeName = null; this.location = 0; }
  static at(p: TypeCast, i: number): TypeCast { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["arg", 8, "ptr", 0], ["typeName", 16, "ptr", 0], ["location", 24, "i32", 0]];
}

/** CollateClause - a COLLATE expression */
export class CollateClause extends Struct {
  type: NodeTag = 0;
  /** input expression */
  arg: Node = null;
  /** possibly-qualified collation name */
  collname: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.arg = s.arg; this.collname = s.collname; this.location = s.location; }
  $clear(): void { this.type = 0; this.arg = null; this.collname = null; this.location = 0; }
  static at(p: CollateClause, i: number): CollateClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["arg", 8, "ptr", 0], ["collname", 16, "ptr", 0], ["location", 24, "i32", 0]];
}

export class RoleSpec extends Struct {
  type: NodeTag = 0;
  /** Type of this rolespec */
  roletype$v: RoleSpecType = 0;
  roletype$p: Arr<RoleSpecType> = null;
  get roletype(): RoleSpecType { const p = this.roletype$p; return p === null ? this.roletype$v : p[0]; }
  set roletype(v: RoleSpecType) { const p = this.roletype$p; if (p === null) this.roletype$v = v; else p[0] = v; }
  get roletype$(): Arr<RoleSpecType> { return (this.roletype$p ??= fieldBox(this.roletype$v, "e32")); }
  /** filled only for ROLESPEC_CSTRING */
  rolename: Ptr = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.roletype = s.roletype; this.rolename = s.rolename; this.location = s.location; }
  $clear(): void { this.type = 0; this.roletype = 0; this.rolename = null; this.location = 0; }
  static at(p: RoleSpec, i: number): RoleSpec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["roletype", 4, "e32", 0], ["rolename", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

/**
 * FuncCall - a function or aggregate invocation
 *
 * agg_order (if not NIL) indicates we saw 'foo(... ORDER BY ...)', or if
 * agg_within_group is true, it was 'foo(...) WITHIN GROUP (ORDER BY ...)'.
 * agg_star indicates we saw a 'foo(*)' construct, while agg_distinct
 * indicates we saw 'foo(DISTINCT ...)'.  In any of these cases, the
 * construct *must* be an aggregate call.  Otherwise, it might be either an
 * aggregate or some other kind of function.  However, if FILTER or OVER is
 * present it had better be an aggregate or window function.
 *
 * Normally, you'd initialize this via makeFuncCall() and then only change the
 * parts of the struct its defaults don't match afterwards, as needed.
 */
export class FuncCall extends Struct {
  type: NodeTag = 0;
  /** qualified name of function */
  funcname: List = null;
  /** the arguments (list of exprs) */
  args: List = null;
  /** ORDER BY (list of SortBy) */
  agg_order: List = null;
  /** FILTER clause, if any */
  agg_filter: Node = null;
  /** OVER clause, if any */
  over: WindowDef = null;
  /** ignore nulls for window function */
  ignore_nulls$v: number = 0;
  ignore_nulls$p: Arr<number> = null;
  get ignore_nulls(): number { const p = this.ignore_nulls$p; return p === null ? this.ignore_nulls$v : p[0]; }
  set ignore_nulls(v: number) { const p = this.ignore_nulls$p; if (p === null) this.ignore_nulls$v = v; else p[0] = v; }
  get ignore_nulls$(): Arr<number> { return (this.ignore_nulls$p ??= fieldBox(this.ignore_nulls$v, "i32")); }
  /** ORDER BY appeared in WITHIN GROUP */
  agg_within_group$v: boolean = false;
  agg_within_group$p: Arr<boolean> = null;
  get agg_within_group(): boolean { const p = this.agg_within_group$p; return p === null ? this.agg_within_group$v : p[0]; }
  set agg_within_group(v: boolean) { const p = this.agg_within_group$p; if (p === null) this.agg_within_group$v = v; else p[0] = v; }
  get agg_within_group$(): Arr<boolean> { return (this.agg_within_group$p ??= fieldBox(this.agg_within_group$v, "bool")); }
  /** argument was really '*' */
  agg_star$v: boolean = false;
  agg_star$p: Arr<boolean> = null;
  get agg_star(): boolean { const p = this.agg_star$p; return p === null ? this.agg_star$v : p[0]; }
  set agg_star(v: boolean) { const p = this.agg_star$p; if (p === null) this.agg_star$v = v; else p[0] = v; }
  get agg_star$(): Arr<boolean> { return (this.agg_star$p ??= fieldBox(this.agg_star$v, "bool")); }
  /** arguments were labeled DISTINCT */
  agg_distinct$v: boolean = false;
  agg_distinct$p: Arr<boolean> = null;
  get agg_distinct(): boolean { const p = this.agg_distinct$p; return p === null ? this.agg_distinct$v : p[0]; }
  set agg_distinct(v: boolean) { const p = this.agg_distinct$p; if (p === null) this.agg_distinct$v = v; else p[0] = v; }
  get agg_distinct$(): Arr<boolean> { return (this.agg_distinct$p ??= fieldBox(this.agg_distinct$v, "bool")); }
  /** last argument was labeled VARIADIC */
  func_variadic$v: boolean = false;
  func_variadic$p: Arr<boolean> = null;
  get func_variadic(): boolean { const p = this.func_variadic$p; return p === null ? this.func_variadic$v : p[0]; }
  set func_variadic(v: boolean) { const p = this.func_variadic$p; if (p === null) this.func_variadic$v = v; else p[0] = v; }
  get func_variadic$(): Arr<boolean> { return (this.func_variadic$p ??= fieldBox(this.func_variadic$v, "bool")); }
  /** how to display this node */
  funcformat$v: CoercionForm = 0;
  funcformat$p: Arr<CoercionForm> = null;
  get funcformat(): CoercionForm { const p = this.funcformat$p; return p === null ? this.funcformat$v : p[0]; }
  set funcformat(v: CoercionForm) { const p = this.funcformat$p; if (p === null) this.funcformat$v = v; else p[0] = v; }
  get funcformat$(): Arr<CoercionForm> { return (this.funcformat$p ??= fieldBox(this.funcformat$v, "e32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.funcname = s.funcname; this.args = s.args; this.agg_order = s.agg_order; this.agg_filter = s.agg_filter; this.over = s.over; this.ignore_nulls = s.ignore_nulls; this.agg_within_group = s.agg_within_group; this.agg_star = s.agg_star; this.agg_distinct = s.agg_distinct; this.func_variadic = s.func_variadic; this.funcformat = s.funcformat; this.location = s.location; }
  $clear(): void { this.type = 0; this.funcname = null; this.args = null; this.agg_order = null; this.agg_filter = null; this.over = null; this.ignore_nulls = 0; this.agg_within_group = false; this.agg_star = false; this.agg_distinct = false; this.func_variadic = false; this.funcformat = 0; this.location = 0; }
  static at(p: FuncCall, i: number): FuncCall { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["funcname", 8, "ptr", 0], ["args", 16, "ptr", 0], ["agg_order", 24, "ptr", 0], ["agg_filter", 32, "ptr", 0], ["over", 40, "ptr", 0], ["ignore_nulls", 48, "i32", 0], ["agg_within_group", 52, "bool", 0], ["agg_star", 53, "bool", 0], ["agg_distinct", 54, "bool", 0], ["func_variadic", 55, "bool", 0], ["funcformat", 56, "e32", 0], ["location", 60, "i32", 0]];
}

/**
 * A_Star - '*' representing all columns of a table or compound field
 *
 * This can appear within ColumnRef.fields, A_Indirection.indirection, and
 * ResTarget.indirection lists.
 */
export class A_Star extends Struct {
  type: NodeTag = 0;
  $copy(s: any): void { this.type = s.type; }
  $clear(): void { this.type = 0; }
  static at(p: A_Star, i: number): A_Star { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["type", 0, "e32", 0]];
}

/**
 * A_Indices - array subscript or slice bounds ([idx] or [lidx:uidx])
 *
 * In slice case, either or both of lidx and uidx can be NULL (omitted).
 * In non-slice case, uidx holds the single subscript and lidx is always NULL.
 */
export class A_Indices extends Struct {
  type: NodeTag = 0;
  /** true if slice (i.e., colon present) */
  is_slice$v: boolean = false;
  is_slice$p: Arr<boolean> = null;
  get is_slice(): boolean { const p = this.is_slice$p; return p === null ? this.is_slice$v : p[0]; }
  set is_slice(v: boolean) { const p = this.is_slice$p; if (p === null) this.is_slice$v = v; else p[0] = v; }
  get is_slice$(): Arr<boolean> { return (this.is_slice$p ??= fieldBox(this.is_slice$v, "bool")); }
  /** slice lower bound, if any */
  lidx: Node = null;
  /** subscript, or slice upper bound if any */
  uidx: Node = null;
  $copy(s: any): void { this.type = s.type; this.is_slice = s.is_slice; this.lidx = s.lidx; this.uidx = s.uidx; }
  $clear(): void { this.type = 0; this.is_slice = false; this.lidx = null; this.uidx = null; }
  static at(p: A_Indices, i: number): A_Indices { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["is_slice", 4, "bool", 0], ["lidx", 8, "ptr", 0], ["uidx", 16, "ptr", 0]];
}

/**
 * A_Indirection - select a field and/or array element from an expression
 *
 * The indirection list can contain A_Indices nodes (representing
 * subscripting), String nodes (representing field selection --- the
 * string value is the name of the field to select), and A_Star nodes
 * (representing selection of all fields of a composite type).
 * For example, a complex selection operation like
 *       (foo).field1[42][7].field2
 * would be represented with a single A_Indirection node having a 4-element
 * indirection list.
 *
 * Currently, A_Star must appear only as the last list element --- the grammar
 * is responsible for enforcing this!
 */
export class A_Indirection extends Struct {
  type: NodeTag = 0;
  /** the thing being selected from */
  arg: Node = null;
  /** subscripts and/or field names and/or * */
  indirection: List = null;
  $copy(s: any): void { this.type = s.type; this.arg = s.arg; this.indirection = s.indirection; }
  $clear(): void { this.type = 0; this.arg = null; this.indirection = null; }
  static at(p: A_Indirection, i: number): A_Indirection { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["arg", 8, "ptr", 0], ["indirection", 16, "ptr", 0]];
}

/** A_ArrayExpr - an ARRAY[] construct */
export class A_ArrayExpr extends Struct {
  type: NodeTag = 0;
  /** array element expressions */
  elements: List = null;
  /** start of the element list */
  list_start: ParseLoc = 0;
  /** end of the elements list */
  list_end: ParseLoc = 0;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.elements = s.elements; this.list_start = s.list_start; this.list_end = s.list_end; this.location = s.location; }
  $clear(): void { this.type = 0; this.elements = null; this.list_start = 0; this.list_end = 0; this.location = 0; }
  static at(p: A_ArrayExpr, i: number): A_ArrayExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["elements", 8, "ptr", 0], ["list_start", 16, "i32", 0], ["list_end", 20, "i32", 0], ["location", 24, "i32", 0]];
}

/**
 * ResTarget -
 *   result target (used in target list of pre-transformed parse trees)
 *
 * In a SELECT target list, 'name' is the column label from an
 * 'AS ColumnLabel' clause, or NULL if there was none, and 'val' is the
 * value expression itself.  The 'indirection' field is not used.
 *
 * INSERT uses ResTarget in its target-column-names list.  Here, 'name' is
 * the name of the destination column, 'indirection' stores any subscripts
 * attached to the destination, and 'val' is not used.
 *
 * In an UPDATE target list, 'name' is the name of the destination column,
 * 'indirection' stores any subscripts attached to the destination, and
 * 'val' is the expression to assign.
 *
 * See A_Indirection for more info about what can appear in 'indirection'.
 */
export class ResTarget extends Struct {
  type: NodeTag = 0;
  /** column name or NULL */
  name: Ptr = null;
  /** subscripts, field names, and '*', or NIL */
  indirection: List = null;
  /** the value expression to compute or assign */
  val: Node = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.indirection = s.indirection; this.val = s.val; this.location = s.location; }
  $clear(): void { this.type = 0; this.name = null; this.indirection = null; this.val = null; this.location = 0; }
  static at(p: ResTarget, i: number): ResTarget { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["indirection", 16, "ptr", 0], ["val", 24, "ptr", 0], ["location", 32, "i32", 0]];
}

/**
 * MultiAssignRef - element of a row source expression for UPDATE
 *
 * In an UPDATE target list, when we have SET (a,b,c) = row-valued-expression,
 * we generate separate ResTarget items for each of a,b,c.  Their "val" trees
 * are MultiAssignRef nodes numbered 1..n, linking to a common copy of the
 * row-valued-expression (which parse analysis will process only once, when
 * handling the MultiAssignRef with colno=1).
 */
export class MultiAssignRef extends Struct {
  type: NodeTag = 0;
  /** the row-valued expression */
  source: Node = null;
  /** column number for this target (1..n) */
  colno$v: number = 0;
  colno$p: Arr<number> = null;
  get colno(): number { const p = this.colno$p; return p === null ? this.colno$v : p[0]; }
  set colno(v: number) { const p = this.colno$p; if (p === null) this.colno$v = v; else p[0] = v; }
  get colno$(): Arr<number> { return (this.colno$p ??= fieldBox(this.colno$v, "i32")); }
  /** number of targets in the construct */
  ncolumns$v: number = 0;
  ncolumns$p: Arr<number> = null;
  get ncolumns(): number { const p = this.ncolumns$p; return p === null ? this.ncolumns$v : p[0]; }
  set ncolumns(v: number) { const p = this.ncolumns$p; if (p === null) this.ncolumns$v = v; else p[0] = v; }
  get ncolumns$(): Arr<number> { return (this.ncolumns$p ??= fieldBox(this.ncolumns$v, "i32")); }
  $copy(s: any): void { this.type = s.type; this.source = s.source; this.colno = s.colno; this.ncolumns = s.ncolumns; }
  $clear(): void { this.type = 0; this.source = null; this.colno = 0; this.ncolumns = 0; }
  static at(p: MultiAssignRef, i: number): MultiAssignRef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["source", 8, "ptr", 0], ["colno", 16, "i32", 0], ["ncolumns", 20, "i32", 0]];
}

/** SortBy - for ORDER BY clause */
export class SortBy extends Struct {
  type: NodeTag = 0;
  /** expression to sort on */
  node: Node = null;
  /** ASC/DESC/USING/default */
  sortby_dir$v: SortByDir = 0;
  sortby_dir$p: Arr<SortByDir> = null;
  get sortby_dir(): SortByDir { const p = this.sortby_dir$p; return p === null ? this.sortby_dir$v : p[0]; }
  set sortby_dir(v: SortByDir) { const p = this.sortby_dir$p; if (p === null) this.sortby_dir$v = v; else p[0] = v; }
  get sortby_dir$(): Arr<SortByDir> { return (this.sortby_dir$p ??= fieldBox(this.sortby_dir$v, "e32")); }
  /** NULLS FIRST/LAST */
  sortby_nulls$v: SortByNulls = 0;
  sortby_nulls$p: Arr<SortByNulls> = null;
  get sortby_nulls(): SortByNulls { const p = this.sortby_nulls$p; return p === null ? this.sortby_nulls$v : p[0]; }
  set sortby_nulls(v: SortByNulls) { const p = this.sortby_nulls$p; if (p === null) this.sortby_nulls$v = v; else p[0] = v; }
  get sortby_nulls$(): Arr<SortByNulls> { return (this.sortby_nulls$p ??= fieldBox(this.sortby_nulls$v, "e32")); }
  /** name of op to use, if SORTBY_USING */
  useOp: List = null;
  /** operator location, or -1 if none/unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.node = s.node; this.sortby_dir = s.sortby_dir; this.sortby_nulls = s.sortby_nulls; this.useOp = s.useOp; this.location = s.location; }
  $clear(): void { this.type = 0; this.node = null; this.sortby_dir = 0; this.sortby_nulls = 0; this.useOp = null; this.location = 0; }
  static at(p: SortBy, i: number): SortBy { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["node", 8, "ptr", 0], ["sortby_dir", 16, "e32", 0], ["sortby_nulls", 20, "e32", 0], ["useOp", 24, "ptr", 0], ["location", 32, "i32", 0]];
}

/**
 * WindowDef - raw representation of WINDOW and OVER clauses
 *
 * For entries in a WINDOW list, "name" is the window name being defined.
 * For OVER clauses, we use "name" for the "OVER window" syntax, or "refname"
 * for the "OVER (window)" syntax, which is subtly different --- the latter
 * implies overriding the window frame clause.
 */
export class WindowDef extends Struct {
  type: NodeTag = 0;
  /** window's own name */
  name: Ptr = null;
  /** referenced window name, if any */
  refname: Ptr = null;
  /** PARTITION BY expression list */
  partitionClause: List = null;
  /** ORDER BY (list of SortBy) */
  orderClause: List = null;
  /** frame_clause options, see below */
  frameOptions$v: number = 0;
  frameOptions$p: Arr<number> = null;
  get frameOptions(): number { const p = this.frameOptions$p; return p === null ? this.frameOptions$v : p[0]; }
  set frameOptions(v: number) { const p = this.frameOptions$p; if (p === null) this.frameOptions$v = v; else p[0] = v; }
  get frameOptions$(): Arr<number> { return (this.frameOptions$p ??= fieldBox(this.frameOptions$v, "i32")); }
  /** expression for starting bound, if any */
  startOffset: Node = null;
  /** expression for ending bound, if any */
  endOffset: Node = null;
  /** parse location, or -1 if none/unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.refname = s.refname; this.partitionClause = s.partitionClause; this.orderClause = s.orderClause; this.frameOptions = s.frameOptions; this.startOffset = s.startOffset; this.endOffset = s.endOffset; this.location = s.location; }
  $clear(): void { this.type = 0; this.name = null; this.refname = null; this.partitionClause = null; this.orderClause = null; this.frameOptions = 0; this.startOffset = null; this.endOffset = null; this.location = 0; }
  static at(p: WindowDef, i: number): WindowDef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["refname", 16, "ptr", 0], ["partitionClause", 24, "ptr", 0], ["orderClause", 32, "ptr", 0], ["frameOptions", 40, "i32", 0], ["startOffset", 48, "ptr", 0], ["endOffset", 56, "ptr", 0], ["location", 64, "i32", 0]];
}

/** RangeSubselect - subquery appearing in a FROM clause */
export class RangeSubselect extends Struct {
  type: NodeTag = 0;
  /** does it have LATERAL prefix? */
  lateral$v: boolean = false;
  lateral$p: Arr<boolean> = null;
  get lateral(): boolean { const p = this.lateral$p; return p === null ? this.lateral$v : p[0]; }
  set lateral(v: boolean) { const p = this.lateral$p; if (p === null) this.lateral$v = v; else p[0] = v; }
  get lateral$(): Arr<boolean> { return (this.lateral$p ??= fieldBox(this.lateral$v, "bool")); }
  /** the untransformed sub-select clause */
  subquery: Node = null;
  /** table alias & optional column aliases */
  alias: Alias = null;
  $copy(s: any): void { this.type = s.type; this.lateral = s.lateral; this.subquery = s.subquery; this.alias = s.alias; }
  $clear(): void { this.type = 0; this.lateral = false; this.subquery = null; this.alias = null; }
  static at(p: RangeSubselect, i: number): RangeSubselect { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["lateral", 4, "bool", 0], ["subquery", 8, "ptr", 0], ["alias", 16, "ptr", 0]];
}

/**
 * RangeFunction - function call appearing in a FROM clause
 *
 * functions is a List because we use this to represent the construct
 * ROWS FROM(func1(...), func2(...), ...).  Each element of this list is a
 * two-element sublist, the first element being the untransformed function
 * call tree, and the second element being a possibly-empty list of ColumnDef
 * nodes representing any columndef list attached to that function within the
 * ROWS FROM() syntax.
 *
 * alias and coldeflist represent any alias and/or columndef list attached
 * at the top level.  (We disallow coldeflist appearing both here and
 * per-function, but that's checked in parse analysis, not by the grammar.)
 */
export class RangeFunction extends Struct {
  type: NodeTag = 0;
  /** does it have LATERAL prefix? */
  lateral$v: boolean = false;
  lateral$p: Arr<boolean> = null;
  get lateral(): boolean { const p = this.lateral$p; return p === null ? this.lateral$v : p[0]; }
  set lateral(v: boolean) { const p = this.lateral$p; if (p === null) this.lateral$v = v; else p[0] = v; }
  get lateral$(): Arr<boolean> { return (this.lateral$p ??= fieldBox(this.lateral$v, "bool")); }
  /** does it have WITH ORDINALITY suffix? */
  ordinality$v: boolean = false;
  ordinality$p: Arr<boolean> = null;
  get ordinality(): boolean { const p = this.ordinality$p; return p === null ? this.ordinality$v : p[0]; }
  set ordinality(v: boolean) { const p = this.ordinality$p; if (p === null) this.ordinality$v = v; else p[0] = v; }
  get ordinality$(): Arr<boolean> { return (this.ordinality$p ??= fieldBox(this.ordinality$v, "bool")); }
  /** is result of ROWS FROM() syntax? */
  is_rowsfrom$v: boolean = false;
  is_rowsfrom$p: Arr<boolean> = null;
  get is_rowsfrom(): boolean { const p = this.is_rowsfrom$p; return p === null ? this.is_rowsfrom$v : p[0]; }
  set is_rowsfrom(v: boolean) { const p = this.is_rowsfrom$p; if (p === null) this.is_rowsfrom$v = v; else p[0] = v; }
  get is_rowsfrom$(): Arr<boolean> { return (this.is_rowsfrom$p ??= fieldBox(this.is_rowsfrom$v, "bool")); }
  /** per-function information, see above */
  functions: List = null;
  /** table alias & optional column aliases */
  alias: Alias = null;
  coldeflist: List = null;
  $copy(s: any): void { this.type = s.type; this.lateral = s.lateral; this.ordinality = s.ordinality; this.is_rowsfrom = s.is_rowsfrom; this.functions = s.functions; this.alias = s.alias; this.coldeflist = s.coldeflist; }
  $clear(): void { this.type = 0; this.lateral = false; this.ordinality = false; this.is_rowsfrom = false; this.functions = null; this.alias = null; this.coldeflist = null; }
  static at(p: RangeFunction, i: number): RangeFunction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["lateral", 4, "bool", 0], ["ordinality", 5, "bool", 0], ["is_rowsfrom", 6, "bool", 0], ["functions", 8, "ptr", 0], ["alias", 16, "ptr", 0], ["coldeflist", 24, "ptr", 0]];
}

/**
 * RangeTableFunc - raw form of "table functions" such as XMLTABLE
 *
 * Note: JSON_TABLE is also a "table function", but it uses JsonTable node,
 * not RangeTableFunc.
 */
export class RangeTableFunc extends Struct {
  type: NodeTag = 0;
  /** does it have LATERAL prefix? */
  lateral$v: boolean = false;
  lateral$p: Arr<boolean> = null;
  get lateral(): boolean { const p = this.lateral$p; return p === null ? this.lateral$v : p[0]; }
  set lateral(v: boolean) { const p = this.lateral$p; if (p === null) this.lateral$v = v; else p[0] = v; }
  get lateral$(): Arr<boolean> { return (this.lateral$p ??= fieldBox(this.lateral$v, "bool")); }
  /** document expression */
  docexpr: Node = null;
  /** row generator expression */
  rowexpr: Node = null;
  /** list of namespaces as ResTarget */
  namespaces: List = null;
  /** list of RangeTableFuncCol */
  columns: List = null;
  /** table alias & optional column aliases */
  alias: Alias = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.lateral = s.lateral; this.docexpr = s.docexpr; this.rowexpr = s.rowexpr; this.namespaces = s.namespaces; this.columns = s.columns; this.alias = s.alias; this.location = s.location; }
  $clear(): void { this.type = 0; this.lateral = false; this.docexpr = null; this.rowexpr = null; this.namespaces = null; this.columns = null; this.alias = null; this.location = 0; }
  static at(p: RangeTableFunc, i: number): RangeTableFunc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["lateral", 4, "bool", 0], ["docexpr", 8, "ptr", 0], ["rowexpr", 16, "ptr", 0], ["namespaces", 24, "ptr", 0], ["columns", 32, "ptr", 0], ["alias", 40, "ptr", 0], ["location", 48, "i32", 0]];
}

/**
 * RangeTableFuncCol - one column in a RangeTableFunc->columns
 *
 * If for_ordinality is true (FOR ORDINALITY), then the column is an int4
 * column and the rest of the fields are ignored.
 */
export class RangeTableFuncCol extends Struct {
  type: NodeTag = 0;
  /** name of generated column */
  colname: Ptr = null;
  /** type of generated column */
  typeName: TypeName = null;
  /** does it have FOR ORDINALITY? */
  for_ordinality$v: boolean = false;
  for_ordinality$p: Arr<boolean> = null;
  get for_ordinality(): boolean { const p = this.for_ordinality$p; return p === null ? this.for_ordinality$v : p[0]; }
  set for_ordinality(v: boolean) { const p = this.for_ordinality$p; if (p === null) this.for_ordinality$v = v; else p[0] = v; }
  get for_ordinality$(): Arr<boolean> { return (this.for_ordinality$p ??= fieldBox(this.for_ordinality$v, "bool")); }
  /** does it have NOT NULL? */
  is_not_null$v: boolean = false;
  is_not_null$p: Arr<boolean> = null;
  get is_not_null(): boolean { const p = this.is_not_null$p; return p === null ? this.is_not_null$v : p[0]; }
  set is_not_null(v: boolean) { const p = this.is_not_null$p; if (p === null) this.is_not_null$v = v; else p[0] = v; }
  get is_not_null$(): Arr<boolean> { return (this.is_not_null$p ??= fieldBox(this.is_not_null$v, "bool")); }
  /** column filter expression */
  colexpr: Node = null;
  /** column default value expression */
  coldefexpr: Node = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.colname = s.colname; this.typeName = s.typeName; this.for_ordinality = s.for_ordinality; this.is_not_null = s.is_not_null; this.colexpr = s.colexpr; this.coldefexpr = s.coldefexpr; this.location = s.location; }
  $clear(): void { this.type = 0; this.colname = null; this.typeName = null; this.for_ordinality = false; this.is_not_null = false; this.colexpr = null; this.coldefexpr = null; this.location = 0; }
  static at(p: RangeTableFuncCol, i: number): RangeTableFuncCol { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["colname", 8, "ptr", 0], ["typeName", 16, "ptr", 0], ["for_ordinality", 24, "bool", 0], ["is_not_null", 25, "bool", 0], ["colexpr", 32, "ptr", 0], ["coldefexpr", 40, "ptr", 0], ["location", 48, "i32", 0]];
}

/**
 * RangeTableSample - TABLESAMPLE appearing in a raw FROM clause
 *
 * This node, appearing only in raw parse trees, represents
 *   <relation> TABLESAMPLE <method> (<params>) REPEATABLE (<num>)
 * Currently, the <relation> can only be a RangeVar, but we might in future
 * allow RangeSubselect and other options.  Note that the RangeTableSample
 * is wrapped around the node representing the <relation>, rather than being
 * a subfield of it.
 */
export class RangeTableSample extends Struct {
  type: NodeTag = 0;
  /** relation to be sampled */
  relation: Node = null;
  /** sampling method name (possibly qualified) */
  method: List = null;
  /** argument(s) for sampling method */
  args: List = null;
  /** REPEATABLE expression, or NULL if none */
  repeatable: Node = null;
  /** method name location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.method = s.method; this.args = s.args; this.repeatable = s.repeatable; this.location = s.location; }
  $clear(): void { this.type = 0; this.relation = null; this.method = null; this.args = null; this.repeatable = null; this.location = 0; }
  static at(p: RangeTableSample, i: number): RangeTableSample { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["method", 16, "ptr", 0], ["args", 24, "ptr", 0], ["repeatable", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/**
 * ColumnDef - column definition (used in various creates)
 *
 * If the column has a default value, we may have the value expression
 * in either "raw" form (an untransformed parse tree) or "cooked" form
 * (a post-parse-analysis, executable expression tree), depending on
 * how this ColumnDef node was created (by parsing, or by inheritance
 * from an existing relation).  We should never have both in the same node!
 *
 * Similarly, we may have a COLLATE specification in either raw form
 * (represented as a CollateClause with arg==NULL) or cooked form
 * (the collation's OID).
 *
 * The constraints list may contain a CONSTR_DEFAULT item in a raw
 * parsetree produced by gram.y, but transformCreateStmt will remove
 * the item and set raw_default instead.  CONSTR_DEFAULT items
 * should not appear in any subsequent processing.
 */
export class ColumnDef extends Struct {
  type: NodeTag = 0;
  /** name of column */
  colname: Ptr = null;
  /** type of column */
  typeName: TypeName = null;
  /** compression method for column */
  compression: Ptr = null;
  /** number of times column is inherited */
  inhcount$v: number = 0;
  inhcount$p: Arr<number> = null;
  get inhcount(): number { const p = this.inhcount$p; return p === null ? this.inhcount$v : p[0]; }
  set inhcount(v: number) { const p = this.inhcount$p; if (p === null) this.inhcount$v = v; else p[0] = v; }
  get inhcount$(): Arr<number> { return (this.inhcount$p ??= fieldBox(this.inhcount$v, "i16")); }
  /** column has local (non-inherited) def'n */
  is_local$v: boolean = false;
  is_local$p: Arr<boolean> = null;
  get is_local(): boolean { const p = this.is_local$p; return p === null ? this.is_local$v : p[0]; }
  set is_local(v: boolean) { const p = this.is_local$p; if (p === null) this.is_local$v = v; else p[0] = v; }
  get is_local$(): Arr<boolean> { return (this.is_local$p ??= fieldBox(this.is_local$v, "bool")); }
  /** NOT NULL constraint specified? */
  is_not_null$v: boolean = false;
  is_not_null$p: Arr<boolean> = null;
  get is_not_null(): boolean { const p = this.is_not_null$p; return p === null ? this.is_not_null$v : p[0]; }
  set is_not_null(v: boolean) { const p = this.is_not_null$p; if (p === null) this.is_not_null$v = v; else p[0] = v; }
  get is_not_null$(): Arr<boolean> { return (this.is_not_null$p ??= fieldBox(this.is_not_null$v, "bool")); }
  /** column definition came from table type */
  is_from_type$v: boolean = false;
  is_from_type$p: Arr<boolean> = null;
  get is_from_type(): boolean { const p = this.is_from_type$p; return p === null ? this.is_from_type$v : p[0]; }
  set is_from_type(v: boolean) { const p = this.is_from_type$p; if (p === null) this.is_from_type$v = v; else p[0] = v; }
  get is_from_type$(): Arr<boolean> { return (this.is_from_type$p ??= fieldBox(this.is_from_type$v, "bool")); }
  /** attstorage setting, or 0 for default */
  storage: number = 0;
  /** attstorage setting name or NULL for default */
  storage_name: Ptr = null;
  /** default value (untransformed parse tree) */
  raw_default: Node = null;
  /** default value (transformed expr tree) */
  cooked_default: Node = null;
  /** attidentity setting */
  identity: number = 0;
  identitySequence: RangeVar = null;
  /** attgenerated setting */
  generated: number = 0;
  /** untransformed COLLATE spec, if any */
  collClause$v: CollateClause = null;
  collClause$p: Arr<CollateClause> = null;
  get collClause(): CollateClause { const p = this.collClause$p; return p === null ? this.collClause$v : p[0]; }
  set collClause(v: CollateClause) { const p = this.collClause$p; if (p === null) this.collClause$v = v; else p[0] = v; }
  get collClause$(): Arr<CollateClause> { return (this.collClause$p ??= fieldBox(this.collClause$v, "ptr")); }
  /** collation OID (InvalidOid if not set) */
  collOid$v: Oid = 0;
  collOid$p: Arr<Oid> = null;
  get collOid(): Oid { const p = this.collOid$p; return p === null ? this.collOid$v : p[0]; }
  set collOid(v: Oid) { const p = this.collOid$p; if (p === null) this.collOid$v = v; else p[0] = v; }
  get collOid$(): Arr<Oid> { return (this.collOid$p ??= fieldBox(this.collOid$v, "u32")); }
  /** other constraints on column */
  constraints$v: List = null;
  constraints$p: Arr<List> = null;
  get constraints(): List { const p = this.constraints$p; return p === null ? this.constraints$v : p[0]; }
  set constraints(v: List) { const p = this.constraints$p; if (p === null) this.constraints$v = v; else p[0] = v; }
  get constraints$(): Arr<List> { return (this.constraints$p ??= fieldBox(this.constraints$v, "ptr")); }
  /** per-column FDW options */
  fdwoptions: List = null;
  /** parse location, or -1 if none/unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.colname = s.colname; this.typeName = s.typeName; this.compression = s.compression; this.inhcount = s.inhcount; this.is_local = s.is_local; this.is_not_null = s.is_not_null; this.is_from_type = s.is_from_type; this.storage = s.storage; this.storage_name = s.storage_name; this.raw_default = s.raw_default; this.cooked_default = s.cooked_default; this.identity = s.identity; this.identitySequence = s.identitySequence; this.generated = s.generated; this.collClause = s.collClause; this.collOid = s.collOid; this.constraints = s.constraints; this.fdwoptions = s.fdwoptions; this.location = s.location; }
  $clear(): void { this.type = 0; this.colname = null; this.typeName = null; this.compression = null; this.inhcount = 0; this.is_local = false; this.is_not_null = false; this.is_from_type = false; this.storage = 0; this.storage_name = null; this.raw_default = null; this.cooked_default = null; this.identity = 0; this.identitySequence = null; this.generated = 0; this.collClause = null; this.collOid = 0; this.constraints = null; this.fdwoptions = null; this.location = 0; }
  static at(p: ColumnDef, i: number): ColumnDef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["type", 0, "e32", 0], ["colname", 8, "ptr", 0], ["typeName", 16, "ptr", 0], ["compression", 24, "ptr", 0], ["inhcount", 32, "i16", 0], ["is_local", 34, "bool", 0], ["is_not_null", 35, "bool", 0], ["is_from_type", 36, "bool", 0], ["storage", 37, "i8", 0], ["storage_name", 40, "ptr", 0], ["raw_default", 48, "ptr", 0], ["cooked_default", 56, "ptr", 0], ["identity", 64, "i8", 0], ["identitySequence", 72, "ptr", 0], ["generated", 80, "i8", 0], ["collClause", 88, "ptr", 0], ["collOid", 96, "u32", 0], ["constraints", 104, "ptr", 0], ["fdwoptions", 112, "ptr", 0], ["location", 120, "i32", 0]];
}

/** TableLikeClause - CREATE TABLE ( ... LIKE ... ) clause */
export class TableLikeClause extends Struct {
  type: NodeTag = 0;
  relation: RangeVar = null;
  /** OR of TableLikeOption flags */
  options$v: number = 0;
  options$p: Arr<number> = null;
  get options(): number { const p = this.options$p; return p === null ? this.options$v : p[0]; }
  set options(v: number) { const p = this.options$p; if (p === null) this.options$v = v; else p[0] = v; }
  get options$(): Arr<number> { return (this.options$p ??= fieldBox(this.options$v, "u32")); }
  /** If table has been looked up, its OID */
  relationOid$v: Oid = 0;
  relationOid$p: Arr<Oid> = null;
  get relationOid(): Oid { const p = this.relationOid$p; return p === null ? this.relationOid$v : p[0]; }
  set relationOid(v: Oid) { const p = this.relationOid$p; if (p === null) this.relationOid$v = v; else p[0] = v; }
  get relationOid$(): Arr<Oid> { return (this.relationOid$p ??= fieldBox(this.relationOid$v, "u32")); }
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.options = s.options; this.relationOid = s.relationOid; }
  $clear(): void { this.type = 0; this.relation = null; this.options = 0; this.relationOid = 0; }
  static at(p: TableLikeClause, i: number): TableLikeClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["options", 16, "u32", 0], ["relationOid", 20, "u32", 0]];
}

/**
 * IndexElem - index parameters (used in CREATE INDEX, and in ON CONFLICT)
 *
 * For a plain index attribute, 'name' is the name of the table column to
 * index, and 'expr' is NULL.  For an index expression, 'name' is NULL and
 * 'expr' is the expression tree.
 */
export class IndexElem extends Struct {
  type: NodeTag = 0;
  /** name of attribute to index, or NULL */
  name: Ptr = null;
  /** expression to index, or NULL */
  expr: Node = null;
  /** name for index column; NULL = default */
  indexcolname: Ptr = null;
  /** name of collation; NIL = default */
  collation: List = null;
  /** name of desired opclass; NIL = default */
  opclass: List = null;
  /** opclass-specific options, or NIL */
  opclassopts: List = null;
  /** ASC/DESC/default */
  ordering$v: SortByDir = 0;
  ordering$p: Arr<SortByDir> = null;
  get ordering(): SortByDir { const p = this.ordering$p; return p === null ? this.ordering$v : p[0]; }
  set ordering(v: SortByDir) { const p = this.ordering$p; if (p === null) this.ordering$v = v; else p[0] = v; }
  get ordering$(): Arr<SortByDir> { return (this.ordering$p ??= fieldBox(this.ordering$v, "e32")); }
  /** FIRST/LAST/default */
  nulls_ordering$v: SortByNulls = 0;
  nulls_ordering$p: Arr<SortByNulls> = null;
  get nulls_ordering(): SortByNulls { const p = this.nulls_ordering$p; return p === null ? this.nulls_ordering$v : p[0]; }
  set nulls_ordering(v: SortByNulls) { const p = this.nulls_ordering$p; if (p === null) this.nulls_ordering$v = v; else p[0] = v; }
  get nulls_ordering$(): Arr<SortByNulls> { return (this.nulls_ordering$p ??= fieldBox(this.nulls_ordering$v, "e32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.expr = s.expr; this.indexcolname = s.indexcolname; this.collation = s.collation; this.opclass = s.opclass; this.opclassopts = s.opclassopts; this.ordering = s.ordering; this.nulls_ordering = s.nulls_ordering; this.location = s.location; }
  $clear(): void { this.type = 0; this.name = null; this.expr = null; this.indexcolname = null; this.collation = null; this.opclass = null; this.opclassopts = null; this.ordering = 0; this.nulls_ordering = 0; this.location = 0; }
  static at(p: IndexElem, i: number): IndexElem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["expr", 16, "ptr", 0], ["indexcolname", 24, "ptr", 0], ["collation", 32, "ptr", 0], ["opclass", 40, "ptr", 0], ["opclassopts", 48, "ptr", 0], ["ordering", 56, "e32", 0], ["nulls_ordering", 60, "e32", 0], ["location", 64, "i32", 0]];
}

export class DefElem extends Struct {
  type: NodeTag = 0;
  /** NULL if unqualified name */
  defnamespace: Ptr = null;
  defname: Ptr = null;
  arg: Node = null;
  /** unspecified action, or SET/ADD/DROP */
  defaction$v: DefElemAction = 0;
  defaction$p: Arr<DefElemAction> = null;
  get defaction(): DefElemAction { const p = this.defaction$p; return p === null ? this.defaction$v : p[0]; }
  set defaction(v: DefElemAction) { const p = this.defaction$p; if (p === null) this.defaction$v = v; else p[0] = v; }
  get defaction$(): Arr<DefElemAction> { return (this.defaction$p ??= fieldBox(this.defaction$v, "e32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.defnamespace = s.defnamespace; this.defname = s.defname; this.arg = s.arg; this.defaction = s.defaction; this.location = s.location; }
  $clear(): void { this.type = 0; this.defnamespace = null; this.defname = null; this.arg = null; this.defaction = 0; this.location = 0; }
  static at(p: DefElem, i: number): DefElem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["defnamespace", 8, "ptr", 0], ["defname", 16, "ptr", 0], ["arg", 24, "ptr", 0], ["defaction", 32, "e32", 0], ["location", 36, "i32", 0]];
}

/**
 * LockingClause - raw representation of FOR [NO KEY] UPDATE/[KEY] SHARE
 *   options
 *
 * Note: lockedRels == NIL means "all relations in query".  Otherwise it
 * is a list of RangeVar nodes.  (We use RangeVar mainly because it carries
 * a location field --- currently, parse analysis insists on unqualified
 * names in LockingClause.)
 */
export class LockingClause extends Struct {
  type: NodeTag = 0;
  /** FOR [KEY] UPDATE/SHARE relations */
  lockedRels: List = null;
  strength$v: LockClauseStrength = 0;
  strength$p: Arr<LockClauseStrength> = null;
  get strength(): LockClauseStrength { const p = this.strength$p; return p === null ? this.strength$v : p[0]; }
  set strength(v: LockClauseStrength) { const p = this.strength$p; if (p === null) this.strength$v = v; else p[0] = v; }
  get strength$(): Arr<LockClauseStrength> { return (this.strength$p ??= fieldBox(this.strength$v, "e32")); }
  /** NOWAIT and SKIP LOCKED */
  waitPolicy$v: LockWaitPolicy = 0;
  waitPolicy$p: Arr<LockWaitPolicy> = null;
  get waitPolicy(): LockWaitPolicy { const p = this.waitPolicy$p; return p === null ? this.waitPolicy$v : p[0]; }
  set waitPolicy(v: LockWaitPolicy) { const p = this.waitPolicy$p; if (p === null) this.waitPolicy$v = v; else p[0] = v; }
  get waitPolicy$(): Arr<LockWaitPolicy> { return (this.waitPolicy$p ??= fieldBox(this.waitPolicy$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.lockedRels = s.lockedRels; this.strength = s.strength; this.waitPolicy = s.waitPolicy; }
  $clear(): void { this.type = 0; this.lockedRels = null; this.strength = 0; this.waitPolicy = 0; }
  static at(p: LockingClause, i: number): LockingClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["lockedRels", 8, "ptr", 0], ["strength", 16, "e32", 0], ["waitPolicy", 20, "e32", 0]];
}

/** XMLSERIALIZE (in raw parse tree only) */
export class XmlSerialize extends Struct {
  type: NodeTag = 0;
  /** DOCUMENT or CONTENT */
  xmloption$v: XmlOptionType = 0;
  xmloption$p: Arr<XmlOptionType> = null;
  get xmloption(): XmlOptionType { const p = this.xmloption$p; return p === null ? this.xmloption$v : p[0]; }
  set xmloption(v: XmlOptionType) { const p = this.xmloption$p; if (p === null) this.xmloption$v = v; else p[0] = v; }
  get xmloption$(): Arr<XmlOptionType> { return (this.xmloption$p ??= fieldBox(this.xmloption$v, "e32")); }
  expr: Node = null;
  typeName: TypeName = null;
  /** [NO] INDENT */
  indent$v: boolean = false;
  indent$p: Arr<boolean> = null;
  get indent(): boolean { const p = this.indent$p; return p === null ? this.indent$v : p[0]; }
  set indent(v: boolean) { const p = this.indent$p; if (p === null) this.indent$v = v; else p[0] = v; }
  get indent$(): Arr<boolean> { return (this.indent$p ??= fieldBox(this.indent$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.xmloption = s.xmloption; this.expr = s.expr; this.typeName = s.typeName; this.indent = s.indent; this.location = s.location; }
  $clear(): void { this.type = 0; this.xmloption = 0; this.expr = null; this.typeName = null; this.indent = false; this.location = 0; }
  static at(p: XmlSerialize, i: number): XmlSerialize { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["xmloption", 4, "e32", 0], ["expr", 8, "ptr", 0], ["typeName", 16, "ptr", 0], ["indent", 24, "bool", 0], ["location", 28, "i32", 0]];
}

/**
 * PartitionElem - parse-time representation of a single partition key
 *
 * expr can be either a raw expression tree or a parse-analyzed expression.
 * We don't store these on-disk, though.
 */
export class PartitionElem extends Struct {
  type: NodeTag = 0;
  /** name of column to partition on, or NULL */
  name: Ptr = null;
  /** expression to partition on, or NULL */
  expr: Node = null;
  /** name of collation; NIL = default */
  collation: List = null;
  /** name of desired opclass; NIL = default */
  opclass: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.expr = s.expr; this.collation = s.collation; this.opclass = s.opclass; this.location = s.location; }
  $clear(): void { this.type = 0; this.name = null; this.expr = null; this.collation = null; this.opclass = null; this.location = 0; }
  static at(p: PartitionElem, i: number): PartitionElem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["expr", 16, "ptr", 0], ["collation", 24, "ptr", 0], ["opclass", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/**
 * PartitionSpec - parse-time representation of a partition key specification
 *
 * This represents the key space we will be partitioning on.
 */
export class PartitionSpec extends Struct {
  type: NodeTag = 0;
  strategy$v: PartitionStrategy = 0;
  strategy$p: Arr<PartitionStrategy> = null;
  get strategy(): PartitionStrategy { const p = this.strategy$p; return p === null ? this.strategy$v : p[0]; }
  set strategy(v: PartitionStrategy) { const p = this.strategy$p; if (p === null) this.strategy$v = v; else p[0] = v; }
  get strategy$(): Arr<PartitionStrategy> { return (this.strategy$p ??= fieldBox(this.strategy$v, "e32")); }
  /** List of PartitionElems */
  partParams: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.strategy = s.strategy; this.partParams = s.partParams; this.location = s.location; }
  $clear(): void { this.type = 0; this.strategy = 0; this.partParams = null; this.location = 0; }
  static at(p: PartitionSpec, i: number): PartitionSpec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["strategy", 4, "e32", 0], ["partParams", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

/**
 * PartitionBoundSpec - a partition bound specification
 *
 * This represents the portion of the partition key space assigned to a
 * particular partition.  These are stored on disk in pg_class.relpartbound.
 */
export class PartitionBoundSpec extends Struct {
  type: NodeTag = 0;
  /** see PARTITION_STRATEGY codes above */
  strategy: number = 0;
  /** is it a default partition bound? */
  is_default$v: boolean = false;
  is_default$p: Arr<boolean> = null;
  get is_default(): boolean { const p = this.is_default$p; return p === null ? this.is_default$v : p[0]; }
  set is_default(v: boolean) { const p = this.is_default$p; if (p === null) this.is_default$v = v; else p[0] = v; }
  get is_default$(): Arr<boolean> { return (this.is_default$p ??= fieldBox(this.is_default$v, "bool")); }
  modulus$v: number = 0;
  modulus$p: Arr<number> = null;
  get modulus(): number { const p = this.modulus$p; return p === null ? this.modulus$v : p[0]; }
  set modulus(v: number) { const p = this.modulus$p; if (p === null) this.modulus$v = v; else p[0] = v; }
  get modulus$(): Arr<number> { return (this.modulus$p ??= fieldBox(this.modulus$v, "i32")); }
  remainder$v: number = 0;
  remainder$p: Arr<number> = null;
  get remainder(): number { const p = this.remainder$p; return p === null ? this.remainder$v : p[0]; }
  set remainder(v: number) { const p = this.remainder$p; if (p === null) this.remainder$v = v; else p[0] = v; }
  get remainder$(): Arr<number> { return (this.remainder$p ??= fieldBox(this.remainder$v, "i32")); }
  /** List of Consts (or A_Consts in raw tree) */
  listdatums: List = null;
  /** List of PartitionRangeDatums */
  lowerdatums: List = null;
  /** List of PartitionRangeDatums */
  upperdatums: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.strategy = s.strategy; this.is_default = s.is_default; this.modulus = s.modulus; this.remainder = s.remainder; this.listdatums = s.listdatums; this.lowerdatums = s.lowerdatums; this.upperdatums = s.upperdatums; this.location = s.location; }
  $clear(): void { this.type = 0; this.strategy = 0; this.is_default = false; this.modulus = 0; this.remainder = 0; this.listdatums = null; this.lowerdatums = null; this.upperdatums = null; this.location = 0; }
  static at(p: PartitionBoundSpec, i: number): PartitionBoundSpec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["strategy", 4, "i8", 0], ["is_default", 5, "bool", 0], ["modulus", 8, "i32", 0], ["remainder", 12, "i32", 0], ["listdatums", 16, "ptr", 0], ["lowerdatums", 24, "ptr", 0], ["upperdatums", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

export class PartitionRangeDatum extends Struct {
  type: NodeTag = 0;
  kind$v: PartitionRangeDatumKind = 0;
  kind$p: Arr<PartitionRangeDatumKind> = null;
  get kind(): PartitionRangeDatumKind { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: PartitionRangeDatumKind) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<PartitionRangeDatumKind> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  value: Node = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.value = s.value; this.location = s.location; }
  $clear(): void { this.type = 0; this.kind = 0; this.value = null; this.location = 0; }
  static at(p: PartitionRangeDatum, i: number): PartitionRangeDatum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["value", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

/** PartitionCmd - info for ALTER TABLE/INDEX ATTACH/DETACH PARTITION commands */
export class PartitionCmd extends Struct {
  type: NodeTag = 0;
  /** name of partition to attach/detach */
  name: RangeVar = null;
  /** FOR VALUES, if attaching */
  bound: PartitionBoundSpec = null;
  concurrent$v: boolean = false;
  concurrent$p: Arr<boolean> = null;
  get concurrent(): boolean { const p = this.concurrent$p; return p === null ? this.concurrent$v : p[0]; }
  set concurrent(v: boolean) { const p = this.concurrent$p; if (p === null) this.concurrent$v = v; else p[0] = v; }
  get concurrent$(): Arr<boolean> { return (this.concurrent$p ??= fieldBox(this.concurrent$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.bound = s.bound; this.concurrent = s.concurrent; }
  $clear(): void { this.type = 0; this.name = null; this.bound = null; this.concurrent = false; }
  static at(p: PartitionCmd, i: number): PartitionCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["bound", 16, "ptr", 0], ["concurrent", 24, "bool", 0]];
}

export class RangeTblEntry extends Struct {
  type: NodeTag = 0;
  alias: Alias = null;
  eref: Alias = null;
  /** see above */
  rtekind$v: RTEKind = 0;
  rtekind$p: Arr<RTEKind> = null;
  get rtekind(): RTEKind { const p = this.rtekind$p; return p === null ? this.rtekind$v : p[0]; }
  set rtekind(v: RTEKind) { const p = this.rtekind$p; if (p === null) this.rtekind$v = v; else p[0] = v; }
  get rtekind$(): Arr<RTEKind> { return (this.rtekind$p ??= fieldBox(this.rtekind$v, "e32")); }
  relid: Oid = 0;
  inh$v: boolean = false;
  inh$p: Arr<boolean> = null;
  get inh(): boolean { const p = this.inh$p; return p === null ? this.inh$v : p[0]; }
  set inh(v: boolean) { const p = this.inh$p; if (p === null) this.inh$v = v; else p[0] = v; }
  get inh$(): Arr<boolean> { return (this.inh$p ??= fieldBox(this.inh$v, "bool")); }
  relkind: number = 0;
  rellockmode: number = 0;
  perminfoindex: Index = 0;
  tablesample: TableSampleClause = null;
  subquery$v: Query = null;
  subquery$p: Arr<Query> = null;
  get subquery(): Query { const p = this.subquery$p; return p === null ? this.subquery$v : p[0]; }
  set subquery(v: Query) { const p = this.subquery$p; if (p === null) this.subquery$v = v; else p[0] = v; }
  get subquery$(): Arr<Query> { return (this.subquery$p ??= fieldBox(this.subquery$v, "ptr")); }
  security_barrier: boolean = false;
  jointype$v: JoinType = 0;
  jointype$p: Arr<JoinType> = null;
  get jointype(): JoinType { const p = this.jointype$p; return p === null ? this.jointype$v : p[0]; }
  set jointype(v: JoinType) { const p = this.jointype$p; if (p === null) this.jointype$v = v; else p[0] = v; }
  get jointype$(): Arr<JoinType> { return (this.jointype$p ??= fieldBox(this.jointype$v, "e32")); }
  joinmergedcols: number = 0;
  joinaliasvars: List = null;
  joinleftcols: List = null;
  joinrightcols: List = null;
  join_using_alias: Alias = null;
  functions: List = null;
  funcordinality$v: boolean = false;
  funcordinality$p: Arr<boolean> = null;
  get funcordinality(): boolean { const p = this.funcordinality$p; return p === null ? this.funcordinality$v : p[0]; }
  set funcordinality(v: boolean) { const p = this.funcordinality$p; if (p === null) this.funcordinality$v = v; else p[0] = v; }
  get funcordinality$(): Arr<boolean> { return (this.funcordinality$p ??= fieldBox(this.funcordinality$v, "bool")); }
  tablefunc: TableFunc = null;
  values_lists: List = null;
  ctename: Ptr = null;
  ctelevelsup$v: Index = 0;
  ctelevelsup$p: Arr<Index> = null;
  get ctelevelsup(): Index { const p = this.ctelevelsup$p; return p === null ? this.ctelevelsup$v : p[0]; }
  set ctelevelsup(v: Index) { const p = this.ctelevelsup$p; if (p === null) this.ctelevelsup$v = v; else p[0] = v; }
  get ctelevelsup$(): Arr<Index> { return (this.ctelevelsup$p ??= fieldBox(this.ctelevelsup$v, "u32")); }
  self_reference: boolean = false;
  coltypes: List = null;
  coltypmods: List = null;
  colcollations: List = null;
  enrname: Ptr = null;
  enrtuples: Cardinality = 0;
  groupexprs: List = null;
  lateral: boolean = false;
  inFromCl: boolean = false;
  securityQuals: List = null;
  $copy(s: any): void { this.type = s.type; this.alias = s.alias; this.eref = s.eref; this.rtekind = s.rtekind; this.relid = s.relid; this.inh = s.inh; this.relkind = s.relkind; this.rellockmode = s.rellockmode; this.perminfoindex = s.perminfoindex; this.tablesample = s.tablesample; this.subquery = s.subquery; this.security_barrier = s.security_barrier; this.jointype = s.jointype; this.joinmergedcols = s.joinmergedcols; this.joinaliasvars = s.joinaliasvars; this.joinleftcols = s.joinleftcols; this.joinrightcols = s.joinrightcols; this.join_using_alias = s.join_using_alias; this.functions = s.functions; this.funcordinality = s.funcordinality; this.tablefunc = s.tablefunc; this.values_lists = s.values_lists; this.ctename = s.ctename; this.ctelevelsup = s.ctelevelsup; this.self_reference = s.self_reference; this.coltypes = s.coltypes; this.coltypmods = s.coltypmods; this.colcollations = s.colcollations; this.enrname = s.enrname; this.enrtuples = s.enrtuples; this.groupexprs = s.groupexprs; this.lateral = s.lateral; this.inFromCl = s.inFromCl; this.securityQuals = s.securityQuals; }
  $clear(): void { this.type = 0; this.alias = null; this.eref = null; this.rtekind = 0; this.relid = 0; this.inh = false; this.relkind = 0; this.rellockmode = 0; this.perminfoindex = 0; this.tablesample = null; this.subquery = null; this.security_barrier = false; this.jointype = 0; this.joinmergedcols = 0; this.joinaliasvars = null; this.joinleftcols = null; this.joinrightcols = null; this.join_using_alias = null; this.functions = null; this.funcordinality = false; this.tablefunc = null; this.values_lists = null; this.ctename = null; this.ctelevelsup = 0; this.self_reference = false; this.coltypes = null; this.coltypmods = null; this.colcollations = null; this.enrname = null; this.enrtuples = 0; this.groupexprs = null; this.lateral = false; this.inFromCl = false; this.securityQuals = null; }
  static at(p: RangeTblEntry, i: number): RangeTblEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["type", 0, "e32", 0], ["alias", 8, "ptr", 0], ["eref", 16, "ptr", 0], ["rtekind", 24, "e32", 0], ["relid", 28, "u32", 0], ["inh", 32, "bool", 0], ["relkind", 33, "i8", 0], ["rellockmode", 36, "i32", 0], ["perminfoindex", 40, "u32", 0], ["tablesample", 48, "ptr", 0], ["subquery", 56, "ptr", 0], ["security_barrier", 64, "bool", 0], ["jointype", 68, "e32", 0], ["joinmergedcols", 72, "i32", 0], ["joinaliasvars", 80, "ptr", 0], ["joinleftcols", 88, "ptr", 0], ["joinrightcols", 96, "ptr", 0], ["join_using_alias", 104, "ptr", 0], ["functions", 112, "ptr", 0], ["funcordinality", 120, "bool", 0], ["tablefunc", 128, "ptr", 0], ["values_lists", 136, "ptr", 0], ["ctename", 144, "ptr", 0], ["ctelevelsup", 152, "u32", 0], ["self_reference", 156, "bool", 0], ["coltypes", 160, "ptr", 0], ["coltypmods", 168, "ptr", 0], ["colcollations", 176, "ptr", 0], ["enrname", 184, "ptr", 0], ["enrtuples", 192, "f64", 0], ["groupexprs", 200, "ptr", 0], ["lateral", 208, "bool", 0], ["inFromCl", 209, "bool", 0], ["securityQuals", 216, "ptr", 0]];
}

/**
 * RTEPermissionInfo
 *     Per-relation information for permission checking. Added to the Query
 *     node by the parser when adding the corresponding RTE to the query
 *     range table and subsequently editorialized on by the rewriter if
 *     needed after rule expansion.
 *
 * Only the relations directly mentioned in the query are checked for
 * access permissions by the core executor, so only their RTEPermissionInfos
 * are present in the Query.  However, extensions may want to check inheritance
 * children too, depending on the value of rte->inh, so it's copied in 'inh'
 * for their perusal.
 *
 * requiredPerms and checkAsUser specify run-time access permissions checks
 * to be performed at query startup.  The user must have *all* of the
 * permissions that are OR'd together in requiredPerms (never 0!).  If
 * checkAsUser is not zero, then do the permissions checks using the access
 * rights of that user, not the current effective user ID.  (This allows rules
 * to act as setuid gateways.)
 *
 * For SELECT/INSERT/UPDATE permissions, if the user doesn't have table-wide
 * permissions then it is sufficient to have the permissions on all columns
 * identified in selectedCols (for SELECT) and/or insertedCols and/or
 * updatedCols (INSERT with ON CONFLICT DO UPDATE may have all 3).
 * selectedCols, insertedCols and updatedCols are bitmapsets, which cannot have
 * negative integer members, so we subtract FirstLowInvalidHeapAttributeNumber
 * from column numbers before storing them in these fields.  A whole-row Var
 * reference is represented by setting the bit for InvalidAttrNumber.
 *
 * updatedCols is also used in some other places, for example, to determine
 * which triggers to fire and in FDWs to know which changed columns they need
 * to ship off.
 */
export class RTEPermissionInfo extends Struct {
  type: NodeTag = 0;
  /** relation OID */
  relid$v: Oid = 0;
  relid$p: Arr<Oid> = null;
  get relid(): Oid { const p = this.relid$p; return p === null ? this.relid$v : p[0]; }
  set relid(v: Oid) { const p = this.relid$p; if (p === null) this.relid$v = v; else p[0] = v; }
  get relid$(): Arr<Oid> { return (this.relid$p ??= fieldBox(this.relid$v, "u32")); }
  /** separately check inheritance children? */
  inh$v: boolean = false;
  inh$p: Arr<boolean> = null;
  get inh(): boolean { const p = this.inh$p; return p === null ? this.inh$v : p[0]; }
  set inh(v: boolean) { const p = this.inh$p; if (p === null) this.inh$v = v; else p[0] = v; }
  get inh$(): Arr<boolean> { return (this.inh$p ??= fieldBox(this.inh$v, "bool")); }
  /** bitmask of required access permissions */
  requiredPerms$v: AclMode = 0n;
  requiredPerms$p: Arr<AclMode> = null;
  get requiredPerms(): AclMode { const p = this.requiredPerms$p; return p === null ? this.requiredPerms$v : p[0]; }
  set requiredPerms(v: AclMode) { const p = this.requiredPerms$p; if (p === null) this.requiredPerms$v = v; else p[0] = v; }
  get requiredPerms$(): Arr<AclMode> { return (this.requiredPerms$p ??= fieldBox(this.requiredPerms$v, "u64")); }
  /** if valid, check access as this role */
  checkAsUser$v: Oid = 0;
  checkAsUser$p: Arr<Oid> = null;
  get checkAsUser(): Oid { const p = this.checkAsUser$p; return p === null ? this.checkAsUser$v : p[0]; }
  set checkAsUser(v: Oid) { const p = this.checkAsUser$p; if (p === null) this.checkAsUser$v = v; else p[0] = v; }
  get checkAsUser$(): Arr<Oid> { return (this.checkAsUser$p ??= fieldBox(this.checkAsUser$v, "u32")); }
  /** columns needing SELECT permission */
  selectedCols$v: Bitmapset = null;
  selectedCols$p: Arr<Bitmapset> = null;
  get selectedCols(): Bitmapset { const p = this.selectedCols$p; return p === null ? this.selectedCols$v : p[0]; }
  set selectedCols(v: Bitmapset) { const p = this.selectedCols$p; if (p === null) this.selectedCols$v = v; else p[0] = v; }
  get selectedCols$(): Arr<Bitmapset> { return (this.selectedCols$p ??= fieldBox(this.selectedCols$v, "ptr")); }
  /** columns needing INSERT permission */
  insertedCols$v: Bitmapset = null;
  insertedCols$p: Arr<Bitmapset> = null;
  get insertedCols(): Bitmapset { const p = this.insertedCols$p; return p === null ? this.insertedCols$v : p[0]; }
  set insertedCols(v: Bitmapset) { const p = this.insertedCols$p; if (p === null) this.insertedCols$v = v; else p[0] = v; }
  get insertedCols$(): Arr<Bitmapset> { return (this.insertedCols$p ??= fieldBox(this.insertedCols$v, "ptr")); }
  /** columns needing UPDATE permission */
  updatedCols: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.relid = s.relid; this.inh = s.inh; this.requiredPerms = s.requiredPerms; this.checkAsUser = s.checkAsUser; this.selectedCols = s.selectedCols; this.insertedCols = s.insertedCols; this.updatedCols = s.updatedCols; }
  $clear(): void { this.type = 0; this.relid = 0; this.inh = false; this.requiredPerms = 0n; this.checkAsUser = 0; this.selectedCols = null; this.insertedCols = null; this.updatedCols = null; }
  static at(p: RTEPermissionInfo, i: number): RTEPermissionInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["relid", 4, "u32", 0], ["inh", 8, "bool", 0], ["requiredPerms", 16, "u64", 0], ["checkAsUser", 24, "u32", 0], ["selectedCols", 32, "ptr", 0], ["insertedCols", 40, "ptr", 0], ["updatedCols", 48, "ptr", 0]];
}

/**
 * RangeTblFunction -
 *   RangeTblEntry subsidiary data for one function in a FUNCTION RTE.
 *
 * If the function had a column definition list (required for an
 * otherwise-unspecified RECORD result), funccolnames lists the names given
 * in the definition list, funccoltypes lists their declared column types,
 * funccoltypmods lists their typmods, funccolcollations their collations.
 * Otherwise, those fields are NIL.
 *
 * Notice we don't attempt to store info about the results of functions
 * returning named composite types, because those can change from time to
 * time.  We do however remember how many columns we thought the type had
 * (including dropped columns!), so that we can successfully ignore any
 * columns added after the query was parsed.
 */
export class RangeTblFunction extends Struct {
  type: NodeTag = 0;
  /** expression tree for func call */
  funcexpr: Node = null;
  funccolcount: number = 0;
  funccolnames: List = null;
  funccoltypes: List = null;
  funccoltypmods: List = null;
  funccolcollations: List = null;
  funcparams: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.funcexpr = s.funcexpr; this.funccolcount = s.funccolcount; this.funccolnames = s.funccolnames; this.funccoltypes = s.funccoltypes; this.funccoltypmods = s.funccoltypmods; this.funccolcollations = s.funccolcollations; this.funcparams = s.funcparams; }
  $clear(): void { this.type = 0; this.funcexpr = null; this.funccolcount = 0; this.funccolnames = null; this.funccoltypes = null; this.funccoltypmods = null; this.funccolcollations = null; this.funcparams = null; }
  static at(p: RangeTblFunction, i: number): RangeTblFunction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["funcexpr", 8, "ptr", 0], ["funccolcount", 16, "i32", 0], ["funccolnames", 24, "ptr", 0], ["funccoltypes", 32, "ptr", 0], ["funccoltypmods", 40, "ptr", 0], ["funccolcollations", 48, "ptr", 0], ["funcparams", 56, "ptr", 0]];
}

/**
 * TableSampleClause - TABLESAMPLE appearing in a transformed FROM clause
 *
 * Unlike RangeTableSample, this is a subnode of the relevant RangeTblEntry.
 */
export class TableSampleClause extends Struct {
  type: NodeTag = 0;
  /** OID of the tablesample handler function */
  tsmhandler$v: Oid = 0;
  tsmhandler$p: Arr<Oid> = null;
  get tsmhandler(): Oid { const p = this.tsmhandler$p; return p === null ? this.tsmhandler$v : p[0]; }
  set tsmhandler(v: Oid) { const p = this.tsmhandler$p; if (p === null) this.tsmhandler$v = v; else p[0] = v; }
  get tsmhandler$(): Arr<Oid> { return (this.tsmhandler$p ??= fieldBox(this.tsmhandler$v, "u32")); }
  /** tablesample argument expression(s) */
  args: List = null;
  /** REPEATABLE expression, or NULL if none */
  repeatable: Expr = null;
  $copy(s: any): void { this.type = s.type; this.tsmhandler = s.tsmhandler; this.args = s.args; this.repeatable = s.repeatable; }
  $clear(): void { this.type = 0; this.tsmhandler = 0; this.args = null; this.repeatable = null; }
  static at(p: TableSampleClause, i: number): TableSampleClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["tsmhandler", 4, "u32", 0], ["args", 8, "ptr", 0], ["repeatable", 16, "ptr", 0]];
}

export class WithCheckOption extends Struct {
  type: NodeTag = 0;
  /** kind of WCO */
  kind$v: WCOKind = 0;
  kind$p: Arr<WCOKind> = null;
  get kind(): WCOKind { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: WCOKind) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<WCOKind> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  /** name of relation that specified the WCO */
  relname: Ptr = null;
  /** name of RLS policy being checked */
  polname: Ptr = null;
  /** constraint qual to check */
  qual: Node = null;
  /** true for a cascaded WCO on a view */
  cascaded$v: boolean = false;
  cascaded$p: Arr<boolean> = null;
  get cascaded(): boolean { const p = this.cascaded$p; return p === null ? this.cascaded$v : p[0]; }
  set cascaded(v: boolean) { const p = this.cascaded$p; if (p === null) this.cascaded$v = v; else p[0] = v; }
  get cascaded$(): Arr<boolean> { return (this.cascaded$p ??= fieldBox(this.cascaded$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.relname = s.relname; this.polname = s.polname; this.qual = s.qual; this.cascaded = s.cascaded; }
  $clear(): void { this.type = 0; this.kind = 0; this.relname = null; this.polname = null; this.qual = null; this.cascaded = false; }
  static at(p: WithCheckOption, i: number): WithCheckOption { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["relname", 8, "ptr", 0], ["polname", 16, "ptr", 0], ["qual", 24, "ptr", 0], ["cascaded", 32, "bool", 0]];
}

/**
 * SortGroupClause -
 *   representation of ORDER BY, GROUP BY, PARTITION BY,
 *   DISTINCT, DISTINCT ON items
 *
 * You might think that ORDER BY is only interested in defining ordering,
 * and GROUP/DISTINCT are only interested in defining equality.  However,
 * one way to implement grouping is to sort and then apply a "uniq"-like
 * filter.  So it's also interesting to keep track of possible sort operators
 * for GROUP/DISTINCT, and in particular to try to sort for the grouping
 * in a way that will also yield a requested ORDER BY ordering.  So we need
 * to be able to compare ORDER BY and GROUP/DISTINCT lists, which motivates
 * the decision to give them the same representation.
 *
 * tleSortGroupRef must match ressortgroupref of exactly one entry of the
 *   query's targetlist; that is the expression to be sorted or grouped by.
 * eqop is the OID of the equality operator.
 * sortop is the OID of the ordering operator (a "<" or ">" operator),
 *   or InvalidOid if not available.
 * nulls_first means about what you'd expect.  If sortop is InvalidOid
 *   then nulls_first is meaningless and should be set to false.
 * hashable is true if eqop is hashable (note this condition also depends
 *   on the datatype of the input expression).
 *
 * In an ORDER BY item, all fields must be valid.  (The eqop isn't essential
 * here, but it's cheap to get it along with the sortop, and requiring it
 * to be valid eases comparisons to grouping items.)  Note that this isn't
 * actually enough information to determine an ordering: if the sortop is
 * collation-sensitive, a collation OID is needed too.  We don't store the
 * collation in SortGroupClause because it's not available at the time the
 * parser builds the SortGroupClause; instead, consult the exposed collation
 * of the referenced targetlist expression to find out what it is.
 *
 * In a grouping item, eqop must be valid.  If the eqop is a btree equality
 * operator, then sortop should be set to a compatible ordering operator.
 * We prefer to set eqop/sortop/nulls_first to match any ORDER BY item that
 * the query presents for the same tlist item.  If there is none, we just
 * use the default ordering op for the datatype.
 *
 * If the tlist item's type has a hash opclass but no btree opclass, then
 * we will set eqop to the hash equality operator, sortop to InvalidOid,
 * and nulls_first to false.  A grouping item of this kind can only be
 * implemented by hashing, and of course it'll never match an ORDER BY item.
 *
 * The hashable flag is provided since we generally have the requisite
 * information readily available when the SortGroupClause is constructed,
 * and it's relatively expensive to get it again later.  Note there is no
 * need for a "sortable" flag since OidIsValid(sortop) serves the purpose.
 *
 * A query might have both ORDER BY and DISTINCT (or DISTINCT ON) clauses.
 * In SELECT DISTINCT, the distinctClause list is as long or longer than the
 * sortClause list, while in SELECT DISTINCT ON it's typically shorter.
 * The two lists must match up to the end of the shorter one --- the parser
 * rearranges the distinctClause if necessary to make this true.  (This
 * restriction ensures that only one sort step is needed to both satisfy the
 * ORDER BY and set up for the Unique step.  This is semantically necessary
 * for DISTINCT ON, and presents no real drawback for DISTINCT.)
 */
export class SortGroupClause extends Struct {
  type: NodeTag = 0;
  /** reference into targetlist */
  tleSortGroupRef$v: Index = 0;
  tleSortGroupRef$p: Arr<Index> = null;
  get tleSortGroupRef(): Index { const p = this.tleSortGroupRef$p; return p === null ? this.tleSortGroupRef$v : p[0]; }
  set tleSortGroupRef(v: Index) { const p = this.tleSortGroupRef$p; if (p === null) this.tleSortGroupRef$v = v; else p[0] = v; }
  get tleSortGroupRef$(): Arr<Index> { return (this.tleSortGroupRef$p ??= fieldBox(this.tleSortGroupRef$v, "u32")); }
  /** the equality operator ('=' op) */
  eqop$v: Oid = 0;
  eqop$p: Arr<Oid> = null;
  get eqop(): Oid { const p = this.eqop$p; return p === null ? this.eqop$v : p[0]; }
  set eqop(v: Oid) { const p = this.eqop$p; if (p === null) this.eqop$v = v; else p[0] = v; }
  get eqop$(): Arr<Oid> { return (this.eqop$p ??= fieldBox(this.eqop$v, "u32")); }
  /** the ordering operator ('<' op), or 0 */
  sortop$v: Oid = 0;
  sortop$p: Arr<Oid> = null;
  get sortop(): Oid { const p = this.sortop$p; return p === null ? this.sortop$v : p[0]; }
  set sortop(v: Oid) { const p = this.sortop$p; if (p === null) this.sortop$v = v; else p[0] = v; }
  get sortop$(): Arr<Oid> { return (this.sortop$p ??= fieldBox(this.sortop$v, "u32")); }
  /** is sortop a "greater than" operator? */
  reverse_sort$v: boolean = false;
  reverse_sort$p: Arr<boolean> = null;
  get reverse_sort(): boolean { const p = this.reverse_sort$p; return p === null ? this.reverse_sort$v : p[0]; }
  set reverse_sort(v: boolean) { const p = this.reverse_sort$p; if (p === null) this.reverse_sort$v = v; else p[0] = v; }
  get reverse_sort$(): Arr<boolean> { return (this.reverse_sort$p ??= fieldBox(this.reverse_sort$v, "bool")); }
  /** do NULLs come before normal values? */
  nulls_first$v: boolean = false;
  nulls_first$p: Arr<boolean> = null;
  get nulls_first(): boolean { const p = this.nulls_first$p; return p === null ? this.nulls_first$v : p[0]; }
  set nulls_first(v: boolean) { const p = this.nulls_first$p; if (p === null) this.nulls_first$v = v; else p[0] = v; }
  get nulls_first$(): Arr<boolean> { return (this.nulls_first$p ??= fieldBox(this.nulls_first$v, "bool")); }
  hashable$v: boolean = false;
  hashable$p: Arr<boolean> = null;
  get hashable(): boolean { const p = this.hashable$p; return p === null ? this.hashable$v : p[0]; }
  set hashable(v: boolean) { const p = this.hashable$p; if (p === null) this.hashable$v = v; else p[0] = v; }
  get hashable$(): Arr<boolean> { return (this.hashable$p ??= fieldBox(this.hashable$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.tleSortGroupRef = s.tleSortGroupRef; this.eqop = s.eqop; this.sortop = s.sortop; this.reverse_sort = s.reverse_sort; this.nulls_first = s.nulls_first; this.hashable = s.hashable; }
  $clear(): void { this.type = 0; this.tleSortGroupRef = 0; this.eqop = 0; this.sortop = 0; this.reverse_sort = false; this.nulls_first = false; this.hashable = false; }
  static at(p: SortGroupClause, i: number): SortGroupClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["type", 0, "e32", 0], ["tleSortGroupRef", 4, "u32", 0], ["eqop", 8, "u32", 0], ["sortop", 12, "u32", 0], ["reverse_sort", 16, "bool", 0], ["nulls_first", 17, "bool", 0], ["hashable", 18, "bool", 0]];
}

export class GroupingSet extends Struct {
  type: NodeTag = 0;
  kind: GroupingSetKind = 0;
  content: List = null;
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.content = s.content; this.location = s.location; }
  $clear(): void { this.type = 0; this.kind = 0; this.content = null; this.location = 0; }
  static at(p: GroupingSet, i: number): GroupingSet { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["content", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

/**
 * WindowClause -
 *   transformed representation of WINDOW and OVER clauses
 *
 * A parsed Query's windowClause list contains these structs.  "name" is set
 * if the clause originally came from WINDOW, and is NULL if it originally
 * was an OVER clause (but note that we collapse out duplicate OVERs).
 * partitionClause and orderClause are lists of SortGroupClause structs.
 * partitionClause is sanitized by the query planner to remove any columns or
 * expressions belonging to redundant PathKeys.
 * If we have RANGE with offset PRECEDING/FOLLOWING, the semantics of that are
 * specified by startInRangeFunc/inRangeColl/inRangeAsc/inRangeNullsFirst
 * for the start offset, or endInRangeFunc/inRange* for the end offset.
 * winref is an ID number referenced by WindowFunc nodes; it must be unique
 * among the members of a Query's windowClause list.
 * When refname isn't null, the partitionClause is always copied from there;
 * the orderClause might or might not be copied (see copiedOrder); the framing
 * options are never copied, per spec.
 */
export class WindowClause extends Struct {
  type: NodeTag = 0;
  name: Ptr = null;
  refname: Ptr = null;
  /** PARTITION BY list */
  partitionClause$v: List = null;
  partitionClause$p: Arr<List> = null;
  get partitionClause(): List { const p = this.partitionClause$p; return p === null ? this.partitionClause$v : p[0]; }
  set partitionClause(v: List) { const p = this.partitionClause$p; if (p === null) this.partitionClause$v = v; else p[0] = v; }
  get partitionClause$(): Arr<List> { return (this.partitionClause$p ??= fieldBox(this.partitionClause$v, "ptr")); }
  orderClause: List = null;
  /** frame_clause options, see WindowDef */
  frameOptions$v: number = 0;
  frameOptions$p: Arr<number> = null;
  get frameOptions(): number { const p = this.frameOptions$p; return p === null ? this.frameOptions$v : p[0]; }
  set frameOptions(v: number) { const p = this.frameOptions$p; if (p === null) this.frameOptions$v = v; else p[0] = v; }
  get frameOptions$(): Arr<number> { return (this.frameOptions$p ??= fieldBox(this.frameOptions$v, "i32")); }
  /** expression for starting bound, if any */
  startOffset: Node = null;
  /** expression for ending bound, if any */
  endOffset: Node = null;
  startInRangeFunc$v: Oid = 0;
  startInRangeFunc$p: Arr<Oid> = null;
  get startInRangeFunc(): Oid { const p = this.startInRangeFunc$p; return p === null ? this.startInRangeFunc$v : p[0]; }
  set startInRangeFunc(v: Oid) { const p = this.startInRangeFunc$p; if (p === null) this.startInRangeFunc$v = v; else p[0] = v; }
  get startInRangeFunc$(): Arr<Oid> { return (this.startInRangeFunc$p ??= fieldBox(this.startInRangeFunc$v, "u32")); }
  endInRangeFunc$v: Oid = 0;
  endInRangeFunc$p: Arr<Oid> = null;
  get endInRangeFunc(): Oid { const p = this.endInRangeFunc$p; return p === null ? this.endInRangeFunc$v : p[0]; }
  set endInRangeFunc(v: Oid) { const p = this.endInRangeFunc$p; if (p === null) this.endInRangeFunc$v = v; else p[0] = v; }
  get endInRangeFunc$(): Arr<Oid> { return (this.endInRangeFunc$p ??= fieldBox(this.endInRangeFunc$v, "u32")); }
  inRangeColl: Oid = 0;
  inRangeAsc: boolean = false;
  inRangeNullsFirst: boolean = false;
  /** ID referenced by window functions */
  winref$v: Index = 0;
  winref$p: Arr<Index> = null;
  get winref(): Index { const p = this.winref$p; return p === null ? this.winref$v : p[0]; }
  set winref(v: Index) { const p = this.winref$p; if (p === null) this.winref$v = v; else p[0] = v; }
  get winref$(): Arr<Index> { return (this.winref$p ??= fieldBox(this.winref$v, "u32")); }
  copiedOrder: boolean = false;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.refname = s.refname; this.partitionClause = s.partitionClause; this.orderClause = s.orderClause; this.frameOptions = s.frameOptions; this.startOffset = s.startOffset; this.endOffset = s.endOffset; this.startInRangeFunc = s.startInRangeFunc; this.endInRangeFunc = s.endInRangeFunc; this.inRangeColl = s.inRangeColl; this.inRangeAsc = s.inRangeAsc; this.inRangeNullsFirst = s.inRangeNullsFirst; this.winref = s.winref; this.copiedOrder = s.copiedOrder; }
  $clear(): void { this.type = 0; this.name = null; this.refname = null; this.partitionClause = null; this.orderClause = null; this.frameOptions = 0; this.startOffset = null; this.endOffset = null; this.startInRangeFunc = 0; this.endInRangeFunc = 0; this.inRangeColl = 0; this.inRangeAsc = false; this.inRangeNullsFirst = false; this.winref = 0; this.copiedOrder = false; }
  static at(p: WindowClause, i: number): WindowClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["refname", 16, "ptr", 0], ["partitionClause", 24, "ptr", 0], ["orderClause", 32, "ptr", 0], ["frameOptions", 40, "i32", 0], ["startOffset", 48, "ptr", 0], ["endOffset", 56, "ptr", 0], ["startInRangeFunc", 64, "u32", 0], ["endInRangeFunc", 68, "u32", 0], ["inRangeColl", 72, "u32", 0], ["inRangeAsc", 76, "bool", 0], ["inRangeNullsFirst", 77, "bool", 0], ["winref", 80, "u32", 0], ["copiedOrder", 84, "bool", 0]];
}

/**
 * RowMarkClause -
 *    parser output representation of FOR [KEY] UPDATE/SHARE clauses
 *
 * Query.rowMarks contains a separate RowMarkClause node for each relation
 * identified as a FOR [KEY] UPDATE/SHARE target.  If one of these clauses
 * is applied to a subquery, we generate RowMarkClauses for all normal and
 * subquery rels in the subquery, but they are marked pushedDown = true to
 * distinguish them from clauses that were explicitly written at this query
 * level.  Also, Query.hasForUpdate tells whether there were explicit FOR
 * UPDATE/SHARE/KEY SHARE clauses in the current query level.
 */
export class RowMarkClause extends Struct {
  type: NodeTag = 0;
  /** range table index of target relation */
  rti$v: Index = 0;
  rti$p: Arr<Index> = null;
  get rti(): Index { const p = this.rti$p; return p === null ? this.rti$v : p[0]; }
  set rti(v: Index) { const p = this.rti$p; if (p === null) this.rti$v = v; else p[0] = v; }
  get rti$(): Arr<Index> { return (this.rti$p ??= fieldBox(this.rti$v, "u32")); }
  strength$v: LockClauseStrength = 0;
  strength$p: Arr<LockClauseStrength> = null;
  get strength(): LockClauseStrength { const p = this.strength$p; return p === null ? this.strength$v : p[0]; }
  set strength(v: LockClauseStrength) { const p = this.strength$p; if (p === null) this.strength$v = v; else p[0] = v; }
  get strength$(): Arr<LockClauseStrength> { return (this.strength$p ??= fieldBox(this.strength$v, "e32")); }
  /** NOWAIT and SKIP LOCKED */
  waitPolicy$v: LockWaitPolicy = 0;
  waitPolicy$p: Arr<LockWaitPolicy> = null;
  get waitPolicy(): LockWaitPolicy { const p = this.waitPolicy$p; return p === null ? this.waitPolicy$v : p[0]; }
  set waitPolicy(v: LockWaitPolicy) { const p = this.waitPolicy$p; if (p === null) this.waitPolicy$v = v; else p[0] = v; }
  get waitPolicy$(): Arr<LockWaitPolicy> { return (this.waitPolicy$p ??= fieldBox(this.waitPolicy$v, "e32")); }
  /** pushed down from higher query level? */
  pushedDown$v: boolean = false;
  pushedDown$p: Arr<boolean> = null;
  get pushedDown(): boolean { const p = this.pushedDown$p; return p === null ? this.pushedDown$v : p[0]; }
  set pushedDown(v: boolean) { const p = this.pushedDown$p; if (p === null) this.pushedDown$v = v; else p[0] = v; }
  get pushedDown$(): Arr<boolean> { return (this.pushedDown$p ??= fieldBox(this.pushedDown$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.rti = s.rti; this.strength = s.strength; this.waitPolicy = s.waitPolicy; this.pushedDown = s.pushedDown; }
  $clear(): void { this.type = 0; this.rti = 0; this.strength = 0; this.waitPolicy = 0; this.pushedDown = false; }
  static at(p: RowMarkClause, i: number): RowMarkClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["type", 0, "e32", 0], ["rti", 4, "u32", 0], ["strength", 8, "e32", 0], ["waitPolicy", 12, "e32", 0], ["pushedDown", 16, "bool", 0]];
}

/**
 * WithClause -
 *    representation of WITH clause
 *
 * Note: WithClause does not propagate into the Query representation;
 * but CommonTableExpr does.
 */
export class WithClause extends Struct {
  type: NodeTag = 0;
  /** list of CommonTableExprs */
  ctes: List = null;
  /** true = WITH RECURSIVE */
  recursive$v: boolean = false;
  recursive$p: Arr<boolean> = null;
  get recursive(): boolean { const p = this.recursive$p; return p === null ? this.recursive$v : p[0]; }
  set recursive(v: boolean) { const p = this.recursive$p; if (p === null) this.recursive$v = v; else p[0] = v; }
  get recursive$(): Arr<boolean> { return (this.recursive$p ??= fieldBox(this.recursive$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.ctes = s.ctes; this.recursive = s.recursive; this.location = s.location; }
  $clear(): void { this.type = 0; this.ctes = null; this.recursive = false; this.location = 0; }
  static at(p: WithClause, i: number): WithClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["ctes", 8, "ptr", 0], ["recursive", 16, "bool", 0], ["location", 20, "i32", 0]];
}

/**
 * InferClause -
 *   ON CONFLICT unique index inference clause
 *
 * Note: InferClause does not propagate into the Query representation.
 */
export class InferClause extends Struct {
  type: NodeTag = 0;
  /** IndexElems to infer unique index */
  indexElems: List = null;
  /** qualification (partial-index predicate) */
  whereClause: Node = null;
  /** Constraint name, or NULL if unnamed */
  conname: Ptr = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.indexElems = s.indexElems; this.whereClause = s.whereClause; this.conname = s.conname; this.location = s.location; }
  $clear(): void { this.type = 0; this.indexElems = null; this.whereClause = null; this.conname = null; this.location = 0; }
  static at(p: InferClause, i: number): InferClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["indexElems", 8, "ptr", 0], ["whereClause", 16, "ptr", 0], ["conname", 24, "ptr", 0], ["location", 32, "i32", 0]];
}

/**
 * OnConflictClause -
 *   representation of ON CONFLICT clause
 *
 * Note: OnConflictClause does not propagate into the Query representation.
 */
export class OnConflictClause extends Struct {
  type: NodeTag = 0;
  /** DO NOTHING, SELECT, or UPDATE */
  action$v: OnConflictAction = 0;
  action$p: Arr<OnConflictAction> = null;
  get action(): OnConflictAction { const p = this.action$p; return p === null ? this.action$v : p[0]; }
  set action(v: OnConflictAction) { const p = this.action$p; if (p === null) this.action$v = v; else p[0] = v; }
  get action$(): Arr<OnConflictAction> { return (this.action$p ??= fieldBox(this.action$v, "e32")); }
  /** Optional index inference clause */
  infer: InferClause = null;
  /** lock strength for DO SELECT */
  lockStrength$v: LockClauseStrength = 0;
  lockStrength$p: Arr<LockClauseStrength> = null;
  get lockStrength(): LockClauseStrength { const p = this.lockStrength$p; return p === null ? this.lockStrength$v : p[0]; }
  set lockStrength(v: LockClauseStrength) { const p = this.lockStrength$p; if (p === null) this.lockStrength$v = v; else p[0] = v; }
  get lockStrength$(): Arr<LockClauseStrength> { return (this.lockStrength$p ??= fieldBox(this.lockStrength$v, "e32")); }
  /** target list (of ResTarget) for DO UPDATE */
  targetList: List = null;
  /** qualifications */
  whereClause: Node = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.action = s.action; this.infer = s.infer; this.lockStrength = s.lockStrength; this.targetList = s.targetList; this.whereClause = s.whereClause; this.location = s.location; }
  $clear(): void { this.type = 0; this.action = 0; this.infer = null; this.lockStrength = 0; this.targetList = null; this.whereClause = null; this.location = 0; }
  static at(p: OnConflictClause, i: number): OnConflictClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["action", 4, "e32", 0], ["infer", 8, "ptr", 0], ["lockStrength", 16, "e32", 0], ["targetList", 24, "ptr", 0], ["whereClause", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

export class CTESearchClause extends Struct {
  type: NodeTag = 0;
  search_col_list: List = null;
  search_breadth_first$v: boolean = false;
  search_breadth_first$p: Arr<boolean> = null;
  get search_breadth_first(): boolean { const p = this.search_breadth_first$p; return p === null ? this.search_breadth_first$v : p[0]; }
  set search_breadth_first(v: boolean) { const p = this.search_breadth_first$p; if (p === null) this.search_breadth_first$v = v; else p[0] = v; }
  get search_breadth_first$(): Arr<boolean> { return (this.search_breadth_first$p ??= fieldBox(this.search_breadth_first$v, "bool")); }
  search_seq_column: Ptr = null;
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.search_col_list = s.search_col_list; this.search_breadth_first = s.search_breadth_first; this.search_seq_column = s.search_seq_column; this.location = s.location; }
  $clear(): void { this.type = 0; this.search_col_list = null; this.search_breadth_first = false; this.search_seq_column = null; this.location = 0; }
  static at(p: CTESearchClause, i: number): CTESearchClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["search_col_list", 8, "ptr", 0], ["search_breadth_first", 16, "bool", 0], ["search_seq_column", 24, "ptr", 0], ["location", 32, "i32", 0]];
}

export class CTECycleClause extends Struct {
  type: NodeTag = 0;
  cycle_col_list: List = null;
  cycle_mark_column: Ptr = null;
  cycle_mark_value: Node = null;
  cycle_mark_default: Node = null;
  cycle_path_column: Ptr = null;
  location: ParseLoc = 0;
  /** common type of _value and _default */
  cycle_mark_type$v: Oid = 0;
  cycle_mark_type$p: Arr<Oid> = null;
  get cycle_mark_type(): Oid { const p = this.cycle_mark_type$p; return p === null ? this.cycle_mark_type$v : p[0]; }
  set cycle_mark_type(v: Oid) { const p = this.cycle_mark_type$p; if (p === null) this.cycle_mark_type$v = v; else p[0] = v; }
  get cycle_mark_type$(): Arr<Oid> { return (this.cycle_mark_type$p ??= fieldBox(this.cycle_mark_type$v, "u32")); }
  cycle_mark_typmod$v: number = 0;
  cycle_mark_typmod$p: Arr<number> = null;
  get cycle_mark_typmod(): number { const p = this.cycle_mark_typmod$p; return p === null ? this.cycle_mark_typmod$v : p[0]; }
  set cycle_mark_typmod(v: number) { const p = this.cycle_mark_typmod$p; if (p === null) this.cycle_mark_typmod$v = v; else p[0] = v; }
  get cycle_mark_typmod$(): Arr<number> { return (this.cycle_mark_typmod$p ??= fieldBox(this.cycle_mark_typmod$v, "i32")); }
  cycle_mark_collation$v: Oid = 0;
  cycle_mark_collation$p: Arr<Oid> = null;
  get cycle_mark_collation(): Oid { const p = this.cycle_mark_collation$p; return p === null ? this.cycle_mark_collation$v : p[0]; }
  set cycle_mark_collation(v: Oid) { const p = this.cycle_mark_collation$p; if (p === null) this.cycle_mark_collation$v = v; else p[0] = v; }
  get cycle_mark_collation$(): Arr<Oid> { return (this.cycle_mark_collation$p ??= fieldBox(this.cycle_mark_collation$v, "u32")); }
  /** <> operator for type */
  cycle_mark_neop$v: Oid = 0;
  cycle_mark_neop$p: Arr<Oid> = null;
  get cycle_mark_neop(): Oid { const p = this.cycle_mark_neop$p; return p === null ? this.cycle_mark_neop$v : p[0]; }
  set cycle_mark_neop(v: Oid) { const p = this.cycle_mark_neop$p; if (p === null) this.cycle_mark_neop$v = v; else p[0] = v; }
  get cycle_mark_neop$(): Arr<Oid> { return (this.cycle_mark_neop$p ??= fieldBox(this.cycle_mark_neop$v, "u32")); }
  $copy(s: any): void { this.type = s.type; this.cycle_col_list = s.cycle_col_list; this.cycle_mark_column = s.cycle_mark_column; this.cycle_mark_value = s.cycle_mark_value; this.cycle_mark_default = s.cycle_mark_default; this.cycle_path_column = s.cycle_path_column; this.location = s.location; this.cycle_mark_type = s.cycle_mark_type; this.cycle_mark_typmod = s.cycle_mark_typmod; this.cycle_mark_collation = s.cycle_mark_collation; this.cycle_mark_neop = s.cycle_mark_neop; }
  $clear(): void { this.type = 0; this.cycle_col_list = null; this.cycle_mark_column = null; this.cycle_mark_value = null; this.cycle_mark_default = null; this.cycle_path_column = null; this.location = 0; this.cycle_mark_type = 0; this.cycle_mark_typmod = 0; this.cycle_mark_collation = 0; this.cycle_mark_neop = 0; }
  static at(p: CTECycleClause, i: number): CTECycleClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "e32", 0], ["cycle_col_list", 8, "ptr", 0], ["cycle_mark_column", 16, "ptr", 0], ["cycle_mark_value", 24, "ptr", 0], ["cycle_mark_default", 32, "ptr", 0], ["cycle_path_column", 40, "ptr", 0], ["location", 48, "i32", 0], ["cycle_mark_type", 52, "u32", 0], ["cycle_mark_typmod", 56, "i32", 0], ["cycle_mark_collation", 60, "u32", 0], ["cycle_mark_neop", 64, "u32", 0]];
}

export class CommonTableExpr extends Struct {
  type: NodeTag = 0;
  ctename: Ptr = null;
  aliascolnames: List = null;
  /** is this an optimization fence? */
  ctematerialized$v: CTEMaterialize = 0;
  ctematerialized$p: Arr<CTEMaterialize> = null;
  get ctematerialized(): CTEMaterialize { const p = this.ctematerialized$p; return p === null ? this.ctematerialized$v : p[0]; }
  set ctematerialized(v: CTEMaterialize) { const p = this.ctematerialized$p; if (p === null) this.ctematerialized$v = v; else p[0] = v; }
  get ctematerialized$(): Arr<CTEMaterialize> { return (this.ctematerialized$p ??= fieldBox(this.ctematerialized$v, "e32")); }
  /** the CTE's subquery */
  ctequery: Node = null;
  search_clause: CTESearchClause = null;
  cycle_clause: CTECycleClause = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  cterecursive: boolean = false;
  cterefcount: number = 0;
  ctecolnames: List = null;
  ctecoltypes: List = null;
  ctecoltypmods: List = null;
  ctecolcollations: List = null;
  $copy(s: any): void { this.type = s.type; this.ctename = s.ctename; this.aliascolnames = s.aliascolnames; this.ctematerialized = s.ctematerialized; this.ctequery = s.ctequery; this.search_clause = s.search_clause; this.cycle_clause = s.cycle_clause; this.location = s.location; this.cterecursive = s.cterecursive; this.cterefcount = s.cterefcount; this.ctecolnames = s.ctecolnames; this.ctecoltypes = s.ctecoltypes; this.ctecoltypmods = s.ctecoltypmods; this.ctecolcollations = s.ctecolcollations; }
  $clear(): void { this.type = 0; this.ctename = null; this.aliascolnames = null; this.ctematerialized = 0; this.ctequery = null; this.search_clause = null; this.cycle_clause = null; this.location = 0; this.cterecursive = false; this.cterefcount = 0; this.ctecolnames = null; this.ctecoltypes = null; this.ctecoltypmods = null; this.ctecolcollations = null; }
  static at(p: CommonTableExpr, i: number): CommonTableExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["type", 0, "e32", 0], ["ctename", 8, "ptr", 0], ["aliascolnames", 16, "ptr", 0], ["ctematerialized", 24, "e32", 0], ["ctequery", 32, "ptr", 0], ["search_clause", 40, "ptr", 0], ["cycle_clause", 48, "ptr", 0], ["location", 56, "i32", 0], ["cterecursive", 60, "bool", 0], ["cterefcount", 64, "i32", 0], ["ctecolnames", 72, "ptr", 0], ["ctecoltypes", 80, "ptr", 0], ["ctecoltypmods", 88, "ptr", 0], ["ctecolcollations", 96, "ptr", 0]];
}

/**
 * MergeWhenClause -
 *   raw parser representation of a WHEN clause in a MERGE statement
 *
 * This is transformed into MergeAction by parse analysis
 */
export class MergeWhenClause extends Struct {
  type: NodeTag = 0;
  /** MATCHED/NOT MATCHED BY SOURCE/TARGET */
  matchKind$v: MergeMatchKind = 0;
  matchKind$p: Arr<MergeMatchKind> = null;
  get matchKind(): MergeMatchKind { const p = this.matchKind$p; return p === null ? this.matchKind$v : p[0]; }
  set matchKind(v: MergeMatchKind) { const p = this.matchKind$p; if (p === null) this.matchKind$v = v; else p[0] = v; }
  get matchKind$(): Arr<MergeMatchKind> { return (this.matchKind$p ??= fieldBox(this.matchKind$v, "e32")); }
  /** INSERT/UPDATE/DELETE/DO NOTHING */
  commandType$v: CmdType = 0;
  commandType$p: Arr<CmdType> = null;
  get commandType(): CmdType { const p = this.commandType$p; return p === null ? this.commandType$v : p[0]; }
  set commandType(v: CmdType) { const p = this.commandType$p; if (p === null) this.commandType$v = v; else p[0] = v; }
  get commandType$(): Arr<CmdType> { return (this.commandType$p ??= fieldBox(this.commandType$v, "e32")); }
  /** OVERRIDING clause */
  override$v: OverridingKind = 0;
  override$p: Arr<OverridingKind> = null;
  get override(): OverridingKind { const p = this.override$p; return p === null ? this.override$v : p[0]; }
  set override(v: OverridingKind) { const p = this.override$p; if (p === null) this.override$v = v; else p[0] = v; }
  get override$(): Arr<OverridingKind> { return (this.override$p ??= fieldBox(this.override$v, "e32")); }
  /** WHEN conditions (raw parser) */
  condition: Node = null;
  /** INSERT/UPDATE targetlist */
  targetList: List = null;
  /** VALUES to INSERT, or NULL */
  values: List = null;
  $copy(s: any): void { this.type = s.type; this.matchKind = s.matchKind; this.commandType = s.commandType; this.override = s.override; this.condition = s.condition; this.targetList = s.targetList; this.values = s.values; }
  $clear(): void { this.type = 0; this.matchKind = 0; this.commandType = 0; this.override = 0; this.condition = null; this.targetList = null; this.values = null; }
  static at(p: MergeWhenClause, i: number): MergeWhenClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["matchKind", 4, "e32", 0], ["commandType", 8, "e32", 0], ["override", 12, "e32", 0], ["condition", 16, "ptr", 0], ["targetList", 24, "ptr", 0], ["values", 32, "ptr", 0]];
}

/**
 * ReturningOption -
 *   An individual option in the RETURNING WITH(...) list
 */
export class ReturningOption extends Struct {
  type: NodeTag = 0;
  /** specified option */
  option$v: ReturningOptionKind = 0;
  option$p: Arr<ReturningOptionKind> = null;
  get option(): ReturningOptionKind { const p = this.option$p; return p === null ? this.option$v : p[0]; }
  set option(v: ReturningOptionKind) { const p = this.option$p; if (p === null) this.option$v = v; else p[0] = v; }
  get option$(): Arr<ReturningOptionKind> { return (this.option$p ??= fieldBox(this.option$v, "e32")); }
  /** option's value */
  value: Ptr = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.option = s.option; this.value = s.value; this.location = s.location; }
  $clear(): void { this.type = 0; this.option = 0; this.value = null; this.location = 0; }
  static at(p: ReturningOption, i: number): ReturningOption { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["option", 4, "e32", 0], ["value", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

/**
 * ReturningClause -
 *   List of RETURNING expressions, together with any WITH(...) options
 */
export class ReturningClause extends Struct {
  type: NodeTag = 0;
  /** list of ReturningOption elements */
  options: List = null;
  /** list of expressions to return */
  exprs: List = null;
  $copy(s: any): void { this.type = s.type; this.options = s.options; this.exprs = s.exprs; }
  $clear(): void { this.type = 0; this.options = null; this.exprs = null; }
  static at(p: ReturningClause, i: number): ReturningClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["options", 8, "ptr", 0], ["exprs", 16, "ptr", 0]];
}

/**
 * TriggerTransition -
 *    representation of transition row or table naming clause
 *
 * Only transition tables are initially supported in the syntax, and only for
 * AFTER triggers, but other permutations are accepted by the parser so we can
 * give a meaningful message from C code.
 */
export class TriggerTransition extends Struct {
  type: NodeTag = 0;
  name: Ptr = null;
  isNew$v: boolean = false;
  isNew$p: Arr<boolean> = null;
  get isNew(): boolean { const p = this.isNew$p; return p === null ? this.isNew$v : p[0]; }
  set isNew(v: boolean) { const p = this.isNew$p; if (p === null) this.isNew$v = v; else p[0] = v; }
  get isNew$(): Arr<boolean> { return (this.isNew$p ??= fieldBox(this.isNew$v, "bool")); }
  isTable$v: boolean = false;
  isTable$p: Arr<boolean> = null;
  get isTable(): boolean { const p = this.isTable$p; return p === null ? this.isTable$v : p[0]; }
  set isTable(v: boolean) { const p = this.isTable$p; if (p === null) this.isTable$v = v; else p[0] = v; }
  get isTable$(): Arr<boolean> { return (this.isTable$p ??= fieldBox(this.isTable$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.isNew = s.isNew; this.isTable = s.isTable; }
  $clear(): void { this.type = 0; this.name = null; this.isNew = false; this.isTable = false; }
  static at(p: TriggerTransition, i: number): TriggerTransition { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["isNew", 16, "bool", 0], ["isTable", 17, "bool", 0]];
}

/**
 * JsonOutput -
 *   representation of JSON output clause (RETURNING type [FORMAT format])
 */
export class JsonOutput extends Struct {
  type: NodeTag = 0;
  /** RETURNING type name, if specified */
  typeName: TypeName = null;
  /** RETURNING FORMAT clause and type Oids */
  returning: JsonReturning = null;
  $copy(s: any): void { this.type = s.type; this.typeName = s.typeName; this.returning = s.returning; }
  $clear(): void { this.type = 0; this.typeName = null; this.returning = null; }
  static at(p: JsonOutput, i: number): JsonOutput { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["typeName", 8, "ptr", 0], ["returning", 16, "ptr", 0]];
}

/**
 * JsonArgument -
 *   representation of argument from JSON PASSING clause
 */
export class JsonArgument extends Struct {
  type: NodeTag = 0;
  /** argument value expression */
  val: JsonValueExpr = null;
  /** argument name */
  name: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.val = s.val; this.name = s.name; }
  $clear(): void { this.type = 0; this.val = null; this.name = null; }
  static at(p: JsonArgument, i: number): JsonArgument { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["val", 8, "ptr", 0], ["name", 16, "ptr", 0]];
}

/**
 * JsonFuncExpr -
 *   untransformed representation of function expressions for
 *   SQL/JSON query functions
 */
export class JsonFuncExpr extends Struct {
  type: NodeTag = 0;
  /** expression type */
  op$v: JsonExprOp = 0;
  op$p: Arr<JsonExprOp> = null;
  get op(): JsonExprOp { const p = this.op$p; return p === null ? this.op$v : p[0]; }
  set op(v: JsonExprOp) { const p = this.op$p; if (p === null) this.op$v = v; else p[0] = v; }
  get op$(): Arr<JsonExprOp> { return (this.op$p ??= fieldBox(this.op$v, "e32")); }
  column_name: Ptr = null;
  /** context item expression */
  context_item: JsonValueExpr = null;
  /** JSON path specification expression */
  pathspec: Node = null;
  /** list of PASSING clause arguments, if any */
  passing: List = null;
  /** output clause, if specified */
  output: JsonOutput = null;
  /** ON EMPTY behavior */
  on_empty: JsonBehavior = null;
  /** ON ERROR behavior */
  on_error: JsonBehavior = null;
  /** array wrapper behavior (JSON_QUERY only) */
  wrapper$v: JsonWrapper = 0;
  wrapper$p: Arr<JsonWrapper> = null;
  get wrapper(): JsonWrapper { const p = this.wrapper$p; return p === null ? this.wrapper$v : p[0]; }
  set wrapper(v: JsonWrapper) { const p = this.wrapper$p; if (p === null) this.wrapper$v = v; else p[0] = v; }
  get wrapper$(): Arr<JsonWrapper> { return (this.wrapper$p ??= fieldBox(this.wrapper$v, "e32")); }
  /** omit or keep quotes? (JSON_QUERY only) */
  quotes$v: JsonQuotes = 0;
  quotes$p: Arr<JsonQuotes> = null;
  get quotes(): JsonQuotes { const p = this.quotes$p; return p === null ? this.quotes$v : p[0]; }
  set quotes(v: JsonQuotes) { const p = this.quotes$p; if (p === null) this.quotes$v = v; else p[0] = v; }
  get quotes$(): Arr<JsonQuotes> { return (this.quotes$p ??= fieldBox(this.quotes$v, "e32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.op = s.op; this.column_name = s.column_name; this.context_item = s.context_item; this.pathspec = s.pathspec; this.passing = s.passing; this.output = s.output; this.on_empty = s.on_empty; this.on_error = s.on_error; this.wrapper = s.wrapper; this.quotes = s.quotes; this.location = s.location; }
  $clear(): void { this.type = 0; this.op = 0; this.column_name = null; this.context_item = null; this.pathspec = null; this.passing = null; this.output = null; this.on_empty = null; this.on_error = null; this.wrapper = 0; this.quotes = 0; this.location = 0; }
  static at(p: JsonFuncExpr, i: number): JsonFuncExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["type", 0, "e32", 0], ["op", 4, "e32", 0], ["column_name", 8, "ptr", 0], ["context_item", 16, "ptr", 0], ["pathspec", 24, "ptr", 0], ["passing", 32, "ptr", 0], ["output", 40, "ptr", 0], ["on_empty", 48, "ptr", 0], ["on_error", 56, "ptr", 0], ["wrapper", 64, "e32", 0], ["quotes", 68, "e32", 0], ["location", 72, "i32", 0]];
}

/**
 * JsonTablePathSpec
 *   untransformed specification of JSON path expression with an optional
 *   name
 */
export class JsonTablePathSpec extends Struct {
  type: NodeTag = 0;
  string: Node = null;
  name: Ptr = null;
  name_location: ParseLoc = 0;
  /** location of 'string' */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.string = s.string; this.name = s.name; this.name_location = s.name_location; this.location = s.location; }
  $clear(): void { this.type = 0; this.string = null; this.name = null; this.name_location = 0; this.location = 0; }
  static at(p: JsonTablePathSpec, i: number): JsonTablePathSpec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["string", 8, "ptr", 0], ["name", 16, "ptr", 0], ["name_location", 24, "i32", 0], ["location", 28, "i32", 0]];
}

/**
 * JsonTable -
 *   untransformed representation of JSON_TABLE
 */
export class JsonTable extends Struct {
  type: NodeTag = 0;
  /** context item expression */
  context_item: JsonValueExpr = null;
  /** JSON path specification */
  pathspec: JsonTablePathSpec = null;
  /** list of PASSING clause arguments, if any */
  passing: List = null;
  /** list of JsonTableColumn */
  columns: List = null;
  /** ON ERROR behavior */
  on_error: JsonBehavior = null;
  /** table alias in FROM clause */
  alias: Alias = null;
  /** does it have LATERAL prefix? */
  lateral$v: boolean = false;
  lateral$p: Arr<boolean> = null;
  get lateral(): boolean { const p = this.lateral$p; return p === null ? this.lateral$v : p[0]; }
  set lateral(v: boolean) { const p = this.lateral$p; if (p === null) this.lateral$v = v; else p[0] = v; }
  get lateral$(): Arr<boolean> { return (this.lateral$p ??= fieldBox(this.lateral$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.context_item = s.context_item; this.pathspec = s.pathspec; this.passing = s.passing; this.columns = s.columns; this.on_error = s.on_error; this.alias = s.alias; this.lateral = s.lateral; this.location = s.location; }
  $clear(): void { this.type = 0; this.context_item = null; this.pathspec = null; this.passing = null; this.columns = null; this.on_error = null; this.alias = null; this.lateral = false; this.location = 0; }
  static at(p: JsonTable, i: number): JsonTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["context_item", 8, "ptr", 0], ["pathspec", 16, "ptr", 0], ["passing", 24, "ptr", 0], ["columns", 32, "ptr", 0], ["on_error", 40, "ptr", 0], ["alias", 48, "ptr", 0], ["lateral", 56, "bool", 0], ["location", 60, "i32", 0]];
}

/**
 * JsonTableColumn -
 *   untransformed representation of JSON_TABLE column
 */
export class JsonTableColumn extends Struct {
  type: NodeTag = 0;
  /** column type */
  coltype$v: JsonTableColumnType = 0;
  coltype$p: Arr<JsonTableColumnType> = null;
  get coltype(): JsonTableColumnType { const p = this.coltype$p; return p === null ? this.coltype$v : p[0]; }
  set coltype(v: JsonTableColumnType) { const p = this.coltype$p; if (p === null) this.coltype$v = v; else p[0] = v; }
  get coltype$(): Arr<JsonTableColumnType> { return (this.coltype$p ??= fieldBox(this.coltype$v, "e32")); }
  /** column name */
  name: Ptr = null;
  /** column type name */
  typeName: TypeName = null;
  /** JSON path specification */
  pathspec: JsonTablePathSpec = null;
  /** JSON format clause, if specified */
  format: JsonFormat = null;
  /** WRAPPER behavior for formatted columns */
  wrapper$v: JsonWrapper = 0;
  wrapper$p: Arr<JsonWrapper> = null;
  get wrapper(): JsonWrapper { const p = this.wrapper$p; return p === null ? this.wrapper$v : p[0]; }
  set wrapper(v: JsonWrapper) { const p = this.wrapper$p; if (p === null) this.wrapper$v = v; else p[0] = v; }
  get wrapper$(): Arr<JsonWrapper> { return (this.wrapper$p ??= fieldBox(this.wrapper$v, "e32")); }
  /** omit or keep quotes on scalar strings? */
  quotes$v: JsonQuotes = 0;
  quotes$p: Arr<JsonQuotes> = null;
  get quotes(): JsonQuotes { const p = this.quotes$p; return p === null ? this.quotes$v : p[0]; }
  set quotes(v: JsonQuotes) { const p = this.quotes$p; if (p === null) this.quotes$v = v; else p[0] = v; }
  get quotes$(): Arr<JsonQuotes> { return (this.quotes$p ??= fieldBox(this.quotes$v, "e32")); }
  /** nested columns */
  columns: List = null;
  /** ON EMPTY behavior */
  on_empty: JsonBehavior = null;
  /** ON ERROR behavior */
  on_error: JsonBehavior = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.coltype = s.coltype; this.name = s.name; this.typeName = s.typeName; this.pathspec = s.pathspec; this.format = s.format; this.wrapper = s.wrapper; this.quotes = s.quotes; this.columns = s.columns; this.on_empty = s.on_empty; this.on_error = s.on_error; this.location = s.location; }
  $clear(): void { this.type = 0; this.coltype = 0; this.name = null; this.typeName = null; this.pathspec = null; this.format = null; this.wrapper = 0; this.quotes = 0; this.columns = null; this.on_empty = null; this.on_error = null; this.location = 0; }
  static at(p: JsonTableColumn, i: number): JsonTableColumn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["type", 0, "e32", 0], ["coltype", 4, "e32", 0], ["name", 8, "ptr", 0], ["typeName", 16, "ptr", 0], ["pathspec", 24, "ptr", 0], ["format", 32, "ptr", 0], ["wrapper", 40, "e32", 0], ["quotes", 44, "e32", 0], ["columns", 48, "ptr", 0], ["on_empty", 56, "ptr", 0], ["on_error", 64, "ptr", 0], ["location", 72, "i32", 0]];
}

/**
 * JsonKeyValue -
 *   untransformed representation of JSON object key-value pair for
 *   JSON_OBJECT() and JSON_OBJECTAGG()
 */
export class JsonKeyValue extends Struct {
  type: NodeTag = 0;
  /** key expression */
  key: Expr = null;
  /** JSON value expression */
  value: JsonValueExpr = null;
  $copy(s: any): void { this.type = s.type; this.key = s.key; this.value = s.value; }
  $clear(): void { this.type = 0; this.key = null; this.value = null; }
  static at(p: JsonKeyValue, i: number): JsonKeyValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["key", 8, "ptr", 0], ["value", 16, "ptr", 0]];
}

/**
 * JsonParseExpr -
 *   untransformed representation of JSON()
 */
export class JsonParseExpr extends Struct {
  type: NodeTag = 0;
  /** string expression */
  expr: JsonValueExpr = null;
  /** RETURNING clause, if specified */
  output: JsonOutput = null;
  /** WITH UNIQUE KEYS? */
  unique_keys$v: boolean = false;
  unique_keys$p: Arr<boolean> = null;
  get unique_keys(): boolean { const p = this.unique_keys$p; return p === null ? this.unique_keys$v : p[0]; }
  set unique_keys(v: boolean) { const p = this.unique_keys$p; if (p === null) this.unique_keys$v = v; else p[0] = v; }
  get unique_keys$(): Arr<boolean> { return (this.unique_keys$p ??= fieldBox(this.unique_keys$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.expr = s.expr; this.output = s.output; this.unique_keys = s.unique_keys; this.location = s.location; }
  $clear(): void { this.type = 0; this.expr = null; this.output = null; this.unique_keys = false; this.location = 0; }
  static at(p: JsonParseExpr, i: number): JsonParseExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["expr", 8, "ptr", 0], ["output", 16, "ptr", 0], ["unique_keys", 24, "bool", 0], ["location", 28, "i32", 0]];
}

/**
 * JsonScalarExpr -
 *   untransformed representation of JSON_SCALAR()
 */
export class JsonScalarExpr extends Struct {
  type: NodeTag = 0;
  /** scalar expression */
  expr: Expr = null;
  /** RETURNING clause, if specified */
  output: JsonOutput = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.expr = s.expr; this.output = s.output; this.location = s.location; }
  $clear(): void { this.type = 0; this.expr = null; this.output = null; this.location = 0; }
  static at(p: JsonScalarExpr, i: number): JsonScalarExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["expr", 8, "ptr", 0], ["output", 16, "ptr", 0], ["location", 24, "i32", 0]];
}

/**
 * JsonSerializeExpr -
 *   untransformed representation of JSON_SERIALIZE() function
 */
export class JsonSerializeExpr extends Struct {
  type: NodeTag = 0;
  /** json value expression */
  expr: JsonValueExpr = null;
  /** RETURNING clause, if specified */
  output: JsonOutput = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.expr = s.expr; this.output = s.output; this.location = s.location; }
  $clear(): void { this.type = 0; this.expr = null; this.output = null; this.location = 0; }
  static at(p: JsonSerializeExpr, i: number): JsonSerializeExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["expr", 8, "ptr", 0], ["output", 16, "ptr", 0], ["location", 24, "i32", 0]];
}

/**
 * JsonObjectConstructor -
 *   untransformed representation of JSON_OBJECT() constructor
 */
export class JsonObjectConstructor extends Struct {
  type: NodeTag = 0;
  /** list of JsonKeyValue pairs */
  exprs: List = null;
  /** RETURNING clause, if specified */
  output: JsonOutput = null;
  /** skip NULL values? */
  absent_on_null$v: boolean = false;
  absent_on_null$p: Arr<boolean> = null;
  get absent_on_null(): boolean { const p = this.absent_on_null$p; return p === null ? this.absent_on_null$v : p[0]; }
  set absent_on_null(v: boolean) { const p = this.absent_on_null$p; if (p === null) this.absent_on_null$v = v; else p[0] = v; }
  get absent_on_null$(): Arr<boolean> { return (this.absent_on_null$p ??= fieldBox(this.absent_on_null$v, "bool")); }
  /** check key uniqueness? */
  unique$v: boolean = false;
  unique$p: Arr<boolean> = null;
  get unique(): boolean { const p = this.unique$p; return p === null ? this.unique$v : p[0]; }
  set unique(v: boolean) { const p = this.unique$p; if (p === null) this.unique$v = v; else p[0] = v; }
  get unique$(): Arr<boolean> { return (this.unique$p ??= fieldBox(this.unique$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.exprs = s.exprs; this.output = s.output; this.absent_on_null = s.absent_on_null; this.unique = s.unique; this.location = s.location; }
  $clear(): void { this.type = 0; this.exprs = null; this.output = null; this.absent_on_null = false; this.unique = false; this.location = 0; }
  static at(p: JsonObjectConstructor, i: number): JsonObjectConstructor { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["exprs", 8, "ptr", 0], ["output", 16, "ptr", 0], ["absent_on_null", 24, "bool", 0], ["unique", 25, "bool", 0], ["location", 28, "i32", 0]];
}

/**
 * JsonArrayConstructor -
 *   untransformed representation of JSON_ARRAY(element,...) constructor
 */
export class JsonArrayConstructor extends Struct {
  type: NodeTag = 0;
  /** list of JsonValueExpr elements */
  exprs: List = null;
  /** RETURNING clause, if specified */
  output: JsonOutput = null;
  /** skip NULL elements? */
  absent_on_null$v: boolean = false;
  absent_on_null$p: Arr<boolean> = null;
  get absent_on_null(): boolean { const p = this.absent_on_null$p; return p === null ? this.absent_on_null$v : p[0]; }
  set absent_on_null(v: boolean) { const p = this.absent_on_null$p; if (p === null) this.absent_on_null$v = v; else p[0] = v; }
  get absent_on_null$(): Arr<boolean> { return (this.absent_on_null$p ??= fieldBox(this.absent_on_null$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.exprs = s.exprs; this.output = s.output; this.absent_on_null = s.absent_on_null; this.location = s.location; }
  $clear(): void { this.type = 0; this.exprs = null; this.output = null; this.absent_on_null = false; this.location = 0; }
  static at(p: JsonArrayConstructor, i: number): JsonArrayConstructor { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["exprs", 8, "ptr", 0], ["output", 16, "ptr", 0], ["absent_on_null", 24, "bool", 0], ["location", 28, "i32", 0]];
}

/**
 * JsonArrayQueryConstructor -
 *   untransformed representation of JSON_ARRAY(subquery) constructor
 */
export class JsonArrayQueryConstructor extends Struct {
  type: NodeTag = 0;
  /** subquery */
  query: Node = null;
  /** RETURNING clause, if specified */
  output: JsonOutput = null;
  /** FORMAT clause for subquery, if specified */
  format: JsonFormat = null;
  /** skip NULL elements? */
  absent_on_null$v: boolean = false;
  absent_on_null$p: Arr<boolean> = null;
  get absent_on_null(): boolean { const p = this.absent_on_null$p; return p === null ? this.absent_on_null$v : p[0]; }
  set absent_on_null(v: boolean) { const p = this.absent_on_null$p; if (p === null) this.absent_on_null$v = v; else p[0] = v; }
  get absent_on_null$(): Arr<boolean> { return (this.absent_on_null$p ??= fieldBox(this.absent_on_null$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.query = s.query; this.output = s.output; this.format = s.format; this.absent_on_null = s.absent_on_null; this.location = s.location; }
  $clear(): void { this.type = 0; this.query = null; this.output = null; this.format = null; this.absent_on_null = false; this.location = 0; }
  static at(p: JsonArrayQueryConstructor, i: number): JsonArrayQueryConstructor { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["query", 8, "ptr", 0], ["output", 16, "ptr", 0], ["format", 24, "ptr", 0], ["absent_on_null", 32, "bool", 0], ["location", 36, "i32", 0]];
}

/**
 * JsonAggConstructor -
 *   common fields of untransformed representation of
 *   JSON_ARRAYAGG() and JSON_OBJECTAGG()
 */
export class JsonAggConstructor extends Struct {
  type: NodeTag = 0;
  /** RETURNING clause, if any */
  output: JsonOutput = null;
  /** FILTER clause, if any */
  agg_filter: Node = null;
  /** ORDER BY clause, if any */
  agg_order: List = null;
  /** OVER clause, if any */
  over: WindowDef = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.output = s.output; this.agg_filter = s.agg_filter; this.agg_order = s.agg_order; this.over = s.over; this.location = s.location; }
  $clear(): void { this.type = 0; this.output = null; this.agg_filter = null; this.agg_order = null; this.over = null; this.location = 0; }
  static at(p: JsonAggConstructor, i: number): JsonAggConstructor { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["output", 8, "ptr", 0], ["agg_filter", 16, "ptr", 0], ["agg_order", 24, "ptr", 0], ["over", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/**
 * JsonObjectAgg -
 *   untransformed representation of JSON_OBJECTAGG()
 */
export class JsonObjectAgg extends Struct {
  type: NodeTag = 0;
  /** common fields */
  constructor_: JsonAggConstructor = null;
  /** object key-value pair */
  arg: JsonKeyValue = null;
  /** skip NULL values? */
  absent_on_null$v: boolean = false;
  absent_on_null$p: Arr<boolean> = null;
  get absent_on_null(): boolean { const p = this.absent_on_null$p; return p === null ? this.absent_on_null$v : p[0]; }
  set absent_on_null(v: boolean) { const p = this.absent_on_null$p; if (p === null) this.absent_on_null$v = v; else p[0] = v; }
  get absent_on_null$(): Arr<boolean> { return (this.absent_on_null$p ??= fieldBox(this.absent_on_null$v, "bool")); }
  /** check key uniqueness? */
  unique$v: boolean = false;
  unique$p: Arr<boolean> = null;
  get unique(): boolean { const p = this.unique$p; return p === null ? this.unique$v : p[0]; }
  set unique(v: boolean) { const p = this.unique$p; if (p === null) this.unique$v = v; else p[0] = v; }
  get unique$(): Arr<boolean> { return (this.unique$p ??= fieldBox(this.unique$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.constructor_ = s.constructor_; this.arg = s.arg; this.absent_on_null = s.absent_on_null; this.unique = s.unique; }
  $clear(): void { this.type = 0; this.constructor_ = null; this.arg = null; this.absent_on_null = false; this.unique = false; }
  static at(p: JsonObjectAgg, i: number): JsonObjectAgg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["constructor_", 8, "ptr", 0], ["arg", 16, "ptr", 0], ["absent_on_null", 24, "bool", 0], ["unique", 25, "bool", 0]];
}

/**
 * JsonArrayAgg -
 *   untransformed representation of JSON_ARRAYAGG()
 */
export class JsonArrayAgg extends Struct {
  type: NodeTag = 0;
  /** common fields */
  constructor_: JsonAggConstructor = null;
  /** array element expression */
  arg: JsonValueExpr = null;
  /** skip NULL elements? */
  absent_on_null$v: boolean = false;
  absent_on_null$p: Arr<boolean> = null;
  get absent_on_null(): boolean { const p = this.absent_on_null$p; return p === null ? this.absent_on_null$v : p[0]; }
  set absent_on_null(v: boolean) { const p = this.absent_on_null$p; if (p === null) this.absent_on_null$v = v; else p[0] = v; }
  get absent_on_null$(): Arr<boolean> { return (this.absent_on_null$p ??= fieldBox(this.absent_on_null$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.constructor_ = s.constructor_; this.arg = s.arg; this.absent_on_null = s.absent_on_null; }
  $clear(): void { this.type = 0; this.constructor_ = null; this.arg = null; this.absent_on_null = false; }
  static at(p: JsonArrayAgg, i: number): JsonArrayAgg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["constructor_", 8, "ptr", 0], ["arg", 16, "ptr", 0], ["absent_on_null", 24, "bool", 0]];
}

/**
 *   RawStmt --- container for any one statement's raw parse tree
 *
 * Parse analysis converts a raw parse tree headed by a RawStmt node into
 * an analyzed statement headed by a Query node.  For optimizable statements,
 * the conversion is complex.  For utility statements, the parser usually just
 * transfers the raw parse tree (sans RawStmt) into the utilityStmt field of
 * the Query node, and all the useful work happens at execution time.
 *
 * stmt_location/stmt_len identify the portion of the source text string
 * containing this raw statement (useful for multi-statement strings).
 *
 * This is irrelevant for query jumbling, as this is not used in parsed
 * queries.
 */
export class RawStmt extends Struct {
  type: NodeTag = 0;
  /** raw parse tree */
  stmt: Node = null;
  /** start location, or -1 if unknown */
  stmt_location: ParseLoc = 0;
  /** length in bytes; 0 means "rest of string" */
  stmt_len: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.stmt = s.stmt; this.stmt_location = s.stmt_location; this.stmt_len = s.stmt_len; }
  $clear(): void { this.type = 0; this.stmt = null; this.stmt_location = 0; this.stmt_len = 0; }
  static at(p: RawStmt, i: number): RawStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["stmt", 8, "ptr", 0], ["stmt_location", 16, "i32", 0], ["stmt_len", 20, "i32", 0]];
}

/**
 *   Insert Statement
 *
 * The source expression is represented by SelectStmt for both the
 * SELECT and VALUES cases.  If selectStmt is NULL, then the query
 * is INSERT ... DEFAULT VALUES.
 */
export class InsertStmt extends Struct {
  type: NodeTag = 0;
  /** relation to insert into */
  relation: RangeVar = null;
  /** optional: names of the target columns */
  cols: List = null;
  /** the source SELECT/VALUES, or NULL */
  selectStmt: Node = null;
  /** ON CONFLICT clause */
  onConflictClause: OnConflictClause = null;
  /** RETURNING clause */
  returningClause: ReturningClause = null;
  /** WITH clause */
  withClause: WithClause = null;
  /** OVERRIDING clause */
  override$v: OverridingKind = 0;
  override$p: Arr<OverridingKind> = null;
  get override(): OverridingKind { const p = this.override$p; return p === null ? this.override$v : p[0]; }
  set override(v: OverridingKind) { const p = this.override$p; if (p === null) this.override$v = v; else p[0] = v; }
  get override$(): Arr<OverridingKind> { return (this.override$p ??= fieldBox(this.override$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.cols = s.cols; this.selectStmt = s.selectStmt; this.onConflictClause = s.onConflictClause; this.returningClause = s.returningClause; this.withClause = s.withClause; this.override = s.override; }
  $clear(): void { this.type = 0; this.relation = null; this.cols = null; this.selectStmt = null; this.onConflictClause = null; this.returningClause = null; this.withClause = null; this.override = 0; }
  static at(p: InsertStmt, i: number): InsertStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["cols", 16, "ptr", 0], ["selectStmt", 24, "ptr", 0], ["onConflictClause", 32, "ptr", 0], ["returningClause", 40, "ptr", 0], ["withClause", 48, "ptr", 0], ["override", 56, "e32", 0]];
}

/** Delete Statement */
export class DeleteStmt extends Struct {
  type: NodeTag = 0;
  /** relation to delete from */
  relation: RangeVar = null;
  /** optional using clause for more tables */
  usingClause: List = null;
  /** qualifications */
  whereClause: Node = null;
  /** RETURNING clause */
  returningClause: ReturningClause = null;
  /** WITH clause */
  withClause: WithClause = null;
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.usingClause = s.usingClause; this.whereClause = s.whereClause; this.returningClause = s.returningClause; this.withClause = s.withClause; }
  $clear(): void { this.type = 0; this.relation = null; this.usingClause = null; this.whereClause = null; this.returningClause = null; this.withClause = null; }
  static at(p: DeleteStmt, i: number): DeleteStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["usingClause", 16, "ptr", 0], ["whereClause", 24, "ptr", 0], ["returningClause", 32, "ptr", 0], ["withClause", 40, "ptr", 0]];
}

/** Update Statement */
export class UpdateStmt extends Struct {
  type: NodeTag = 0;
  /** relation to update */
  relation: RangeVar = null;
  /** the target list (of ResTarget) */
  targetList: List = null;
  /** qualifications */
  whereClause: Node = null;
  /** optional from clause for more tables */
  fromClause: List = null;
  /** RETURNING clause */
  returningClause: ReturningClause = null;
  /** WITH clause */
  withClause: WithClause = null;
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.targetList = s.targetList; this.whereClause = s.whereClause; this.fromClause = s.fromClause; this.returningClause = s.returningClause; this.withClause = s.withClause; }
  $clear(): void { this.type = 0; this.relation = null; this.targetList = null; this.whereClause = null; this.fromClause = null; this.returningClause = null; this.withClause = null; }
  static at(p: UpdateStmt, i: number): UpdateStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["targetList", 16, "ptr", 0], ["whereClause", 24, "ptr", 0], ["fromClause", 32, "ptr", 0], ["returningClause", 40, "ptr", 0], ["withClause", 48, "ptr", 0]];
}

/** Merge Statement */
export class MergeStmt extends Struct {
  type: NodeTag = 0;
  /** target relation to merge into */
  relation: RangeVar = null;
  /** source relation */
  sourceRelation: Node = null;
  /** join condition between source and target */
  joinCondition: Node = null;
  /** list of MergeWhenClause(es) */
  mergeWhenClauses: List = null;
  /** RETURNING clause */
  returningClause: ReturningClause = null;
  /** WITH clause */
  withClause: WithClause = null;
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.sourceRelation = s.sourceRelation; this.joinCondition = s.joinCondition; this.mergeWhenClauses = s.mergeWhenClauses; this.returningClause = s.returningClause; this.withClause = s.withClause; }
  $clear(): void { this.type = 0; this.relation = null; this.sourceRelation = null; this.joinCondition = null; this.mergeWhenClauses = null; this.returningClause = null; this.withClause = null; }
  static at(p: MergeStmt, i: number): MergeStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["sourceRelation", 16, "ptr", 0], ["joinCondition", 24, "ptr", 0], ["mergeWhenClauses", 32, "ptr", 0], ["returningClause", 40, "ptr", 0], ["withClause", 48, "ptr", 0]];
}

export class SelectStmt extends Struct {
  type: NodeTag = 0;
  distinctClause: List = null;
  /** target for SELECT INTO */
  intoClause: IntoClause = null;
  /** the target list (of ResTarget) */
  targetList: List = null;
  /** the FROM clause */
  fromClause: List = null;
  /** WHERE qualification */
  whereClause: Node = null;
  /** GROUP BY clauses */
  groupClause: List = null;
  /** Is this GROUP BY DISTINCT? */
  groupDistinct$v: boolean = false;
  groupDistinct$p: Arr<boolean> = null;
  get groupDistinct(): boolean { const p = this.groupDistinct$p; return p === null ? this.groupDistinct$v : p[0]; }
  set groupDistinct(v: boolean) { const p = this.groupDistinct$p; if (p === null) this.groupDistinct$v = v; else p[0] = v; }
  get groupDistinct$(): Arr<boolean> { return (this.groupDistinct$p ??= fieldBox(this.groupDistinct$v, "bool")); }
  /** HAVING conditional-expression */
  havingClause: Node = null;
  /** WINDOW window_name AS (...), ... */
  windowClause: List = null;
  /** untransformed list of expression lists */
  valuesLists: List = null;
  /** sort clause (a list of SortBy's) */
  sortClause: List = null;
  /** # of result tuples to skip */
  limitOffset: Node = null;
  /** # of result tuples to return */
  limitCount: Node = null;
  /** limit type */
  limitOption$v: LimitOption = 0;
  limitOption$p: Arr<LimitOption> = null;
  get limitOption(): LimitOption { const p = this.limitOption$p; return p === null ? this.limitOption$v : p[0]; }
  set limitOption(v: LimitOption) { const p = this.limitOption$p; if (p === null) this.limitOption$v = v; else p[0] = v; }
  get limitOption$(): Arr<LimitOption> { return (this.limitOption$p ??= fieldBox(this.limitOption$v, "e32")); }
  /** FOR UPDATE (list of LockingClause's) */
  lockingClause: List = null;
  /** WITH clause */
  withClause: WithClause = null;
  /** type of set op */
  op$v: SetOperation = 0;
  op$p: Arr<SetOperation> = null;
  get op(): SetOperation { const p = this.op$p; return p === null ? this.op$v : p[0]; }
  set op(v: SetOperation) { const p = this.op$p; if (p === null) this.op$v = v; else p[0] = v; }
  get op$(): Arr<SetOperation> { return (this.op$p ??= fieldBox(this.op$v, "e32")); }
  /** ALL specified? */
  all$v: boolean = false;
  all$p: Arr<boolean> = null;
  get all(): boolean { const p = this.all$p; return p === null ? this.all$v : p[0]; }
  set all(v: boolean) { const p = this.all$p; if (p === null) this.all$v = v; else p[0] = v; }
  get all$(): Arr<boolean> { return (this.all$p ??= fieldBox(this.all$v, "bool")); }
  /** left child */
  larg: SelectStmt = null;
  /** right child */
  rarg: SelectStmt = null;
  $copy(s: any): void { this.type = s.type; this.distinctClause = s.distinctClause; this.intoClause = s.intoClause; this.targetList = s.targetList; this.fromClause = s.fromClause; this.whereClause = s.whereClause; this.groupClause = s.groupClause; this.groupDistinct = s.groupDistinct; this.havingClause = s.havingClause; this.windowClause = s.windowClause; this.valuesLists = s.valuesLists; this.sortClause = s.sortClause; this.limitOffset = s.limitOffset; this.limitCount = s.limitCount; this.limitOption = s.limitOption; this.lockingClause = s.lockingClause; this.withClause = s.withClause; this.op = s.op; this.all = s.all; this.larg = s.larg; this.rarg = s.rarg; }
  $clear(): void { this.type = 0; this.distinctClause = null; this.intoClause = null; this.targetList = null; this.fromClause = null; this.whereClause = null; this.groupClause = null; this.groupDistinct = false; this.havingClause = null; this.windowClause = null; this.valuesLists = null; this.sortClause = null; this.limitOffset = null; this.limitCount = null; this.limitOption = 0; this.lockingClause = null; this.withClause = null; this.op = 0; this.all = false; this.larg = null; this.rarg = null; }
  static at(p: SelectStmt, i: number): SelectStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["type", 0, "e32", 0], ["distinctClause", 8, "ptr", 0], ["intoClause", 16, "ptr", 0], ["targetList", 24, "ptr", 0], ["fromClause", 32, "ptr", 0], ["whereClause", 40, "ptr", 0], ["groupClause", 48, "ptr", 0], ["groupDistinct", 56, "bool", 0], ["havingClause", 64, "ptr", 0], ["windowClause", 72, "ptr", 0], ["valuesLists", 80, "ptr", 0], ["sortClause", 88, "ptr", 0], ["limitOffset", 96, "ptr", 0], ["limitCount", 104, "ptr", 0], ["limitOption", 112, "e32", 0], ["lockingClause", 120, "ptr", 0], ["withClause", 128, "ptr", 0], ["op", 136, "e32", 0], ["all", 140, "bool", 0], ["larg", 144, "ptr", 0], ["rarg", 152, "ptr", 0]];
}

/**
 *   Set Operation node for post-analysis query trees
 *
 * After parse analysis, a SELECT with set operations is represented by a
 * top-level Query node containing the leaf SELECTs as subqueries in its
 * range table.  Its setOperations field shows the tree of set operations,
 * with leaf SelectStmt nodes replaced by RangeTblRef nodes, and internal
 * nodes replaced by SetOperationStmt nodes.  Information about the output
 * column types is added, too.  (Note that the child nodes do not necessarily
 * produce these types directly, but we've checked that their output types
 * can be coerced to the output column type.)  Also, if it's not UNION ALL,
 * information about the types' sort/group semantics is provided in the form
 * of a SortGroupClause list (same representation as, eg, DISTINCT).
 * The resolved common column collations are provided too; but note that if
 * it's not UNION ALL, it's okay for a column to not have a common collation,
 * so a member of the colCollations list could be InvalidOid even though the
 * column has a collatable type.
 */
export class SetOperationStmt extends Struct {
  type: NodeTag = 0;
  /** type of set op */
  op$v: SetOperation = 0;
  op$p: Arr<SetOperation> = null;
  get op(): SetOperation { const p = this.op$p; return p === null ? this.op$v : p[0]; }
  set op(v: SetOperation) { const p = this.op$p; if (p === null) this.op$v = v; else p[0] = v; }
  get op$(): Arr<SetOperation> { return (this.op$p ??= fieldBox(this.op$v, "e32")); }
  /** ALL specified? */
  all$v: boolean = false;
  all$p: Arr<boolean> = null;
  get all(): boolean { const p = this.all$p; return p === null ? this.all$v : p[0]; }
  set all(v: boolean) { const p = this.all$p; if (p === null) this.all$v = v; else p[0] = v; }
  get all$(): Arr<boolean> { return (this.all$p ??= fieldBox(this.all$v, "bool")); }
  /** left child */
  larg: Node = null;
  /** right child */
  rarg: Node = null;
  colTypes: List = null;
  colTypmods: List = null;
  colCollations: List = null;
  groupClauses: List = null;
  $copy(s: any): void { this.type = s.type; this.op = s.op; this.all = s.all; this.larg = s.larg; this.rarg = s.rarg; this.colTypes = s.colTypes; this.colTypmods = s.colTypmods; this.colCollations = s.colCollations; this.groupClauses = s.groupClauses; }
  $clear(): void { this.type = 0; this.op = 0; this.all = false; this.larg = null; this.rarg = null; this.colTypes = null; this.colTypmods = null; this.colCollations = null; this.groupClauses = null; }
  static at(p: SetOperationStmt, i: number): SetOperationStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["op", 4, "e32", 0], ["all", 8, "bool", 0], ["larg", 16, "ptr", 0], ["rarg", 24, "ptr", 0], ["colTypes", 32, "ptr", 0], ["colTypmods", 40, "ptr", 0], ["colCollations", 48, "ptr", 0], ["groupClauses", 56, "ptr", 0]];
}

/** RETURN statement (inside SQL function body) */
export class ReturnStmt extends Struct {
  type: NodeTag = 0;
  returnval: Node = null;
  $copy(s: any): void { this.type = s.type; this.returnval = s.returnval; }
  $clear(): void { this.type = 0; this.returnval = null; }
  static at(p: ReturnStmt, i: number): ReturnStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["returnval", 8, "ptr", 0]];
}

/**
 *   PL/pgSQL Assignment Statement
 *
 * Like SelectStmt, this is transformed into a SELECT Query.
 * However, the targetlist of the result looks more like an UPDATE.
 */
export class PLAssignStmt extends Struct {
  type: NodeTag = 0;
  /** initial column name */
  name: Ptr = null;
  /** subscripts and field names, if any */
  indirection: List = null;
  /** number of names to use in ColumnRef */
  nnames$v: number = 0;
  nnames$p: Arr<number> = null;
  get nnames(): number { const p = this.nnames$p; return p === null ? this.nnames$v : p[0]; }
  set nnames(v: number) { const p = this.nnames$p; if (p === null) this.nnames$v = v; else p[0] = v; }
  get nnames$(): Arr<number> { return (this.nnames$p ??= fieldBox(this.nnames$v, "i32")); }
  /** the PL/pgSQL expression to assign */
  val: SelectStmt = null;
  /** name's token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.indirection = s.indirection; this.nnames = s.nnames; this.val = s.val; this.location = s.location; }
  $clear(): void { this.type = 0; this.name = null; this.indirection = null; this.nnames = 0; this.val = null; this.location = 0; }
  static at(p: PLAssignStmt, i: number): PLAssignStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["indirection", 16, "ptr", 0], ["nnames", 24, "i32", 0], ["val", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/**
 *   Create Schema Statement
 *
 * NOTE: the schemaElts list contains raw parsetrees for component statements
 * of the schema, such as CREATE TABLE, GRANT, etc.  These are analyzed and
 * executed after the schema itself is created.
 */
export class CreateSchemaStmt extends Struct {
  type: NodeTag = 0;
  /** the name of the schema to create */
  schemaname: Ptr = null;
  /** the owner of the created schema */
  authrole: RoleSpec = null;
  /** schema components (list of parsenodes) */
  schemaElts: List = null;
  /** just do nothing if schema already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.schemaname = s.schemaname; this.authrole = s.authrole; this.schemaElts = s.schemaElts; this.if_not_exists = s.if_not_exists; }
  $clear(): void { this.type = 0; this.schemaname = null; this.authrole = null; this.schemaElts = null; this.if_not_exists = false; }
  static at(p: CreateSchemaStmt, i: number): CreateSchemaStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["schemaname", 8, "ptr", 0], ["authrole", 16, "ptr", 0], ["schemaElts", 24, "ptr", 0], ["if_not_exists", 32, "bool", 0]];
}

/** Alter Table */
export class AlterTableStmt extends Struct {
  type: NodeTag = 0;
  /** table to work on */
  relation: RangeVar = null;
  /** list of subcommands */
  cmds: List = null;
  /** type of object */
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  /** skip error if table missing */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.cmds = s.cmds; this.objtype = s.objtype; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.relation = null; this.cmds = null; this.objtype = 0; this.missing_ok = false; }
  static at(p: AlterTableStmt, i: number): AlterTableStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["cmds", 16, "ptr", 0], ["objtype", 24, "e32", 0], ["missing_ok", 28, "bool", 0]];
}

export class AlterTableCmd extends Struct {
  type: NodeTag = 0;
  /** Type of table alteration to apply */
  subtype$v: AlterTableType = 0;
  subtype$p: Arr<AlterTableType> = null;
  get subtype(): AlterTableType { const p = this.subtype$p; return p === null ? this.subtype$v : p[0]; }
  set subtype(v: AlterTableType) { const p = this.subtype$p; if (p === null) this.subtype$v = v; else p[0] = v; }
  get subtype$(): Arr<AlterTableType> { return (this.subtype$p ??= fieldBox(this.subtype$v, "e32")); }
  name: Ptr = null;
  num$v: number = 0;
  num$p: Arr<number> = null;
  get num(): number { const p = this.num$p; return p === null ? this.num$v : p[0]; }
  set num(v: number) { const p = this.num$p; if (p === null) this.num$v = v; else p[0] = v; }
  get num$(): Arr<number> { return (this.num$p ??= fieldBox(this.num$v, "i16")); }
  newowner: RoleSpec = null;
  def: Node = null;
  /** RESTRICT or CASCADE for DROP cases */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  /** skip error if missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  /** exec-time recursion */
  recurse$v: boolean = false;
  recurse$p: Arr<boolean> = null;
  get recurse(): boolean { const p = this.recurse$p; return p === null ? this.recurse$v : p[0]; }
  set recurse(v: boolean) { const p = this.recurse$p; if (p === null) this.recurse$v = v; else p[0] = v; }
  get recurse$(): Arr<boolean> { return (this.recurse$p ??= fieldBox(this.recurse$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.subtype = s.subtype; this.name = s.name; this.num = s.num; this.newowner = s.newowner; this.def = s.def; this.behavior = s.behavior; this.missing_ok = s.missing_ok; this.recurse = s.recurse; }
  $clear(): void { this.type = 0; this.subtype = 0; this.name = null; this.num = 0; this.newowner = null; this.def = null; this.behavior = 0; this.missing_ok = false; this.recurse = false; }
  static at(p: AlterTableCmd, i: number): AlterTableCmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["subtype", 4, "e32", 0], ["name", 8, "ptr", 0], ["num", 16, "i16", 0], ["newowner", 24, "ptr", 0], ["def", 32, "ptr", 0], ["behavior", 40, "e32", 0], ["missing_ok", 44, "bool", 0], ["recurse", 45, "bool", 0]];
}

/** Ad-hoc node for AT_AlterConstraint */
export class ATAlterConstraint extends Struct {
  type: NodeTag = 0;
  /** Constraint name */
  conname: Ptr = null;
  /** changing enforceability properties? */
  alterEnforceability$v: boolean = false;
  alterEnforceability$p: Arr<boolean> = null;
  get alterEnforceability(): boolean { const p = this.alterEnforceability$p; return p === null ? this.alterEnforceability$v : p[0]; }
  set alterEnforceability(v: boolean) { const p = this.alterEnforceability$p; if (p === null) this.alterEnforceability$v = v; else p[0] = v; }
  get alterEnforceability$(): Arr<boolean> { return (this.alterEnforceability$p ??= fieldBox(this.alterEnforceability$v, "bool")); }
  /** ENFORCED? */
  is_enforced$v: boolean = false;
  is_enforced$p: Arr<boolean> = null;
  get is_enforced(): boolean { const p = this.is_enforced$p; return p === null ? this.is_enforced$v : p[0]; }
  set is_enforced(v: boolean) { const p = this.is_enforced$p; if (p === null) this.is_enforced$v = v; else p[0] = v; }
  get is_enforced$(): Arr<boolean> { return (this.is_enforced$p ??= fieldBox(this.is_enforced$v, "bool")); }
  /** changing deferrability properties? */
  alterDeferrability$v: boolean = false;
  alterDeferrability$p: Arr<boolean> = null;
  get alterDeferrability(): boolean { const p = this.alterDeferrability$p; return p === null ? this.alterDeferrability$v : p[0]; }
  set alterDeferrability(v: boolean) { const p = this.alterDeferrability$p; if (p === null) this.alterDeferrability$v = v; else p[0] = v; }
  get alterDeferrability$(): Arr<boolean> { return (this.alterDeferrability$p ??= fieldBox(this.alterDeferrability$v, "bool")); }
  /** DEFERRABLE? */
  deferrable$v: boolean = false;
  deferrable$p: Arr<boolean> = null;
  get deferrable(): boolean { const p = this.deferrable$p; return p === null ? this.deferrable$v : p[0]; }
  set deferrable(v: boolean) { const p = this.deferrable$p; if (p === null) this.deferrable$v = v; else p[0] = v; }
  get deferrable$(): Arr<boolean> { return (this.deferrable$p ??= fieldBox(this.deferrable$v, "bool")); }
  /** INITIALLY DEFERRED? */
  initdeferred$v: boolean = false;
  initdeferred$p: Arr<boolean> = null;
  get initdeferred(): boolean { const p = this.initdeferred$p; return p === null ? this.initdeferred$v : p[0]; }
  set initdeferred(v: boolean) { const p = this.initdeferred$p; if (p === null) this.initdeferred$v = v; else p[0] = v; }
  get initdeferred$(): Arr<boolean> { return (this.initdeferred$p ??= fieldBox(this.initdeferred$v, "bool")); }
  /** changing inheritability properties */
  alterInheritability$v: boolean = false;
  alterInheritability$p: Arr<boolean> = null;
  get alterInheritability(): boolean { const p = this.alterInheritability$p; return p === null ? this.alterInheritability$v : p[0]; }
  set alterInheritability(v: boolean) { const p = this.alterInheritability$p; if (p === null) this.alterInheritability$v = v; else p[0] = v; }
  get alterInheritability$(): Arr<boolean> { return (this.alterInheritability$p ??= fieldBox(this.alterInheritability$v, "bool")); }
  noinherit$v: boolean = false;
  noinherit$p: Arr<boolean> = null;
  get noinherit(): boolean { const p = this.noinherit$p; return p === null ? this.noinherit$v : p[0]; }
  set noinherit(v: boolean) { const p = this.noinherit$p; if (p === null) this.noinherit$v = v; else p[0] = v; }
  get noinherit$(): Arr<boolean> { return (this.noinherit$p ??= fieldBox(this.noinherit$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.conname = s.conname; this.alterEnforceability = s.alterEnforceability; this.is_enforced = s.is_enforced; this.alterDeferrability = s.alterDeferrability; this.deferrable = s.deferrable; this.initdeferred = s.initdeferred; this.alterInheritability = s.alterInheritability; this.noinherit = s.noinherit; }
  $clear(): void { this.type = 0; this.conname = null; this.alterEnforceability = false; this.is_enforced = false; this.alterDeferrability = false; this.deferrable = false; this.initdeferred = false; this.alterInheritability = false; this.noinherit = false; }
  static at(p: ATAlterConstraint, i: number): ATAlterConstraint { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["conname", 8, "ptr", 0], ["alterEnforceability", 16, "bool", 0], ["is_enforced", 17, "bool", 0], ["alterDeferrability", 18, "bool", 0], ["deferrable", 19, "bool", 0], ["initdeferred", 20, "bool", 0], ["alterInheritability", 21, "bool", 0], ["noinherit", 22, "bool", 0]];
}

/** Ad-hoc node for AT_ReplicaIdentity */
export class ReplicaIdentityStmt extends Struct {
  type: NodeTag = 0;
  identity_type: number = 0;
  name: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.identity_type = s.identity_type; this.name = s.name; }
  $clear(): void { this.type = 0; this.identity_type = 0; this.name = null; }
  static at(p: ReplicaIdentityStmt, i: number): ReplicaIdentityStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["identity_type", 4, "i8", 0], ["name", 8, "ptr", 0]];
}

/** Alter Collation */
export class AlterCollationStmt extends Struct {
  type: NodeTag = 0;
  collname: List = null;
  $copy(s: any): void { this.type = s.type; this.collname = s.collname; }
  $clear(): void { this.type = 0; this.collname = null; }
  static at(p: AlterCollationStmt, i: number): AlterCollationStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["collname", 8, "ptr", 0]];
}

export class AlterDomainStmt extends Struct {
  type: NodeTag = 0;
  /** subtype of command */
  subtype$v: AlterDomainType = 0;
  subtype$p: Arr<AlterDomainType> = null;
  get subtype(): AlterDomainType { const p = this.subtype$p; return p === null ? this.subtype$v : p[0]; }
  set subtype(v: AlterDomainType) { const p = this.subtype$p; if (p === null) this.subtype$v = v; else p[0] = v; }
  get subtype$(): Arr<AlterDomainType> { return (this.subtype$p ??= fieldBox(this.subtype$v, "e32")); }
  /** domain to work on */
  typeName: List = null;
  /** column or constraint name to act on */
  name: Ptr = null;
  /** definition of default or constraint */
  def: Node = null;
  /** RESTRICT or CASCADE for DROP cases */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  /** skip error if missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.subtype = s.subtype; this.typeName = s.typeName; this.name = s.name; this.def = s.def; this.behavior = s.behavior; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.subtype = 0; this.typeName = null; this.name = null; this.def = null; this.behavior = 0; this.missing_ok = false; }
  static at(p: AlterDomainStmt, i: number): AlterDomainStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["subtype", 4, "e32", 0], ["typeName", 8, "ptr", 0], ["name", 16, "ptr", 0], ["def", 24, "ptr", 0], ["behavior", 32, "e32", 0], ["missing_ok", 36, "bool", 0]];
}

export class GrantStmt extends Struct {
  type: NodeTag = 0;
  /** true = GRANT, false = REVOKE */
  is_grant$v: boolean = false;
  is_grant$p: Arr<boolean> = null;
  get is_grant(): boolean { const p = this.is_grant$p; return p === null ? this.is_grant$v : p[0]; }
  set is_grant(v: boolean) { const p = this.is_grant$p; if (p === null) this.is_grant$v = v; else p[0] = v; }
  get is_grant$(): Arr<boolean> { return (this.is_grant$p ??= fieldBox(this.is_grant$v, "bool")); }
  /** type of the grant target */
  targtype$v: GrantTargetType = 0;
  targtype$p: Arr<GrantTargetType> = null;
  get targtype(): GrantTargetType { const p = this.targtype$p; return p === null ? this.targtype$v : p[0]; }
  set targtype(v: GrantTargetType) { const p = this.targtype$p; if (p === null) this.targtype$v = v; else p[0] = v; }
  get targtype$(): Arr<GrantTargetType> { return (this.targtype$p ??= fieldBox(this.targtype$v, "e32")); }
  /** kind of object being operated on */
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  objects: List = null;
  /** list of AccessPriv nodes */
  privileges: List = null;
  /** list of RoleSpec nodes */
  grantees: List = null;
  /** grant or revoke grant option */
  grant_option$v: boolean = false;
  grant_option$p: Arr<boolean> = null;
  get grant_option(): boolean { const p = this.grant_option$p; return p === null ? this.grant_option$v : p[0]; }
  set grant_option(v: boolean) { const p = this.grant_option$p; if (p === null) this.grant_option$v = v; else p[0] = v; }
  get grant_option$(): Arr<boolean> { return (this.grant_option$p ??= fieldBox(this.grant_option$v, "bool")); }
  /** GRANTED BY clause, or NULL if none */
  grantor: RoleSpec = null;
  /** drop behavior (for REVOKE) */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.is_grant = s.is_grant; this.targtype = s.targtype; this.objtype = s.objtype; this.objects = s.objects; this.privileges = s.privileges; this.grantees = s.grantees; this.grant_option = s.grant_option; this.grantor = s.grantor; this.behavior = s.behavior; }
  $clear(): void { this.type = 0; this.is_grant = false; this.targtype = 0; this.objtype = 0; this.objects = null; this.privileges = null; this.grantees = null; this.grant_option = false; this.grantor = null; this.behavior = 0; }
  static at(p: GrantStmt, i: number): GrantStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["is_grant", 4, "bool", 0], ["targtype", 8, "e32", 0], ["objtype", 12, "e32", 0], ["objects", 16, "ptr", 0], ["privileges", 24, "ptr", 0], ["grantees", 32, "ptr", 0], ["grant_option", 40, "bool", 0], ["grantor", 48, "ptr", 0], ["behavior", 56, "e32", 0]];
}

/**
 * ObjectWithArgs represents a function/procedure/operator name plus parameter
 * identification.
 *
 * objargs includes only the types of the input parameters of the object.
 * In some contexts, that will be all we have, and it's enough to look up
 * objects according to the traditional Postgres rules (i.e., when only input
 * arguments matter).
 *
 * objfuncargs, if not NIL, carries the full specification of the parameter
 * list, including parameter mode annotations.
 *
 * Some grammar productions can set args_unspecified = true instead of
 * providing parameter info.  In this case, lookup will succeed only if
 * the object name is unique.  Note that otherwise, NIL parameter lists
 * mean zero arguments.
 */
export class ObjectWithArgs extends Struct {
  type: NodeTag = 0;
  /** qualified name of function/operator */
  objname: List = null;
  /** list of Typename nodes (input args only) */
  objargs: List = null;
  /** list of FunctionParameter nodes */
  objfuncargs: List = null;
  /** argument list was omitted? */
  args_unspecified$v: boolean = false;
  args_unspecified$p: Arr<boolean> = null;
  get args_unspecified(): boolean { const p = this.args_unspecified$p; return p === null ? this.args_unspecified$v : p[0]; }
  set args_unspecified(v: boolean) { const p = this.args_unspecified$p; if (p === null) this.args_unspecified$v = v; else p[0] = v; }
  get args_unspecified$(): Arr<boolean> { return (this.args_unspecified$p ??= fieldBox(this.args_unspecified$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.objname = s.objname; this.objargs = s.objargs; this.objfuncargs = s.objfuncargs; this.args_unspecified = s.args_unspecified; }
  $clear(): void { this.type = 0; this.objname = null; this.objargs = null; this.objfuncargs = null; this.args_unspecified = false; }
  static at(p: ObjectWithArgs, i: number): ObjectWithArgs { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["objname", 8, "ptr", 0], ["objargs", 16, "ptr", 0], ["objfuncargs", 24, "ptr", 0], ["args_unspecified", 32, "bool", 0]];
}

/**
 * An access privilege, with optional list of column names
 * priv_name == NULL denotes ALL PRIVILEGES (only used with a column list)
 * cols == NIL denotes "all columns"
 * Note that simple "ALL PRIVILEGES" is represented as a NIL list, not
 * an AccessPriv with both fields null.
 */
export class AccessPriv extends Struct {
  type: NodeTag = 0;
  /** string name of privilege */
  priv_name: Ptr = null;
  /** list of String */
  cols: List = null;
  $copy(s: any): void { this.type = s.type; this.priv_name = s.priv_name; this.cols = s.cols; }
  $clear(): void { this.type = 0; this.priv_name = null; this.cols = null; }
  static at(p: AccessPriv, i: number): AccessPriv { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["priv_name", 8, "ptr", 0], ["cols", 16, "ptr", 0]];
}

/**
 *   Grant/Revoke Role Statement
 *
 * Note: because of the parsing ambiguity with the GRANT <privileges>
 * statement, granted_roles is a list of AccessPriv; the execution code
 * should complain if any column lists appear.  grantee_roles is a list
 * of role names, as RoleSpec values.
 */
export class GrantRoleStmt extends Struct {
  type: NodeTag = 0;
  /** list of roles to be granted/revoked */
  granted_roles: List = null;
  /** list of member roles to add/delete */
  grantee_roles: List = null;
  /** true = GRANT, false = REVOKE */
  is_grant$v: boolean = false;
  is_grant$p: Arr<boolean> = null;
  get is_grant(): boolean { const p = this.is_grant$p; return p === null ? this.is_grant$v : p[0]; }
  set is_grant(v: boolean) { const p = this.is_grant$p; if (p === null) this.is_grant$v = v; else p[0] = v; }
  get is_grant$(): Arr<boolean> { return (this.is_grant$p ??= fieldBox(this.is_grant$v, "bool")); }
  /** options e.g. WITH GRANT OPTION */
  opt: List = null;
  /** set grantor to other than current role */
  grantor: RoleSpec = null;
  /** drop behavior (for REVOKE) */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.granted_roles = s.granted_roles; this.grantee_roles = s.grantee_roles; this.is_grant = s.is_grant; this.opt = s.opt; this.grantor = s.grantor; this.behavior = s.behavior; }
  $clear(): void { this.type = 0; this.granted_roles = null; this.grantee_roles = null; this.is_grant = false; this.opt = null; this.grantor = null; this.behavior = 0; }
  static at(p: GrantRoleStmt, i: number): GrantRoleStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["granted_roles", 8, "ptr", 0], ["grantee_roles", 16, "ptr", 0], ["is_grant", 24, "bool", 0], ["opt", 32, "ptr", 0], ["grantor", 40, "ptr", 0], ["behavior", 48, "e32", 0]];
}

/** Alter Default Privileges Statement */
export class AlterDefaultPrivilegesStmt extends Struct {
  type: NodeTag = 0;
  /** list of DefElem */
  options: List = null;
  /** GRANT/REVOKE action (with objects=NIL) */
  action: GrantStmt = null;
  $copy(s: any): void { this.type = s.type; this.options = s.options; this.action = s.action; }
  $clear(): void { this.type = 0; this.options = null; this.action = null; }
  static at(p: AlterDefaultPrivilegesStmt, i: number): AlterDefaultPrivilegesStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["options", 8, "ptr", 0], ["action", 16, "ptr", 0]];
}

/**
 *   Copy Statement
 *
 * We support "COPY relation FROM file", "COPY relation TO file", and
 * "COPY (query) TO file".  In any given CopyStmt, exactly one of "relation"
 * and "query" must be non-NULL.
 */
export class CopyStmt extends Struct {
  type: NodeTag = 0;
  /** the relation to copy */
  relation: RangeVar = null;
  query: Node = null;
  attlist: List = null;
  /** TO or FROM */
  is_from$v: boolean = false;
  is_from$p: Arr<boolean> = null;
  get is_from(): boolean { const p = this.is_from$p; return p === null ? this.is_from$v : p[0]; }
  set is_from(v: boolean) { const p = this.is_from$p; if (p === null) this.is_from$v = v; else p[0] = v; }
  get is_from$(): Arr<boolean> { return (this.is_from$p ??= fieldBox(this.is_from$v, "bool")); }
  /** is 'filename' a program to popen? */
  is_program$v: boolean = false;
  is_program$p: Arr<boolean> = null;
  get is_program(): boolean { const p = this.is_program$p; return p === null ? this.is_program$v : p[0]; }
  set is_program(v: boolean) { const p = this.is_program$p; if (p === null) this.is_program$v = v; else p[0] = v; }
  get is_program$(): Arr<boolean> { return (this.is_program$p ??= fieldBox(this.is_program$v, "bool")); }
  /** filename, or NULL for STDIN/STDOUT */
  filename: Ptr = null;
  /** List of DefElem nodes */
  options: List = null;
  /** WHERE condition (or NULL) */
  whereClause: Node = null;
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.query = s.query; this.attlist = s.attlist; this.is_from = s.is_from; this.is_program = s.is_program; this.filename = s.filename; this.options = s.options; this.whereClause = s.whereClause; }
  $clear(): void { this.type = 0; this.relation = null; this.query = null; this.attlist = null; this.is_from = false; this.is_program = false; this.filename = null; this.options = null; this.whereClause = null; }
  static at(p: CopyStmt, i: number): CopyStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["query", 16, "ptr", 0], ["attlist", 24, "ptr", 0], ["is_from", 32, "bool", 0], ["is_program", 33, "bool", 0], ["filename", 40, "ptr", 0], ["options", 48, "ptr", 0], ["whereClause", 56, "ptr", 0]];
}

export class VariableSetStmt extends Struct {
  type: NodeTag = 0;
  kind$v: VariableSetKind = 0;
  kind$p: Arr<VariableSetKind> = null;
  get kind(): VariableSetKind { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: VariableSetKind) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<VariableSetKind> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  name: Ptr = null;
  args: List = null;
  jumble_args: boolean = false;
  is_local$v: boolean = false;
  is_local$p: Arr<boolean> = null;
  get is_local(): boolean { const p = this.is_local$p; return p === null ? this.is_local$v : p[0]; }
  set is_local(v: boolean) { const p = this.is_local$p; if (p === null) this.is_local$v = v; else p[0] = v; }
  get is_local$(): Arr<boolean> { return (this.is_local$p ??= fieldBox(this.is_local$v, "bool")); }
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.name = s.name; this.args = s.args; this.jumble_args = s.jumble_args; this.is_local = s.is_local; this.location = s.location; }
  $clear(): void { this.type = 0; this.kind = 0; this.name = null; this.args = null; this.jumble_args = false; this.is_local = false; this.location = 0; }
  static at(p: VariableSetStmt, i: number): VariableSetStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["name", 8, "ptr", 0], ["args", 16, "ptr", 0], ["jumble_args", 24, "bool", 0], ["is_local", 25, "bool", 0], ["location", 28, "i32", 0]];
}

/** Show Statement */
export class VariableShowStmt extends Struct {
  type: NodeTag = 0;
  name: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.name = s.name; }
  $clear(): void { this.type = 0; this.name = null; }
  static at(p: VariableShowStmt, i: number): VariableShowStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0]];
}

export class CreateStmt extends Struct {
  type: NodeTag = 0;
  /** relation to create */
  relation: RangeVar = null;
  /** column definitions (list of ColumnDef) */
  tableElts: List = null;
  inhRelations: List = null;
  /** FOR VALUES clause */
  partbound: PartitionBoundSpec = null;
  /** PARTITION BY clause */
  partspec: PartitionSpec = null;
  /** OF typename */
  ofTypename: TypeName = null;
  /** constraints (list of Constraint nodes) */
  constraints: List = null;
  /** NOT NULL constraints (ditto) */
  nnconstraints: List = null;
  /** options from WITH clause */
  options: List = null;
  /** what do we do at COMMIT? */
  oncommit$v: OnCommitAction = 0;
  oncommit$p: Arr<OnCommitAction> = null;
  get oncommit(): OnCommitAction { const p = this.oncommit$p; return p === null ? this.oncommit$v : p[0]; }
  set oncommit(v: OnCommitAction) { const p = this.oncommit$p; if (p === null) this.oncommit$v = v; else p[0] = v; }
  get oncommit$(): Arr<OnCommitAction> { return (this.oncommit$p ??= fieldBox(this.oncommit$v, "e32")); }
  /** table space to use, or NULL */
  tablespacename: Ptr = null;
  /** table access method */
  accessMethod: Ptr = null;
  /** just do nothing if it already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.tableElts = s.tableElts; this.inhRelations = s.inhRelations; this.partbound = s.partbound; this.partspec = s.partspec; this.ofTypename = s.ofTypename; this.constraints = s.constraints; this.nnconstraints = s.nnconstraints; this.options = s.options; this.oncommit = s.oncommit; this.tablespacename = s.tablespacename; this.accessMethod = s.accessMethod; this.if_not_exists = s.if_not_exists; }
  $clear(): void { this.type = 0; this.relation = null; this.tableElts = null; this.inhRelations = null; this.partbound = null; this.partspec = null; this.ofTypename = null; this.constraints = null; this.nnconstraints = null; this.options = null; this.oncommit = 0; this.tablespacename = null; this.accessMethod = null; this.if_not_exists = false; }
  static at(p: CreateStmt, i: number): CreateStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["tableElts", 16, "ptr", 0], ["inhRelations", 24, "ptr", 0], ["partbound", 32, "ptr", 0], ["partspec", 40, "ptr", 0], ["ofTypename", 48, "ptr", 0], ["constraints", 56, "ptr", 0], ["nnconstraints", 64, "ptr", 0], ["options", 72, "ptr", 0], ["oncommit", 80, "e32", 0], ["tablespacename", 88, "ptr", 0], ["accessMethod", 96, "ptr", 0], ["if_not_exists", 104, "bool", 0]];
}

export class Constraint extends Struct {
  type: NodeTag = 0;
  /** see above */
  contype$v: ConstrType = 0;
  contype$p: Arr<ConstrType> = null;
  get contype(): ConstrType { const p = this.contype$p; return p === null ? this.contype$v : p[0]; }
  set contype(v: ConstrType) { const p = this.contype$p; if (p === null) this.contype$v = v; else p[0] = v; }
  get contype$(): Arr<ConstrType> { return (this.contype$p ??= fieldBox(this.contype$v, "e32")); }
  /** Constraint name, or NULL if unnamed */
  conname: Ptr = null;
  /** DEFERRABLE? */
  deferrable$v: boolean = false;
  deferrable$p: Arr<boolean> = null;
  get deferrable(): boolean { const p = this.deferrable$p; return p === null ? this.deferrable$v : p[0]; }
  set deferrable(v: boolean) { const p = this.deferrable$p; if (p === null) this.deferrable$v = v; else p[0] = v; }
  get deferrable$(): Arr<boolean> { return (this.deferrable$p ??= fieldBox(this.deferrable$v, "bool")); }
  /** INITIALLY DEFERRED? */
  initdeferred$v: boolean = false;
  initdeferred$p: Arr<boolean> = null;
  get initdeferred(): boolean { const p = this.initdeferred$p; return p === null ? this.initdeferred$v : p[0]; }
  set initdeferred(v: boolean) { const p = this.initdeferred$p; if (p === null) this.initdeferred$v = v; else p[0] = v; }
  get initdeferred$(): Arr<boolean> { return (this.initdeferred$p ??= fieldBox(this.initdeferred$v, "bool")); }
  /** enforced constraint? */
  is_enforced$v: boolean = false;
  is_enforced$p: Arr<boolean> = null;
  get is_enforced(): boolean { const p = this.is_enforced$p; return p === null ? this.is_enforced$v : p[0]; }
  set is_enforced(v: boolean) { const p = this.is_enforced$p; if (p === null) this.is_enforced$v = v; else p[0] = v; }
  get is_enforced$(): Arr<boolean> { return (this.is_enforced$p ??= fieldBox(this.is_enforced$v, "bool")); }
  /** skip validation of existing rows? */
  skip_validation$v: boolean = false;
  skip_validation$p: Arr<boolean> = null;
  get skip_validation(): boolean { const p = this.skip_validation$p; return p === null ? this.skip_validation$v : p[0]; }
  set skip_validation(v: boolean) { const p = this.skip_validation$p; if (p === null) this.skip_validation$v = v; else p[0] = v; }
  get skip_validation$(): Arr<boolean> { return (this.skip_validation$p ??= fieldBox(this.skip_validation$v, "bool")); }
  /** mark the new constraint as valid? */
  initially_valid$v: boolean = false;
  initially_valid$p: Arr<boolean> = null;
  get initially_valid(): boolean { const p = this.initially_valid$p; return p === null ? this.initially_valid$v : p[0]; }
  set initially_valid(v: boolean) { const p = this.initially_valid$p; if (p === null) this.initially_valid$v = v; else p[0] = v; }
  get initially_valid$(): Arr<boolean> { return (this.initially_valid$p ??= fieldBox(this.initially_valid$v, "bool")); }
  /** is constraint non-inheritable? */
  is_no_inherit$v: boolean = false;
  is_no_inherit$p: Arr<boolean> = null;
  get is_no_inherit(): boolean { const p = this.is_no_inherit$p; return p === null ? this.is_no_inherit$v : p[0]; }
  set is_no_inherit(v: boolean) { const p = this.is_no_inherit$p; if (p === null) this.is_no_inherit$v = v; else p[0] = v; }
  get is_no_inherit$(): Arr<boolean> { return (this.is_no_inherit$p ??= fieldBox(this.is_no_inherit$v, "bool")); }
  raw_expr: Node = null;
  cooked_expr: Ptr = null;
  /** ALWAYS or BY DEFAULT */
  generated_when: number = 0;
  /** STORED or VIRTUAL */
  generated_kind: number = 0;
  /** null treatment for UNIQUE constraints */
  nulls_not_distinct$v: boolean = false;
  nulls_not_distinct$p: Arr<boolean> = null;
  get nulls_not_distinct(): boolean { const p = this.nulls_not_distinct$p; return p === null ? this.nulls_not_distinct$v : p[0]; }
  set nulls_not_distinct(v: boolean) { const p = this.nulls_not_distinct$p; if (p === null) this.nulls_not_distinct$v = v; else p[0] = v; }
  get nulls_not_distinct$(): Arr<boolean> { return (this.nulls_not_distinct$p ??= fieldBox(this.nulls_not_distinct$v, "bool")); }
  keys: List = null;
  /** WITHOUT OVERLAPS specified */
  without_overlaps$v: boolean = false;
  without_overlaps$p: Arr<boolean> = null;
  get without_overlaps(): boolean { const p = this.without_overlaps$p; return p === null ? this.without_overlaps$v : p[0]; }
  set without_overlaps(v: boolean) { const p = this.without_overlaps$p; if (p === null) this.without_overlaps$v = v; else p[0] = v; }
  get without_overlaps$(): Arr<boolean> { return (this.without_overlaps$p ??= fieldBox(this.without_overlaps$v, "bool")); }
  including: List = null;
  exclusions: List = null;
  /** options from WITH clause */
  options: List = null;
  /** existing index to use; otherwise NULL */
  indexname: Ptr = null;
  /** index tablespace; NULL for default */
  indexspace: Ptr = null;
  reset_default_tblspc$v: boolean = false;
  reset_default_tblspc$p: Arr<boolean> = null;
  get reset_default_tblspc(): boolean { const p = this.reset_default_tblspc$p; return p === null ? this.reset_default_tblspc$v : p[0]; }
  set reset_default_tblspc(v: boolean) { const p = this.reset_default_tblspc$p; if (p === null) this.reset_default_tblspc$v = v; else p[0] = v; }
  get reset_default_tblspc$(): Arr<boolean> { return (this.reset_default_tblspc$p ??= fieldBox(this.reset_default_tblspc$v, "bool")); }
  /** index access method; NULL for default */
  access_method: Ptr = null;
  /** partial index predicate */
  where_clause: Node = null;
  /** Primary key table */
  pktable: RangeVar = null;
  /** Attributes of foreign key */
  fk_attrs: List = null;
  /** Corresponding attrs in PK table */
  pk_attrs$v: List = null;
  pk_attrs$p: Arr<List> = null;
  get pk_attrs(): List { const p = this.pk_attrs$p; return p === null ? this.pk_attrs$v : p[0]; }
  set pk_attrs(v: List) { const p = this.pk_attrs$p; if (p === null) this.pk_attrs$v = v; else p[0] = v; }
  get pk_attrs$(): Arr<List> { return (this.pk_attrs$p ??= fieldBox(this.pk_attrs$v, "ptr")); }
  /** Last attribute of FK uses PERIOD */
  fk_with_period$v: boolean = false;
  fk_with_period$p: Arr<boolean> = null;
  get fk_with_period(): boolean { const p = this.fk_with_period$p; return p === null ? this.fk_with_period$v : p[0]; }
  set fk_with_period(v: boolean) { const p = this.fk_with_period$p; if (p === null) this.fk_with_period$v = v; else p[0] = v; }
  get fk_with_period$(): Arr<boolean> { return (this.fk_with_period$p ??= fieldBox(this.fk_with_period$v, "bool")); }
  /** Last attribute of PK uses PERIOD */
  pk_with_period$v: boolean = false;
  pk_with_period$p: Arr<boolean> = null;
  get pk_with_period(): boolean { const p = this.pk_with_period$p; return p === null ? this.pk_with_period$v : p[0]; }
  set pk_with_period(v: boolean) { const p = this.pk_with_period$p; if (p === null) this.pk_with_period$v = v; else p[0] = v; }
  get pk_with_period$(): Arr<boolean> { return (this.pk_with_period$p ??= fieldBox(this.pk_with_period$v, "bool")); }
  /** FULL, PARTIAL, SIMPLE */
  fk_matchtype: number = 0;
  /** ON UPDATE action */
  fk_upd_action: number = 0;
  /** ON DELETE action */
  fk_del_action: number = 0;
  /** ON DELETE SET NULL/DEFAULT (col1, col2) */
  fk_del_set_cols: List = null;
  /** pg_constraint.conpfeqop of my former self */
  old_conpfeqop: List = null;
  old_pktable_oid$v: Oid = 0;
  old_pktable_oid$p: Arr<Oid> = null;
  get old_pktable_oid(): Oid { const p = this.old_pktable_oid$p; return p === null ? this.old_pktable_oid$v : p[0]; }
  set old_pktable_oid(v: Oid) { const p = this.old_pktable_oid$p; if (p === null) this.old_pktable_oid$v = v; else p[0] = v; }
  get old_pktable_oid$(): Arr<Oid> { return (this.old_pktable_oid$p ??= fieldBox(this.old_pktable_oid$v, "u32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.contype = s.contype; this.conname = s.conname; this.deferrable = s.deferrable; this.initdeferred = s.initdeferred; this.is_enforced = s.is_enforced; this.skip_validation = s.skip_validation; this.initially_valid = s.initially_valid; this.is_no_inherit = s.is_no_inherit; this.raw_expr = s.raw_expr; this.cooked_expr = s.cooked_expr; this.generated_when = s.generated_when; this.generated_kind = s.generated_kind; this.nulls_not_distinct = s.nulls_not_distinct; this.keys = s.keys; this.without_overlaps = s.without_overlaps; this.including = s.including; this.exclusions = s.exclusions; this.options = s.options; this.indexname = s.indexname; this.indexspace = s.indexspace; this.reset_default_tblspc = s.reset_default_tblspc; this.access_method = s.access_method; this.where_clause = s.where_clause; this.pktable = s.pktable; this.fk_attrs = s.fk_attrs; this.pk_attrs = s.pk_attrs; this.fk_with_period = s.fk_with_period; this.pk_with_period = s.pk_with_period; this.fk_matchtype = s.fk_matchtype; this.fk_upd_action = s.fk_upd_action; this.fk_del_action = s.fk_del_action; this.fk_del_set_cols = s.fk_del_set_cols; this.old_conpfeqop = s.old_conpfeqop; this.old_pktable_oid = s.old_pktable_oid; this.location = s.location; }
  $clear(): void { this.type = 0; this.contype = 0; this.conname = null; this.deferrable = false; this.initdeferred = false; this.is_enforced = false; this.skip_validation = false; this.initially_valid = false; this.is_no_inherit = false; this.raw_expr = null; this.cooked_expr = null; this.generated_when = 0; this.generated_kind = 0; this.nulls_not_distinct = false; this.keys = null; this.without_overlaps = false; this.including = null; this.exclusions = null; this.options = null; this.indexname = null; this.indexspace = null; this.reset_default_tblspc = false; this.access_method = null; this.where_clause = null; this.pktable = null; this.fk_attrs = null; this.pk_attrs = null; this.fk_with_period = false; this.pk_with_period = false; this.fk_matchtype = 0; this.fk_upd_action = 0; this.fk_del_action = 0; this.fk_del_set_cols = null; this.old_conpfeqop = null; this.old_pktable_oid = 0; this.location = 0; }
  static at(p: Constraint, i: number): Constraint { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 184;
  static $layout: Layout = [["type", 0, "e32", 0], ["contype", 4, "e32", 0], ["conname", 8, "ptr", 0], ["deferrable", 16, "bool", 0], ["initdeferred", 17, "bool", 0], ["is_enforced", 18, "bool", 0], ["skip_validation", 19, "bool", 0], ["initially_valid", 20, "bool", 0], ["is_no_inherit", 21, "bool", 0], ["raw_expr", 24, "ptr", 0], ["cooked_expr", 32, "ptr", 0], ["generated_when", 40, "i8", 0], ["generated_kind", 41, "i8", 0], ["nulls_not_distinct", 42, "bool", 0], ["keys", 48, "ptr", 0], ["without_overlaps", 56, "bool", 0], ["including", 64, "ptr", 0], ["exclusions", 72, "ptr", 0], ["options", 80, "ptr", 0], ["indexname", 88, "ptr", 0], ["indexspace", 96, "ptr", 0], ["reset_default_tblspc", 104, "bool", 0], ["access_method", 112, "ptr", 0], ["where_clause", 120, "ptr", 0], ["pktable", 128, "ptr", 0], ["fk_attrs", 136, "ptr", 0], ["pk_attrs", 144, "ptr", 0], ["fk_with_period", 152, "bool", 0], ["pk_with_period", 153, "bool", 0], ["fk_matchtype", 154, "i8", 0], ["fk_upd_action", 155, "i8", 0], ["fk_del_action", 156, "i8", 0], ["fk_del_set_cols", 160, "ptr", 0], ["old_conpfeqop", 168, "ptr", 0], ["old_pktable_oid", 176, "u32", 0], ["location", 180, "i32", 0]];
}

export class CreateTableSpaceStmt extends Struct {
  type: NodeTag = 0;
  tablespacename: Ptr = null;
  owner: RoleSpec = null;
  location: Ptr = null;
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.tablespacename = s.tablespacename; this.owner = s.owner; this.location = s.location; this.options = s.options; }
  $clear(): void { this.type = 0; this.tablespacename = null; this.owner = null; this.location = null; this.options = null; }
  static at(p: CreateTableSpaceStmt, i: number): CreateTableSpaceStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["tablespacename", 8, "ptr", 0], ["owner", 16, "ptr", 0], ["location", 24, "ptr", 0], ["options", 32, "ptr", 0]];
}

export class DropTableSpaceStmt extends Struct {
  type: NodeTag = 0;
  tablespacename: Ptr = null;
  /** skip error if missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.tablespacename = s.tablespacename; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.tablespacename = null; this.missing_ok = false; }
  static at(p: DropTableSpaceStmt, i: number): DropTableSpaceStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["tablespacename", 8, "ptr", 0], ["missing_ok", 16, "bool", 0]];
}

export class AlterTableSpaceOptionsStmt extends Struct {
  type: NodeTag = 0;
  tablespacename: Ptr = null;
  options: List = null;
  isReset$v: boolean = false;
  isReset$p: Arr<boolean> = null;
  get isReset(): boolean { const p = this.isReset$p; return p === null ? this.isReset$v : p[0]; }
  set isReset(v: boolean) { const p = this.isReset$p; if (p === null) this.isReset$v = v; else p[0] = v; }
  get isReset$(): Arr<boolean> { return (this.isReset$p ??= fieldBox(this.isReset$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.tablespacename = s.tablespacename; this.options = s.options; this.isReset = s.isReset; }
  $clear(): void { this.type = 0; this.tablespacename = null; this.options = null; this.isReset = false; }
  static at(p: AlterTableSpaceOptionsStmt, i: number): AlterTableSpaceOptionsStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["tablespacename", 8, "ptr", 0], ["options", 16, "ptr", 0], ["isReset", 24, "bool", 0]];
}

export class AlterTableMoveAllStmt extends Struct {
  type: NodeTag = 0;
  orig_tablespacename: Ptr = null;
  /** Object type to move */
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  /** List of roles to move objects of */
  roles: List = null;
  new_tablespacename: Ptr = null;
  nowait$v: boolean = false;
  nowait$p: Arr<boolean> = null;
  get nowait(): boolean { const p = this.nowait$p; return p === null ? this.nowait$v : p[0]; }
  set nowait(v: boolean) { const p = this.nowait$p; if (p === null) this.nowait$v = v; else p[0] = v; }
  get nowait$(): Arr<boolean> { return (this.nowait$p ??= fieldBox(this.nowait$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.orig_tablespacename = s.orig_tablespacename; this.objtype = s.objtype; this.roles = s.roles; this.new_tablespacename = s.new_tablespacename; this.nowait = s.nowait; }
  $clear(): void { this.type = 0; this.orig_tablespacename = null; this.objtype = 0; this.roles = null; this.new_tablespacename = null; this.nowait = false; }
  static at(p: AlterTableMoveAllStmt, i: number): AlterTableMoveAllStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["orig_tablespacename", 8, "ptr", 0], ["objtype", 16, "e32", 0], ["roles", 24, "ptr", 0], ["new_tablespacename", 32, "ptr", 0], ["nowait", 40, "bool", 0]];
}

export class CreateExtensionStmt extends Struct {
  type: NodeTag = 0;
  extname: Ptr = null;
  /** just do nothing if it already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.extname = s.extname; this.if_not_exists = s.if_not_exists; this.options = s.options; }
  $clear(): void { this.type = 0; this.extname = null; this.if_not_exists = false; this.options = null; }
  static at(p: CreateExtensionStmt, i: number): CreateExtensionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["extname", 8, "ptr", 0], ["if_not_exists", 16, "bool", 0], ["options", 24, "ptr", 0]];
}

/** Only used for ALTER EXTENSION UPDATE; later might need an action field */
export class AlterExtensionStmt extends Struct {
  type: NodeTag = 0;
  extname: Ptr = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.extname = s.extname; this.options = s.options; }
  $clear(): void { this.type = 0; this.extname = null; this.options = null; }
  static at(p: AlterExtensionStmt, i: number): AlterExtensionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["extname", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

export class AlterExtensionContentsStmt extends Struct {
  type: NodeTag = 0;
  /** Extension's name */
  extname: Ptr = null;
  /** +1 = add object, -1 = drop object */
  action$v: number = 0;
  action$p: Arr<number> = null;
  get action(): number { const p = this.action$p; return p === null ? this.action$v : p[0]; }
  set action(v: number) { const p = this.action$p; if (p === null) this.action$v = v; else p[0] = v; }
  get action$(): Arr<number> { return (this.action$p ??= fieldBox(this.action$v, "i32")); }
  /** Object's type */
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  /** Qualified name of the object */
  object: Node = null;
  $copy(s: any): void { this.type = s.type; this.extname = s.extname; this.action = s.action; this.objtype = s.objtype; this.object = s.object; }
  $clear(): void { this.type = 0; this.extname = null; this.action = 0; this.objtype = 0; this.object = null; }
  static at(p: AlterExtensionContentsStmt, i: number): AlterExtensionContentsStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["extname", 8, "ptr", 0], ["action", 16, "i32", 0], ["objtype", 20, "e32", 0], ["object", 24, "ptr", 0]];
}

export class CreateFdwStmt extends Struct {
  type: NodeTag = 0;
  /** foreign-data wrapper name */
  fdwname: Ptr = null;
  /** HANDLER/VALIDATOR options */
  func_options: List = null;
  /** generic options to FDW */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.fdwname = s.fdwname; this.func_options = s.func_options; this.options = s.options; }
  $clear(): void { this.type = 0; this.fdwname = null; this.func_options = null; this.options = null; }
  static at(p: CreateFdwStmt, i: number): CreateFdwStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["fdwname", 8, "ptr", 0], ["func_options", 16, "ptr", 0], ["options", 24, "ptr", 0]];
}

export class AlterFdwStmt extends Struct {
  type: NodeTag = 0;
  /** foreign-data wrapper name */
  fdwname: Ptr = null;
  /** HANDLER/VALIDATOR options */
  func_options: List = null;
  /** generic options to FDW */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.fdwname = s.fdwname; this.func_options = s.func_options; this.options = s.options; }
  $clear(): void { this.type = 0; this.fdwname = null; this.func_options = null; this.options = null; }
  static at(p: AlterFdwStmt, i: number): AlterFdwStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["fdwname", 8, "ptr", 0], ["func_options", 16, "ptr", 0], ["options", 24, "ptr", 0]];
}

export class CreateForeignServerStmt extends Struct {
  type: NodeTag = 0;
  /** server name */
  servername: Ptr = null;
  /** optional server type */
  servertype: Ptr = null;
  /** optional server version */
  version: Ptr = null;
  /** FDW name */
  fdwname: Ptr = null;
  /** just do nothing if it already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  /** generic options to server */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.servername = s.servername; this.servertype = s.servertype; this.version = s.version; this.fdwname = s.fdwname; this.if_not_exists = s.if_not_exists; this.options = s.options; }
  $clear(): void { this.type = 0; this.servername = null; this.servertype = null; this.version = null; this.fdwname = null; this.if_not_exists = false; this.options = null; }
  static at(p: CreateForeignServerStmt, i: number): CreateForeignServerStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["servername", 8, "ptr", 0], ["servertype", 16, "ptr", 0], ["version", 24, "ptr", 0], ["fdwname", 32, "ptr", 0], ["if_not_exists", 40, "bool", 0], ["options", 48, "ptr", 0]];
}

export class AlterForeignServerStmt extends Struct {
  type: NodeTag = 0;
  /** server name */
  servername: Ptr = null;
  /** optional server version */
  version: Ptr = null;
  /** generic options to server */
  options: List = null;
  /** version specified */
  has_version$v: boolean = false;
  has_version$p: Arr<boolean> = null;
  get has_version(): boolean { const p = this.has_version$p; return p === null ? this.has_version$v : p[0]; }
  set has_version(v: boolean) { const p = this.has_version$p; if (p === null) this.has_version$v = v; else p[0] = v; }
  get has_version$(): Arr<boolean> { return (this.has_version$p ??= fieldBox(this.has_version$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.servername = s.servername; this.version = s.version; this.options = s.options; this.has_version = s.has_version; }
  $clear(): void { this.type = 0; this.servername = null; this.version = null; this.options = null; this.has_version = false; }
  static at(p: AlterForeignServerStmt, i: number): AlterForeignServerStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["servername", 8, "ptr", 0], ["version", 16, "ptr", 0], ["options", 24, "ptr", 0], ["has_version", 32, "bool", 0]];
}

export class CreateForeignTableStmt extends bare(CreateStmt) {
  servername: Ptr = null;
  options_: List = null;
  constructor() { super(); this.type = 0; this.relation = null; this.tableElts = null; this.inhRelations = null; this.partbound = null; this.partspec = null; this.ofTypename = null; this.constraints = null; this.nnconstraints = null; this.options = null; this.oncommit$v = 0; this.oncommit$p = null; this.tablespacename = null; this.accessMethod = null; this.if_not_exists$v = false; this.if_not_exists$p = null; }
  $copy(s: any): void { super.$copy(s); this.servername = s.servername; this.options_ = s.options_; }
  $clear(): void { super.$clear(); this.servername = null; this.options_ = null; }
  static at(p: CreateForeignTableStmt, i: number): CreateForeignTableStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["servername", 112, "ptr", 0], ["options_", 120, "ptr", 0]];
}

export class CreateUserMappingStmt extends Struct {
  type: NodeTag = 0;
  /** user role */
  user: RoleSpec = null;
  /** server name */
  servername: Ptr = null;
  /** just do nothing if it already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  /** generic options to server */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.user = s.user; this.servername = s.servername; this.if_not_exists = s.if_not_exists; this.options = s.options; }
  $clear(): void { this.type = 0; this.user = null; this.servername = null; this.if_not_exists = false; this.options = null; }
  static at(p: CreateUserMappingStmt, i: number): CreateUserMappingStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["user", 8, "ptr", 0], ["servername", 16, "ptr", 0], ["if_not_exists", 24, "bool", 0], ["options", 32, "ptr", 0]];
}

export class AlterUserMappingStmt extends Struct {
  type: NodeTag = 0;
  /** user role */
  user: RoleSpec = null;
  /** server name */
  servername: Ptr = null;
  /** generic options to server */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.user = s.user; this.servername = s.servername; this.options = s.options; }
  $clear(): void { this.type = 0; this.user = null; this.servername = null; this.options = null; }
  static at(p: AlterUserMappingStmt, i: number): AlterUserMappingStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["user", 8, "ptr", 0], ["servername", 16, "ptr", 0], ["options", 24, "ptr", 0]];
}

export class DropUserMappingStmt extends Struct {
  type: NodeTag = 0;
  /** user role */
  user: RoleSpec = null;
  /** server name */
  servername: Ptr = null;
  /** ignore missing mappings */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.user = s.user; this.servername = s.servername; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.user = null; this.servername = null; this.missing_ok = false; }
  static at(p: DropUserMappingStmt, i: number): DropUserMappingStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["user", 8, "ptr", 0], ["servername", 16, "ptr", 0], ["missing_ok", 24, "bool", 0]];
}

export class ImportForeignSchemaStmt extends Struct {
  type: NodeTag = 0;
  /** FDW server name */
  server_name: Ptr = null;
  /** remote schema name to query */
  remote_schema: Ptr = null;
  /** local schema to create objects in */
  local_schema: Ptr = null;
  /** type of table list */
  list_type$v: ImportForeignSchemaType = 0;
  list_type$p: Arr<ImportForeignSchemaType> = null;
  get list_type(): ImportForeignSchemaType { const p = this.list_type$p; return p === null ? this.list_type$v : p[0]; }
  set list_type(v: ImportForeignSchemaType) { const p = this.list_type$p; if (p === null) this.list_type$v = v; else p[0] = v; }
  get list_type$(): Arr<ImportForeignSchemaType> { return (this.list_type$p ??= fieldBox(this.list_type$v, "e32")); }
  /** List of RangeVar */
  table_list: List = null;
  /** list of options to pass to FDW */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.server_name = s.server_name; this.remote_schema = s.remote_schema; this.local_schema = s.local_schema; this.list_type = s.list_type; this.table_list = s.table_list; this.options = s.options; }
  $clear(): void { this.type = 0; this.server_name = null; this.remote_schema = null; this.local_schema = null; this.list_type = 0; this.table_list = null; this.options = null; }
  static at(p: ImportForeignSchemaStmt, i: number): ImportForeignSchemaStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["server_name", 8, "ptr", 0], ["remote_schema", 16, "ptr", 0], ["local_schema", 24, "ptr", 0], ["list_type", 32, "e32", 0], ["table_list", 40, "ptr", 0], ["options", 48, "ptr", 0]];
}

/** Create POLICY Statement */
export class CreatePolicyStmt extends Struct {
  type: NodeTag = 0;
  /** Policy's name */
  policy_name: Ptr = null;
  /** the table name the policy applies to */
  table: RangeVar = null;
  /** the command name the policy applies to */
  cmd_name: Ptr = null;
  /** restrictive or permissive policy */
  permissive$v: boolean = false;
  permissive$p: Arr<boolean> = null;
  get permissive(): boolean { const p = this.permissive$p; return p === null ? this.permissive$v : p[0]; }
  set permissive(v: boolean) { const p = this.permissive$p; if (p === null) this.permissive$v = v; else p[0] = v; }
  get permissive$(): Arr<boolean> { return (this.permissive$p ??= fieldBox(this.permissive$v, "bool")); }
  /** the roles associated with the policy */
  roles: List = null;
  /** the policy's condition */
  qual: Node = null;
  /** the policy's WITH CHECK condition. */
  with_check: Node = null;
  $copy(s: any): void { this.type = s.type; this.policy_name = s.policy_name; this.table = s.table; this.cmd_name = s.cmd_name; this.permissive = s.permissive; this.roles = s.roles; this.qual = s.qual; this.with_check = s.with_check; }
  $clear(): void { this.type = 0; this.policy_name = null; this.table = null; this.cmd_name = null; this.permissive = false; this.roles = null; this.qual = null; this.with_check = null; }
  static at(p: CreatePolicyStmt, i: number): CreatePolicyStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["policy_name", 8, "ptr", 0], ["table", 16, "ptr", 0], ["cmd_name", 24, "ptr", 0], ["permissive", 32, "bool", 0], ["roles", 40, "ptr", 0], ["qual", 48, "ptr", 0], ["with_check", 56, "ptr", 0]];
}

/** Alter POLICY Statement */
export class AlterPolicyStmt extends Struct {
  type: NodeTag = 0;
  /** Policy's name */
  policy_name: Ptr = null;
  /** the table name the policy applies to */
  table: RangeVar = null;
  /** the roles associated with the policy */
  roles: List = null;
  /** the policy's condition */
  qual: Node = null;
  /** the policy's WITH CHECK condition. */
  with_check: Node = null;
  $copy(s: any): void { this.type = s.type; this.policy_name = s.policy_name; this.table = s.table; this.roles = s.roles; this.qual = s.qual; this.with_check = s.with_check; }
  $clear(): void { this.type = 0; this.policy_name = null; this.table = null; this.roles = null; this.qual = null; this.with_check = null; }
  static at(p: AlterPolicyStmt, i: number): AlterPolicyStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["policy_name", 8, "ptr", 0], ["table", 16, "ptr", 0], ["roles", 24, "ptr", 0], ["qual", 32, "ptr", 0], ["with_check", 40, "ptr", 0]];
}

/** Create ACCESS METHOD Statement */
export class CreateAmStmt extends Struct {
  type: NodeTag = 0;
  /** access method name */
  amname: Ptr = null;
  /** handler function name */
  handler_name: List = null;
  /** type of access method */
  amtype: number = 0;
  $copy(s: any): void { this.type = s.type; this.amname = s.amname; this.handler_name = s.handler_name; this.amtype = s.amtype; }
  $clear(): void { this.type = 0; this.amname = null; this.handler_name = null; this.amtype = 0; }
  static at(p: CreateAmStmt, i: number): CreateAmStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["amname", 8, "ptr", 0], ["handler_name", 16, "ptr", 0], ["amtype", 24, "i8", 0]];
}

/** Create TRIGGER Statement */
export class CreateTrigStmt extends Struct {
  type: NodeTag = 0;
  /** replace trigger if already exists */
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  /** This is a constraint trigger */
  isconstraint$v: boolean = false;
  isconstraint$p: Arr<boolean> = null;
  get isconstraint(): boolean { const p = this.isconstraint$p; return p === null ? this.isconstraint$v : p[0]; }
  set isconstraint(v: boolean) { const p = this.isconstraint$p; if (p === null) this.isconstraint$v = v; else p[0] = v; }
  get isconstraint$(): Arr<boolean> { return (this.isconstraint$p ??= fieldBox(this.isconstraint$v, "bool")); }
  /** TRIGGER's name */
  trigname: Ptr = null;
  /** relation trigger is on */
  relation: RangeVar = null;
  /** qual. name of function to call */
  funcname: List = null;
  /** list of String or NIL */
  args: List = null;
  /** ROW/STATEMENT */
  row$v: boolean = false;
  row$p: Arr<boolean> = null;
  get row(): boolean { const p = this.row$p; return p === null ? this.row$v : p[0]; }
  set row(v: boolean) { const p = this.row$p; if (p === null) this.row$v = v; else p[0] = v; }
  get row$(): Arr<boolean> { return (this.row$p ??= fieldBox(this.row$v, "bool")); }
  /** BEFORE, AFTER, or INSTEAD */
  timing$v: number = 0;
  timing$p: Arr<number> = null;
  get timing(): number { const p = this.timing$p; return p === null ? this.timing$v : p[0]; }
  set timing(v: number) { const p = this.timing$p; if (p === null) this.timing$v = v; else p[0] = v; }
  get timing$(): Arr<number> { return (this.timing$p ??= fieldBox(this.timing$v, "i16")); }
  /** "OR" of INSERT/UPDATE/DELETE/TRUNCATE */
  events$v: number = 0;
  events$p: Arr<number> = null;
  get events(): number { const p = this.events$p; return p === null ? this.events$v : p[0]; }
  set events(v: number) { const p = this.events$p; if (p === null) this.events$v = v; else p[0] = v; }
  get events$(): Arr<number> { return (this.events$p ??= fieldBox(this.events$v, "i16")); }
  /** column names, or NIL for all columns */
  columns: List = null;
  /** qual expression, or NULL if none */
  whenClause: Node = null;
  /** TriggerTransition nodes, or NIL if none */
  transitionRels: List = null;
  /** [NOT] DEFERRABLE */
  deferrable$v: boolean = false;
  deferrable$p: Arr<boolean> = null;
  get deferrable(): boolean { const p = this.deferrable$p; return p === null ? this.deferrable$v : p[0]; }
  set deferrable(v: boolean) { const p = this.deferrable$p; if (p === null) this.deferrable$v = v; else p[0] = v; }
  get deferrable$(): Arr<boolean> { return (this.deferrable$p ??= fieldBox(this.deferrable$v, "bool")); }
  /** INITIALLY {DEFERRED|IMMEDIATE} */
  initdeferred$v: boolean = false;
  initdeferred$p: Arr<boolean> = null;
  get initdeferred(): boolean { const p = this.initdeferred$p; return p === null ? this.initdeferred$v : p[0]; }
  set initdeferred(v: boolean) { const p = this.initdeferred$p; if (p === null) this.initdeferred$v = v; else p[0] = v; }
  get initdeferred$(): Arr<boolean> { return (this.initdeferred$p ??= fieldBox(this.initdeferred$v, "bool")); }
  /** opposite relation, if RI trigger */
  constrrel: RangeVar = null;
  $copy(s: any): void { this.type = s.type; this.replace = s.replace; this.isconstraint = s.isconstraint; this.trigname = s.trigname; this.relation = s.relation; this.funcname = s.funcname; this.args = s.args; this.row = s.row; this.timing = s.timing; this.events = s.events; this.columns = s.columns; this.whenClause = s.whenClause; this.transitionRels = s.transitionRels; this.deferrable = s.deferrable; this.initdeferred = s.initdeferred; this.constrrel = s.constrrel; }
  $clear(): void { this.type = 0; this.replace = false; this.isconstraint = false; this.trigname = null; this.relation = null; this.funcname = null; this.args = null; this.row = false; this.timing = 0; this.events = 0; this.columns = null; this.whenClause = null; this.transitionRels = null; this.deferrable = false; this.initdeferred = false; this.constrrel = null; }
  static at(p: CreateTrigStmt, i: number): CreateTrigStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["type", 0, "e32", 0], ["replace", 4, "bool", 0], ["isconstraint", 5, "bool", 0], ["trigname", 8, "ptr", 0], ["relation", 16, "ptr", 0], ["funcname", 24, "ptr", 0], ["args", 32, "ptr", 0], ["row", 40, "bool", 0], ["timing", 42, "i16", 0], ["events", 44, "i16", 0], ["columns", 48, "ptr", 0], ["whenClause", 56, "ptr", 0], ["transitionRels", 64, "ptr", 0], ["deferrable", 72, "bool", 0], ["initdeferred", 73, "bool", 0], ["constrrel", 80, "ptr", 0]];
}

/** Create EVENT TRIGGER Statement */
export class CreateEventTrigStmt extends Struct {
  type: NodeTag = 0;
  /** TRIGGER's name */
  trigname: Ptr = null;
  /** event's identifier */
  eventname: Ptr = null;
  /** list of DefElems indicating filtering */
  whenclause: List = null;
  /** qual. name of function to call */
  funcname: List = null;
  $copy(s: any): void { this.type = s.type; this.trigname = s.trigname; this.eventname = s.eventname; this.whenclause = s.whenclause; this.funcname = s.funcname; }
  $clear(): void { this.type = 0; this.trigname = null; this.eventname = null; this.whenclause = null; this.funcname = null; }
  static at(p: CreateEventTrigStmt, i: number): CreateEventTrigStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["trigname", 8, "ptr", 0], ["eventname", 16, "ptr", 0], ["whenclause", 24, "ptr", 0], ["funcname", 32, "ptr", 0]];
}

/** Alter EVENT TRIGGER Statement */
export class AlterEventTrigStmt extends Struct {
  type: NodeTag = 0;
  /** TRIGGER's name */
  trigname: Ptr = null;
  tgenabled: number = 0;
  $copy(s: any): void { this.type = s.type; this.trigname = s.trigname; this.tgenabled = s.tgenabled; }
  $clear(): void { this.type = 0; this.trigname = null; this.tgenabled = 0; }
  static at(p: AlterEventTrigStmt, i: number): AlterEventTrigStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["trigname", 8, "ptr", 0], ["tgenabled", 16, "i8", 0]];
}

/** Create LANGUAGE Statements */
export class CreatePLangStmt extends Struct {
  type: NodeTag = 0;
  /** T => replace if already exists */
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  /** PL name */
  plname: Ptr = null;
  /** PL call handler function (qual. name) */
  plhandler: List = null;
  /** optional inline function (qual. name) */
  plinline: List = null;
  /** optional validator function (qual. name) */
  plvalidator: List = null;
  /** PL is trusted */
  pltrusted$v: boolean = false;
  pltrusted$p: Arr<boolean> = null;
  get pltrusted(): boolean { const p = this.pltrusted$p; return p === null ? this.pltrusted$v : p[0]; }
  set pltrusted(v: boolean) { const p = this.pltrusted$p; if (p === null) this.pltrusted$v = v; else p[0] = v; }
  get pltrusted$(): Arr<boolean> { return (this.pltrusted$p ??= fieldBox(this.pltrusted$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.replace = s.replace; this.plname = s.plname; this.plhandler = s.plhandler; this.plinline = s.plinline; this.plvalidator = s.plvalidator; this.pltrusted = s.pltrusted; }
  $clear(): void { this.type = 0; this.replace = false; this.plname = null; this.plhandler = null; this.plinline = null; this.plvalidator = null; this.pltrusted = false; }
  static at(p: CreatePLangStmt, i: number): CreatePLangStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["replace", 4, "bool", 0], ["plname", 8, "ptr", 0], ["plhandler", 16, "ptr", 0], ["plinline", 24, "ptr", 0], ["plvalidator", 32, "ptr", 0], ["pltrusted", 40, "bool", 0]];
}

export class CreateRoleStmt extends Struct {
  type: NodeTag = 0;
  /** ROLE/USER/GROUP */
  stmt_type$v: RoleStmtType = 0;
  stmt_type$p: Arr<RoleStmtType> = null;
  get stmt_type(): RoleStmtType { const p = this.stmt_type$p; return p === null ? this.stmt_type$v : p[0]; }
  set stmt_type(v: RoleStmtType) { const p = this.stmt_type$p; if (p === null) this.stmt_type$v = v; else p[0] = v; }
  get stmt_type$(): Arr<RoleStmtType> { return (this.stmt_type$p ??= fieldBox(this.stmt_type$v, "e32")); }
  /** role name */
  role: Ptr = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.stmt_type = s.stmt_type; this.role = s.role; this.options = s.options; }
  $clear(): void { this.type = 0; this.stmt_type = 0; this.role = null; this.options = null; }
  static at(p: CreateRoleStmt, i: number): CreateRoleStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["stmt_type", 4, "e32", 0], ["role", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

export class AlterRoleStmt extends Struct {
  type: NodeTag = 0;
  /** role */
  role: RoleSpec = null;
  /** List of DefElem nodes */
  options: List = null;
  /** +1 = add members, -1 = drop members */
  action$v: number = 0;
  action$p: Arr<number> = null;
  get action(): number { const p = this.action$p; return p === null ? this.action$v : p[0]; }
  set action(v: number) { const p = this.action$p; if (p === null) this.action$v = v; else p[0] = v; }
  get action$(): Arr<number> { return (this.action$p ??= fieldBox(this.action$v, "i32")); }
  $copy(s: any): void { this.type = s.type; this.role = s.role; this.options = s.options; this.action = s.action; }
  $clear(): void { this.type = 0; this.role = null; this.options = null; this.action = 0; }
  static at(p: AlterRoleStmt, i: number): AlterRoleStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["role", 8, "ptr", 0], ["options", 16, "ptr", 0], ["action", 24, "i32", 0]];
}

export class AlterRoleSetStmt extends Struct {
  type: NodeTag = 0;
  /** role */
  role: RoleSpec = null;
  /** database name, or NULL */
  database: Ptr = null;
  /** SET or RESET subcommand */
  setstmt: VariableSetStmt = null;
  $copy(s: any): void { this.type = s.type; this.role = s.role; this.database = s.database; this.setstmt = s.setstmt; }
  $clear(): void { this.type = 0; this.role = null; this.database = null; this.setstmt = null; }
  static at(p: AlterRoleSetStmt, i: number): AlterRoleSetStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["role", 8, "ptr", 0], ["database", 16, "ptr", 0], ["setstmt", 24, "ptr", 0]];
}

export class DropRoleStmt extends Struct {
  type: NodeTag = 0;
  /** List of roles to remove */
  roles: List = null;
  /** skip error if a role is missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.roles = s.roles; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.roles = null; this.missing_ok = false; }
  static at(p: DropRoleStmt, i: number): DropRoleStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["roles", 8, "ptr", 0], ["missing_ok", 16, "bool", 0]];
}

export class CreateSeqStmt extends Struct {
  type: NodeTag = 0;
  /** the sequence to create */
  sequence: RangeVar = null;
  options: List = null;
  /** ID of owner, or InvalidOid for default */
  ownerId$v: Oid = 0;
  ownerId$p: Arr<Oid> = null;
  get ownerId(): Oid { const p = this.ownerId$p; return p === null ? this.ownerId$v : p[0]; }
  set ownerId(v: Oid) { const p = this.ownerId$p; if (p === null) this.ownerId$v = v; else p[0] = v; }
  get ownerId$(): Arr<Oid> { return (this.ownerId$p ??= fieldBox(this.ownerId$v, "u32")); }
  for_identity$v: boolean = false;
  for_identity$p: Arr<boolean> = null;
  get for_identity(): boolean { const p = this.for_identity$p; return p === null ? this.for_identity$v : p[0]; }
  set for_identity(v: boolean) { const p = this.for_identity$p; if (p === null) this.for_identity$v = v; else p[0] = v; }
  get for_identity$(): Arr<boolean> { return (this.for_identity$p ??= fieldBox(this.for_identity$v, "bool")); }
  /** just do nothing if it already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.sequence = s.sequence; this.options = s.options; this.ownerId = s.ownerId; this.for_identity = s.for_identity; this.if_not_exists = s.if_not_exists; }
  $clear(): void { this.type = 0; this.sequence = null; this.options = null; this.ownerId = 0; this.for_identity = false; this.if_not_exists = false; }
  static at(p: CreateSeqStmt, i: number): CreateSeqStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["sequence", 8, "ptr", 0], ["options", 16, "ptr", 0], ["ownerId", 24, "u32", 0], ["for_identity", 28, "bool", 0], ["if_not_exists", 29, "bool", 0]];
}

export class AlterSeqStmt extends Struct {
  type: NodeTag = 0;
  /** the sequence to alter */
  sequence: RangeVar = null;
  options: List = null;
  for_identity$v: boolean = false;
  for_identity$p: Arr<boolean> = null;
  get for_identity(): boolean { const p = this.for_identity$p; return p === null ? this.for_identity$v : p[0]; }
  set for_identity(v: boolean) { const p = this.for_identity$p; if (p === null) this.for_identity$v = v; else p[0] = v; }
  get for_identity$(): Arr<boolean> { return (this.for_identity$p ??= fieldBox(this.for_identity$v, "bool")); }
  /** skip error if a role is missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.sequence = s.sequence; this.options = s.options; this.for_identity = s.for_identity; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.sequence = null; this.options = null; this.for_identity = false; this.missing_ok = false; }
  static at(p: AlterSeqStmt, i: number): AlterSeqStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["sequence", 8, "ptr", 0], ["options", 16, "ptr", 0], ["for_identity", 24, "bool", 0], ["missing_ok", 25, "bool", 0]];
}

/** Create {Aggregate|Operator|Type} Statement */
export class DefineStmt extends Struct {
  type: NodeTag = 0;
  /** aggregate, operator, type */
  kind$v: ObjectType = 0;
  kind$p: Arr<ObjectType> = null;
  get kind(): ObjectType { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: ObjectType) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<ObjectType> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  /** hack to signal old CREATE AGG syntax */
  oldstyle$v: boolean = false;
  oldstyle$p: Arr<boolean> = null;
  get oldstyle(): boolean { const p = this.oldstyle$p; return p === null ? this.oldstyle$v : p[0]; }
  set oldstyle(v: boolean) { const p = this.oldstyle$p; if (p === null) this.oldstyle$v = v; else p[0] = v; }
  get oldstyle$(): Arr<boolean> { return (this.oldstyle$p ??= fieldBox(this.oldstyle$v, "bool")); }
  /** qualified name (list of String) */
  defnames: List = null;
  /** a list of TypeName (if needed) */
  args: List = null;
  /** a list of DefElem */
  definition: List = null;
  /** just do nothing if it already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  /** replace if already exists? */
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.oldstyle = s.oldstyle; this.defnames = s.defnames; this.args = s.args; this.definition = s.definition; this.if_not_exists = s.if_not_exists; this.replace = s.replace; }
  $clear(): void { this.type = 0; this.kind = 0; this.oldstyle = false; this.defnames = null; this.args = null; this.definition = null; this.if_not_exists = false; this.replace = false; }
  static at(p: DefineStmt, i: number): DefineStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["oldstyle", 8, "bool", 0], ["defnames", 16, "ptr", 0], ["args", 24, "ptr", 0], ["definition", 32, "ptr", 0], ["if_not_exists", 40, "bool", 0], ["replace", 41, "bool", 0]];
}

/** Create Domain Statement */
export class CreateDomainStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  domainname: List = null;
  /** the base type */
  typeName: TypeName = null;
  /** untransformed COLLATE spec, if any */
  collClause$v: CollateClause = null;
  collClause$p: Arr<CollateClause> = null;
  get collClause(): CollateClause { const p = this.collClause$p; return p === null ? this.collClause$v : p[0]; }
  set collClause(v: CollateClause) { const p = this.collClause$p; if (p === null) this.collClause$v = v; else p[0] = v; }
  get collClause$(): Arr<CollateClause> { return (this.collClause$p ??= fieldBox(this.collClause$v, "ptr")); }
  /** constraints (list of Constraint nodes) */
  constraints$v: List = null;
  constraints$p: Arr<List> = null;
  get constraints(): List { const p = this.constraints$p; return p === null ? this.constraints$v : p[0]; }
  set constraints(v: List) { const p = this.constraints$p; if (p === null) this.constraints$v = v; else p[0] = v; }
  get constraints$(): Arr<List> { return (this.constraints$p ??= fieldBox(this.constraints$v, "ptr")); }
  $copy(s: any): void { this.type = s.type; this.domainname = s.domainname; this.typeName = s.typeName; this.collClause = s.collClause; this.constraints = s.constraints; }
  $clear(): void { this.type = 0; this.domainname = null; this.typeName = null; this.collClause = null; this.constraints = null; }
  static at(p: CreateDomainStmt, i: number): CreateDomainStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["domainname", 8, "ptr", 0], ["typeName", 16, "ptr", 0], ["collClause", 24, "ptr", 0], ["constraints", 32, "ptr", 0]];
}

/** Create Operator Class Statement */
export class CreateOpClassStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  opclassname: List = null;
  /** qualified name (ditto); NIL if omitted */
  opfamilyname: List = null;
  /** name of index AM opclass is for */
  amname: Ptr = null;
  /** datatype of indexed column */
  datatype: TypeName = null;
  /** List of CreateOpClassItem nodes */
  items: List = null;
  /** Should be marked as default for type? */
  isDefault$v: boolean = false;
  isDefault$p: Arr<boolean> = null;
  get isDefault(): boolean { const p = this.isDefault$p; return p === null ? this.isDefault$v : p[0]; }
  set isDefault(v: boolean) { const p = this.isDefault$p; if (p === null) this.isDefault$v = v; else p[0] = v; }
  get isDefault$(): Arr<boolean> { return (this.isDefault$p ??= fieldBox(this.isDefault$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.opclassname = s.opclassname; this.opfamilyname = s.opfamilyname; this.amname = s.amname; this.datatype = s.datatype; this.items = s.items; this.isDefault = s.isDefault; }
  $clear(): void { this.type = 0; this.opclassname = null; this.opfamilyname = null; this.amname = null; this.datatype = null; this.items = null; this.isDefault = false; }
  static at(p: CreateOpClassStmt, i: number): CreateOpClassStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["opclassname", 8, "ptr", 0], ["opfamilyname", 16, "ptr", 0], ["amname", 24, "ptr", 0], ["datatype", 32, "ptr", 0], ["items", 40, "ptr", 0], ["isDefault", 48, "bool", 0]];
}

export class CreateOpClassItem extends Struct {
  type: NodeTag = 0;
  /** see codes above */
  itemtype$v: number = 0;
  itemtype$p: Arr<number> = null;
  get itemtype(): number { const p = this.itemtype$p; return p === null ? this.itemtype$v : p[0]; }
  set itemtype(v: number) { const p = this.itemtype$p; if (p === null) this.itemtype$v = v; else p[0] = v; }
  get itemtype$(): Arr<number> { return (this.itemtype$p ??= fieldBox(this.itemtype$v, "i32")); }
  /** operator or function name and args */
  name: ObjectWithArgs = null;
  /** strategy num or support proc num */
  number$v: number = 0;
  number$p: Arr<number> = null;
  get number(): number { const p = this.number$p; return p === null ? this.number$v : p[0]; }
  set number(v: number) { const p = this.number$p; if (p === null) this.number$v = v; else p[0] = v; }
  get number$(): Arr<number> { return (this.number$p ??= fieldBox(this.number$v, "i32")); }
  /** only used for ordering operators */
  order_family: List = null;
  class_args: List = null;
  /** datatype stored in index */
  storedtype: TypeName = null;
  $copy(s: any): void { this.type = s.type; this.itemtype = s.itemtype; this.name = s.name; this.number = s.number; this.order_family = s.order_family; this.class_args = s.class_args; this.storedtype = s.storedtype; }
  $clear(): void { this.type = 0; this.itemtype = 0; this.name = null; this.number = 0; this.order_family = null; this.class_args = null; this.storedtype = null; }
  static at(p: CreateOpClassItem, i: number): CreateOpClassItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["itemtype", 4, "i32", 0], ["name", 8, "ptr", 0], ["number", 16, "i32", 0], ["order_family", 24, "ptr", 0], ["class_args", 32, "ptr", 0], ["storedtype", 40, "ptr", 0]];
}

/** Create Operator Family Statement */
export class CreateOpFamilyStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  opfamilyname: List = null;
  /** name of index AM opfamily is for */
  amname: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.opfamilyname = s.opfamilyname; this.amname = s.amname; }
  $clear(): void { this.type = 0; this.opfamilyname = null; this.amname = null; }
  static at(p: CreateOpFamilyStmt, i: number): CreateOpFamilyStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["opfamilyname", 8, "ptr", 0], ["amname", 16, "ptr", 0]];
}

/** Alter Operator Family Statement */
export class AlterOpFamilyStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  opfamilyname: List = null;
  /** name of index AM opfamily is for */
  amname: Ptr = null;
  /** ADD or DROP the items? */
  isDrop$v: boolean = false;
  isDrop$p: Arr<boolean> = null;
  get isDrop(): boolean { const p = this.isDrop$p; return p === null ? this.isDrop$v : p[0]; }
  set isDrop(v: boolean) { const p = this.isDrop$p; if (p === null) this.isDrop$v = v; else p[0] = v; }
  get isDrop$(): Arr<boolean> { return (this.isDrop$p ??= fieldBox(this.isDrop$v, "bool")); }
  /** List of CreateOpClassItem nodes */
  items: List = null;
  $copy(s: any): void { this.type = s.type; this.opfamilyname = s.opfamilyname; this.amname = s.amname; this.isDrop = s.isDrop; this.items = s.items; }
  $clear(): void { this.type = 0; this.opfamilyname = null; this.amname = null; this.isDrop = false; this.items = null; }
  static at(p: AlterOpFamilyStmt, i: number): AlterOpFamilyStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["opfamilyname", 8, "ptr", 0], ["amname", 16, "ptr", 0], ["isDrop", 24, "bool", 0], ["items", 32, "ptr", 0]];
}

export class DropStmt extends Struct {
  type: NodeTag = 0;
  /** list of names */
  objects: List = null;
  /** object type */
  removeType$v: ObjectType = 0;
  removeType$p: Arr<ObjectType> = null;
  get removeType(): ObjectType { const p = this.removeType$p; return p === null ? this.removeType$v : p[0]; }
  set removeType(v: ObjectType) { const p = this.removeType$p; if (p === null) this.removeType$v = v; else p[0] = v; }
  get removeType$(): Arr<ObjectType> { return (this.removeType$p ??= fieldBox(this.removeType$v, "e32")); }
  /** RESTRICT or CASCADE behavior */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  /** skip error if object is missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  /** drop index concurrently? */
  concurrent$v: boolean = false;
  concurrent$p: Arr<boolean> = null;
  get concurrent(): boolean { const p = this.concurrent$p; return p === null ? this.concurrent$v : p[0]; }
  set concurrent(v: boolean) { const p = this.concurrent$p; if (p === null) this.concurrent$v = v; else p[0] = v; }
  get concurrent$(): Arr<boolean> { return (this.concurrent$p ??= fieldBox(this.concurrent$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.objects = s.objects; this.removeType = s.removeType; this.behavior = s.behavior; this.missing_ok = s.missing_ok; this.concurrent = s.concurrent; }
  $clear(): void { this.type = 0; this.objects = null; this.removeType = 0; this.behavior = 0; this.missing_ok = false; this.concurrent = false; }
  static at(p: DropStmt, i: number): DropStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["objects", 8, "ptr", 0], ["removeType", 16, "e32", 0], ["behavior", 20, "e32", 0], ["missing_ok", 24, "bool", 0], ["concurrent", 25, "bool", 0]];
}

/** Truncate Table Statement */
export class TruncateStmt extends Struct {
  type: NodeTag = 0;
  /** relations (RangeVars) to be truncated */
  relations: List = null;
  /** restart owned sequences? */
  restart_seqs$v: boolean = false;
  restart_seqs$p: Arr<boolean> = null;
  get restart_seqs(): boolean { const p = this.restart_seqs$p; return p === null ? this.restart_seqs$v : p[0]; }
  set restart_seqs(v: boolean) { const p = this.restart_seqs$p; if (p === null) this.restart_seqs$v = v; else p[0] = v; }
  get restart_seqs$(): Arr<boolean> { return (this.restart_seqs$p ??= fieldBox(this.restart_seqs$v, "bool")); }
  /** RESTRICT or CASCADE behavior */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.relations = s.relations; this.restart_seqs = s.restart_seqs; this.behavior = s.behavior; }
  $clear(): void { this.type = 0; this.relations = null; this.restart_seqs = false; this.behavior = 0; }
  static at(p: TruncateStmt, i: number): TruncateStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["relations", 8, "ptr", 0], ["restart_seqs", 16, "bool", 0], ["behavior", 20, "e32", 0]];
}

/** Comment On Statement */
export class CommentStmt extends Struct {
  type: NodeTag = 0;
  /** Object's type */
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  /** Qualified name of the object */
  object: Node = null;
  /** Comment to insert, or NULL to remove */
  comment: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.objtype = s.objtype; this.object = s.object; this.comment = s.comment; }
  $clear(): void { this.type = 0; this.objtype = 0; this.object = null; this.comment = null; }
  static at(p: CommentStmt, i: number): CommentStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["objtype", 4, "e32", 0], ["object", 8, "ptr", 0], ["comment", 16, "ptr", 0]];
}

/** SECURITY LABEL Statement */
export class SecLabelStmt extends Struct {
  type: NodeTag = 0;
  /** Object's type */
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  /** Qualified name of the object */
  object: Node = null;
  /** Label provider (or NULL) */
  provider: Ptr = null;
  /** New security label to be assigned */
  label: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.objtype = s.objtype; this.object = s.object; this.provider = s.provider; this.label = s.label; }
  $clear(): void { this.type = 0; this.objtype = 0; this.object = null; this.provider = null; this.label = null; }
  static at(p: SecLabelStmt, i: number): SecLabelStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["objtype", 4, "e32", 0], ["object", 8, "ptr", 0], ["provider", 16, "ptr", 0], ["label", 24, "ptr", 0]];
}

export class DeclareCursorStmt extends Struct {
  type: NodeTag = 0;
  /** name of the portal (cursor) */
  portalname: Ptr = null;
  /** bitmask of options (see above) */
  options$v: number = 0;
  options$p: Arr<number> = null;
  get options(): number { const p = this.options$p; return p === null ? this.options$v : p[0]; }
  set options(v: number) { const p = this.options$p; if (p === null) this.options$v = v; else p[0] = v; }
  get options$(): Arr<number> { return (this.options$p ??= fieldBox(this.options$v, "i32")); }
  /** the query (see comments above) */
  query: Node = null;
  $copy(s: any): void { this.type = s.type; this.portalname = s.portalname; this.options = s.options; this.query = s.query; }
  $clear(): void { this.type = 0; this.portalname = null; this.options = 0; this.query = null; }
  static at(p: DeclareCursorStmt, i: number): DeclareCursorStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["portalname", 8, "ptr", 0], ["options", 16, "i32", 0], ["query", 24, "ptr", 0]];
}

/** Close Portal Statement */
export class ClosePortalStmt extends Struct {
  type: NodeTag = 0;
  /** name of the portal (cursor) */
  portalname: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.portalname = s.portalname; }
  $clear(): void { this.type = 0; this.portalname = null; }
  static at(p: ClosePortalStmt, i: number): ClosePortalStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["portalname", 8, "ptr", 0]];
}

export class FetchStmt extends Struct {
  type: NodeTag = 0;
  /** see above */
  direction$v: FetchDirection = 0;
  direction$p: Arr<FetchDirection> = null;
  get direction(): FetchDirection { const p = this.direction$p; return p === null ? this.direction$v : p[0]; }
  set direction(v: FetchDirection) { const p = this.direction$p; if (p === null) this.direction$v = v; else p[0] = v; }
  get direction$(): Arr<FetchDirection> { return (this.direction$p ??= fieldBox(this.direction$v, "e32")); }
  howMany: number = 0;
  portalname: Ptr = null;
  ismove$v: boolean = false;
  ismove$p: Arr<boolean> = null;
  get ismove(): boolean { const p = this.ismove$p; return p === null ? this.ismove$v : p[0]; }
  set ismove(v: boolean) { const p = this.ismove$p; if (p === null) this.ismove$v = v; else p[0] = v; }
  get ismove$(): Arr<boolean> { return (this.ismove$p ??= fieldBox(this.ismove$v, "bool")); }
  direction_keyword$v: FetchDirectionKeywords = 0;
  direction_keyword$p: Arr<FetchDirectionKeywords> = null;
  get direction_keyword(): FetchDirectionKeywords { const p = this.direction_keyword$p; return p === null ? this.direction_keyword$v : p[0]; }
  set direction_keyword(v: FetchDirectionKeywords) { const p = this.direction_keyword$p; if (p === null) this.direction_keyword$v = v; else p[0] = v; }
  get direction_keyword$(): Arr<FetchDirectionKeywords> { return (this.direction_keyword$p ??= fieldBox(this.direction_keyword$v, "e32")); }
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.direction = s.direction; this.howMany = s.howMany; this.portalname = s.portalname; this.ismove = s.ismove; this.direction_keyword = s.direction_keyword; this.location = s.location; }
  $clear(): void { this.type = 0; this.direction = 0; this.howMany = 0; this.portalname = null; this.ismove = false; this.direction_keyword = 0; this.location = 0; }
  static at(p: FetchStmt, i: number): FetchStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["direction", 4, "e32", 0], ["howMany", 8, "n64", 0], ["portalname", 16, "ptr", 0], ["ismove", 24, "bool", 0], ["direction_keyword", 28, "e32", 0], ["location", 32, "i32", 0]];
}

/**
 *   Create Index Statement
 *
 * This represents creation of an index and/or an associated constraint.
 * If isconstraint is true, we should create a pg_constraint entry along
 * with the index.  But if indexOid isn't InvalidOid, we are not creating an
 * index, just a UNIQUE/PKEY constraint using an existing index.  isconstraint
 * must always be true in this case, and the fields describing the index
 * properties are empty.
 */
export class IndexStmt extends Struct {
  type: NodeTag = 0;
  /** name of new index, or NULL for default */
  idxname: Ptr = null;
  /** relation to build index on */
  relation: RangeVar = null;
  /** name of access method (eg. btree) */
  accessMethod: Ptr = null;
  /** tablespace, or NULL for default */
  tableSpace: Ptr = null;
  /** columns to index: a list of IndexElem */
  indexParams: List = null;
  indexIncludingParams: List = null;
  /** WITH clause options: a list of DefElem */
  options: List = null;
  /** qualification (partial-index predicate) */
  whereClause: Node = null;
  /** exclusion operator names, or NIL if none */
  excludeOpNames: List = null;
  /** comment to apply to index, or NULL */
  idxcomment: Ptr = null;
  /** OID of an existing index, if any */
  indexOid$v: Oid = 0;
  indexOid$p: Arr<Oid> = null;
  get indexOid(): Oid { const p = this.indexOid$p; return p === null ? this.indexOid$v : p[0]; }
  set indexOid(v: Oid) { const p = this.indexOid$p; if (p === null) this.indexOid$v = v; else p[0] = v; }
  get indexOid$(): Arr<Oid> { return (this.indexOid$p ??= fieldBox(this.indexOid$v, "u32")); }
  /** relfilenumber of existing storage, if any */
  oldNumber$v: RelFileNumber = 0;
  oldNumber$p: Arr<RelFileNumber> = null;
  get oldNumber(): RelFileNumber { const p = this.oldNumber$p; return p === null ? this.oldNumber$v : p[0]; }
  set oldNumber(v: RelFileNumber) { const p = this.oldNumber$p; if (p === null) this.oldNumber$v = v; else p[0] = v; }
  get oldNumber$(): Arr<RelFileNumber> { return (this.oldNumber$p ??= fieldBox(this.oldNumber$v, "u32")); }
  /** rd_createSubid of oldNumber */
  oldCreateSubid$v: SubTransactionId = 0;
  oldCreateSubid$p: Arr<SubTransactionId> = null;
  get oldCreateSubid(): SubTransactionId { const p = this.oldCreateSubid$p; return p === null ? this.oldCreateSubid$v : p[0]; }
  set oldCreateSubid(v: SubTransactionId) { const p = this.oldCreateSubid$p; if (p === null) this.oldCreateSubid$v = v; else p[0] = v; }
  get oldCreateSubid$(): Arr<SubTransactionId> { return (this.oldCreateSubid$p ??= fieldBox(this.oldCreateSubid$v, "u32")); }
  oldFirstRelfilelocatorSubid$v: SubTransactionId = 0;
  oldFirstRelfilelocatorSubid$p: Arr<SubTransactionId> = null;
  get oldFirstRelfilelocatorSubid(): SubTransactionId { const p = this.oldFirstRelfilelocatorSubid$p; return p === null ? this.oldFirstRelfilelocatorSubid$v : p[0]; }
  set oldFirstRelfilelocatorSubid(v: SubTransactionId) { const p = this.oldFirstRelfilelocatorSubid$p; if (p === null) this.oldFirstRelfilelocatorSubid$v = v; else p[0] = v; }
  get oldFirstRelfilelocatorSubid$(): Arr<SubTransactionId> { return (this.oldFirstRelfilelocatorSubid$p ??= fieldBox(this.oldFirstRelfilelocatorSubid$v, "u32")); }
  /** is index unique? */
  unique$v: boolean = false;
  unique$p: Arr<boolean> = null;
  get unique(): boolean { const p = this.unique$p; return p === null ? this.unique$v : p[0]; }
  set unique(v: boolean) { const p = this.unique$p; if (p === null) this.unique$v = v; else p[0] = v; }
  get unique$(): Arr<boolean> { return (this.unique$p ??= fieldBox(this.unique$v, "bool")); }
  /** null treatment for UNIQUE constraints */
  nulls_not_distinct$v: boolean = false;
  nulls_not_distinct$p: Arr<boolean> = null;
  get nulls_not_distinct(): boolean { const p = this.nulls_not_distinct$p; return p === null ? this.nulls_not_distinct$v : p[0]; }
  set nulls_not_distinct(v: boolean) { const p = this.nulls_not_distinct$p; if (p === null) this.nulls_not_distinct$v = v; else p[0] = v; }
  get nulls_not_distinct$(): Arr<boolean> { return (this.nulls_not_distinct$p ??= fieldBox(this.nulls_not_distinct$v, "bool")); }
  /** is index a primary key? */
  primary$v: boolean = false;
  primary$p: Arr<boolean> = null;
  get primary(): boolean { const p = this.primary$p; return p === null ? this.primary$v : p[0]; }
  set primary(v: boolean) { const p = this.primary$p; if (p === null) this.primary$v = v; else p[0] = v; }
  get primary$(): Arr<boolean> { return (this.primary$p ??= fieldBox(this.primary$v, "bool")); }
  /** is it for a pkey/unique constraint? */
  isconstraint$v: boolean = false;
  isconstraint$p: Arr<boolean> = null;
  get isconstraint(): boolean { const p = this.isconstraint$p; return p === null ? this.isconstraint$v : p[0]; }
  set isconstraint(v: boolean) { const p = this.isconstraint$p; if (p === null) this.isconstraint$v = v; else p[0] = v; }
  get isconstraint$(): Arr<boolean> { return (this.isconstraint$p ??= fieldBox(this.isconstraint$v, "bool")); }
  /** is the constraint WITHOUT OVERLAPS? */
  iswithoutoverlaps$v: boolean = false;
  iswithoutoverlaps$p: Arr<boolean> = null;
  get iswithoutoverlaps(): boolean { const p = this.iswithoutoverlaps$p; return p === null ? this.iswithoutoverlaps$v : p[0]; }
  set iswithoutoverlaps(v: boolean) { const p = this.iswithoutoverlaps$p; if (p === null) this.iswithoutoverlaps$v = v; else p[0] = v; }
  get iswithoutoverlaps$(): Arr<boolean> { return (this.iswithoutoverlaps$p ??= fieldBox(this.iswithoutoverlaps$v, "bool")); }
  /** is the constraint DEFERRABLE? */
  deferrable$v: boolean = false;
  deferrable$p: Arr<boolean> = null;
  get deferrable(): boolean { const p = this.deferrable$p; return p === null ? this.deferrable$v : p[0]; }
  set deferrable(v: boolean) { const p = this.deferrable$p; if (p === null) this.deferrable$v = v; else p[0] = v; }
  get deferrable$(): Arr<boolean> { return (this.deferrable$p ??= fieldBox(this.deferrable$v, "bool")); }
  /** is the constraint INITIALLY DEFERRED? */
  initdeferred$v: boolean = false;
  initdeferred$p: Arr<boolean> = null;
  get initdeferred(): boolean { const p = this.initdeferred$p; return p === null ? this.initdeferred$v : p[0]; }
  set initdeferred(v: boolean) { const p = this.initdeferred$p; if (p === null) this.initdeferred$v = v; else p[0] = v; }
  get initdeferred$(): Arr<boolean> { return (this.initdeferred$p ??= fieldBox(this.initdeferred$v, "bool")); }
  /** true when transformIndexStmt is finished */
  transformed$v: boolean = false;
  transformed$p: Arr<boolean> = null;
  get transformed(): boolean { const p = this.transformed$p; return p === null ? this.transformed$v : p[0]; }
  set transformed(v: boolean) { const p = this.transformed$p; if (p === null) this.transformed$v = v; else p[0] = v; }
  get transformed$(): Arr<boolean> { return (this.transformed$p ??= fieldBox(this.transformed$v, "bool")); }
  /** should this be a concurrent index build? */
  concurrent$v: boolean = false;
  concurrent$p: Arr<boolean> = null;
  get concurrent(): boolean { const p = this.concurrent$p; return p === null ? this.concurrent$v : p[0]; }
  set concurrent(v: boolean) { const p = this.concurrent$p; if (p === null) this.concurrent$v = v; else p[0] = v; }
  get concurrent$(): Arr<boolean> { return (this.concurrent$p ??= fieldBox(this.concurrent$v, "bool")); }
  /** just do nothing if index already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  reset_default_tblspc$v: boolean = false;
  reset_default_tblspc$p: Arr<boolean> = null;
  get reset_default_tblspc(): boolean { const p = this.reset_default_tblspc$p; return p === null ? this.reset_default_tblspc$v : p[0]; }
  set reset_default_tblspc(v: boolean) { const p = this.reset_default_tblspc$p; if (p === null) this.reset_default_tblspc$v = v; else p[0] = v; }
  get reset_default_tblspc$(): Arr<boolean> { return (this.reset_default_tblspc$p ??= fieldBox(this.reset_default_tblspc$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.idxname = s.idxname; this.relation = s.relation; this.accessMethod = s.accessMethod; this.tableSpace = s.tableSpace; this.indexParams = s.indexParams; this.indexIncludingParams = s.indexIncludingParams; this.options = s.options; this.whereClause = s.whereClause; this.excludeOpNames = s.excludeOpNames; this.idxcomment = s.idxcomment; this.indexOid = s.indexOid; this.oldNumber = s.oldNumber; this.oldCreateSubid = s.oldCreateSubid; this.oldFirstRelfilelocatorSubid = s.oldFirstRelfilelocatorSubid; this.unique = s.unique; this.nulls_not_distinct = s.nulls_not_distinct; this.primary = s.primary; this.isconstraint = s.isconstraint; this.iswithoutoverlaps = s.iswithoutoverlaps; this.deferrable = s.deferrable; this.initdeferred = s.initdeferred; this.transformed = s.transformed; this.concurrent = s.concurrent; this.if_not_exists = s.if_not_exists; this.reset_default_tblspc = s.reset_default_tblspc; }
  $clear(): void { this.type = 0; this.idxname = null; this.relation = null; this.accessMethod = null; this.tableSpace = null; this.indexParams = null; this.indexIncludingParams = null; this.options = null; this.whereClause = null; this.excludeOpNames = null; this.idxcomment = null; this.indexOid = 0; this.oldNumber = 0; this.oldCreateSubid = 0; this.oldFirstRelfilelocatorSubid = 0; this.unique = false; this.nulls_not_distinct = false; this.primary = false; this.isconstraint = false; this.iswithoutoverlaps = false; this.deferrable = false; this.initdeferred = false; this.transformed = false; this.concurrent = false; this.if_not_exists = false; this.reset_default_tblspc = false; }
  static at(p: IndexStmt, i: number): IndexStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["type", 0, "e32", 0], ["idxname", 8, "ptr", 0], ["relation", 16, "ptr", 0], ["accessMethod", 24, "ptr", 0], ["tableSpace", 32, "ptr", 0], ["indexParams", 40, "ptr", 0], ["indexIncludingParams", 48, "ptr", 0], ["options", 56, "ptr", 0], ["whereClause", 64, "ptr", 0], ["excludeOpNames", 72, "ptr", 0], ["idxcomment", 80, "ptr", 0], ["indexOid", 88, "u32", 0], ["oldNumber", 92, "u32", 0], ["oldCreateSubid", 96, "u32", 0], ["oldFirstRelfilelocatorSubid", 100, "u32", 0], ["unique", 104, "bool", 0], ["nulls_not_distinct", 105, "bool", 0], ["primary", 106, "bool", 0], ["isconstraint", 107, "bool", 0], ["iswithoutoverlaps", 108, "bool", 0], ["deferrable", 109, "bool", 0], ["initdeferred", 110, "bool", 0], ["transformed", 111, "bool", 0], ["concurrent", 112, "bool", 0], ["if_not_exists", 113, "bool", 0], ["reset_default_tblspc", 114, "bool", 0]];
}

/** Create Statistics Statement */
export class CreateStatsStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  defnames: List = null;
  /** stat types (list of String) */
  stat_types: List = null;
  /** expressions to build statistics on */
  exprs: List = null;
  /** rels to build stats on (list of RangeVar) */
  relations: List = null;
  /** comment to apply to stats, or NULL */
  stxcomment: Ptr = null;
  /** true when transformStatsStmt is finished */
  transformed$v: boolean = false;
  transformed$p: Arr<boolean> = null;
  get transformed(): boolean { const p = this.transformed$p; return p === null ? this.transformed$v : p[0]; }
  set transformed(v: boolean) { const p = this.transformed$p; if (p === null) this.transformed$v = v; else p[0] = v; }
  get transformed$(): Arr<boolean> { return (this.transformed$p ??= fieldBox(this.transformed$v, "bool")); }
  /** do nothing if stats name already exists */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  /** OID of owner, or InvalidOid for default */
  owner$v: Oid = 0;
  owner$p: Arr<Oid> = null;
  get owner(): Oid { const p = this.owner$p; return p === null ? this.owner$v : p[0]; }
  set owner(v: Oid) { const p = this.owner$p; if (p === null) this.owner$v = v; else p[0] = v; }
  get owner$(): Arr<Oid> { return (this.owner$p ??= fieldBox(this.owner$v, "u32")); }
  $copy(s: any): void { this.type = s.type; this.defnames = s.defnames; this.stat_types = s.stat_types; this.exprs = s.exprs; this.relations = s.relations; this.stxcomment = s.stxcomment; this.transformed = s.transformed; this.if_not_exists = s.if_not_exists; this.owner = s.owner; }
  $clear(): void { this.type = 0; this.defnames = null; this.stat_types = null; this.exprs = null; this.relations = null; this.stxcomment = null; this.transformed = false; this.if_not_exists = false; this.owner = 0; }
  static at(p: CreateStatsStmt, i: number): CreateStatsStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["defnames", 8, "ptr", 0], ["stat_types", 16, "ptr", 0], ["exprs", 24, "ptr", 0], ["relations", 32, "ptr", 0], ["stxcomment", 40, "ptr", 0], ["transformed", 48, "bool", 0], ["if_not_exists", 49, "bool", 0], ["owner", 52, "u32", 0]];
}

/**
 * StatsElem - statistics parameters (used in CREATE STATISTICS)
 *
 * For a plain attribute, 'name' is the name of the referenced table column
 * and 'expr' is NULL.  For an expression, 'name' is NULL and 'expr' is the
 * expression tree.
 */
export class StatsElem extends Struct {
  type: NodeTag = 0;
  /** name of attribute to index, or NULL */
  name: Ptr = null;
  /** expression to index, or NULL */
  expr: Node = null;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.expr = s.expr; }
  $clear(): void { this.type = 0; this.name = null; this.expr = null; }
  static at(p: StatsElem, i: number): StatsElem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["expr", 16, "ptr", 0]];
}

/** Alter Statistics Statement */
export class AlterStatsStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  defnames: List = null;
  /** statistics target */
  stxstattarget: Node = null;
  /** skip error if statistics object is missing */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.defnames = s.defnames; this.stxstattarget = s.stxstattarget; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.defnames = null; this.stxstattarget = null; this.missing_ok = false; }
  static at(p: AlterStatsStmt, i: number): AlterStatsStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["defnames", 8, "ptr", 0], ["stxstattarget", 16, "ptr", 0], ["missing_ok", 24, "bool", 0]];
}

/** Create Function Statement */
export class CreateFunctionStmt extends Struct {
  type: NodeTag = 0;
  /** it's really CREATE PROCEDURE */
  is_procedure$v: boolean = false;
  is_procedure$p: Arr<boolean> = null;
  get is_procedure(): boolean { const p = this.is_procedure$p; return p === null ? this.is_procedure$v : p[0]; }
  set is_procedure(v: boolean) { const p = this.is_procedure$p; if (p === null) this.is_procedure$v = v; else p[0] = v; }
  get is_procedure$(): Arr<boolean> { return (this.is_procedure$p ??= fieldBox(this.is_procedure$v, "bool")); }
  /** T => replace if already exists */
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  /** qualified name of function to create */
  funcname: List = null;
  /** a list of FunctionParameter */
  parameters: List = null;
  /** the return type */
  returnType: TypeName = null;
  /** a list of DefElem */
  options: List = null;
  sql_body: Node = null;
  $copy(s: any): void { this.type = s.type; this.is_procedure = s.is_procedure; this.replace = s.replace; this.funcname = s.funcname; this.parameters = s.parameters; this.returnType = s.returnType; this.options = s.options; this.sql_body = s.sql_body; }
  $clear(): void { this.type = 0; this.is_procedure = false; this.replace = false; this.funcname = null; this.parameters = null; this.returnType = null; this.options = null; this.sql_body = null; }
  static at(p: CreateFunctionStmt, i: number): CreateFunctionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["is_procedure", 4, "bool", 0], ["replace", 5, "bool", 0], ["funcname", 8, "ptr", 0], ["parameters", 16, "ptr", 0], ["returnType", 24, "ptr", 0], ["options", 32, "ptr", 0], ["sql_body", 40, "ptr", 0]];
}

export class FunctionParameter extends Struct {
  type: NodeTag = 0;
  /** parameter name, or NULL if not given */
  name: Ptr = null;
  /** TypeName for parameter type */
  argType: TypeName = null;
  /** IN/OUT/etc */
  mode$v: FunctionParameterMode = 0;
  mode$p: Arr<FunctionParameterMode> = null;
  get mode(): FunctionParameterMode { const p = this.mode$p; return p === null ? this.mode$v : p[0]; }
  set mode(v: FunctionParameterMode) { const p = this.mode$p; if (p === null) this.mode$v = v; else p[0] = v; }
  get mode$(): Arr<FunctionParameterMode> { return (this.mode$p ??= fieldBox(this.mode$v, "e32")); }
  /** raw default expr, or NULL if not given */
  defexpr: Node = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.argType = s.argType; this.mode = s.mode; this.defexpr = s.defexpr; this.location = s.location; }
  $clear(): void { this.type = 0; this.name = null; this.argType = null; this.mode = 0; this.defexpr = null; this.location = 0; }
  static at(p: FunctionParameter, i: number): FunctionParameter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["argType", 16, "ptr", 0], ["mode", 24, "e32", 0], ["defexpr", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

export class AlterFunctionStmt extends Struct {
  type: NodeTag = 0;
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  /** name and args of function */
  func: ObjectWithArgs = null;
  /** list of DefElem */
  actions: List = null;
  $copy(s: any): void { this.type = s.type; this.objtype = s.objtype; this.func = s.func; this.actions = s.actions; }
  $clear(): void { this.type = 0; this.objtype = 0; this.func = null; this.actions = null; }
  static at(p: AlterFunctionStmt, i: number): AlterFunctionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["objtype", 4, "e32", 0], ["func", 8, "ptr", 0], ["actions", 16, "ptr", 0]];
}

/**
 *   DO Statement
 *
 * DoStmt is the raw parser output, InlineCodeBlock is the execution-time API
 */
export class DoStmt extends Struct {
  type: NodeTag = 0;
  /** List of DefElem nodes */
  args: List = null;
  $copy(s: any): void { this.type = s.type; this.args = s.args; }
  $clear(): void { this.type = 0; this.args = null; }
  static at(p: DoStmt, i: number): DoStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["args", 8, "ptr", 0]];
}

export class InlineCodeBlock extends Struct {
  type: NodeTag = 0;
  /** source text of anonymous code block */
  source_text: Ptr = null;
  /** OID of selected language */
  langOid: Oid = 0;
  /** trusted property of the language */
  langIsTrusted: boolean = false;
  /** atomic execution context */
  atomic: boolean = false;
  $copy(s: any): void { this.type = s.type; this.source_text = s.source_text; this.langOid = s.langOid; this.langIsTrusted = s.langIsTrusted; this.atomic = s.atomic; }
  $clear(): void { this.type = 0; this.source_text = null; this.langOid = 0; this.langIsTrusted = false; this.atomic = false; }
  static at(p: InlineCodeBlock, i: number): InlineCodeBlock { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["source_text", 8, "ptr", 0], ["langOid", 16, "u32", 0], ["langIsTrusted", 20, "bool", 0], ["atomic", 21, "bool", 0]];
}

/**
 *   CALL statement
 *
 * OUT-mode arguments are removed from the transformed funcexpr.  The outargs
 * list contains copies of the expressions for all output arguments, in the
 * order of the procedure's declared arguments.  (outargs is never evaluated,
 * but is useful to the caller as a reference for what to assign to.)
 */
export class CallStmt extends Struct {
  type: NodeTag = 0;
  funccall: FuncCall = null;
  funcexpr: FuncExpr = null;
  outargs: List = null;
  $copy(s: any): void { this.type = s.type; this.funccall = s.funccall; this.funcexpr = s.funcexpr; this.outargs = s.outargs; }
  $clear(): void { this.type = 0; this.funccall = null; this.funcexpr = null; this.outargs = null; }
  static at(p: CallStmt, i: number): CallStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["funccall", 8, "ptr", 0], ["funcexpr", 16, "ptr", 0], ["outargs", 24, "ptr", 0]];
}

export class CallContext extends Struct {
  type: NodeTag = 0;
  atomic: boolean = false;
  $copy(s: any): void { this.type = s.type; this.atomic = s.atomic; }
  $clear(): void { this.type = 0; this.atomic = false; }
  static at(p: CallContext, i: number): CallContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["atomic", 4, "bool", 0]];
}

/** Alter Object Rename Statement */
export class RenameStmt extends Struct {
  type: NodeTag = 0;
  /** OBJECT_TABLE, OBJECT_COLUMN, etc */
  renameType$v: ObjectType = 0;
  renameType$p: Arr<ObjectType> = null;
  get renameType(): ObjectType { const p = this.renameType$p; return p === null ? this.renameType$v : p[0]; }
  set renameType(v: ObjectType) { const p = this.renameType$p; if (p === null) this.renameType$v = v; else p[0] = v; }
  get renameType$(): Arr<ObjectType> { return (this.renameType$p ??= fieldBox(this.renameType$v, "e32")); }
  /** if column name, associated relation type */
  relationType$v: ObjectType = 0;
  relationType$p: Arr<ObjectType> = null;
  get relationType(): ObjectType { const p = this.relationType$p; return p === null ? this.relationType$v : p[0]; }
  set relationType(v: ObjectType) { const p = this.relationType$p; if (p === null) this.relationType$v = v; else p[0] = v; }
  get relationType$(): Arr<ObjectType> { return (this.relationType$p ??= fieldBox(this.relationType$v, "e32")); }
  /** in case it's a table */
  relation: RangeVar = null;
  /** in case it's some other object */
  object: Node = null;
  subname: Ptr = null;
  /** the new name */
  newname: Ptr = null;
  /** RESTRICT or CASCADE behavior */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  /** skip error if missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.renameType = s.renameType; this.relationType = s.relationType; this.relation = s.relation; this.object = s.object; this.subname = s.subname; this.newname = s.newname; this.behavior = s.behavior; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.renameType = 0; this.relationType = 0; this.relation = null; this.object = null; this.subname = null; this.newname = null; this.behavior = 0; this.missing_ok = false; }
  static at(p: RenameStmt, i: number): RenameStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["renameType", 4, "e32", 0], ["relationType", 8, "e32", 0], ["relation", 16, "ptr", 0], ["object", 24, "ptr", 0], ["subname", 32, "ptr", 0], ["newname", 40, "ptr", 0], ["behavior", 48, "e32", 0], ["missing_ok", 52, "bool", 0]];
}

/** ALTER object DEPENDS ON EXTENSION extname */
export class AlterObjectDependsStmt extends Struct {
  type: NodeTag = 0;
  /** OBJECT_FUNCTION, OBJECT_TRIGGER, etc */
  objectType$v: ObjectType = 0;
  objectType$p: Arr<ObjectType> = null;
  get objectType(): ObjectType { const p = this.objectType$p; return p === null ? this.objectType$v : p[0]; }
  set objectType(v: ObjectType) { const p = this.objectType$p; if (p === null) this.objectType$v = v; else p[0] = v; }
  get objectType$(): Arr<ObjectType> { return (this.objectType$p ??= fieldBox(this.objectType$v, "e32")); }
  /** in case a table is involved */
  relation: RangeVar = null;
  /** name of the object */
  object: Node = null;
  /** extension name */
  extname: String = null;
  /** set true to remove dep rather than add */
  remove$v: boolean = false;
  remove$p: Arr<boolean> = null;
  get remove(): boolean { const p = this.remove$p; return p === null ? this.remove$v : p[0]; }
  set remove(v: boolean) { const p = this.remove$p; if (p === null) this.remove$v = v; else p[0] = v; }
  get remove$(): Arr<boolean> { return (this.remove$p ??= fieldBox(this.remove$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.objectType = s.objectType; this.relation = s.relation; this.object = s.object; this.extname = s.extname; this.remove = s.remove; }
  $clear(): void { this.type = 0; this.objectType = 0; this.relation = null; this.object = null; this.extname = null; this.remove = false; }
  static at(p: AlterObjectDependsStmt, i: number): AlterObjectDependsStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["objectType", 4, "e32", 0], ["relation", 8, "ptr", 0], ["object", 16, "ptr", 0], ["extname", 24, "ptr", 0], ["remove", 32, "bool", 0]];
}

/** ALTER object SET SCHEMA Statement */
export class AlterObjectSchemaStmt extends Struct {
  type: NodeTag = 0;
  /** OBJECT_TABLE, OBJECT_TYPE, etc */
  objectType$v: ObjectType = 0;
  objectType$p: Arr<ObjectType> = null;
  get objectType(): ObjectType { const p = this.objectType$p; return p === null ? this.objectType$v : p[0]; }
  set objectType(v: ObjectType) { const p = this.objectType$p; if (p === null) this.objectType$v = v; else p[0] = v; }
  get objectType$(): Arr<ObjectType> { return (this.objectType$p ??= fieldBox(this.objectType$v, "e32")); }
  /** in case it's a table */
  relation: RangeVar = null;
  /** in case it's some other object */
  object: Node = null;
  /** the new schema */
  newschema: Ptr = null;
  /** skip error if missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.objectType = s.objectType; this.relation = s.relation; this.object = s.object; this.newschema = s.newschema; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.objectType = 0; this.relation = null; this.object = null; this.newschema = null; this.missing_ok = false; }
  static at(p: AlterObjectSchemaStmt, i: number): AlterObjectSchemaStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["objectType", 4, "e32", 0], ["relation", 8, "ptr", 0], ["object", 16, "ptr", 0], ["newschema", 24, "ptr", 0], ["missing_ok", 32, "bool", 0]];
}

/** Alter Object Owner Statement */
export class AlterOwnerStmt extends Struct {
  type: NodeTag = 0;
  /** OBJECT_TABLE, OBJECT_TYPE, etc */
  objectType$v: ObjectType = 0;
  objectType$p: Arr<ObjectType> = null;
  get objectType(): ObjectType { const p = this.objectType$p; return p === null ? this.objectType$v : p[0]; }
  set objectType(v: ObjectType) { const p = this.objectType$p; if (p === null) this.objectType$v = v; else p[0] = v; }
  get objectType$(): Arr<ObjectType> { return (this.objectType$p ??= fieldBox(this.objectType$v, "e32")); }
  /** in case it's a table */
  relation: RangeVar = null;
  /** in case it's some other object */
  object: Node = null;
  /** the new owner */
  newowner: RoleSpec = null;
  $copy(s: any): void { this.type = s.type; this.objectType = s.objectType; this.relation = s.relation; this.object = s.object; this.newowner = s.newowner; }
  $clear(): void { this.type = 0; this.objectType = 0; this.relation = null; this.object = null; this.newowner = null; }
  static at(p: AlterOwnerStmt, i: number): AlterOwnerStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["objectType", 4, "e32", 0], ["relation", 8, "ptr", 0], ["object", 16, "ptr", 0], ["newowner", 24, "ptr", 0]];
}

/** Alter Operator Set ( this-n-that ) */
export class AlterOperatorStmt extends Struct {
  type: NodeTag = 0;
  /** operator name and argument types */
  opername: ObjectWithArgs = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.opername = s.opername; this.options = s.options; }
  $clear(): void { this.type = 0; this.opername = null; this.options = null; }
  static at(p: AlterOperatorStmt, i: number): AlterOperatorStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["opername", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

/** Alter Type Set ( this-n-that ) */
export class AlterTypeStmt extends Struct {
  type: NodeTag = 0;
  /** type name (possibly qualified) */
  typeName: List = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.typeName = s.typeName; this.options = s.options; }
  $clear(): void { this.type = 0; this.typeName = null; this.options = null; }
  static at(p: AlterTypeStmt, i: number): AlterTypeStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["typeName", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

/** Create Rule Statement */
export class RuleStmt extends Struct {
  type: NodeTag = 0;
  /** relation the rule is for */
  relation: RangeVar = null;
  /** name of the rule */
  rulename: Ptr = null;
  /** qualifications */
  whereClause: Node = null;
  /** SELECT, INSERT, etc */
  event$v: CmdType = 0;
  event$p: Arr<CmdType> = null;
  get event(): CmdType { const p = this.event$p; return p === null ? this.event$v : p[0]; }
  set event(v: CmdType) { const p = this.event$p; if (p === null) this.event$v = v; else p[0] = v; }
  get event$(): Arr<CmdType> { return (this.event$p ??= fieldBox(this.event$v, "e32")); }
  /** is a 'do instead'? */
  instead$v: boolean = false;
  instead$p: Arr<boolean> = null;
  get instead(): boolean { const p = this.instead$p; return p === null ? this.instead$v : p[0]; }
  set instead(v: boolean) { const p = this.instead$p; if (p === null) this.instead$v = v; else p[0] = v; }
  get instead$(): Arr<boolean> { return (this.instead$p ??= fieldBox(this.instead$v, "bool")); }
  /** the action statements */
  actions: List = null;
  /** OR REPLACE */
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.rulename = s.rulename; this.whereClause = s.whereClause; this.event = s.event; this.instead = s.instead; this.actions = s.actions; this.replace = s.replace; }
  $clear(): void { this.type = 0; this.relation = null; this.rulename = null; this.whereClause = null; this.event = 0; this.instead = false; this.actions = null; this.replace = false; }
  static at(p: RuleStmt, i: number): RuleStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["rulename", 16, "ptr", 0], ["whereClause", 24, "ptr", 0], ["event", 32, "e32", 0], ["instead", 36, "bool", 0], ["actions", 40, "ptr", 0], ["replace", 48, "bool", 0]];
}

/** Notify Statement */
export class NotifyStmt extends Struct {
  type: NodeTag = 0;
  /** condition name to notify */
  conditionname: Ptr = null;
  /** the payload string, or NULL if none */
  payload: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.conditionname = s.conditionname; this.payload = s.payload; }
  $clear(): void { this.type = 0; this.conditionname = null; this.payload = null; }
  static at(p: NotifyStmt, i: number): NotifyStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["conditionname", 8, "ptr", 0], ["payload", 16, "ptr", 0]];
}

/** Listen Statement */
export class ListenStmt extends Struct {
  type: NodeTag = 0;
  /** condition name to listen on */
  conditionname: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.conditionname = s.conditionname; }
  $clear(): void { this.type = 0; this.conditionname = null; }
  static at(p: ListenStmt, i: number): ListenStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["conditionname", 8, "ptr", 0]];
}

/** Unlisten Statement */
export class UnlistenStmt extends Struct {
  type: NodeTag = 0;
  /** name to unlisten on, or NULL for all */
  conditionname: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.conditionname = s.conditionname; }
  $clear(): void { this.type = 0; this.conditionname = null; }
  static at(p: UnlistenStmt, i: number): UnlistenStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["conditionname", 8, "ptr", 0]];
}

export class TransactionStmt extends Struct {
  type: NodeTag = 0;
  /** see above */
  kind$v: TransactionStmtKind = 0;
  kind$p: Arr<TransactionStmtKind> = null;
  get kind(): TransactionStmtKind { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: TransactionStmtKind) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<TransactionStmtKind> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  /** for BEGIN/START commands */
  options: List = null;
  savepoint_name: Ptr = null;
  gid: Ptr = null;
  /** AND CHAIN option */
  chain$v: boolean = false;
  chain$p: Arr<boolean> = null;
  get chain(): boolean { const p = this.chain$p; return p === null ? this.chain$v : p[0]; }
  set chain(v: boolean) { const p = this.chain$p; if (p === null) this.chain$v = v; else p[0] = v; }
  get chain$(): Arr<boolean> { return (this.chain$p ??= fieldBox(this.chain$v, "bool")); }
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.options = s.options; this.savepoint_name = s.savepoint_name; this.gid = s.gid; this.chain = s.chain; this.location = s.location; }
  $clear(): void { this.type = 0; this.kind = 0; this.options = null; this.savepoint_name = null; this.gid = null; this.chain = false; this.location = 0; }
  static at(p: TransactionStmt, i: number): TransactionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["options", 8, "ptr", 0], ["savepoint_name", 16, "ptr", 0], ["gid", 24, "ptr", 0], ["chain", 32, "bool", 0], ["location", 36, "i32", 0]];
}

/** Create Type Statement, composite types */
export class CompositeTypeStmt extends Struct {
  type: NodeTag = 0;
  /** the composite type to be created */
  typevar: RangeVar = null;
  /** list of ColumnDef nodes */
  coldeflist: List = null;
  $copy(s: any): void { this.type = s.type; this.typevar = s.typevar; this.coldeflist = s.coldeflist; }
  $clear(): void { this.type = 0; this.typevar = null; this.coldeflist = null; }
  static at(p: CompositeTypeStmt, i: number): CompositeTypeStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["typevar", 8, "ptr", 0], ["coldeflist", 16, "ptr", 0]];
}

/** Create Type Statement, enum types */
export class CreateEnumStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  typeName: List = null;
  /** enum values (list of String) */
  vals: List = null;
  $copy(s: any): void { this.type = s.type; this.typeName = s.typeName; this.vals = s.vals; }
  $clear(): void { this.type = 0; this.typeName = null; this.vals = null; }
  static at(p: CreateEnumStmt, i: number): CreateEnumStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["typeName", 8, "ptr", 0], ["vals", 16, "ptr", 0]];
}

/** Create Type Statement, range types */
export class CreateRangeStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  typeName: List = null;
  /** range parameters (list of DefElem) */
  params: List = null;
  $copy(s: any): void { this.type = s.type; this.typeName = s.typeName; this.params = s.params; }
  $clear(): void { this.type = 0; this.typeName = null; this.params = null; }
  static at(p: CreateRangeStmt, i: number): CreateRangeStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["typeName", 8, "ptr", 0], ["params", 16, "ptr", 0]];
}

/** Alter Type Statement, enum types */
export class AlterEnumStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  typeName: List = null;
  /** old enum value's name, if renaming */
  oldVal: Ptr = null;
  /** new enum value's name */
  newVal: Ptr = null;
  /** neighboring enum value, if specified */
  newValNeighbor: Ptr = null;
  /** place new enum value after neighbor? */
  newValIsAfter$v: boolean = false;
  newValIsAfter$p: Arr<boolean> = null;
  get newValIsAfter(): boolean { const p = this.newValIsAfter$p; return p === null ? this.newValIsAfter$v : p[0]; }
  set newValIsAfter(v: boolean) { const p = this.newValIsAfter$p; if (p === null) this.newValIsAfter$v = v; else p[0] = v; }
  get newValIsAfter$(): Arr<boolean> { return (this.newValIsAfter$p ??= fieldBox(this.newValIsAfter$v, "bool")); }
  /** no error if new already exists? */
  skipIfNewValExists$v: boolean = false;
  skipIfNewValExists$p: Arr<boolean> = null;
  get skipIfNewValExists(): boolean { const p = this.skipIfNewValExists$p; return p === null ? this.skipIfNewValExists$v : p[0]; }
  set skipIfNewValExists(v: boolean) { const p = this.skipIfNewValExists$p; if (p === null) this.skipIfNewValExists$v = v; else p[0] = v; }
  get skipIfNewValExists$(): Arr<boolean> { return (this.skipIfNewValExists$p ??= fieldBox(this.skipIfNewValExists$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.typeName = s.typeName; this.oldVal = s.oldVal; this.newVal = s.newVal; this.newValNeighbor = s.newValNeighbor; this.newValIsAfter = s.newValIsAfter; this.skipIfNewValExists = s.skipIfNewValExists; }
  $clear(): void { this.type = 0; this.typeName = null; this.oldVal = null; this.newVal = null; this.newValNeighbor = null; this.newValIsAfter = false; this.skipIfNewValExists = false; }
  static at(p: AlterEnumStmt, i: number): AlterEnumStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["typeName", 8, "ptr", 0], ["oldVal", 16, "ptr", 0], ["newVal", 24, "ptr", 0], ["newValNeighbor", 32, "ptr", 0], ["newValIsAfter", 40, "bool", 0], ["skipIfNewValExists", 41, "bool", 0]];
}

export class ViewStmt extends Struct {
  type: NodeTag = 0;
  /** the view to be created */
  view: RangeVar = null;
  /** target column names */
  aliases: List = null;
  /** the SELECT query (as a raw parse tree) */
  query: Node = null;
  /** replace an existing view? */
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  /** options from WITH clause */
  options: List = null;
  /** WITH CHECK OPTION */
  withCheckOption$v: ViewCheckOption = 0;
  withCheckOption$p: Arr<ViewCheckOption> = null;
  get withCheckOption(): ViewCheckOption { const p = this.withCheckOption$p; return p === null ? this.withCheckOption$v : p[0]; }
  set withCheckOption(v: ViewCheckOption) { const p = this.withCheckOption$p; if (p === null) this.withCheckOption$v = v; else p[0] = v; }
  get withCheckOption$(): Arr<ViewCheckOption> { return (this.withCheckOption$p ??= fieldBox(this.withCheckOption$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.view = s.view; this.aliases = s.aliases; this.query = s.query; this.replace = s.replace; this.options = s.options; this.withCheckOption = s.withCheckOption; }
  $clear(): void { this.type = 0; this.view = null; this.aliases = null; this.query = null; this.replace = false; this.options = null; this.withCheckOption = 0; }
  static at(p: ViewStmt, i: number): ViewStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["view", 8, "ptr", 0], ["aliases", 16, "ptr", 0], ["query", 24, "ptr", 0], ["replace", 32, "bool", 0], ["options", 40, "ptr", 0], ["withCheckOption", 48, "e32", 0]];
}

/** Load Statement */
export class LoadStmt extends Struct {
  type: NodeTag = 0;
  /** file to load */
  filename: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.filename = s.filename; }
  $clear(): void { this.type = 0; this.filename = null; }
  static at(p: LoadStmt, i: number): LoadStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["filename", 8, "ptr", 0]];
}

/** Createdb Statement */
export class CreatedbStmt extends Struct {
  type: NodeTag = 0;
  /** name of database to create */
  dbname: Ptr = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.dbname = s.dbname; this.options = s.options; }
  $clear(): void { this.type = 0; this.dbname = null; this.options = null; }
  static at(p: CreatedbStmt, i: number): CreatedbStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["dbname", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

/** Alter Database */
export class AlterDatabaseStmt extends Struct {
  type: NodeTag = 0;
  /** name of database to alter */
  dbname: Ptr = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.dbname = s.dbname; this.options = s.options; }
  $clear(): void { this.type = 0; this.dbname = null; this.options = null; }
  static at(p: AlterDatabaseStmt, i: number): AlterDatabaseStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["dbname", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

export class AlterDatabaseRefreshCollStmt extends Struct {
  type: NodeTag = 0;
  dbname: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.dbname = s.dbname; }
  $clear(): void { this.type = 0; this.dbname = null; }
  static at(p: AlterDatabaseRefreshCollStmt, i: number): AlterDatabaseRefreshCollStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["dbname", 8, "ptr", 0]];
}

export class AlterDatabaseSetStmt extends Struct {
  type: NodeTag = 0;
  /** database name */
  dbname: Ptr = null;
  /** SET or RESET subcommand */
  setstmt: VariableSetStmt = null;
  $copy(s: any): void { this.type = s.type; this.dbname = s.dbname; this.setstmt = s.setstmt; }
  $clear(): void { this.type = 0; this.dbname = null; this.setstmt = null; }
  static at(p: AlterDatabaseSetStmt, i: number): AlterDatabaseSetStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["dbname", 8, "ptr", 0], ["setstmt", 16, "ptr", 0]];
}

/** Dropdb Statement */
export class DropdbStmt extends Struct {
  type: NodeTag = 0;
  /** database to drop */
  dbname: Ptr = null;
  /** skip error if db is missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  /** currently only FORCE is supported */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.dbname = s.dbname; this.missing_ok = s.missing_ok; this.options = s.options; }
  $clear(): void { this.type = 0; this.dbname = null; this.missing_ok = false; this.options = null; }
  static at(p: DropdbStmt, i: number): DropdbStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["dbname", 8, "ptr", 0], ["missing_ok", 16, "bool", 0], ["options", 24, "ptr", 0]];
}

/** Alter System Statement */
export class AlterSystemStmt extends Struct {
  type: NodeTag = 0;
  /** SET subcommand */
  setstmt: VariableSetStmt = null;
  $copy(s: any): void { this.type = s.type; this.setstmt = s.setstmt; }
  $clear(): void { this.type = 0; this.setstmt = null; }
  static at(p: AlterSystemStmt, i: number): AlterSystemStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["setstmt", 8, "ptr", 0]];
}

/**
 *   Vacuum and Analyze Statements
 *
 * Even though these are nominally two statements, it's convenient to use
 * just one node type for both.
 */
export class VacuumStmt extends Struct {
  type: NodeTag = 0;
  /** list of DefElem nodes */
  options: List = null;
  /** list of VacuumRelation, or NIL for all */
  rels: List = null;
  /** true for VACUUM, false otherwise */
  is_vacuumcmd$v: boolean = false;
  is_vacuumcmd$p: Arr<boolean> = null;
  get is_vacuumcmd(): boolean { const p = this.is_vacuumcmd$p; return p === null ? this.is_vacuumcmd$v : p[0]; }
  set is_vacuumcmd(v: boolean) { const p = this.is_vacuumcmd$p; if (p === null) this.is_vacuumcmd$v = v; else p[0] = v; }
  get is_vacuumcmd$(): Arr<boolean> { return (this.is_vacuumcmd$p ??= fieldBox(this.is_vacuumcmd$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.options = s.options; this.rels = s.rels; this.is_vacuumcmd = s.is_vacuumcmd; }
  $clear(): void { this.type = 0; this.options = null; this.rels = null; this.is_vacuumcmd = false; }
  static at(p: VacuumStmt, i: number): VacuumStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["options", 8, "ptr", 0], ["rels", 16, "ptr", 0], ["is_vacuumcmd", 24, "bool", 0]];
}

/**
 * Info about a single target table of VACUUM/ANALYZE.
 *
 * If the OID field is set, it always identifies the table to process.
 * Then the relation field can be NULL; if it isn't, it's used only to report
 * failure to open/lock the relation.
 */
export class VacuumRelation extends Struct {
  type: NodeTag = 0;
  /** table name to process, or NULL */
  relation: RangeVar = null;
  /** table's OID; InvalidOid if not looked up */
  oid$v: Oid = 0;
  oid$p: Arr<Oid> = null;
  get oid(): Oid { const p = this.oid$p; return p === null ? this.oid$v : p[0]; }
  set oid(v: Oid) { const p = this.oid$p; if (p === null) this.oid$v = v; else p[0] = v; }
  get oid$(): Arr<Oid> { return (this.oid$p ??= fieldBox(this.oid$v, "u32")); }
  /** list of column names, or NIL for all */
  va_cols: List = null;
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.oid = s.oid; this.va_cols = s.va_cols; }
  $clear(): void { this.type = 0; this.relation = null; this.oid = 0; this.va_cols = null; }
  static at(p: VacuumRelation, i: number): VacuumRelation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["oid", 16, "u32", 0], ["va_cols", 24, "ptr", 0]];
}

export class RepackStmt extends Struct {
  type: NodeTag = 0;
  /** type of command being run */
  command$v: RepackCommand = 0;
  command$p: Arr<RepackCommand> = null;
  get command(): RepackCommand { const p = this.command$p; return p === null ? this.command$v : p[0]; }
  set command(v: RepackCommand) { const p = this.command$p; if (p === null) this.command$v = v; else p[0] = v; }
  get command$(): Arr<RepackCommand> { return (this.command$p ??= fieldBox(this.command$v, "e32")); }
  /** relation being repacked */
  relation: VacuumRelation = null;
  /** order tuples by this index */
  indexname: Ptr = null;
  /** whether USING INDEX is specified */
  usingindex$v: boolean = false;
  usingindex$p: Arr<boolean> = null;
  get usingindex(): boolean { const p = this.usingindex$p; return p === null ? this.usingindex$v : p[0]; }
  set usingindex(v: boolean) { const p = this.usingindex$p; if (p === null) this.usingindex$v = v; else p[0] = v; }
  get usingindex$(): Arr<boolean> { return (this.usingindex$p ??= fieldBox(this.usingindex$v, "bool")); }
  /** list of DefElem nodes */
  params: List = null;
  $copy(s: any): void { this.type = s.type; this.command = s.command; this.relation = s.relation; this.indexname = s.indexname; this.usingindex = s.usingindex; this.params = s.params; }
  $clear(): void { this.type = 0; this.command = 0; this.relation = null; this.indexname = null; this.usingindex = false; this.params = null; }
  static at(p: RepackStmt, i: number): RepackStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["command", 4, "e32", 0], ["relation", 8, "ptr", 0], ["indexname", 16, "ptr", 0], ["usingindex", 24, "bool", 0], ["params", 32, "ptr", 0]];
}

/**
 *   Explain Statement
 *
 * The "query" field is initially a raw parse tree, and is converted to a
 * Query node during parse analysis.  Note that rewriting and planning
 * of the query are always postponed until execution.
 */
export class ExplainStmt extends Struct {
  type: NodeTag = 0;
  /** the query (see comments above) */
  query: Node = null;
  /** list of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.query = s.query; this.options = s.options; }
  $clear(): void { this.type = 0; this.query = null; this.options = null; }
  static at(p: ExplainStmt, i: number): ExplainStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["query", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

/**
 *   CREATE TABLE AS Statement (a/k/a SELECT INTO)
 *
 * A query written as CREATE TABLE AS will produce this node type natively.
 * A query written as SELECT ... INTO will be transformed to this form during
 * parse analysis.
 * A query written as CREATE MATERIALIZED view will produce this node type,
 * during parse analysis, since it needs all the same data.
 *
 * The "query" field is handled similarly to EXPLAIN, though note that it
 * can be a SELECT or an EXECUTE, but not other DML statements.
 */
export class CreateTableAsStmt extends Struct {
  type: NodeTag = 0;
  /** the query (see comments above) */
  query: Node = null;
  /** destination table */
  into: IntoClause = null;
  /** OBJECT_TABLE or OBJECT_MATVIEW */
  objtype$v: ObjectType = 0;
  objtype$p: Arr<ObjectType> = null;
  get objtype(): ObjectType { const p = this.objtype$p; return p === null ? this.objtype$v : p[0]; }
  set objtype(v: ObjectType) { const p = this.objtype$p; if (p === null) this.objtype$v = v; else p[0] = v; }
  get objtype$(): Arr<ObjectType> { return (this.objtype$p ??= fieldBox(this.objtype$v, "e32")); }
  /** it was written as SELECT INTO */
  is_select_into$v: boolean = false;
  is_select_into$p: Arr<boolean> = null;
  get is_select_into(): boolean { const p = this.is_select_into$p; return p === null ? this.is_select_into$v : p[0]; }
  set is_select_into(v: boolean) { const p = this.is_select_into$p; if (p === null) this.is_select_into$v = v; else p[0] = v; }
  get is_select_into$(): Arr<boolean> { return (this.is_select_into$p ??= fieldBox(this.is_select_into$v, "bool")); }
  /** just do nothing if it already exists? */
  if_not_exists$v: boolean = false;
  if_not_exists$p: Arr<boolean> = null;
  get if_not_exists(): boolean { const p = this.if_not_exists$p; return p === null ? this.if_not_exists$v : p[0]; }
  set if_not_exists(v: boolean) { const p = this.if_not_exists$p; if (p === null) this.if_not_exists$v = v; else p[0] = v; }
  get if_not_exists$(): Arr<boolean> { return (this.if_not_exists$p ??= fieldBox(this.if_not_exists$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.query = s.query; this.into = s.into; this.objtype = s.objtype; this.is_select_into = s.is_select_into; this.if_not_exists = s.if_not_exists; }
  $clear(): void { this.type = 0; this.query = null; this.into = null; this.objtype = 0; this.is_select_into = false; this.if_not_exists = false; }
  static at(p: CreateTableAsStmt, i: number): CreateTableAsStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["query", 8, "ptr", 0], ["into", 16, "ptr", 0], ["objtype", 24, "e32", 0], ["is_select_into", 28, "bool", 0], ["if_not_exists", 29, "bool", 0]];
}

/** REFRESH MATERIALIZED VIEW Statement */
export class RefreshMatViewStmt extends Struct {
  type: NodeTag = 0;
  /** allow concurrent access? */
  concurrent$v: boolean = false;
  concurrent$p: Arr<boolean> = null;
  get concurrent(): boolean { const p = this.concurrent$p; return p === null ? this.concurrent$v : p[0]; }
  set concurrent(v: boolean) { const p = this.concurrent$p; if (p === null) this.concurrent$v = v; else p[0] = v; }
  get concurrent$(): Arr<boolean> { return (this.concurrent$p ??= fieldBox(this.concurrent$v, "bool")); }
  /** true for WITH NO DATA */
  skipData$v: boolean = false;
  skipData$p: Arr<boolean> = null;
  get skipData(): boolean { const p = this.skipData$p; return p === null ? this.skipData$v : p[0]; }
  set skipData(v: boolean) { const p = this.skipData$p; if (p === null) this.skipData$v = v; else p[0] = v; }
  get skipData$(): Arr<boolean> { return (this.skipData$p ??= fieldBox(this.skipData$v, "bool")); }
  /** relation to insert into */
  relation: RangeVar = null;
  $copy(s: any): void { this.type = s.type; this.concurrent = s.concurrent; this.skipData = s.skipData; this.relation = s.relation; }
  $clear(): void { this.type = 0; this.concurrent = false; this.skipData = false; this.relation = null; }
  static at(p: RefreshMatViewStmt, i: number): RefreshMatViewStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["concurrent", 4, "bool", 0], ["skipData", 5, "bool", 0], ["relation", 8, "ptr", 0]];
}

/** Checkpoint Statement */
export class CheckPointStmt extends Struct {
  type: NodeTag = 0;
  /** list of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.options = s.options; }
  $clear(): void { this.type = 0; this.options = null; }
  static at(p: CheckPointStmt, i: number): CheckPointStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["options", 8, "ptr", 0]];
}

export class DiscardStmt extends Struct {
  type: NodeTag = 0;
  target$v: DiscardMode = 0;
  target$p: Arr<DiscardMode> = null;
  get target(): DiscardMode { const p = this.target$p; return p === null ? this.target$v : p[0]; }
  set target(v: DiscardMode) { const p = this.target$p; if (p === null) this.target$v = v; else p[0] = v; }
  get target$(): Arr<DiscardMode> { return (this.target$p ??= fieldBox(this.target$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.target = s.target; }
  $clear(): void { this.type = 0; this.target = 0; }
  static at(p: DiscardStmt, i: number): DiscardStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["target", 4, "e32", 0]];
}

/** LOCK Statement */
export class LockStmt extends Struct {
  type: NodeTag = 0;
  /** relations to lock */
  relations: List = null;
  /** lock mode */
  mode$v: number = 0;
  mode$p: Arr<number> = null;
  get mode(): number { const p = this.mode$p; return p === null ? this.mode$v : p[0]; }
  set mode(v: number) { const p = this.mode$p; if (p === null) this.mode$v = v; else p[0] = v; }
  get mode$(): Arr<number> { return (this.mode$p ??= fieldBox(this.mode$v, "i32")); }
  /** no wait mode */
  nowait$v: boolean = false;
  nowait$p: Arr<boolean> = null;
  get nowait(): boolean { const p = this.nowait$p; return p === null ? this.nowait$v : p[0]; }
  set nowait(v: boolean) { const p = this.nowait$p; if (p === null) this.nowait$v = v; else p[0] = v; }
  get nowait$(): Arr<boolean> { return (this.nowait$p ??= fieldBox(this.nowait$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.relations = s.relations; this.mode = s.mode; this.nowait = s.nowait; }
  $clear(): void { this.type = 0; this.relations = null; this.mode = 0; this.nowait = false; }
  static at(p: LockStmt, i: number): LockStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["relations", 8, "ptr", 0], ["mode", 16, "i32", 0], ["nowait", 20, "bool", 0]];
}

/** SET CONSTRAINTS Statement */
export class ConstraintsSetStmt extends Struct {
  type: NodeTag = 0;
  /** List of names as RangeVars */
  constraints: List = null;
  deferred$v: boolean = false;
  deferred$p: Arr<boolean> = null;
  get deferred(): boolean { const p = this.deferred$p; return p === null ? this.deferred$v : p[0]; }
  set deferred(v: boolean) { const p = this.deferred$p; if (p === null) this.deferred$v = v; else p[0] = v; }
  get deferred$(): Arr<boolean> { return (this.deferred$p ??= fieldBox(this.deferred$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.constraints = s.constraints; this.deferred = s.deferred; }
  $clear(): void { this.type = 0; this.constraints = null; this.deferred = false; }
  static at(p: ConstraintsSetStmt, i: number): ConstraintsSetStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["constraints", 8, "ptr", 0], ["deferred", 16, "bool", 0]];
}

export class ReindexStmt extends Struct {
  type: NodeTag = 0;
  kind$v: ReindexObjectType = 0;
  kind$p: Arr<ReindexObjectType> = null;
  get kind(): ReindexObjectType { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: ReindexObjectType) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<ReindexObjectType> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  /** Table or index to reindex */
  relation: RangeVar = null;
  /** name of database to reindex */
  name: Ptr = null;
  /** list of DefElem nodes */
  params: List = null;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.relation = s.relation; this.name = s.name; this.params = s.params; }
  $clear(): void { this.type = 0; this.kind = 0; this.relation = null; this.name = null; this.params = null; }
  static at(p: ReindexStmt, i: number): ReindexStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["relation", 8, "ptr", 0], ["name", 16, "ptr", 0], ["params", 24, "ptr", 0]];
}

/** CREATE CONVERSION Statement */
export class CreateConversionStmt extends Struct {
  type: NodeTag = 0;
  /** Name of the conversion */
  conversion_name: List = null;
  /** source encoding name */
  for_encoding_name: Ptr = null;
  /** destination encoding name */
  to_encoding_name: Ptr = null;
  /** qualified conversion function name */
  func_name: List = null;
  /** is this a default conversion? */
  def$v: boolean = false;
  def$p: Arr<boolean> = null;
  get def(): boolean { const p = this.def$p; return p === null ? this.def$v : p[0]; }
  set def(v: boolean) { const p = this.def$p; if (p === null) this.def$v = v; else p[0] = v; }
  get def$(): Arr<boolean> { return (this.def$p ??= fieldBox(this.def$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.conversion_name = s.conversion_name; this.for_encoding_name = s.for_encoding_name; this.to_encoding_name = s.to_encoding_name; this.func_name = s.func_name; this.def = s.def; }
  $clear(): void { this.type = 0; this.conversion_name = null; this.for_encoding_name = null; this.to_encoding_name = null; this.func_name = null; this.def = false; }
  static at(p: CreateConversionStmt, i: number): CreateConversionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["conversion_name", 8, "ptr", 0], ["for_encoding_name", 16, "ptr", 0], ["to_encoding_name", 24, "ptr", 0], ["func_name", 32, "ptr", 0], ["def", 40, "bool", 0]];
}

/** CREATE CAST Statement */
export class CreateCastStmt extends Struct {
  type: NodeTag = 0;
  sourcetype: TypeName = null;
  targettype: TypeName = null;
  func: ObjectWithArgs = null;
  context$v: CoercionContext = 0;
  context$p: Arr<CoercionContext> = null;
  get context(): CoercionContext { const p = this.context$p; return p === null ? this.context$v : p[0]; }
  set context(v: CoercionContext) { const p = this.context$p; if (p === null) this.context$v = v; else p[0] = v; }
  get context$(): Arr<CoercionContext> { return (this.context$p ??= fieldBox(this.context$v, "e32")); }
  inout$v: boolean = false;
  inout$p: Arr<boolean> = null;
  get inout(): boolean { const p = this.inout$p; return p === null ? this.inout$v : p[0]; }
  set inout(v: boolean) { const p = this.inout$p; if (p === null) this.inout$v = v; else p[0] = v; }
  get inout$(): Arr<boolean> { return (this.inout$p ??= fieldBox(this.inout$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.sourcetype = s.sourcetype; this.targettype = s.targettype; this.func = s.func; this.context = s.context; this.inout = s.inout; }
  $clear(): void { this.type = 0; this.sourcetype = null; this.targettype = null; this.func = null; this.context = 0; this.inout = false; }
  static at(p: CreateCastStmt, i: number): CreateCastStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["sourcetype", 8, "ptr", 0], ["targettype", 16, "ptr", 0], ["func", 24, "ptr", 0], ["context", 32, "e32", 0], ["inout", 36, "bool", 0]];
}

/** CREATE TRANSFORM Statement */
export class CreateTransformStmt extends Struct {
  type: NodeTag = 0;
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  type_name: TypeName = null;
  lang: Ptr = null;
  fromsql: ObjectWithArgs = null;
  tosql: ObjectWithArgs = null;
  $copy(s: any): void { this.type = s.type; this.replace = s.replace; this.type_name = s.type_name; this.lang = s.lang; this.fromsql = s.fromsql; this.tosql = s.tosql; }
  $clear(): void { this.type = 0; this.replace = false; this.type_name = null; this.lang = null; this.fromsql = null; this.tosql = null; }
  static at(p: CreateTransformStmt, i: number): CreateTransformStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["replace", 4, "bool", 0], ["type_name", 8, "ptr", 0], ["lang", 16, "ptr", 0], ["fromsql", 24, "ptr", 0], ["tosql", 32, "ptr", 0]];
}

/** PREPARE Statement */
export class PrepareStmt extends Struct {
  type: NodeTag = 0;
  /** Name of plan, arbitrary */
  name: Ptr = null;
  /** Types of parameters (List of TypeName) */
  argtypes: List = null;
  /** The query itself (as a raw parsetree) */
  query: Node = null;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.argtypes = s.argtypes; this.query = s.query; }
  $clear(): void { this.type = 0; this.name = null; this.argtypes = null; this.query = null; }
  static at(p: PrepareStmt, i: number): PrepareStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["argtypes", 16, "ptr", 0], ["query", 24, "ptr", 0]];
}

export class ExecuteStmt extends Struct {
  type: NodeTag = 0;
  /** The name of the plan to execute */
  name: Ptr = null;
  /** Values to assign to parameters */
  params: List = null;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.params = s.params; }
  $clear(): void { this.type = 0; this.name = null; this.params = null; }
  static at(p: ExecuteStmt, i: number): ExecuteStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["params", 16, "ptr", 0]];
}

/** DEALLOCATE Statement */
export class DeallocateStmt extends Struct {
  type: NodeTag = 0;
  name: Ptr = null;
  isall$v: boolean = false;
  isall$p: Arr<boolean> = null;
  get isall(): boolean { const p = this.isall$p; return p === null ? this.isall$v : p[0]; }
  set isall(v: boolean) { const p = this.isall$p; if (p === null) this.isall$v = v; else p[0] = v; }
  get isall$(): Arr<boolean> { return (this.isall$p ??= fieldBox(this.isall$v, "bool")); }
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.name = s.name; this.isall = s.isall; this.location = s.location; }
  $clear(): void { this.type = 0; this.name = null; this.isall = false; this.location = 0; }
  static at(p: DeallocateStmt, i: number): DeallocateStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["name", 8, "ptr", 0], ["isall", 16, "bool", 0], ["location", 20, "i32", 0]];
}

/** DROP OWNED statement */
export class DropOwnedStmt extends Struct {
  type: NodeTag = 0;
  roles: List = null;
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.roles = s.roles; this.behavior = s.behavior; }
  $clear(): void { this.type = 0; this.roles = null; this.behavior = 0; }
  static at(p: DropOwnedStmt, i: number): DropOwnedStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["roles", 8, "ptr", 0], ["behavior", 16, "e32", 0]];
}

/** REASSIGN OWNED statement */
export class ReassignOwnedStmt extends Struct {
  type: NodeTag = 0;
  roles: List = null;
  newrole: RoleSpec = null;
  $copy(s: any): void { this.type = s.type; this.roles = s.roles; this.newrole = s.newrole; }
  $clear(): void { this.type = 0; this.roles = null; this.newrole = null; }
  static at(p: ReassignOwnedStmt, i: number): ReassignOwnedStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["roles", 8, "ptr", 0], ["newrole", 16, "ptr", 0]];
}

/** TS Dictionary stmts: DefineStmt, RenameStmt and DropStmt are default */
export class AlterTSDictionaryStmt extends Struct {
  type: NodeTag = 0;
  /** qualified name (list of String) */
  dictname: List = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.dictname = s.dictname; this.options = s.options; }
  $clear(): void { this.type = 0; this.dictname = null; this.options = null; }
  static at(p: AlterTSDictionaryStmt, i: number): AlterTSDictionaryStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["dictname", 8, "ptr", 0], ["options", 16, "ptr", 0]];
}

export class AlterTSConfigurationStmt extends Struct {
  type: NodeTag = 0;
  /** ALTER_TSCONFIG_ADD_MAPPING, etc */
  kind$v: AlterTSConfigType = 0;
  kind$p: Arr<AlterTSConfigType> = null;
  get kind(): AlterTSConfigType { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: AlterTSConfigType) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<AlterTSConfigType> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  /** qualified name (list of String) */
  cfgname: List = null;
  /** list of String */
  tokentype: List = null;
  /** list of list of String */
  dicts: List = null;
  /** if true - remove old variant */
  override$v: boolean = false;
  override$p: Arr<boolean> = null;
  get override(): boolean { const p = this.override$p; return p === null ? this.override$v : p[0]; }
  set override(v: boolean) { const p = this.override$p; if (p === null) this.override$v = v; else p[0] = v; }
  get override$(): Arr<boolean> { return (this.override$p ??= fieldBox(this.override$v, "bool")); }
  /** if true - replace dictionary by another */
  replace$v: boolean = false;
  replace$p: Arr<boolean> = null;
  get replace(): boolean { const p = this.replace$p; return p === null ? this.replace$v : p[0]; }
  set replace(v: boolean) { const p = this.replace$p; if (p === null) this.replace$v = v; else p[0] = v; }
  get replace$(): Arr<boolean> { return (this.replace$p ??= fieldBox(this.replace$v, "bool")); }
  /** for DROP - skip error if missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.cfgname = s.cfgname; this.tokentype = s.tokentype; this.dicts = s.dicts; this.override = s.override; this.replace = s.replace; this.missing_ok = s.missing_ok; }
  $clear(): void { this.type = 0; this.kind = 0; this.cfgname = null; this.tokentype = null; this.dicts = null; this.override = false; this.replace = false; this.missing_ok = false; }
  static at(p: AlterTSConfigurationStmt, i: number): AlterTSConfigurationStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["cfgname", 8, "ptr", 0], ["tokentype", 16, "ptr", 0], ["dicts", 24, "ptr", 0], ["override", 32, "bool", 0], ["replace", 33, "bool", 0], ["missing_ok", 34, "bool", 0]];
}

export class PublicationTable extends Struct {
  type: NodeTag = 0;
  /** publication relation */
  relation: RangeVar = null;
  /** qualifications */
  whereClause: Node = null;
  /** List of columns in a publication table */
  columns: List = null;
  /** True if listed in the EXCEPT clause */
  except$v: boolean = false;
  except$p: Arr<boolean> = null;
  get except(): boolean { const p = this.except$p; return p === null ? this.except$v : p[0]; }
  set except(v: boolean) { const p = this.except$p; if (p === null) this.except$v = v; else p[0] = v; }
  get except$(): Arr<boolean> { return (this.except$p ??= fieldBox(this.except$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.relation = s.relation; this.whereClause = s.whereClause; this.columns = s.columns; this.except = s.except; }
  $clear(): void { this.type = 0; this.relation = null; this.whereClause = null; this.columns = null; this.except = false; }
  static at(p: PublicationTable, i: number): PublicationTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["relation", 8, "ptr", 0], ["whereClause", 16, "ptr", 0], ["columns", 24, "ptr", 0], ["except", 32, "bool", 0]];
}

export class PublicationObjSpec extends Struct {
  type: NodeTag = 0;
  /** type of this publication object */
  pubobjtype$v: PublicationObjSpecType = 0;
  pubobjtype$p: Arr<PublicationObjSpecType> = null;
  get pubobjtype(): PublicationObjSpecType { const p = this.pubobjtype$p; return p === null ? this.pubobjtype$v : p[0]; }
  set pubobjtype(v: PublicationObjSpecType) { const p = this.pubobjtype$p; if (p === null) this.pubobjtype$v = v; else p[0] = v; }
  get pubobjtype$(): Arr<PublicationObjSpecType> { return (this.pubobjtype$p ??= fieldBox(this.pubobjtype$v, "e32")); }
  name: Ptr = null;
  pubtable: PublicationTable = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.pubobjtype = s.pubobjtype; this.name = s.name; this.pubtable = s.pubtable; this.location = s.location; }
  $clear(): void { this.type = 0; this.pubobjtype = 0; this.name = null; this.pubtable = null; this.location = 0; }
  static at(p: PublicationObjSpec, i: number): PublicationObjSpec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["pubobjtype", 4, "e32", 0], ["name", 8, "ptr", 0], ["pubtable", 16, "ptr", 0], ["location", 24, "i32", 0]];
}

export class PublicationAllObjSpec extends Struct {
  type: NodeTag = 0;
  /** type of this publication object */
  pubobjtype$v: PublicationAllObjType = 0;
  pubobjtype$p: Arr<PublicationAllObjType> = null;
  get pubobjtype(): PublicationAllObjType { const p = this.pubobjtype$p; return p === null ? this.pubobjtype$v : p[0]; }
  set pubobjtype(v: PublicationAllObjType) { const p = this.pubobjtype$p; if (p === null) this.pubobjtype$v = v; else p[0] = v; }
  get pubobjtype$(): Arr<PublicationAllObjType> { return (this.pubobjtype$p ??= fieldBox(this.pubobjtype$v, "e32")); }
  /** tables specified in the EXCEPT clause */
  except_tables: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.pubobjtype = s.pubobjtype; this.except_tables = s.except_tables; this.location = s.location; }
  $clear(): void { this.type = 0; this.pubobjtype = 0; this.except_tables = null; this.location = 0; }
  static at(p: PublicationAllObjSpec, i: number): PublicationAllObjSpec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["pubobjtype", 4, "e32", 0], ["except_tables", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

export class CreatePublicationStmt extends Struct {
  type: NodeTag = 0;
  /** Name of the publication */
  pubname: Ptr = null;
  /** List of DefElem nodes */
  options: List = null;
  /** Optional list of publication objects */
  pubobjects$v: List = null;
  pubobjects$p: Arr<List> = null;
  get pubobjects(): List { const p = this.pubobjects$p; return p === null ? this.pubobjects$v : p[0]; }
  set pubobjects(v: List) { const p = this.pubobjects$p; if (p === null) this.pubobjects$v = v; else p[0] = v; }
  get pubobjects$(): Arr<List> { return (this.pubobjects$p ??= fieldBox(this.pubobjects$v, "ptr")); }
  /** Special publication for all tables in db */
  for_all_tables$v: boolean = false;
  for_all_tables$p: Arr<boolean> = null;
  get for_all_tables(): boolean { const p = this.for_all_tables$p; return p === null ? this.for_all_tables$v : p[0]; }
  set for_all_tables(v: boolean) { const p = this.for_all_tables$p; if (p === null) this.for_all_tables$v = v; else p[0] = v; }
  get for_all_tables$(): Arr<boolean> { return (this.for_all_tables$p ??= fieldBox(this.for_all_tables$v, "bool")); }
  for_all_sequences$v: boolean = false;
  for_all_sequences$p: Arr<boolean> = null;
  get for_all_sequences(): boolean { const p = this.for_all_sequences$p; return p === null ? this.for_all_sequences$v : p[0]; }
  set for_all_sequences(v: boolean) { const p = this.for_all_sequences$p; if (p === null) this.for_all_sequences$v = v; else p[0] = v; }
  get for_all_sequences$(): Arr<boolean> { return (this.for_all_sequences$p ??= fieldBox(this.for_all_sequences$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.pubname = s.pubname; this.options = s.options; this.pubobjects = s.pubobjects; this.for_all_tables = s.for_all_tables; this.for_all_sequences = s.for_all_sequences; }
  $clear(): void { this.type = 0; this.pubname = null; this.options = null; this.pubobjects = null; this.for_all_tables = false; this.for_all_sequences = false; }
  static at(p: CreatePublicationStmt, i: number): CreatePublicationStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["pubname", 8, "ptr", 0], ["options", 16, "ptr", 0], ["pubobjects", 24, "ptr", 0], ["for_all_tables", 32, "bool", 0], ["for_all_sequences", 33, "bool", 0]];
}

export class AlterPublicationStmt extends Struct {
  type: NodeTag = 0;
  /** Name of the publication */
  pubname: Ptr = null;
  /** List of DefElem nodes */
  options: List = null;
  /** Optional list of publication objects */
  pubobjects$v: List = null;
  pubobjects$p: Arr<List> = null;
  get pubobjects(): List { const p = this.pubobjects$p; return p === null ? this.pubobjects$v : p[0]; }
  set pubobjects(v: List) { const p = this.pubobjects$p; if (p === null) this.pubobjects$v = v; else p[0] = v; }
  get pubobjects$(): Arr<List> { return (this.pubobjects$p ??= fieldBox(this.pubobjects$v, "ptr")); }
  action$v: AlterPublicationAction = 0;
  action$p: Arr<AlterPublicationAction> = null;
  get action(): AlterPublicationAction { const p = this.action$p; return p === null ? this.action$v : p[0]; }
  set action(v: AlterPublicationAction) { const p = this.action$p; if (p === null) this.action$v = v; else p[0] = v; }
  get action$(): Arr<AlterPublicationAction> { return (this.action$p ??= fieldBox(this.action$v, "e32")); }
  /** True if ALL TABLES is specified */
  for_all_tables$v: boolean = false;
  for_all_tables$p: Arr<boolean> = null;
  get for_all_tables(): boolean { const p = this.for_all_tables$p; return p === null ? this.for_all_tables$v : p[0]; }
  set for_all_tables(v: boolean) { const p = this.for_all_tables$p; if (p === null) this.for_all_tables$v = v; else p[0] = v; }
  get for_all_tables$(): Arr<boolean> { return (this.for_all_tables$p ??= fieldBox(this.for_all_tables$v, "bool")); }
  /** True if ALL SEQUENCES is specified */
  for_all_sequences$v: boolean = false;
  for_all_sequences$p: Arr<boolean> = null;
  get for_all_sequences(): boolean { const p = this.for_all_sequences$p; return p === null ? this.for_all_sequences$v : p[0]; }
  set for_all_sequences(v: boolean) { const p = this.for_all_sequences$p; if (p === null) this.for_all_sequences$v = v; else p[0] = v; }
  get for_all_sequences$(): Arr<boolean> { return (this.for_all_sequences$p ??= fieldBox(this.for_all_sequences$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.pubname = s.pubname; this.options = s.options; this.pubobjects = s.pubobjects; this.action = s.action; this.for_all_tables = s.for_all_tables; this.for_all_sequences = s.for_all_sequences; }
  $clear(): void { this.type = 0; this.pubname = null; this.options = null; this.pubobjects = null; this.action = 0; this.for_all_tables = false; this.for_all_sequences = false; }
  static at(p: AlterPublicationStmt, i: number): AlterPublicationStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["pubname", 8, "ptr", 0], ["options", 16, "ptr", 0], ["pubobjects", 24, "ptr", 0], ["action", 32, "e32", 0], ["for_all_tables", 36, "bool", 0], ["for_all_sequences", 37, "bool", 0]];
}

export class CreateSubscriptionStmt extends Struct {
  type: NodeTag = 0;
  /** Name of the subscription */
  subname: Ptr = null;
  /** Server name of publisher */
  servername: Ptr = null;
  /** Connection string to publisher */
  conninfo: Ptr = null;
  /** One or more publication to subscribe to */
  publication: List = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.subname = s.subname; this.servername = s.servername; this.conninfo = s.conninfo; this.publication = s.publication; this.options = s.options; }
  $clear(): void { this.type = 0; this.subname = null; this.servername = null; this.conninfo = null; this.publication = null; this.options = null; }
  static at(p: CreateSubscriptionStmt, i: number): CreateSubscriptionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["subname", 8, "ptr", 0], ["servername", 16, "ptr", 0], ["conninfo", 24, "ptr", 0], ["publication", 32, "ptr", 0], ["options", 40, "ptr", 0]];
}

export class AlterSubscriptionStmt extends Struct {
  type: NodeTag = 0;
  /** ALTER_SUBSCRIPTION_OPTIONS, etc */
  kind$v: AlterSubscriptionType = 0;
  kind$p: Arr<AlterSubscriptionType> = null;
  get kind(): AlterSubscriptionType { const p = this.kind$p; return p === null ? this.kind$v : p[0]; }
  set kind(v: AlterSubscriptionType) { const p = this.kind$p; if (p === null) this.kind$v = v; else p[0] = v; }
  get kind$(): Arr<AlterSubscriptionType> { return (this.kind$p ??= fieldBox(this.kind$v, "e32")); }
  /** Name of the subscription */
  subname: Ptr = null;
  /** Server name of publisher */
  servername: Ptr = null;
  /** Connection string to publisher */
  conninfo: Ptr = null;
  /** One or more publication to subscribe to */
  publication: List = null;
  /** List of DefElem nodes */
  options: List = null;
  $copy(s: any): void { this.type = s.type; this.kind = s.kind; this.subname = s.subname; this.servername = s.servername; this.conninfo = s.conninfo; this.publication = s.publication; this.options = s.options; }
  $clear(): void { this.type = 0; this.kind = 0; this.subname = null; this.servername = null; this.conninfo = null; this.publication = null; this.options = null; }
  static at(p: AlterSubscriptionStmt, i: number): AlterSubscriptionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["kind", 4, "e32", 0], ["subname", 8, "ptr", 0], ["servername", 16, "ptr", 0], ["conninfo", 24, "ptr", 0], ["publication", 32, "ptr", 0], ["options", 40, "ptr", 0]];
}

export class DropSubscriptionStmt extends Struct {
  type: NodeTag = 0;
  /** Name of the subscription */
  subname: Ptr = null;
  /** Skip error if missing? */
  missing_ok$v: boolean = false;
  missing_ok$p: Arr<boolean> = null;
  get missing_ok(): boolean { const p = this.missing_ok$p; return p === null ? this.missing_ok$v : p[0]; }
  set missing_ok(v: boolean) { const p = this.missing_ok$p; if (p === null) this.missing_ok$v = v; else p[0] = v; }
  get missing_ok$(): Arr<boolean> { return (this.missing_ok$p ??= fieldBox(this.missing_ok$v, "bool")); }
  /** RESTRICT or CASCADE behavior */
  behavior$v: DropBehavior = 0;
  behavior$p: Arr<DropBehavior> = null;
  get behavior(): DropBehavior { const p = this.behavior$p; return p === null ? this.behavior$v : p[0]; }
  set behavior(v: DropBehavior) { const p = this.behavior$p; if (p === null) this.behavior$v = v; else p[0] = v; }
  get behavior$(): Arr<DropBehavior> { return (this.behavior$p ??= fieldBox(this.behavior$v, "e32")); }
  $copy(s: any): void { this.type = s.type; this.subname = s.subname; this.missing_ok = s.missing_ok; this.behavior = s.behavior; }
  $clear(): void { this.type = 0; this.subname = null; this.missing_ok = false; this.behavior = 0; }
  static at(p: DropSubscriptionStmt, i: number): DropSubscriptionStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["subname", 8, "ptr", 0], ["missing_ok", 16, "bool", 0], ["behavior", 20, "e32", 0]];
}

export class WaitStmt extends Struct {
  type: NodeTag = 0;
  lsn_literal: Ptr = null;
  options: List = null;
  lsn_location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.lsn_literal = s.lsn_literal; this.options = s.options; this.lsn_location = s.lsn_location; }
  $clear(): void { this.type = 0; this.lsn_literal = null; this.options = null; this.lsn_location = 0; }
  static at(p: WaitStmt, i: number): WaitStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["lsn_literal", 8, "ptr", 0], ["options", 16, "ptr", 0], ["lsn_location", 24, "i32", 0]];
}
