import { Layout, Struct, elemAt } from '../../runtime/c.ts';

/**
 * The first field of every node is NodeTag. Each node created (with makeNode)
 * will have one of the following tags as the value of its first field.
 *
 * Note that inserting or deleting node types changes the numbers of other
 * node types later in the list.  This is no problem during development, since
 * the node numbers are never stored on disk.  But don't do it in a released
 * branch, because that would represent an ABI break for extensions.
 */

export const T_Invalid: number = 0;
export const T_List: number = 1;
export const T_Alias: number = 2;
export const T_RangeVar: number = 3;
export const T_TableFunc: number = 4;
export const T_IntoClause: number = 5;
export const T_Var: number = 6;
export const T_Const: number = 7;
export const T_Param: number = 8;
export const T_Aggref: number = 9;
export const T_GroupingFunc: number = 10;
export const T_WindowFunc: number = 11;
export const T_WindowFuncRunCondition: number = 12;
export const T_MergeSupportFunc: number = 13;
export const T_SubscriptingRef: number = 14;
export const T_FuncExpr: number = 15;
export const T_NamedArgExpr: number = 16;
export const T_OpExpr: number = 17;
export const T_DistinctExpr: number = 18;
export const T_NullIfExpr: number = 19;
export const T_ScalarArrayOpExpr: number = 20;
export const T_BoolExpr: number = 21;
export const T_SubLink: number = 22;
export const T_SubPlan: number = 23;
export const T_AlternativeSubPlan: number = 24;
export const T_FieldSelect: number = 25;
export const T_FieldStore: number = 26;
export const T_RelabelType: number = 27;
export const T_CoerceViaIO: number = 28;
export const T_ArrayCoerceExpr: number = 29;
export const T_ConvertRowtypeExpr: number = 30;
export const T_CollateExpr: number = 31;
export const T_CaseExpr: number = 32;
export const T_CaseWhen: number = 33;
export const T_CaseTestExpr: number = 34;
export const T_ArrayExpr: number = 35;
export const T_RowExpr: number = 36;
export const T_RowCompareExpr: number = 37;
export const T_CoalesceExpr: number = 38;
export const T_MinMaxExpr: number = 39;
export const T_SQLValueFunction: number = 40;
export const T_XmlExpr: number = 41;
export const T_JsonFormat: number = 42;
export const T_JsonReturning: number = 43;
export const T_JsonValueExpr: number = 44;
export const T_JsonConstructorExpr: number = 45;
export const T_JsonIsPredicate: number = 46;
export const T_JsonBehavior: number = 47;
export const T_JsonExpr: number = 48;
export const T_JsonTablePath: number = 49;
export const T_JsonTablePathScan: number = 50;
export const T_JsonTableSiblingJoin: number = 51;
export const T_NullTest: number = 52;
export const T_BooleanTest: number = 53;
export const T_MergeAction: number = 54;
export const T_CoerceToDomain: number = 55;
export const T_CoerceToDomainValue: number = 56;
export const T_SetToDefault: number = 57;
export const T_CurrentOfExpr: number = 58;
export const T_NextValueExpr: number = 59;
export const T_InferenceElem: number = 60;
export const T_ReturningExpr: number = 61;
export const T_TargetEntry: number = 62;
export const T_RangeTblRef: number = 63;
export const T_JoinExpr: number = 64;
export const T_FromExpr: number = 65;
export const T_OnConflictExpr: number = 66;
export const T_Query: number = 67;
export const T_TypeName: number = 68;
export const T_ColumnRef: number = 69;
export const T_ParamRef: number = 70;
export const T_A_Expr: number = 71;
export const T_A_Const: number = 72;
export const T_TypeCast: number = 73;
export const T_CollateClause: number = 74;
export const T_RoleSpec: number = 75;
export const T_FuncCall: number = 76;
export const T_A_Star: number = 77;
export const T_A_Indices: number = 78;
export const T_A_Indirection: number = 79;
export const T_A_ArrayExpr: number = 80;
export const T_ResTarget: number = 81;
export const T_MultiAssignRef: number = 82;
export const T_SortBy: number = 83;
export const T_WindowDef: number = 84;
export const T_RangeSubselect: number = 85;
export const T_RangeFunction: number = 86;
export const T_RangeTableFunc: number = 87;
export const T_RangeTableFuncCol: number = 88;
export const T_RangeTableSample: number = 89;
export const T_ColumnDef: number = 90;
export const T_TableLikeClause: number = 91;
export const T_IndexElem: number = 92;
export const T_DefElem: number = 93;
export const T_LockingClause: number = 94;
export const T_XmlSerialize: number = 95;
export const T_PartitionElem: number = 96;
export const T_PartitionSpec: number = 97;
export const T_PartitionBoundSpec: number = 98;
export const T_PartitionRangeDatum: number = 99;
export const T_PartitionCmd: number = 100;
export const T_RangeTblEntry: number = 101;
export const T_RTEPermissionInfo: number = 102;
export const T_RangeTblFunction: number = 103;
export const T_TableSampleClause: number = 104;
export const T_WithCheckOption: number = 105;
export const T_SortGroupClause: number = 106;
export const T_GroupingSet: number = 107;
export const T_WindowClause: number = 108;
export const T_RowMarkClause: number = 109;
export const T_WithClause: number = 110;
export const T_InferClause: number = 111;
export const T_OnConflictClause: number = 112;
export const T_CTESearchClause: number = 113;
export const T_CTECycleClause: number = 114;
export const T_CommonTableExpr: number = 115;
export const T_MergeWhenClause: number = 116;
export const T_ReturningOption: number = 117;
export const T_ReturningClause: number = 118;
export const T_TriggerTransition: number = 119;
export const T_JsonOutput: number = 120;
export const T_JsonArgument: number = 121;
export const T_JsonFuncExpr: number = 122;
export const T_JsonTablePathSpec: number = 123;
export const T_JsonTable: number = 124;
export const T_JsonTableColumn: number = 125;
export const T_JsonKeyValue: number = 126;
export const T_JsonParseExpr: number = 127;
export const T_JsonScalarExpr: number = 128;
export const T_JsonSerializeExpr: number = 129;
export const T_JsonObjectConstructor: number = 130;
export const T_JsonArrayConstructor: number = 131;
export const T_JsonArrayQueryConstructor: number = 132;
export const T_JsonAggConstructor: number = 133;
export const T_JsonObjectAgg: number = 134;
export const T_JsonArrayAgg: number = 135;
export const T_RawStmt: number = 136;
export const T_InsertStmt: number = 137;
export const T_DeleteStmt: number = 138;
export const T_UpdateStmt: number = 139;
export const T_MergeStmt: number = 140;
export const T_SelectStmt: number = 141;
export const T_SetOperationStmt: number = 142;
export const T_ReturnStmt: number = 143;
export const T_PLAssignStmt: number = 144;
export const T_CreateSchemaStmt: number = 145;
export const T_AlterTableStmt: number = 146;
export const T_AlterTableCmd: number = 147;
export const T_ATAlterConstraint: number = 148;
export const T_ReplicaIdentityStmt: number = 149;
export const T_AlterCollationStmt: number = 150;
export const T_AlterDomainStmt: number = 151;
export const T_GrantStmt: number = 152;
export const T_ObjectWithArgs: number = 153;
export const T_AccessPriv: number = 154;
export const T_GrantRoleStmt: number = 155;
export const T_AlterDefaultPrivilegesStmt: number = 156;
export const T_CopyStmt: number = 157;
export const T_VariableSetStmt: number = 158;
export const T_VariableShowStmt: number = 159;
export const T_CreateStmt: number = 160;
export const T_Constraint: number = 161;
export const T_CreateTableSpaceStmt: number = 162;
export const T_DropTableSpaceStmt: number = 163;
export const T_AlterTableSpaceOptionsStmt: number = 164;
export const T_AlterTableMoveAllStmt: number = 165;
export const T_CreateExtensionStmt: number = 166;
export const T_AlterExtensionStmt: number = 167;
export const T_AlterExtensionContentsStmt: number = 168;
export const T_CreateFdwStmt: number = 169;
export const T_AlterFdwStmt: number = 170;
export const T_CreateForeignServerStmt: number = 171;
export const T_AlterForeignServerStmt: number = 172;
export const T_CreateForeignTableStmt: number = 173;
export const T_CreateUserMappingStmt: number = 174;
export const T_AlterUserMappingStmt: number = 175;
export const T_DropUserMappingStmt: number = 176;
export const T_ImportForeignSchemaStmt: number = 177;
export const T_CreatePolicyStmt: number = 178;
export const T_AlterPolicyStmt: number = 179;
export const T_CreateAmStmt: number = 180;
export const T_CreateTrigStmt: number = 181;
export const T_CreateEventTrigStmt: number = 182;
export const T_AlterEventTrigStmt: number = 183;
export const T_CreatePLangStmt: number = 184;
export const T_CreateRoleStmt: number = 185;
export const T_AlterRoleStmt: number = 186;
export const T_AlterRoleSetStmt: number = 187;
export const T_DropRoleStmt: number = 188;
export const T_CreateSeqStmt: number = 189;
export const T_AlterSeqStmt: number = 190;
export const T_DefineStmt: number = 191;
export const T_CreateDomainStmt: number = 192;
export const T_CreateOpClassStmt: number = 193;
export const T_CreateOpClassItem: number = 194;
export const T_CreateOpFamilyStmt: number = 195;
export const T_AlterOpFamilyStmt: number = 196;
export const T_DropStmt: number = 197;
export const T_TruncateStmt: number = 198;
export const T_CommentStmt: number = 199;
export const T_SecLabelStmt: number = 200;
export const T_DeclareCursorStmt: number = 201;
export const T_ClosePortalStmt: number = 202;
export const T_FetchStmt: number = 203;
export const T_IndexStmt: number = 204;
export const T_CreateStatsStmt: number = 205;
export const T_StatsElem: number = 206;
export const T_AlterStatsStmt: number = 207;
export const T_CreateFunctionStmt: number = 208;
export const T_FunctionParameter: number = 209;
export const T_AlterFunctionStmt: number = 210;
export const T_DoStmt: number = 211;
export const T_InlineCodeBlock: number = 212;
export const T_CallStmt: number = 213;
export const T_CallContext: number = 214;
export const T_RenameStmt: number = 215;
export const T_AlterObjectDependsStmt: number = 216;
export const T_AlterObjectSchemaStmt: number = 217;
export const T_AlterOwnerStmt: number = 218;
export const T_AlterOperatorStmt: number = 219;
export const T_AlterTypeStmt: number = 220;
export const T_RuleStmt: number = 221;
export const T_NotifyStmt: number = 222;
export const T_ListenStmt: number = 223;
export const T_UnlistenStmt: number = 224;
export const T_TransactionStmt: number = 225;
export const T_CompositeTypeStmt: number = 226;
export const T_CreateEnumStmt: number = 227;
export const T_CreateRangeStmt: number = 228;
export const T_AlterEnumStmt: number = 229;
export const T_ViewStmt: number = 230;
export const T_LoadStmt: number = 231;
export const T_CreatedbStmt: number = 232;
export const T_AlterDatabaseStmt: number = 233;
export const T_AlterDatabaseRefreshCollStmt: number = 234;
export const T_AlterDatabaseSetStmt: number = 235;
export const T_DropdbStmt: number = 236;
export const T_AlterSystemStmt: number = 237;
export const T_VacuumStmt: number = 238;
export const T_VacuumRelation: number = 239;
export const T_RepackStmt: number = 240;
export const T_ExplainStmt: number = 241;
export const T_CreateTableAsStmt: number = 242;
export const T_RefreshMatViewStmt: number = 243;
export const T_CheckPointStmt: number = 244;
export const T_DiscardStmt: number = 245;
export const T_LockStmt: number = 246;
export const T_ConstraintsSetStmt: number = 247;
export const T_ReindexStmt: number = 248;
export const T_CreateConversionStmt: number = 249;
export const T_CreateCastStmt: number = 250;
export const T_CreateTransformStmt: number = 251;
export const T_PrepareStmt: number = 252;
export const T_ExecuteStmt: number = 253;
export const T_DeallocateStmt: number = 254;
export const T_DropOwnedStmt: number = 255;
export const T_ReassignOwnedStmt: number = 256;
export const T_AlterTSDictionaryStmt: number = 257;
export const T_AlterTSConfigurationStmt: number = 258;
export const T_PublicationTable: number = 259;
export const T_PublicationObjSpec: number = 260;
export const T_PublicationAllObjSpec: number = 261;
export const T_CreatePublicationStmt: number = 262;
export const T_AlterPublicationStmt: number = 263;
export const T_CreateSubscriptionStmt: number = 264;
export const T_AlterSubscriptionStmt: number = 265;
export const T_DropSubscriptionStmt: number = 266;
export const T_WaitStmt: number = 267;
export const T_PlannerGlobal: number = 268;
export const T_PlannerInfo: number = 269;
export const T_RelOptInfo: number = 270;
export const T_RelAggInfo: number = 271;
export const T_IndexOptInfo: number = 272;
export const T_ForeignKeyOptInfo: number = 273;
export const T_StatisticExtInfo: number = 274;
export const T_JoinDomain: number = 275;
export const T_EquivalenceClass: number = 276;
export const T_EquivalenceMember: number = 277;
export const T_PathKey: number = 278;
export const T_GroupByOrdering: number = 279;
export const T_PathTarget: number = 280;
export const T_ParamPathInfo: number = 281;
export const T_Path: number = 282;
export const T_IndexPath: number = 283;
export const T_IndexClause: number = 284;
export const T_BitmapHeapPath: number = 285;
export const T_BitmapAndPath: number = 286;
export const T_BitmapOrPath: number = 287;
export const T_TidPath: number = 288;
export const T_TidRangePath: number = 289;
export const T_SubqueryScanPath: number = 290;
export const T_ForeignPath: number = 291;
export const T_CustomPath: number = 292;
export const T_AppendPath: number = 293;
export const T_MergeAppendPath: number = 294;
export const T_GroupResultPath: number = 295;
export const T_MaterialPath: number = 296;
export const T_MemoizePath: number = 297;
export const T_GatherPath: number = 298;
export const T_GatherMergePath: number = 299;
export const T_NestPath: number = 300;
export const T_MergePath: number = 301;
export const T_HashPath: number = 302;
export const T_ProjectionPath: number = 303;
export const T_ProjectSetPath: number = 304;
export const T_SortPath: number = 305;
export const T_IncrementalSortPath: number = 306;
export const T_GroupPath: number = 307;
export const T_UniquePath: number = 308;
export const T_AggPath: number = 309;
export const T_GroupingSetData: number = 310;
export const T_RollupData: number = 311;
export const T_GroupingSetsPath: number = 312;
export const T_MinMaxAggPath: number = 313;
export const T_WindowAggPath: number = 314;
export const T_SetOpPath: number = 315;
export const T_RecursiveUnionPath: number = 316;
export const T_LockRowsPath: number = 317;
export const T_ModifyTablePath: number = 318;
export const T_LimitPath: number = 319;
export const T_RestrictInfo: number = 320;
export const T_PlaceHolderVar: number = 321;
export const T_SpecialJoinInfo: number = 322;
export const T_OuterJoinClauseInfo: number = 323;
export const T_AppendRelInfo: number = 324;
export const T_RowIdentityVarInfo: number = 325;
export const T_PlaceHolderInfo: number = 326;
export const T_MinMaxAggInfo: number = 327;
export const T_AggClauseInfo: number = 328;
export const T_GroupingExprInfo: number = 329;
export const T_PlannerParamItem: number = 330;
export const T_AggInfo: number = 331;
export const T_AggTransInfo: number = 332;
export const T_UniqueRelInfo: number = 333;
export const T_PlannedStmt: number = 334;
export const T_Result: number = 335;
export const T_ProjectSet: number = 336;
export const T_ModifyTable: number = 337;
export const T_Append: number = 338;
export const T_MergeAppend: number = 339;
export const T_RecursiveUnion: number = 340;
export const T_BitmapAnd: number = 341;
export const T_BitmapOr: number = 342;
export const T_SeqScan: number = 343;
export const T_SampleScan: number = 344;
export const T_IndexScan: number = 345;
export const T_IndexOnlyScan: number = 346;
export const T_BitmapIndexScan: number = 347;
export const T_BitmapHeapScan: number = 348;
export const T_TidScan: number = 349;
export const T_TidRangeScan: number = 350;
export const T_SubqueryScan: number = 351;
export const T_FunctionScan: number = 352;
export const T_ValuesScan: number = 353;
export const T_TableFuncScan: number = 354;
export const T_CteScan: number = 355;
export const T_NamedTuplestoreScan: number = 356;
export const T_WorkTableScan: number = 357;
export const T_ForeignScan: number = 358;
export const T_CustomScan: number = 359;
export const T_NestLoop: number = 360;
export const T_NestLoopParam: number = 361;
export const T_MergeJoin: number = 362;
export const T_HashJoin: number = 363;
export const T_Material: number = 364;
export const T_Memoize: number = 365;
export const T_Sort: number = 366;
export const T_IncrementalSort: number = 367;
export const T_Group: number = 368;
export const T_Agg: number = 369;
export const T_WindowAgg: number = 370;
export const T_Unique: number = 371;
export const T_Gather: number = 372;
export const T_GatherMerge: number = 373;
export const T_Hash: number = 374;
export const T_SetOp: number = 375;
export const T_LockRows: number = 376;
export const T_Limit: number = 377;
export const T_PlanRowMark: number = 378;
export const T_PartitionPruneInfo: number = 379;
export const T_PartitionedRelPruneInfo: number = 380;
export const T_PartitionPruneStepOp: number = 381;
export const T_PartitionPruneStepCombine: number = 382;
export const T_PlanInvalItem: number = 383;
export const T_SubPlanRTInfo: number = 384;
export const T_ElidedNode: number = 385;
export const T_ExprState: number = 386;
export const T_IndexInfo: number = 387;
export const T_ExprContext: number = 388;
export const T_ReturnSetInfo: number = 389;
export const T_ProjectionInfo: number = 390;
export const T_JunkFilter: number = 391;
export const T_OnConflictActionState: number = 392;
export const T_MergeActionState: number = 393;
export const T_ResultRelInfo: number = 394;
export const T_EState: number = 395;
export const T_WindowFuncExprState: number = 396;
export const T_SetExprState: number = 397;
export const T_SubPlanState: number = 398;
export const T_DomainConstraintState: number = 399;
export const T_ResultState: number = 400;
export const T_ProjectSetState: number = 401;
export const T_ModifyTableState: number = 402;
export const T_AppendState: number = 403;
export const T_MergeAppendState: number = 404;
export const T_RecursiveUnionState: number = 405;
export const T_BitmapAndState: number = 406;
export const T_BitmapOrState: number = 407;
export const T_ScanState: number = 408;
export const T_SeqScanState: number = 409;
export const T_SampleScanState: number = 410;
export const T_IndexScanState: number = 411;
export const T_IndexOnlyScanState: number = 412;
export const T_BitmapIndexScanState: number = 413;
export const T_BitmapHeapScanState: number = 414;
export const T_TidScanState: number = 415;
export const T_TidRangeScanState: number = 416;
export const T_SubqueryScanState: number = 417;
export const T_FunctionScanState: number = 418;
export const T_ValuesScanState: number = 419;
export const T_TableFuncScanState: number = 420;
export const T_CteScanState: number = 421;
export const T_NamedTuplestoreScanState: number = 422;
export const T_WorkTableScanState: number = 423;
export const T_ForeignScanState: number = 424;
export const T_CustomScanState: number = 425;
export const T_JoinState: number = 426;
export const T_NestLoopState: number = 427;
export const T_MergeJoinState: number = 428;
export const T_HashJoinState: number = 429;
export const T_MaterialState: number = 430;
export const T_MemoizeState: number = 431;
export const T_SortState: number = 432;
export const T_IncrementalSortState: number = 433;
export const T_GroupState: number = 434;
export const T_AggState: number = 435;
export const T_WindowAggState: number = 436;
export const T_UniqueState: number = 437;
export const T_GatherState: number = 438;
export const T_GatherMergeState: number = 439;
export const T_HashState: number = 440;
export const T_SetOpState: number = 441;
export const T_LockRowsState: number = 442;
export const T_LimitState: number = 443;
export const T_IndexAmRoutine: number = 444;
export const T_TableAmRoutine: number = 445;
export const T_TsmRoutine: number = 446;
export const T_EventTriggerData: number = 447;
export const T_TriggerData: number = 448;
export const T_TupleTableSlot: number = 449;
export const T_FdwRoutine: number = 450;
export const T_Bitmapset: number = 451;
export const T_ExtensibleNode: number = 452;
export const T_ErrorSaveContext: number = 453;
export const T_IdentifySystemCmd: number = 454;
export const T_BaseBackupCmd: number = 455;
export const T_CreateReplicationSlotCmd: number = 456;
export const T_DropReplicationSlotCmd: number = 457;
export const T_AlterReplicationSlotCmd: number = 458;
export const T_StartReplicationCmd: number = 459;
export const T_ReadReplicationSlotCmd: number = 460;
export const T_TimeLineHistoryCmd: number = 461;
export const T_UploadManifestCmd: number = 462;
export const T_SupportRequestSimplify: number = 463;
export const T_SupportRequestSimplifyAggref: number = 464;
export const T_SupportRequestInlineInFrom: number = 465;
export const T_SupportRequestSelectivity: number = 466;
export const T_SupportRequestCost: number = 467;
export const T_SupportRequestRows: number = 468;
export const T_SupportRequestIndexCondition: number = 469;
export const T_SupportRequestWFuncMonotonic: number = 470;
export const T_SupportRequestOptimizeWindowClause: number = 471;
export const T_SupportRequestModifyInPlace: number = 472;
export const T_Integer: number = 473;
export const T_Float: number = 474;
export const T_Boolean: number = 475;
export const T_String: number = 476;
export const T_BitString: number = 477;
export const T_ForeignKeyCacheInfo: number = 478;
export const T_IntList: number = 479;
export const T_OidList: number = 480;
export const T_XidList: number = 481;
export const T_AllocSetContext: number = 482;
export const T_GenerationContext: number = 483;
export const T_SlabContext: number = 484;
export const T_BumpContext: number = 485;
export const T_TIDBitmap: number = 486;
export const T_WindowObjectData: number = 487;

