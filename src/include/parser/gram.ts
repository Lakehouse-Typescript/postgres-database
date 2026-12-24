import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { GroupClause, ImportQual, KeyAction, KeyActions, PrivTarget, SelectLimit } from '../../backend/parser/gram.ts';
import type { JoinType, Node } from '../nodes/nodes.ts';
import type { A_Indices, AccessPriv, DefElem, DropBehavior, FunctionParameter, FunctionParameterMode, IndexElem, InferClause, InsertStmt, MergeWhenClause, ObjectType, ObjectWithArgs, OnConflictClause, PartitionBoundSpec, PartitionElem, PartitionSpec, PublicationAllObjSpec, PublicationObjSpec, ResTarget, ReturningClause, ReturningOptionKind, RoleSpec, SetQuantifier, SortBy, StatsElem, TypeName, VariableSetStmt, WindowDef, WithClause } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Alias, IntoClause, JoinExpr, MergeMatchKind, OnCommitAction, RangeVar } from '../nodes/primnodes.ts';

/** Token kinds. */

export type yytokentype = number;
export const YYEMPTY: number = -2;
export const YYEOF: number = 0;
export const YYerror: number = 256;
export const YYUNDEF: number = 257;
export const IDENT: number = 258;
export const UIDENT: number = 259;
export const FCONST: number = 260;
export const SCONST: number = 261;
export const USCONST: number = 262;
export const BCONST: number = 263;
export const XCONST: number = 264;
export const Op: number = 265;
export const ICONST: number = 266;
export const PARAM: number = 267;
export const TYPECAST: number = 268;
export const DOT_DOT: number = 269;
export const COLON_EQUALS: number = 270;
export const EQUALS_GREATER: number = 271;
export const LESS_EQUALS: number = 272;
export const GREATER_EQUALS: number = 273;
export const NOT_EQUALS: number = 274;
export const ABORT_P: number = 275;
export const ABSENT: number = 276;
export const ABSOLUTE_P: number = 277;
export const ACCESS: number = 278;
export const ACTION: number = 279;
export const ADD_P: number = 280;
export const ADMIN: number = 281;
export const AFTER: number = 282;
export const AGGREGATE: number = 283;
export const ALL: number = 284;
export const ALSO: number = 285;
export const ALTER: number = 286;
export const ALWAYS: number = 287;
export const ANALYSE: number = 288;
export const ANALYZE: number = 289;
export const AND: number = 290;
export const ANY: number = 291;
export const ARRAY: number = 292;
export const AS: number = 293;
export const ASC: number = 294;
export const ASENSITIVE: number = 295;
export const ASSERTION: number = 296;
export const ASSIGNMENT: number = 297;
export const ASYMMETRIC: number = 298;
export const ATOMIC: number = 299;
export const AT: number = 300;
export const ATTACH: number = 301;
export const ATTRIBUTE: number = 302;
export const AUTHORIZATION: number = 303;
export const BACKWARD: number = 304;
export const BEFORE: number = 305;
export const BEGIN_P: number = 306;
export const BETWEEN: number = 307;
export const BIGINT: number = 308;
export const BINARY: number = 309;
export const BIT: number = 310;
export const BOOLEAN_P: number = 311;
export const BOTH: number = 312;
export const BREADTH: number = 313;
export const BY: number = 314;
export const CACHE: number = 315;
export const CALL: number = 316;
export const CALLED: number = 317;
export const CASCADE: number = 318;
export const CASCADED: number = 319;
export const CASE: number = 320;
export const CAST: number = 321;
export const CATALOG_P: number = 322;
export const CHAIN: number = 323;
export const CHAR_P: number = 324;
export const CHARACTER: number = 325;
export const CHARACTERISTICS: number = 326;
export const CHECK: number = 327;
export const CHECKPOINT: number = 328;
export const CLASS: number = 329;
export const CLOSE: number = 330;
export const CLUSTER: number = 331;
export const COALESCE: number = 332;
export const COLLATE: number = 333;
export const COLLATION: number = 334;
export const COLUMN: number = 335;
export const COLUMNS: number = 336;
export const COMMENT: number = 337;
export const COMMENTS: number = 338;
export const COMMIT: number = 339;
export const COMMITTED: number = 340;
export const COMPRESSION: number = 341;
export const CONCURRENTLY: number = 342;
export const CONDITIONAL: number = 343;
export const CONFIGURATION: number = 344;
export const CONFLICT: number = 345;
export const CONNECTION: number = 346;
export const CONSTRAINT: number = 347;
export const CONSTRAINTS: number = 348;
export const CONTENT_P: number = 349;
export const CONTINUE_P: number = 350;
export const CONVERSION_P: number = 351;
export const COPY: number = 352;
export const COST: number = 353;
export const CREATE: number = 354;
export const CROSS: number = 355;
export const CSV: number = 356;
export const CUBE: number = 357;
export const CURRENT_P: number = 358;
export const CURRENT_CATALOG: number = 359;
export const CURRENT_DATE: number = 360;
export const CURRENT_ROLE: number = 361;
export const CURRENT_SCHEMA: number = 362;
export const CURRENT_TIME: number = 363;
export const CURRENT_TIMESTAMP: number = 364;
export const CURRENT_USER: number = 365;
export const CURSOR: number = 366;
export const CYCLE: number = 367;
export const DATA_P: number = 368;
export const DATABASE: number = 369;
export const DAY_P: number = 370;
export const DEALLOCATE: number = 371;
export const DEC: number = 372;
export const DECIMAL_P: number = 373;
export const DECLARE: number = 374;
export const DEFAULT: number = 375;
export const DEFAULTS: number = 376;
export const DEFERRABLE: number = 377;
export const DEFERRED: number = 378;
export const DEFINER: number = 379;
export const DELETE_P: number = 380;
export const DELIMITER: number = 381;
export const DELIMITERS: number = 382;
export const DEPENDS: number = 383;
export const DEPTH: number = 384;
export const DESC: number = 385;
export const DETACH: number = 386;
export const DICTIONARY: number = 387;
export const DISABLE_P: number = 388;
export const DISCARD: number = 389;
export const DISTINCT: number = 390;
export const DO: number = 391;
export const DOCUMENT_P: number = 392;
export const DOMAIN_P: number = 393;
export const DOUBLE_P: number = 394;
export const DROP: number = 395;
export const EACH: number = 396;
export const ELSE: number = 397;
export const EMPTY_P: number = 398;
export const ENABLE_P: number = 399;
export const ENCODING: number = 400;
export const ENCRYPTED: number = 401;
export const END_P: number = 402;
export const ENFORCED: number = 403;
export const ENUM_P: number = 404;
export const ERROR_P: number = 405;
export const ESCAPE: number = 406;
export const EVENT: number = 407;
export const EXCEPT: number = 408;
export const EXCLUDE: number = 409;
export const EXCLUDING: number = 410;
export const EXCLUSIVE: number = 411;
export const EXECUTE: number = 412;
export const EXISTS: number = 413;
export const EXPLAIN: number = 414;
export const EXPRESSION: number = 415;
export const EXTENSION: number = 416;
export const EXTERNAL: number = 417;
export const EXTRACT: number = 418;
export const FALSE_P: number = 419;
export const FAMILY: number = 420;
export const FETCH: number = 421;
export const FILTER: number = 422;
export const FINALIZE: number = 423;
export const FIRST_P: number = 424;
export const FLOAT_P: number = 425;
export const FOLLOWING: number = 426;
export const FOR: number = 427;
export const FORCE: number = 428;
export const FOREIGN: number = 429;
export const FORMAT: number = 430;
export const FORWARD: number = 431;
export const FREEZE: number = 432;
export const FROM: number = 433;
export const FULL: number = 434;
export const FUNCTION: number = 435;
export const FUNCTIONS: number = 436;
export const GENERATED: number = 437;
export const GLOBAL: number = 438;
export const GRANT: number = 439;
export const GRANTED: number = 440;
export const GREATEST: number = 441;
export const GROUP_P: number = 442;
export const GROUPING: number = 443;
export const GROUPS: number = 444;
export const HANDLER: number = 445;
export const HAVING: number = 446;
export const HEADER_P: number = 447;
export const HOLD: number = 448;
export const HOUR_P: number = 449;
export const IDENTITY_P: number = 450;
export const IF_P: number = 451;
export const IGNORE_P: number = 452;
export const ILIKE: number = 453;
export const IMMEDIATE: number = 454;
export const IMMUTABLE: number = 455;
export const IMPLICIT_P: number = 456;
export const IMPORT_P: number = 457;
export const IN_P: number = 458;
export const INCLUDE: number = 459;
export const INCLUDING: number = 460;
export const INCREMENT: number = 461;
export const INDENT: number = 462;
export const INDEX: number = 463;
export const INDEXES: number = 464;
export const INHERIT: number = 465;
export const INHERITS: number = 466;
export const INITIALLY: number = 467;
export const INLINE_P: number = 468;
export const INNER_P: number = 469;
export const INOUT: number = 470;
export const INPUT_P: number = 471;
export const INSENSITIVE: number = 472;
export const INSERT: number = 473;
export const INSTEAD: number = 474;
export const INT_P: number = 475;
export const INTEGER: number = 476;
export const INTERSECT: number = 477;
export const INTERVAL: number = 478;
export const INTO: number = 479;
export const INVOKER: number = 480;
export const IS: number = 481;
export const ISNULL: number = 482;
export const ISOLATION: number = 483;
export const JOIN: number = 484;
export const JSON: number = 485;
export const JSON_ARRAY: number = 486;
export const JSON_ARRAYAGG: number = 487;
export const JSON_EXISTS: number = 488;
export const JSON_OBJECT: number = 489;
export const JSON_OBJECTAGG: number = 490;
export const JSON_QUERY: number = 491;
export const JSON_SCALAR: number = 492;
export const JSON_SERIALIZE: number = 493;
export const JSON_TABLE: number = 494;
export const JSON_VALUE: number = 495;
export const KEEP: number = 496;
export const KEY: number = 497;
export const KEYS: number = 498;
export const LABEL: number = 499;
export const LANGUAGE: number = 500;
export const LARGE_P: number = 501;
export const LAST_P: number = 502;
export const LATERAL_P: number = 503;
export const LEADING: number = 504;
export const LEAKPROOF: number = 505;
export const LEAST: number = 506;
export const LEFT: number = 507;
export const LEVEL: number = 508;
export const LIKE: number = 509;
export const LIMIT: number = 510;
export const LISTEN: number = 511;
export const LOAD: number = 512;
export const LOCAL: number = 513;
export const LOCALTIME: number = 514;
export const LOCALTIMESTAMP: number = 515;
export const LOCATION: number = 516;
export const LOCK_P: number = 517;
export const LOCKED: number = 518;
export const LOGGED: number = 519;
export const LSN_P: number = 520;
export const MAPPING: number = 521;
export const MATCH: number = 522;
export const MATCHED: number = 523;
export const MATERIALIZED: number = 524;
export const MAXVALUE: number = 525;
export const MERGE: number = 526;
export const MERGE_ACTION: number = 527;
export const METHOD: number = 528;
export const MINUTE_P: number = 529;
export const MINVALUE: number = 530;
export const MODE: number = 531;
export const MONTH_P: number = 532;
export const MOVE: number = 533;
export const NAME_P: number = 534;
export const NAMES: number = 535;
export const NATIONAL: number = 536;
export const NATURAL: number = 537;
export const NCHAR: number = 538;
export const NESTED: number = 539;
export const NEW: number = 540;
export const NEXT: number = 541;
export const NFC: number = 542;
export const NFD: number = 543;
export const NFKC: number = 544;
export const NFKD: number = 545;
export const NO: number = 546;
export const NONE: number = 547;
export const NORMALIZE: number = 548;
export const NORMALIZED: number = 549;
export const NOT: number = 550;
export const NOTHING: number = 551;
export const NOTIFY: number = 552;
export const NOTNULL: number = 553;
export const NOWAIT: number = 554;
export const NULL_P: number = 555;
export const NULLIF: number = 556;
export const NULLS_P: number = 557;
export const NUMERIC: number = 558;
export const OBJECT_P: number = 559;
export const OBJECTS_P: number = 560;
export const OF: number = 561;
export const OFF: number = 562;
export const OFFSET: number = 563;
export const OIDS: number = 564;
export const OLD: number = 565;
export const OMIT: number = 566;
export const ON: number = 567;
export const ONLY: number = 568;
export const OPERATOR: number = 569;
export const OPTION: number = 570;
export const OPTIONS: number = 571;
export const OR: number = 572;
export const ORDER: number = 573;
export const ORDINALITY: number = 574;
export const OTHERS: number = 575;
export const OUT_P: number = 576;
export const OUTER_P: number = 577;
export const OVER: number = 578;
export const OVERLAPS: number = 579;
export const OVERLAY: number = 580;
export const OVERRIDING: number = 581;
export const OWNED: number = 582;
export const OWNER: number = 583;
export const PARALLEL: number = 584;
export const PARAMETER: number = 585;
export const PARSER: number = 586;
export const PARTIAL: number = 587;
export const PARTITION: number = 588;
export const PASSING: number = 589;
export const PASSWORD: number = 590;
export const PATH: number = 591;
export const PERIOD: number = 592;
export const PLACING: number = 593;
export const PLAN: number = 594;
export const PLANS: number = 595;
export const POLICY: number = 596;
export const POSITION: number = 597;
export const PRECEDING: number = 598;
export const PRECISION: number = 599;
export const PRESERVE: number = 600;
export const PREPARE: number = 601;
export const PREPARED: number = 602;
export const PRIMARY: number = 603;
export const PRIOR: number = 604;
export const PRIVILEGES: number = 605;
export const PROCEDURAL: number = 606;
export const PROCEDURE: number = 607;
export const PROCEDURES: number = 608;
export const PROGRAM: number = 609;
export const PUBLICATION: number = 610;
export const QUOTE: number = 611;
export const QUOTES: number = 612;
export const RANGE: number = 613;
export const READ: number = 614;
export const REAL: number = 615;
export const REASSIGN: number = 616;
export const RECURSIVE: number = 617;
export const REF_P: number = 618;
export const REFERENCES: number = 619;
export const REFERENCING: number = 620;
export const REFRESH: number = 621;
export const REINDEX: number = 622;
export const RELATIVE_P: number = 623;
export const RELEASE: number = 624;
export const RENAME: number = 625;
export const REPACK: number = 626;
export const REPEATABLE: number = 627;
export const REPLACE: number = 628;
export const REPLICA: number = 629;
export const RESET: number = 630;
export const RESPECT_P: number = 631;
export const RESTART: number = 632;
export const RESTRICT: number = 633;
export const RETURN: number = 634;
export const RETURNING: number = 635;
export const RETURNS: number = 636;
export const REVOKE: number = 637;
export const RIGHT: number = 638;
export const ROLE: number = 639;
export const ROLLBACK: number = 640;
export const ROLLUP: number = 641;
export const ROUTINE: number = 642;
export const ROUTINES: number = 643;
export const ROW: number = 644;
export const ROWS: number = 645;
export const RULE: number = 646;
export const SAVEPOINT: number = 647;
export const SCALAR: number = 648;
export const SCHEMA: number = 649;
export const SCHEMAS: number = 650;
export const SCROLL: number = 651;
export const SEARCH: number = 652;
export const SECOND_P: number = 653;
export const SECURITY: number = 654;
export const SELECT: number = 655;
export const SEQUENCE: number = 656;
export const SEQUENCES: number = 657;
export const SERIALIZABLE: number = 658;
export const SERVER: number = 659;
export const SESSION: number = 660;
export const SESSION_USER: number = 661;
export const SET: number = 662;
export const SETS: number = 663;
export const SETOF: number = 664;
export const SHARE: number = 665;
export const SHOW: number = 666;
export const SIMILAR: number = 667;
export const SIMPLE: number = 668;
export const SKIP: number = 669;
export const SMALLINT: number = 670;
export const SNAPSHOT: number = 671;
export const SOME: number = 672;
export const SOURCE: number = 673;
export const SQL_P: number = 674;
export const STABLE: number = 675;
export const STANDALONE_P: number = 676;
export const START: number = 677;
export const STATEMENT: number = 678;
export const STATISTICS: number = 679;
export const STDIN: number = 680;
export const STDOUT: number = 681;
export const STORAGE: number = 682;
export const STORED: number = 683;
export const STRICT_P: number = 684;
export const STRING_P: number = 685;
export const STRIP_P: number = 686;
export const SUBSCRIPTION: number = 687;
export const SUBSTRING: number = 688;
export const SUPPORT: number = 689;
export const SYMMETRIC: number = 690;
export const SYSID: number = 691;
export const SYSTEM_P: number = 692;
export const SYSTEM_USER: number = 693;
export const TABLE: number = 694;
export const TABLES: number = 695;
export const TABLESAMPLE: number = 696;
export const TABLESPACE: number = 697;
export const TARGET: number = 698;
export const TEMP: number = 699;
export const TEMPLATE: number = 700;
export const TEMPORARY: number = 701;
export const TEXT_P: number = 702;
export const THEN: number = 703;
export const TIES: number = 704;
export const TIME: number = 705;
export const TIMESTAMP: number = 706;
export const TO: number = 707;
export const TRAILING: number = 708;
export const TRANSACTION: number = 709;
export const TRANSFORM: number = 710;
export const TREAT: number = 711;
export const TRIGGER: number = 712;
export const TRIM: number = 713;
export const TRUE_P: number = 714;
export const TRUNCATE: number = 715;
export const TRUSTED: number = 716;
export const TYPE_P: number = 717;
export const TYPES_P: number = 718;
export const UESCAPE: number = 719;
export const UNBOUNDED: number = 720;
export const UNCONDITIONAL: number = 721;
export const UNCOMMITTED: number = 722;
export const UNENCRYPTED: number = 723;
export const UNION: number = 724;
export const UNIQUE: number = 725;
export const UNKNOWN: number = 726;
export const UNLISTEN: number = 727;
export const UNLOGGED: number = 728;
export const UNTIL: number = 729;
export const UPDATE: number = 730;
export const USER: number = 731;
export const USING: number = 732;
export const VACUUM: number = 733;
export const VALID: number = 734;
export const VALIDATE: number = 735;
export const VALIDATOR: number = 736;
export const VALUE_P: number = 737;
export const VALUES: number = 738;
export const VARCHAR: number = 739;
export const VARIADIC: number = 740;
export const VARYING: number = 741;
export const VERBOSE: number = 742;
export const VERSION_P: number = 743;
export const VIEW: number = 744;
export const VIEWS: number = 745;
export const VIRTUAL: number = 746;
export const VOLATILE: number = 747;
export const WAIT: number = 748;
export const WHEN: number = 749;
export const WHERE: number = 750;
export const WHITESPACE_P: number = 751;
export const WINDOW: number = 752;
export const WITH: number = 753;
export const WITHIN: number = 754;
export const WITHOUT: number = 755;
export const WORK: number = 756;
export const WRAPPER: number = 757;
export const WRITE: number = 758;
export const XML_P: number = 759;
export const XMLATTRIBUTES: number = 760;
export const XMLCONCAT: number = 761;
export const XMLELEMENT: number = 762;
export const XMLEXISTS: number = 763;
export const XMLFOREST: number = 764;
export const XMLNAMESPACES: number = 765;
export const XMLPARSE: number = 766;
export const XMLPI: number = 767;
export const XMLROOT: number = 768;
export const XMLSERIALIZE: number = 769;
export const XMLTABLE: number = 770;
export const YEAR_P: number = 771;
export const YES_P: number = 772;
export const ZONE: number = 773;
export const FORMAT_LA: number = 774;
export const NOT_LA: number = 775;
export const NULLS_LA: number = 776;
export const WITH_LA: number = 777;
export const WITHOUT_LA: number = 778;
export const MODE_TYPE_NAME: number = 779;
export const MODE_PLPGSQL_EXPR: number = 780;
export const MODE_PLPGSQL_ASSIGN1: number = 781;
export const MODE_PLPGSQL_ASSIGN2: number = 782;
export const MODE_PLPGSQL_ASSIGN3: number = 783;
export const UMINUS: number = 784;

