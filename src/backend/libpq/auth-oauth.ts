// auth-oauth.c
//   Server-side implementation of the SASL OAUTHBEARER mechanism.
//
// See the following RFC for more details:
// - RFC 7628: https://datatracker.ietf.org/doc/html/rfc7628
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/libpq/auth-oauth.c
import { set_authn_id } from './auth.ts';
import { check_usermap } from './hba.ts';
import { lappend, list_free_deep } from '../nodes/list.ts';
import { escape_json } from '../utils/adt/json.ts';
import { SplitDirectoriesString } from '../utils/adt/varlena.ts';
import { errcode, errcontext_msg, errdetail, errdetail_log, errhint, errmsg } from '../utils/error/elog.ts';
import { load_external_function } from '../utils/fmgr/dfmgr.ts';
import { MyProcPort } from '../utils/init/globals.ts';
import { MyClientConnectionInfo } from '../utils/init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextRegisterResetCallback, pstrdup } from '../utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { STATUS_OK } from '../../include/c.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PG_MAX_AUTH_TOKEN_LENGTH } from '../../include/libpq/auth.ts';
import { PG_OAUTH_VALIDATOR_MAGIC, ValidatorModuleResult, ValidatorModuleState } from '../../include/libpq/oauth.ts';
import { PG_SASL_EXCHANGE_ABANDONED, PG_SASL_EXCHANGE_CONTINUE, PG_SASL_EXCHANGE_FAILURE, PG_SASL_EXCHANGE_SUCCESS, pg_be_sasl_mech } from '../../include/libpq/sasl.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { PG_VERSION_NUM } from '../../include/pg_config.ts';
import { COMMERROR } from '../../include/utils/elog.ts';
import { MemoryContextCallback } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pg_strncasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, elemAt, intPtr, memOf, memset, newBytes, offOf, ptrTo, samePtr, struct } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strchr, strcmp, strlen, strspn, strstr } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { abort } from '../../runtime/process.ts';
import type { HbaLine } from '../../include/libpq/hba.ts';
import type { Port } from '../../include/libpq/libpq-be.ts';
import type { OAuthValidatorCallbacks, OAuthValidatorModuleInit } from '../../include/libpq/oauth.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';

export const KVSEP = 1;

/** Valid states for the oauth_exchange() machine. */

export type oauth_state = number;
export const OAUTH_STATE_INIT: number = 0;
export const OAUTH_STATE_ERROR: number = 1;
export const OAUTH_STATE_ERROR_DISCOVERY: number = 2;
export const OAUTH_STATE_FINISHED: number = 3;