/**
 * CmdType -
 *   enums for type of operation represented by a Query or PlannedStmt
 *
 * This is needed in both parsenodes.h and plannodes.h, so put it here...
 */

export const CMD_UNKNOWN: number = 0;
export const CMD_SELECT: number = 1;
export const CMD_UPDATE: number = 2;
export const CMD_INSERT: number = 3;
export const CMD_DELETE: number = 4;
export const CMD_MERGE: number = 5;
export const CMD_UTILITY: number = 6;
export const CMD_NOTHING: number = 7;

/**
 * JoinType -
 *   enums for types of relation joins
 *
 * JoinType determines the exact semantics of joining two relations using
 * a matching qualification.  For example, it tells what to do with a tuple
 * that has no match in the other relation.
 *
 * This is needed in both parsenodes.h and plannodes.h, so put it here...
 */

export const JOIN_INNER: number = 0;
export const JOIN_LEFT: number = 1;
export const JOIN_FULL: number = 2;
export const JOIN_RIGHT: number = 3;
export const JOIN_SEMI: number = 4;
export const JOIN_ANTI: number = 5;
export const JOIN_RIGHT_SEMI: number = 6;
export const JOIN_RIGHT_ANTI: number = 7;
export const JOIN_UNIQUE_OUTER: number = 8;
export const JOIN_UNIQUE_INNER: number = 9;