/** Value type. */
export class YYSTYPE extends Struct {
  /** Every member is the same storage. */
  $v: any = null;
  /** for integer literals */
  get ival(): number { return this.$v ?? 0; }
  set ival(v: number) { this.$v = v; }
  /** for identifiers and non-integer literals */
  get str(): Ptr { return this.$v; }
  set str(v: Ptr) { this.$v = v; }
  /** canonical spelling of keywords */
  get keyword(): Ptr { return this.$v; }
  set keyword(v: Ptr) { this.$v = v; }
  get chr(): number { return this.$v ?? 0; }
  set chr(v: number) { this.$v = v; }
  get boolean(): boolean { return this.$v ?? false; }
  set boolean(v: boolean) { this.$v = v; }
  get jtype(): JoinType { return this.$v ?? 0; }
  set jtype(v: JoinType) { this.$v = v; }
  get dbehavior(): DropBehavior { return this.$v ?? 0; }
  set dbehavior(v: DropBehavior) { this.$v = v; }
  get oncommit(): OnCommitAction { return this.$v ?? 0; }
  set oncommit(v: OnCommitAction) { this.$v = v; }
  get list(): List { return this.$v; }
  set list(v: List) { this.$v = v; }
  get node(): Node { return this.$v; }
  set node(v: Node) { this.$v = v; }
  get objtype(): ObjectType { return this.$v ?? 0; }
  set objtype(v: ObjectType) { this.$v = v; }
  get typnam(): TypeName { return this.$v; }
  set typnam(v: TypeName) { this.$v = v; }
  get fun_param(): FunctionParameter { return this.$v; }
  set fun_param(v: FunctionParameter) { this.$v = v; }
  get fun_param_mode(): FunctionParameterMode { return this.$v ?? 0; }
  set fun_param_mode(v: FunctionParameterMode) { this.$v = v; }
  get objwithargs(): ObjectWithArgs { return this.$v; }
  set objwithargs(v: ObjectWithArgs) { this.$v = v; }
  get defelt(): DefElem { return this.$v; }
  set defelt(v: DefElem) { this.$v = v; }
  get sortby(): SortBy { return this.$v; }
  set sortby(v: SortBy) { this.$v = v; }
  get windef(): WindowDef { return this.$v; }
  set windef(v: WindowDef) { this.$v = v; }
  get jexpr(): JoinExpr { return this.$v; }
  set jexpr(v: JoinExpr) { this.$v = v; }
  get ielem(): IndexElem { return this.$v; }
  set ielem(v: IndexElem) { this.$v = v; }
  get selem(): StatsElem { return this.$v; }
  set selem(v: StatsElem) { this.$v = v; }
  get alias(): Alias { return this.$v; }
  set alias(v: Alias) { this.$v = v; }
  get range(): RangeVar { return this.$v; }
  set range(v: RangeVar) { this.$v = v; }
  get into(): IntoClause { return this.$v; }
  set into(v: IntoClause) { this.$v = v; }
  get with(): WithClause { return this.$v; }
  set with(v: WithClause) { this.$v = v; }
  get infer(): InferClause { return this.$v; }
  set infer(v: InferClause) { this.$v = v; }
  get onconflict(): OnConflictClause { return this.$v; }
  set onconflict(v: OnConflictClause) { this.$v = v; }
  get aind(): A_Indices { return this.$v; }
  set aind(v: A_Indices) { this.$v = v; }
  get target(): ResTarget { return this.$v; }
  set target(v: ResTarget) { this.$v = v; }
  get privtarget(): PrivTarget { return this.$v; }
  set privtarget(v: PrivTarget) { this.$v = v; }
  get accesspriv(): AccessPriv { return this.$v; }
  set accesspriv(v: AccessPriv) { this.$v = v; }
  get importqual(): ImportQual { return this.$v; }
  set importqual(v: ImportQual) { this.$v = v; }
  get istmt(): InsertStmt { return this.$v; }
  set istmt(v: InsertStmt) { this.$v = v; }
  get vsetstmt(): VariableSetStmt { return this.$v; }
  set vsetstmt(v: VariableSetStmt) { this.$v = v; }
  get partelem(): PartitionElem { return this.$v; }
  set partelem(v: PartitionElem) { this.$v = v; }
  get partspec(): PartitionSpec { return this.$v; }
  set partspec(v: PartitionSpec) { this.$v = v; }
  get partboundspec(): PartitionBoundSpec { return this.$v; }
  set partboundspec(v: PartitionBoundSpec) { this.$v = v; }
  get rolespec(): RoleSpec { return this.$v; }
  set rolespec(v: RoleSpec) { this.$v = v; }
  get publicationobjectspec(): PublicationObjSpec { return this.$v; }
  set publicationobjectspec(v: PublicationObjSpec) { this.$v = v; }
  get publicationallobjectspec(): PublicationAllObjSpec { return this.$v; }
  set publicationallobjectspec(v: PublicationAllObjSpec) { this.$v = v; }
  get selectlimit(): SelectLimit { return this.$v; }
  set selectlimit(v: SelectLimit) { this.$v = v; }
  get setquantifier(): SetQuantifier { return this.$v ?? 0; }
  set setquantifier(v: SetQuantifier) { this.$v = v; }
  get groupclause(): GroupClause { return this.$v; }
  set groupclause(v: GroupClause) { this.$v = v; }
  get mergematch(): MergeMatchKind { return this.$v ?? 0; }
  set mergematch(v: MergeMatchKind) { this.$v = v; }
  get mergewhen(): MergeWhenClause { return this.$v; }
  set mergewhen(v: MergeWhenClause) { this.$v = v; }
  get keyactions(): KeyActions { return this.$v; }
  set keyactions(v: KeyActions) { this.$v = v; }
  get keyaction(): KeyAction { return this.$v; }
  set keyaction(v: KeyAction) { this.$v = v; }
  get retclause(): ReturningClause { return this.$v; }
  set retclause(v: ReturningClause) { this.$v = v; }
  get retoptionkind(): ReturningOptionKind { return this.$v ?? 0; }
  set retoptionkind(v: ReturningOptionKind) { this.$v = v; }
  $copy(s: any): void { this.$v = s.$v; }
  $clear(): void { this.$v = null; }
  static at(p: YYSTYPE, i: number): YYSTYPE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["$v", 0, "ptr", 0]];
}