/** Mechanism callback state. */
export class oauth_ctx extends Struct {
  state: number = 0;
  port: Port = null;
  issuer: Ptr = null;
  scope: Ptr = null;
  $copy(s: any): void { this.state = s.state; this.port = s.port; this.issuer = s.issuer; this.scope = s.scope; }
  $clear(): void { this.state = 0; this.port = null; this.issuer = null; this.scope = null; }
  static at(p: oauth_ctx, i: number): oauth_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["state", 0, "e32", 0], ["port", 8, "ptr", 0], ["issuer", 16, "ptr", 0], ["scope", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'auth-oauth.c';

// GUC
export let oauth_validator_libraries_string: Ptr = null;
export function set_oauth_validator_libraries_string(v: Ptr): Ptr { return (oauth_validator_libraries_string = v); }

export let validator_module_state: ValidatorModuleState = null;
export function set_validator_module_state(v: ValidatorModuleState): ValidatorModuleState { return (validator_module_state = v); }

export let ValidatorCallbacks: OAuthValidatorCallbacks = null;
export function set_ValidatorCallbacks(v: OAuthValidatorCallbacks): OAuthValidatorCallbacks { return (ValidatorCallbacks = v); }

export let ValidatorMemoryContext: MemoryContextData = null;
export function set_ValidatorMemoryContext(v: MemoryContextData): MemoryContextData { return (ValidatorMemoryContext = v); }

export let ValidatorOptions: List = null;
export function set_ValidatorOptions(v: List): List { return (ValidatorOptions = v); }

export let ValidatorOptionsChecked: boolean = false;
export function set_ValidatorOptionsChecked(v: boolean): boolean { return (ValidatorOptionsChecked = v); }

// Mechanism declaration
export const pg_be_oauth_mech: pg_be_sasl_mech = struct(pg_be_sasl_mech, { get_mechanisms: oauth_get_mechanisms, init: oauth_init, exchange: oauth_exchange, max_message_length: PG_MAX_AUTH_TOKEN_LENGTH });

// Valid states for the oauth_exchange() machine.

// Mechanism callback state.

// Constants seen in an OAUTHBEARER client initial response.

// separator byte for key/value pairs

// key containing the Authorization header

// required header scheme (case-insensitive!)

/**
 * Retrieves the OAUTHBEARER mechanism list (currently a single item).
 *
 * For a full description of the API, see libpq/sasl.h.
 */
export function oauth_get_mechanisms(port: Port, buf: StringInfoData): void {
  // Only OAUTHBEARER is supported.
  appendStringInfoString(buf, $("OAUTHBEARER"));
  appendStringInfoChar(buf, 0 /* \x0 */);
}

/**
 * Initializes mechanism state and loads the configured validator module.
 *
 * For a full description of the API, see libpq/sasl.h.
 */
export function oauth_init(port: Port, selected_mech: Ptr, shadow_pass: Ptr): any {
  let ctx: oauth_ctx = null;
  const err_msg = [null] as Arr<Ptr>;
  if (strcmp(selected_mech, $("OAUTHBEARER")) !== 0) {
    throw ereport(21, $c, 115, 'oauth_init')(errcode(16908800), errmsg("client selected an invalid SASL authentication mechanism"));
  }
  // Save our memory context for later use by client API calls.
  ValidatorMemoryContext = CurrentMemoryContext;
  ctx = new oauth_ctx();
  ctx.state = OAUTH_STATE_INIT;
  ctx.port = port;
  ctx.issuer = port.hba.oauth_issuer;
  ctx.scope = port.hba.oauth_scope;
  // The allowlist is otherwise only enforced when pg_hba.conf is parsed. If
  // a change to oauth_validator_libraries caused the last reload to fail,
  // we're still using the old HBA lines, and their validator may no longer
  // be permitted. Check again before loading it. The details go to the
  // server log only; the client just sees the usual authentication failure.
  if (!check_oauth_validator(port.hba, COMMERROR, err_msg)) {
    throw ereport(21, $c, 139, 'oauth_init')(errcode(514), errmsg("OAuth bearer authentication failed for user \"%s\"", port.user_name));
  }
  load_validator_library(port.hba.oauth_validator);
  return ctx;
}

/**
 * Implements the OAUTHBEARER SASL exchange (RFC 7628, Sec. 3.2). This pulls
 * apart the client initial response and validates the Bearer token. It also
 * handles the dummy error response for a failed handshake, as described in
 * Sec. 3.2.3.
 *
 * For a full description of the API, see libpq/sasl.h.
 */
export function oauth_exchange(opaq: any, input: Ptr, inputlen: number, output: Arr<Ptr>, outputlen: Arr<number>, logdetail: Arr<Ptr>): number {
  let input_copy: Ptr = null;
  const p = [null] as Arr<Ptr>;
  let cbind_flag: number = 0;
  let auth: Ptr = null;
  let status: number = 0;
  const ctx: oauth_ctx = opaq;
  output[0] = null;
  outputlen[0] = -1;
  // If the client didn't include an "Initial Client Response" in the
  // SASLInitialResponse message, send an empty challenge, to which the
  // client will respond with the same data that usually comes in the
  // Initial Client Response.
  if (input === null) {
    output[0] = pstrdup($(""));
    outputlen[0] = 0;
    return PG_SASL_EXCHANGE_CONTINUE;
  }
  // Check that the input length agrees with the string length of the input.
  if (inputlen === 0) {
    throw ereport(21, $c, 191, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("The message is empty."));
  }
  if (inputlen !== strlen(input)) {
    throw ereport(21, $c, 196, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message length does not match input length."));
  }
  switch (ctx.state) {
    case OAUTH_STATE_INIT:
      // Handle this case below.
      break;
    case OAUTH_STATE_ERROR:
    case OAUTH_STATE_ERROR_DISCOVERY:
      // Only one response is valid for the client during authentication
      // failure: a single kvsep.
      if (inputlen !== 1 || input.$m.i8[input.$o] !== KVSEP) {
        throw ereport(21, $c, 215, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Client did not send a kvsep response."));
      }
      // The (failed) handshake is now complete. Don't report discovery
      // requests in the server log unless the log level is high enough.
      if (ctx.state === OAUTH_STATE_ERROR_DISCOVERY) {
        ereport(14, $c, 226, 'oauth_exchange')?.(errmsg("OAuth issuer discovery requested"));
        ctx.state = OAUTH_STATE_FINISHED;
        return PG_SASL_EXCHANGE_ABANDONED;
      }
      // We're not in discovery, so this is just a normal auth failure.
      ctx.state = OAUTH_STATE_FINISHED;
      return PG_SASL_EXCHANGE_FAILURE;
    default:
      throw elog(21, $c, 237, 'oauth_exchange')("invalid OAUTHBEARER exchange state");
      return PG_SASL_EXCHANGE_FAILURE;
  }
  // Handle the client's initial message.
  p[0] = input_copy = pstrdup(input);
  // OAUTHBEARER does not currently define a channel binding (so there is no
  // OAUTHBEARER-PLUS, and we do not accept a 'p' specifier). We accept a
  // 'y' specifier purely for the remote chance that a future specification
  // could define one; then future clients can still interoperate with this
  // server implementation. 'n' is the expected case.
  cbind_flag = p[0].$i8(0);
  switch (cbind_flag) {
    case 112 /* 'p' */:
      throw ereport(21, $c, 255, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("The server does not support channel binding for OAuth, but the client message includes channel binding data."));
      break;
    case 121 /* 'y' */: // fall through
    case 110 /* 'n' */:
      p[0] = p[0].$add(1);
      if (p[0].$i8(0) !== 44 /* ',' */) {
        throw ereport(21, $c, 265, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Comma expected, but found character \"%s\".", sanitize_char(p[0].$i8(0))));
      }
      p[0] = p[0].$add(1);
      break;
    default:
      throw ereport(21, $c, 274, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Unexpected channel-binding flag \"%s\".", sanitize_char(cbind_flag)));
  }
  // Forbid optional authzid (authorization identity).  We don't support it.
  if (p[0].$i8(0) === 97 /* 'a' */) {
    throw ereport(21, $c, 285, 'oauth_exchange')(errcode(1088), errmsg("client uses authorization identity, but it is not supported"));
  }
  if (p[0].$i8(0) !== 44 /* ',' */) {
    throw ereport(21, $c, 289, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Unexpected attribute \"%s\" in client-first-message.", sanitize_char(p[0].$i8(0))));
  }
  p[0] = p[0].$add(1);
  // All remaining fields are separated by the RFC's kvsep (\x01).
  if (p[0].$i8(0) !== KVSEP) {
    throw ereport(21, $c, 298, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Key-value separator expected, but found character \"%s\".", sanitize_char(p[0].$i8(0))));
  }
  p[0] = p[0].$add(1);
  auth = parse_kvpairs_for_auth(p);
  if (auth === null) {
    throw ereport(21, $c, 307, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message does not contain an auth value."));
  }
  // We should be at the end of our message.
  if (p[0].$i8(0)) {
    throw ereport(21, $c, 314, 'oauth_exchange')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message contains additional data after the final terminator."));
  }
  // Make sure all custom HBA options are understood by the validator before
  // continuing, since we couldn't check them during server start/reload.
  if (!check_validator_hba_options(ctx.port, logdetail)) {
    ctx.state = OAUTH_STATE_FINISHED;
    return PG_SASL_EXCHANGE_FAILURE;
  }
  if (auth.$m.i8[auth.$o] === 0 /* \x0 */) {
    // An empty auth value represents a discovery request; the client
    // expects it to fail.  Skip validation entirely and move directly to
    // the error response.
    generate_error_response(ctx, output, outputlen);
    ctx.state = OAUTH_STATE_ERROR_DISCOVERY;
    status = PG_SASL_EXCHANGE_CONTINUE;
  } else if (!validate(ctx.port, auth, logdetail)) {
    generate_error_response(ctx, output, outputlen);
    ctx.state = OAUTH_STATE_ERROR;
    status = PG_SASL_EXCHANGE_CONTINUE;
  } else {
    ctx.state = OAUTH_STATE_FINISHED;
    status = PG_SASL_EXCHANGE_SUCCESS;
  }
  // Don't let extra copies of the bearer token hang around.
  memset(input_copy, 0, inputlen);
  return status;
}

/**
 * Convert an arbitrary byte to printable form.  For error messages.
 *
 * If it's a printable ASCII character, print it as a single character.
 * otherwise, print it in hex.
 *
 * The returned pointer points to a static buffer.
 */
let sanitize_char$buf: Ptr = newBytes(5);

export function sanitize_char(c: number): Ptr {
  if (c >= 0x21 && c <= 0x7e) {
    pg_snprintf(sanitize_char$buf, 5, "'%c'", c);
  } else {
    pg_snprintf(sanitize_char$buf, 5, "0x%02x", c & 0xff);
  }
  return sanitize_char$buf;
}

/**
 * Performs syntactic validation of a key and value from the initial client
 * response. (Semantic validation of interesting values must be performed
 * later.)
 */
let validate_kvpair$key_allowed_set: Ptr = $("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ");

export function validate_kvpair(key: Ptr, val_in: Ptr): void {
  let val$ = memOf(val_in), val = offOf(val_in);
  // From Sec 3.1:
  //     key            = 1*(ALPHA)
  let span: number = 0;
  if (key.$m.i8[key.$o] === 0) {
    throw ereport(21, $c, 399, 'validate_kvpair')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message contains an empty key name."));
  }
  span = strspn(key, validate_kvpair$key_allowed_set);
  if (key.$m.i8[key.$o + span] !== 0 /* \x0 */) {
    throw ereport(21, $c, 406, 'validate_kvpair')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message contains an invalid key name."));
  }
  // From Sec 3.1:
  //     value          = *(VCHAR / SP / HTAB / CR / LF )
  //
  // The VCHAR (visible character) class is large; a loop is more
  // straightforward than strspn().
  for (; val$.i8[val]; ptrTo(val$, ++val)) {
    if (0x21 <= val$.i8[val] && val$.i8[val] <= 0x7e) {
      continue;
    }
    // VCHAR
    switch (val$.i8[val]) {
      case 32 /* ' ' */:
      case 9 /* \x9 */:
      case 13 /* \xd */:
      case 10 /* \xa */:
        continue;
      // SP, HTAB, CR, LF
      default:
        throw ereport(21, $c, 432, 'validate_kvpair')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message contains an invalid value."));
    }
  }
}

/**
 * Consumes all kvpairs in an OAUTHBEARER exchange message. If the "auth" key is
 * found, its value is returned.
 */
export function parse_kvpairs_for_auth(input: Arr<Ptr>): Ptr {
  let pos: Ptr = input[0];
  let auth: Ptr = null;
  // The relevant ABNF, from Sec. 3.1:
  //
  //     kvsep          = %x01
  //     key            = 1*(ALPHA)
  //     value          = *(VCHAR / SP / HTAB / CR / LF )
  //     kvpair         = key "=" value kvsep
  //   ;;gs2-header     = See RFC 5801
  //     client-resp    = (gs2-header kvsep *kvpair kvsep) / kvsep
  //
  // By the time we reach this code, the gs2-header and initial kvsep have
  // already been validated. We start at the beginning of the first kvpair.
  while (pos.$m.i8[pos.$o]) {
    let end: Ptr = null;
    let sep: Ptr = null;
    let key: Ptr = null;
    let value: Ptr = null;
    // Find the end of this kvpair. Note that input is null-terminated by
    // the SASL code, so the strchr() is bounded.
    end = strchr(pos, KVSEP);
    if (end === null) {
      throw ereport(21, $c, 477, 'parse_kvpairs_for_auth')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message contains an unterminated key/value pair."));
    }
    end.$m.i8[end.$o] = 0 /* \x0 */;
    if (samePtr(pos, end)) {
      // Empty kvpair, signifying the end of the list.
      input[0] = pos.$add(1);
      return auth;
    }
    // Find the end of the key name.
    sep = strchr(pos, 61 /* '=' */);
    if (sep === null) {
      throw ereport(21, $c, 495, 'parse_kvpairs_for_auth')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message contains a key without a value."));
    }
    sep.$m.i8[sep.$o] = 0 /* \x0 */;
    // Both key and value are now safely terminated.
    key = pos;
    value = sep.$add(1);
    validate_kvpair(key, value);
    if (strcmp(key, $("auth")) === 0) {
      if (auth) {
        throw ereport(21, $c, 509, 'parse_kvpairs_for_auth')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message contains multiple auth values."));
      }
      auth = value;
    }
    // The RFC also defines the host and port keys, but they are not
    // required for OAUTHBEARER and we do not use them. Also, per Sec.
    // 3.1, any key/value pairs we don't recognize must be ignored.
    // Move to the next pair.
    pos = end.$add(1);
  }
  throw ereport(21, $c, 529, 'parse_kvpairs_for_auth')(errcode(16908800), errmsg("malformed OAUTHBEARER message"), errdetail("Message did not contain a final terminator."));
  abort();
  return null;
}

/**
 * Builds the JSON response for failed authentication (RFC 7628, Sec. 3.2.2).
 * This contains the required scopes for entry and a pointer to the OAuth/OpenID
 * discovery document, which the client may use to conduct its OAuth flow.
 */
export function generate_error_response(ctx: oauth_ctx, output: Arr<Ptr>, outputlen: Arr<number>): void {
  // The admin needs to set an issuer and scope for OAuth to work. There's
  // not really a way to hide this from the user, either, because we can't
  // choose a "default" issuer, so be honest in the failure message. (In
  // practice such configurations are rejected during HBA parsing.)
  if (ctx.issuer === null || ctx.scope === null) {
    throw ereport(22, $c, 556, 'generate_error_response')(errcode(2600), errmsg("OAuth is not properly configured for this user"), errdetail_log("The options \"issuer\" and \"scope\" must be set in pg_hba.conf."));
  }
  const issuer = new StringInfoData();
  // Build a default .well-known URI based on our issuer, unless the HBA has
  // already provided one.
  initStringInfo(issuer);
  appendStringInfoString(issuer, ctx.issuer);
  if (strstr(ctx.issuer, $("/.well-known/")) === null) {
    appendStringInfoString(issuer, $("/.well-known/openid-configuration"));
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Escaping the string here is belt-and-suspenders defensive programming
  // since escapable characters aren't valid in either the issuer URI or the
  // scope list, but the HBA doesn't enforce that yet.
  appendStringInfoString(buf, $("{ \"status\": \"invalid_token\", "));
  appendStringInfoString(buf, $("\"openid-configuration\": "));
  escape_json(buf, issuer.data);
  pfree(issuer.data);
  appendStringInfoString(buf, $(", \"scope\": "));
  escape_json(buf, ctx.scope);
  appendStringInfoString(buf, $(" }"));
  output[0] = buf.data;
  outputlen[0] = buf.len;
}

/**
 * Validates the provided Authorization header and returns the token from
 * within it. NULL is returned on validation failure.
 *
 * Only Bearer tokens are accepted. The ABNF is defined in RFC 6750, Sec.
 * 2.1:
 *
 *      b64token    = 1*( ALPHA / DIGIT /
 *                        "-" / "." / "_" / "~" / "+" / "/" ) *"="
 *      credentials = "Bearer" 1*SP b64token
 *
 * The "credentials" construction is what we receive in our auth value.
 *
 * Since that spec is subordinate to HTTP (i.e. the HTTP Authorization
 * header format; RFC 9110 Sec. 11), the "Bearer" scheme string must be
 * compared case-insensitively. (This is not mentioned in RFC 6750, but the
 * OAUTHBEARER spec points it out: RFC 7628 Sec. 4.)
 *
 * Invalid formats are technically a protocol violation, but we shouldn't
 * reflect any information about the sensitive Bearer token back to the
 * client; log at COMMERROR instead.
 */
let validate_token_format$b64token_allowed_set: Ptr = $("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~+/");

export function validate_token_format(header: Ptr): Ptr {
  let $tmp: Ptr;
  let span: number = 0;
  let token$: Mem = null, token = 0;
  // Missing auth headers should be handled by the caller.
  // Empty auth (discovery) should be handled before calling validate().
  if (pg_strncasecmp(header, $("Bearer "), strlen($("Bearer ")))) {
    ereport(16, $c, 631, 'validate_token_format')?.(errcode(16908800), errmsg("malformed OAuth bearer token"), errdetail_log("Client response indicated a non-Bearer authentication scheme."));
    return null;
  }
  // Pull the bearer token out of the auth value.
  token$ = memOf($tmp = header.$add(strlen($("Bearer ")))), token = offOf($tmp);
  // Swallow any additional spaces.
  while (token$.i8[token] === 32 /* ' ' */) {
    token++;
  }
  // Tokens must not be empty.
  if (token$.i8[token] === 0) {
    ereport(16, $c, 648, 'validate_token_format')?.(errcode(16908800), errmsg("malformed OAuth bearer token"), errdetail_log("Bearer token is empty."));
    return null;
  }
  // Make sure the token contains only allowed characters. Tokens may end
  // with any number of '=' characters.
  span = strspn(ptrTo(token$, token), validate_token_format$b64token_allowed_set);
  while (token$.i8[token + span] === 61 /* '=' */) {
    span++;
  }
  if (token$.i8[token + span] !== 0 /* \x0 */) {
    // This error message could be more helpful by printing the
    // problematic character(s), but that'd be a bit like printing a piece
    // of someone's password into the logs.
    ereport(16, $c, 670, 'validate_token_format')?.(errcode(16908800), errmsg("malformed OAuth bearer token"), errdetail_log("Bearer token is not in the correct format."));
    return null;
  }
  return ptrTo(token$, token);
}

/**
 * Checks that the "auth" kvpair in the client response contains a syntactically
 * valid Bearer token, then passes it along to the loaded validator module for
 * authorization. Returns true if validation succeeds.
 */
export function validate(port: Port, auth: Ptr, logdetail: Arr<Ptr>): boolean {
  let map_status: number = 0;
  let ret: ValidatorModuleResult = null;
  let token: Ptr = null;
  let status: boolean = false;
  cleanup: {
    // Ensure that we have a correct token to validate
    if ((token = validate_token_format(auth)) === null) {
      return false;
    }
    // Ensure that we have a validation library loaded, this should always be
    // the case and an error here is indicative of a bug.
    if (ValidatorCallbacks === null || ValidatorCallbacks.validate_cb === null) {
      throw ereport(22, $c, 702, 'validate')(errcode(2600), errmsg("validation of OAuth token requested without a validator loaded"));
    }
    // Call the validation function from the validator module
    ret = new ValidatorModuleResult();
    if (!ValidatorCallbacks.validate_cb(validator_module_state, token, port.user_name, ret)) {
      ereport(19, $c, 711, 'validate')?.(errcode(2600), errmsg("internal error in OAuth validator module"), ret.error_detail ? errdetail_log("%s", ret.error_detail) : 0);
      logdetail[0] = ret.error_detail;
      return false;
    }
    // Log any authentication results even if the token isn't authorized; it
    // might be useful for auditing or troubleshooting.
    if (ret.authn_id) {
      set_authn_id(port, ret.authn_id);
    }
    if (!ret.authorized) {
      if (ret.error_detail) {
        logdetail[0] = ret.error_detail;
      } else {
        logdetail[0] = $("Validator failed to authorize the provided token.");
      }
      status = false;
      break cleanup;
    }
    if (port.hba.oauth_skip_usermap) {
      // If the validator is our authorization authority, we're done.
      // Authentication may or may not have been performed depending on the
      // validator implementation; all that matters is that the validator
      // says the user can log in with the target role.
      status = true;
      break cleanup;
    }
    // Make sure the validator authenticated the user.
    if (ret.authn_id === null || ret.authn_id.$i8(0) === 0 /* \x0 */) {
      logdetail[0] = $("Validator provided no identity.");
      status = false;
      break cleanup;
    }
    // Finally, check the user map.
    map_status = check_usermap(port.hba.usermap, port.user_name, MyClientConnectionInfo.authn_id, false);
    status = map_status === STATUS_OK;
  }
  // Clear and free the validation result from the validator module once
  // we're done with it.
  if (ret.authn_id !== null) {
    pfree(ret.authn_id);
  }
  pfree(ret);
  return status;
}

/**
 * load_validator_library
 *
 * Load the configured validator library in order to perform token validation.
 * There is no built-in fallback since validation is implementation specific. If
 * no validator library is configured, or if it fails to load, then error out
 * since token validation won't be possible.
 */
export function load_validator_library(libname: Ptr): void {
  let validator_init: OAuthValidatorModuleInit = null;
  let mcb: MemoryContextCallback = null;
  // The presence, and validity, of libname has already been established by
  // check_oauth_validator so we don't need to perform more than Assert
  // level checking here.
  validator_init = load_external_function(libname, $("_PG_oauth_validator_module_init"), false, null);
  // The validator init function is required since it will set the callbacks
  // for the validator library.
  if (validator_init === null) {
    throw ereport(21, $c, 807, 'load_validator_library')(errmsg("OAuth validator module \"%s\" must define the symbol \"%s\"", libname, "_PG_oauth_validator_module_init"));
  }
  ValidatorCallbacks = validator_init();
  // Check the magic number, to protect against break-glass scenarios where
  // the ABI must change within a major version. load_external_function()
  // already checks for compatibility across major versions.
  if (ValidatorCallbacks.magic !== PG_OAUTH_VALIDATOR_MAGIC) {
    throw ereport(21, $c, 820, 'load_validator_library')(errmsg("OAuth validator module \"%s\": magic number mismatch", libname), errdetail("Server has magic number 0x%08X, module has 0x%08X.", 0x20250220, ValidatorCallbacks.magic));
  }
  // Make sure all required callbacks are present in the ValidatorCallbacks
  // structure. Right now only the validation callback is required.
  if (ValidatorCallbacks.validate_cb === null) {
    throw ereport(21, $c, 831, 'load_validator_library')(errmsg("OAuth validator module \"%s\" must provide a \"%s\" callback", libname, "validate_cb"));
  }
  // Allocate memory for validator library private state data
  validator_module_state = new ValidatorModuleState();
  validator_module_state.sversion = PG_VERSION_NUM;
  if (ValidatorCallbacks.startup_cb !== null) {
    ValidatorCallbacks.startup_cb(validator_module_state);
  }
  // Shut down the library before cleaning up its state.
  mcb = new MemoryContextCallback();
  mcb.func = shutdown_validator_library;
  MemoryContextRegisterResetCallback(CurrentMemoryContext, mcb);
}

/**
 * Call the validator module's shutdown callback, if one is provided. This is
 * invoked during memory context reset.
 */
export function shutdown_validator_library(arg: any): void {
  if (ValidatorCallbacks.shutdown_cb !== null) {
    ValidatorCallbacks.shutdown_cb(validator_module_state);
  }
  // The backing memory for this is about to disappear.
  ValidatorOptions = null;
}

/**
 * Ensure an OAuth validator named in the HBA is permitted by the configuration.
 *
 * If the validator is currently unset and exactly one library is declared in
 * oauth_validator_libraries, then that library will be used as the validator.
 * Otherwise the name must be present in the list of oauth_validator_libraries.
 */
export function check_oauth_validator(hbaline: HbaLine, elevel: number, err_msg: Arr<Ptr>): boolean {
  let line_num: number = 0;
  let file_name: Ptr = null;
  let rawstring: Ptr = null;
  let elemlist = [null] as Arr<List>;
  done: {
    line_num = hbaline.linenumber;
    file_name = hbaline.sourcefile;
    elemlist[0] = null;
    err_msg[0] = null;
    // SplitDirectoriesString needs a modifiable copy
    rawstring = pstrdup(oauth_validator_libraries_string);
    if (!SplitDirectoriesString(rawstring, 44 /* ',' */, elemlist)) {
      // syntax error in list
      ereport(elevel, $c, 887, 'check_oauth_validator')?.(errcode(22), errmsg("invalid list syntax in parameter \"%s\"", "oauth_validator_libraries"));
      err_msg[0] = psprintf("invalid list syntax in parameter \"%s\"", "oauth_validator_libraries");
      break done;
    }
    if (elemlist[0] === null) {
      ereport(elevel, $c, 898, 'check_oauth_validator')?.(errcode(22), errmsg("parameter \"%s\" must be set for authentication method \"%s\"", "oauth_validator_libraries", "oauth"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("parameter \"%s\" must be set for authentication method \"%s\"", "oauth_validator_libraries", "oauth");
      break done;
    }
    {
      let allowed: Ptr = null;
      let allowed__outerloop: Ptr = intPtr(1);
      for (; allowed__outerloop; allowed__outerloop = null) {
        for (let allowed__state = { l: elemlist[0], i: 0 } as ForEachState; allowed__state.l !== null && allowed__state.i < allowed__state.l.length && (allowed = ListCell.at(allowed__state.l.elements, allowed__state.i).ptr_value, true); allowed__state.i++) {
          if (allowed.$m.i8[allowed.$o] === 0 /* \x0 */) {
            ereport(elevel, $c, 913, 'check_oauth_validator')?.(errcode(22), errmsg("invalid list syntax in parameter \"%s\"", "oauth_validator_libraries"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
            err_msg[0] = psprintf("invalid list syntax in parameter \"%s\"", "oauth_validator_libraries");
            break done;
          }
        }
      }
    }
    if (hbaline.oauth_validator === null) {
      if (elemlist[0].length === 1) {
        hbaline.oauth_validator = pstrdup(list_nth_cell(elemlist[0], 0).ptr_value);
        break done;
      }
      ereport(elevel, $c, 933, 'check_oauth_validator')?.(errcode(22), errmsg("authentication method \"oauth\" requires option \"validator\" to be set when \"%s\" contains multiple options", "oauth_validator_libraries"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication method \"oauth\" requires option \"validator\" to be set when \"%s\" contains multiple options", "oauth_validator_libraries");
      break done;
    }
    {
      let allowed: Ptr = null;
      let allowed__outerloop: Ptr = intPtr(1);
      for (; allowed__outerloop; allowed__outerloop = null) {
        for (let allowed__state = { l: elemlist[0], i: 0 } as ForEachState; allowed__state.l !== null && allowed__state.i < allowed__state.l.length && (allowed = ListCell.at(allowed__state.l.elements, allowed__state.i).ptr_value, true); allowed__state.i++) {
          if (strcmp(allowed, hbaline.oauth_validator) === 0) {
            break done;
          }
        }
      }
    }
    ereport(elevel, $c, 950, 'check_oauth_validator')?.(errcode(50856066), errmsg("validator \"%s\" is not permitted by \"%s\"", hbaline.oauth_validator, "oauth_validator_libraries"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = psprintf("validator \"%s\" is not permitted by \"%s\"", hbaline.oauth_validator, "oauth_validator_libraries");
  }
  list_free_deep(elemlist[0]);
  pfree(rawstring);
  return err_msg[0] === null;
}

// Client APIs for validator implementations
//
// Since we're currently not threaded, we only allow one validator in the
// process at a time. So we can make use of globals for now instead of looking
// up information using the state pointer. We probably shouldn't assume that the
// module hasn't temporarily changed memory contexts on us, though; functions
// here should defensively use an appropriate context when making global
// allocations.

/**
 * Adds to the list of allowed validator.* HBA options. Used during the
 * startup_cb.
 */
export function RegisterOAuthHBAOptions(state_: ValidatorModuleState, num: number, opts: Arr<Ptr>): void {
  let oldcontext: MemoryContextData = null;
  if (state_ === null) {
    return;
  }
  oldcontext = MemoryContextSwitchTo(ValidatorMemoryContext);
  for (let i: number = 0; i < num; i++) {
    if (!valid_oauth_hba_option_name(opts[i])) {
      // The user can't set this option in the HBA, so GetOAuthHBAOption
      // would always return NULL.
      ereport(19, $c, 1003, 'RegisterOAuthHBAOptions')?.(errmsg("HBA option name \"%s\" is invalid and will be ignored", opts[i]), errcontext_msg("validator module \"%s\", in call to %s", MyProcPort.hba.oauth_validator, "RegisterOAuthHBAOptions"));
      // translator: the second %s is a function name
      continue;
    }
    ValidatorOptions = lappend(ValidatorOptions, pstrdup(opts[i]));
  }
  MemoryContextSwitchTo(oldcontext);
  // Wait to validate the HBA against the registered options until later
  // (see check_validator_hba_options()).
  //
  // Delaying allows the validator to make multiple registration calls, to
  // append to the list; it lets us make the check in a place where we can
  // report the error without leaking details to the client; and it avoids
  // exporting the order of operations between HBA matching and the
  // startup_cb call as an API guarantee. (The last issue may become
  // relevant with a threaded model.)
}

/**
 * Restrict the names available to custom HBA options, so that we don't
 * accidentally prevent future syntax extensions to HBA files.
 */
let valid_oauth_hba_option_name$name_allowed_set: Ptr = $("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-");

export function valid_oauth_hba_option_name(name: Ptr): boolean {
  // This list is not incredibly principled, since the goal is just to bound
  // compatibility guarantees for our HBA parser. Alphanumerics seem
  // obviously fine, and it's difficult to argue against the punctuation
  // that's already included in some HBA option names and identifiers.
  let span: number = 0;
  if (name.$m.i8[name.$o] === 0) {
    return false;
  }
  span = strspn(name, valid_oauth_hba_option_name$name_allowed_set);
  return name.$m.i8[name.$o + span] === 0 /* \x0 */;
}

/**
 * Verifies that all validator.* HBA options specified by the user were actually
 * registered by the validator library in use.
 */
export function check_validator_hba_options(port: Port, logdetail: Arr<Ptr>): boolean {
  const hba: HbaLine = port.hba;
  {
    let key: Ptr = null;
    let key__outerloop: Ptr = intPtr(1);
    for (; key__outerloop; key__outerloop = null) {
      for (let key__state = { l: hba.oauth_opt_keys, i: 0 } as ForEachState; key__state.l !== null && key__state.i < key__state.l.length && (key = ListCell.at(key__state.l.elements, key__state.i).ptr_value, true); key__state.i++) {
        let found: boolean = false;
        // O(n^2) shouldn't be a problem here in practice.
        {
          let optname: Ptr = null;
          let optname__outerloop: Ptr = intPtr(1);
          for (; optname__outerloop; optname__outerloop = null) {
            for (let optname__state = { l: ValidatorOptions, i: 0 } as ForEachState; optname__state.l !== null && optname__state.i < optname__state.l.length && (optname = ListCell.at(optname__state.l.elements, optname__state.i).ptr_value, true); optname__state.i++) {
              if (strcmp(key, optname) === 0) {
                found = true;
                break;
              }
            }
          }
        }
        if (!found) {
          // Unknown option name. Mirror the error messages in hba.c here,
          // keeping in mind that the original "validator." prefix was
          // stripped from the key during parsing.
          //
          // Since this is affecting live connections, which is unusual for
          // HBA, be noisy with a WARNING. (Warnings aren't sent to clients
          // prior to successful authentication, so this won't disclose the
          // server config.) It'll duplicate some of the information in the
          // logdetail, but that should make it hard to miss the connection
          // between the two.
          const name: Ptr = psprintf("validator.%s", key);
          logdetail[0] = psprintf("unrecognized authentication option name: \"%s\"", name);
          ereport(19, $c, 1099, 'check_validator_hba_options')?.(errcode(22), errmsg("unrecognized authentication option name: \"%s\"", name), errdetail("The installed validator module (\"%s\") did not define an option named \"%s\".", hba.oauth_validator, key), errhint("All OAuth connections matching this line will fail. Correct the option and reload the server configuration."), errcontext_msg("line %d of configuration file \"%s\"", hba.linenumber, hba.sourcefile));
          // translator: the first %s is the name of the module
          return false;
        }
      }
    }
  }
  ValidatorOptionsChecked = true; // unfetter GetOAuthHBAOption()
  return true;
}

/**
 * Retrieves the setting for a validator.* HBA option, or NULL if not found.
 * This may only be used during the validate_cb and shutdown_cb.
 */
export function GetOAuthHBAOption(state_: ValidatorModuleState, optname: Ptr): Ptr {
  const hba: HbaLine = MyProcPort.hba;
  let lc_k: ListCell = null;
  let lc_v: ListCell = null;
  let ret: Ptr = null;
  if (!ValidatorOptionsChecked) {
    // Prevent the startup_cb from retrieving HBA options that it has just
    // registered. This probably seems strange -- why refuse to hand out
    // information we already know? -- but this lets us reserve the
    // ability to perform the startup_cb call earlier, before we know
    // which HBA line is matched by a connection, without breaking this
    // API.
    return null;
  }
  if (state_ === null || hba === null) {
    return null;
  }
  for (let lc_k__state = { l1: hba.oauth_opt_keys, l2: hba.oauth_opt_vals, i: 0 } as ForBothState; (lc_k = lc_k__state.l1 !== null && lc_k__state.i < lc_k__state.l1.length ? ListCell.at(lc_k__state.l1.elements, lc_k__state.i) : null, lc_v = lc_k__state.l2 !== null && lc_k__state.i < lc_k__state.l2.length ? ListCell.at(lc_k__state.l2.elements, lc_k__state.i) : null, lc_k !== null && lc_v !== null); lc_k__state.i++) {
    const key: Ptr = lc_k.ptr_value;
    const val: Ptr = lc_v.ptr_value;
    if (strcmp(key, optname) === 0) {
      // Don't return yet -- when regular HBA options are specified more
      // than once, the last one wins. Do the same for these options.
      ret = val;
    }
  }
  return ret;
}