/**
 * LimitOption -
 * LIMIT option of query
 *
 * This is needed in both parsenodes.h and plannodes.h, so put it here...
 */

export const LIMIT_OPTION_COUNT: number = 0;
export const LIMIT_OPTION_WITH_TIES: number = 1;

/**
 * OnConflictAction -
 *   "ON CONFLICT" clause type of query
 *
 * This is needed in both parsenodes.h and plannodes.h, so put it here...
 */

export const ONCONFLICT_NONE: number = 0;
export const ONCONFLICT_NOTHING: number = 1;
export const ONCONFLICT_UPDATE: number = 2;
export const ONCONFLICT_SELECT: number = 3;

/** Supported operating modes (i.e., useful combinations of these options): */

export const AGGSPLIT_SIMPLE: number = 0;
export const AGGSPLIT_INITIAL_SERIAL: number = 6;
export const AGGSPLIT_FINAL_DESERIAL: number = 9;

/**
 * AggStrategy -
 *   overall execution strategies for Agg plan nodes
 *
 * This is needed in both pathnodes.h and plannodes.h, so put it here...
 */

export const AGG_PLAIN: number = 0;
export const AGG_SORTED: number = 1;
export const AGG_HASHED: number = 2;
export const AGG_MIXED: number = 3;
export const SETOP_SORTED: number = 0;
export const SETOP_HASHED: number = 1;

