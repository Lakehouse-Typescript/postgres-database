import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export const PG_OAUTH_VALIDATOR_MAGIC = 539296288;
export type ValidatorValidateCB = (a0: ValidatorModuleState, a1: Ptr, a2: Ptr, a3: ValidatorModuleResult) => boolean;
export type OAuthValidatorModuleInit = () => OAuthValidatorCallbacks;
export type ValidatorStartupCB = (a0: ValidatorModuleState) => void;
export type ValidatorShutdownCB = (a0: ValidatorModuleState) => void;

export class ValidatorModuleState extends Struct {
  sversion: number = 0;
  private_data: any = null;
  $copy(s: any): void { this.sversion = s.sversion; this.private_data = s.private_data; }
  $clear(): void { this.sversion = 0; this.private_data = null; }
  static at(p: ValidatorModuleState, i: number): ValidatorModuleState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["sversion", 0, "i32", 0], ["private_data", 8, "ptr", 0]];
}

export class ValidatorModuleResult extends Struct {
  authorized: boolean = false;
  authn_id: Ptr = null;
  error_detail: Ptr = null;
  $copy(s: any): void { this.authorized = s.authorized; this.authn_id = s.authn_id; this.error_detail = s.error_detail; }
  $clear(): void { this.authorized = false; this.authn_id = null; this.error_detail = null; }
  static at(p: ValidatorModuleResult, i: number): ValidatorModuleResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["authorized", 0, "bool", 0], ["authn_id", 8, "ptr", 0], ["error_detail", 16, "ptr", 0]];
}

export class OAuthValidatorCallbacks extends Struct {
  /** must be set to PG_OAUTH_VALIDATOR_MAGIC */
  magic: number = 0;
  startup_cb: ValidatorStartupCB = null;
  shutdown_cb: ValidatorShutdownCB = null;
  validate_cb: ValidatorValidateCB = null;
  $copy(s: any): void { this.magic = s.magic; this.startup_cb = s.startup_cb; this.shutdown_cb = s.shutdown_cb; this.validate_cb = s.validate_cb; }
  $clear(): void { this.magic = 0; this.startup_cb = null; this.shutdown_cb = null; this.validate_cb = null; }
  static at(p: OAuthValidatorCallbacks, i: number): OAuthValidatorCallbacks { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["magic", 0, "u32", 0], ["startup_cb", 8, "ptr", 0], ["shutdown_cb", 16, "ptr", 0], ["validate_cb", 24, "ptr", 0]];
}