/**
 * SetOpCmd and SetOpStrategy -
 *   overall semantics and execution strategies for SetOp plan nodes
 *
 * This is needed in both pathnodes.h and plannodes.h, so put it here...
 */

export const SETOPCMD_INTERSECT: number = 0;
export const SETOPCMD_INTERSECT_ALL: number = 1;
export const SETOPCMD_EXCEPT: number = 2;
export const SETOPCMD_EXCEPT_ALL: number = 3;
export type NodeTag = number;
export type Cost = number;
export type Selectivity = number;
export type CmdType = number;
export type Cardinality = number;
export type ParseLoc = number;
export type JoinType = number;
export type LimitOption = number;
export type OnConflictAction = number;
export type AggSplit = number;
export type AggStrategy = number;
export type SetOpStrategy = number;
export type SetOpCmd = number;

/**
 * The first field of a node of any type is guaranteed to be the NodeTag.
 * Hence the type of any node can be gotten by casting it to Node. Declaring
 * a variable to be of Node * (instead of void *) can also facilitate
 * debugging.
 */
export class Node extends Struct {
  type: NodeTag = 0;
  $copy(s: any): void { this.type = s.type; }
  $clear(): void { this.type = 0; }
  static at(p: Node, i: number): Node { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["type", 0, "e32", 0]];
}
