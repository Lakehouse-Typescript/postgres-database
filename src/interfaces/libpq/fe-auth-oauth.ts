// fe-auth-oauth.c
//    The front-end (client) implementation of OAuth/OIDC authentication
//    using the SASL OAUTHBEARER mechanism.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-auth-oauth.c
import { freeJsonLexContext, json_errdetail, makeJsonLexContextCstringLen, pg_parse_json, setJsonLexContextOwnsTokens } from '../../common/jsonapi.ts';
import { pg_encoding_verifymbstr } from '../../common/wchar.ts';
import { JSON_OUT_OF_MEMORY, JSON_SEM_ACTION_FAILED, JSON_SUCCESS, JSON_TOKEN_STRING, JsonSemAction } from '../../include/common/jsonapi.ts';
import { FE_OAUTH_BEARER_SENT, FE_OAUTH_INIT, FE_OAUTH_REQUESTING_TOKEN, FE_OAUTH_SERVER_ERROR, fe_oauth_state } from '../../include/interfaces/libpq/fe-auth-oauth.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { PG_UTF8 } from '../../include/mb/pg_wchar.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { PQauthDataHook } from './fe-auth.ts';
import { SASL_ASYNC, SASL_CONTINUE, SASL_FAILED, pg_fe_sasl_mech } from './fe-auth-sasl.ts';
import { libpq_append_conn_error } from './fe-misc.ts';
import { PGRES_POLLING_FAILED, PGRES_POLLING_OK, PGoauthBearerRequestV2, PQAUTHDATA_OAUTH_BEARER_TOKEN, PQAUTHDATA_OAUTH_BEARER_TOKEN_V2 } from './libpq-fe.ts';
import { OAUTHDEBUG_UNSAFE_HTTP } from './oauth-debug.ts';
import { oauth_parse_debug_flags } from './oauth-debug.inline.ts';
import { appendPQExpBuffer, appendPQExpBufferChar, appendPQExpBufferStr, initPQExpBuffer, termPQExpBuffer } from './pqexpbuffer.ts';
import { pg_strncasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, addrOf, elemAt, fieldBox, intPtr, memOf, memmove, memset, offOf, ptrTo, samePtr, sizeof, struct } from '../../runtime/c.ts';
import { free, strchr, strcmp, strdup, strlen, strncmp, strpbrk, strstr } from '../../runtime/libc.ts';
import { abort } from '../../runtime/process.ts';
import { pg_fprintf, stderr } from '../../runtime/stdio.ts';
import type { JsonLexContext, JsonParseErrorType, JsonTokenType } from '../../include/common/jsonapi.ts';
import type { SASLStatus } from './fe-auth-sasl.ts';
import type { PostgresPollingStatusType } from './libpq-fe.ts';
import type { PGconn } from './libpq-int.ts';

export const MAX_SASL_NESTING_LEVEL = 8;

export class json_ctx extends Struct {
  /** any non-NULL value stops all processing */
  errmsg: Ptr = null;
  /** backing memory for errmsg */
  errbuf: PQExpBufferData = new PQExpBufferData();
  /** nesting level (zero is the top) */
  nested: number = 0;
  /** points to a static allocation */
  target_field_name: Ptr = null;
  /** see below */
  target_field: Arr<Ptr> = null;
  status$v: Ptr = null;
  status$p: Arr<Ptr> = null;
  get status(): Ptr { const p = this.status$p; return p === null ? this.status$v : p[0]; }
  set status(v: Ptr) { const p = this.status$p; if (p === null) this.status$v = v; else p[0] = v; }
  get status$(): Arr<Ptr> { return (this.status$p ??= fieldBox(this.status$v, "ptr")); }
  scope$v: Ptr = null;
  scope$p: Arr<Ptr> = null;
  get scope(): Ptr { const p = this.scope$p; return p === null ? this.scope$v : p[0]; }
  set scope(v: Ptr) { const p = this.scope$p; if (p === null) this.scope$v = v; else p[0] = v; }
  get scope$(): Arr<Ptr> { return (this.scope$p ??= fieldBox(this.scope$v, "ptr")); }
  discovery_uri$v: Ptr = null;
  discovery_uri$p: Arr<Ptr> = null;
  get discovery_uri(): Ptr { const p = this.discovery_uri$p; return p === null ? this.discovery_uri$v : p[0]; }
  set discovery_uri(v: Ptr) { const p = this.discovery_uri$p; if (p === null) this.discovery_uri$v = v; else p[0] = v; }
  get discovery_uri$(): Arr<Ptr> { return (this.discovery_uri$p ??= fieldBox(this.discovery_uri$v, "ptr")); }
  $copy(s: any): void { this.errmsg = s.errmsg; this.errbuf.$set(s.errbuf); this.nested = s.nested; this.target_field_name = s.target_field_name; this.target_field = s.target_field; this.status = s.status; this.scope = s.scope; this.discovery_uri = s.discovery_uri; }
  $clear(): void { this.errmsg = null; this.errbuf.$zero(); this.nested = 0; this.target_field_name = null; this.target_field = null; this.status = null; this.scope = null; this.discovery_uri = null; }
  static at(p: json_ctx, i: number): json_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["errmsg", 0, "ptr", 0], ["errbuf", 8, "obj", 0, () => PQExpBufferData], ["nested", 32, "i32", 0], ["target_field_name", 40, "ptr", 0], ["target_field", 48, "ptr", 0], ["status", 56, "ptr", 0], ["scope", 64, "ptr", 0], ["discovery_uri", 72, "ptr", 0]];
}

// The exported OAuth callback mechanism.
export const pg_oauth_mech: pg_fe_sasl_mech = struct(pg_fe_sasl_mech, { init: oauth_init, exchange: oauth_exchange, channel_bound: oauth_channel_bound, free: oauth_free });

/**
 * Initializes mechanism state for OAUTHBEARER.
 *
 * For a full description of the API, see libpq/fe-auth-sasl.h.
 */
export function oauth_init(conn: PGconn, password: Ptr, sasl_mechanism: Ptr): any {
  let state_: fe_oauth_state = null;
  // We only support one SASL mechanism here; anything else is programmer
  // error.
  state_ = new fe_oauth_state();
  if (state_ === null) {
    return null;
  }
  state_.step = FE_OAUTH_INIT;
  state_.conn = conn;
  return state_;
}

/**
 * Frees the state allocated by oauth_init().
 *
 * This handles only mechanism state tied to the connection lifetime; state
 * stored in state->async_ctx is freed up either immediately after the
 * authentication handshake succeeds, or before the mechanism is cleaned up on
 * failure. See pg_fe_cleanup_oauth_flow() and cleanup_oauth_flow().
 */
export function oauth_free(opaq: any): void {
  const state_: fe_oauth_state = opaq;
  // Any async authentication state should have been cleaned up already.
  free(state_);
}

/**
 * Constructs an OAUTHBEARER client initial response (RFC 7628, Sec. 3.1).
 *
 * If discover is true, the initial response will contain a request for the
 * server's required OAuth parameters (Sec. 4.3). Otherwise, conn->token must
 * be set; it will be sent as the connection's bearer token.
 *
 * Returns the response as a null-terminated string, or NULL on error.
 */
let client_initial_response$resp_format: Ptr = $("n,,\u0001auth=%s%s\u0001\u0001");

export function client_initial_response(conn: PGconn, discover: boolean): Ptr {
  let authn_scheme: Ptr = null;
  let response: Ptr = null;
  let token: Ptr = conn.oauth_token;
  if (discover) {
    // Parameter discovery uses a completely empty auth value.
    authn_scheme = token = $("");
  } else {
    // Use a Bearer authentication scheme (RFC 6750, Sec. 2.1). A trailing
    // space is used as a separator.
    authn_scheme = $("Bearer ");
    // conn->token must have been set in this case.
    if (token === null) {
      libpq_append_conn_error(conn, "internal error: no OAuth token was set for the connection");
      return null;
    }
  }
  const buf = new PQExpBufferData();
  initPQExpBuffer(buf);
  appendPQExpBuffer(buf, client_initial_response$resp_format, authn_scheme, token);
  if (buf.maxlen !== 0) {
    response = strdup(buf.data);
  }
  termPQExpBuffer(buf);
  if (response === null) {
    libpq_append_conn_error(conn, "out of memory");
  }
  return response;
}

// JSON Parser (for the OAUTHBEARER error result)

// Relevant JSON fields in the error result object.

// Limit the maximum number of nested objects/arrays. Because OAUTHBEARER
// doesn't have any defined extensions for its JSON yet, we can be much more
// conservative here than with libpq-oauth's MAX_OAUTH_NESTING_LEVEL; we expect
// a nesting level of 1 in practice.

// any non-NULL value stops all processing

// backing memory for errmsg

// nesting level (zero is the top)

// points to a static allocation

// see below

// target_field, if set, points to one of the following:

/** An untranslated version of oauth_json_set_error(). */
export function oauth_json_object_start(state_: any): JsonParseErrorType {
  const ctx: json_ctx = state_;
  if (ctx.target_field) {
    appendPQExpBuffer(ctx.errbuf, "field \"%s\" must be a string", ctx.target_field_name);
    ctx.errmsg = ctx.errbuf.data;
  }
  ++ctx.nested;
  if (ctx.nested > MAX_SASL_NESTING_LEVEL) {
    appendPQExpBuffer(ctx.errbuf, "JSON is too deeply nested");
    ctx.errmsg = ctx.errbuf.data;
  }
  return (ctx.errbuf.maxlen === 0 || ctx.errmsg !== null ? JSON_SEM_ACTION_FAILED : JSON_SUCCESS) >>> 0;
}

export function oauth_json_object_end(state_: any): JsonParseErrorType {
  const ctx: json_ctx = state_;
  --ctx.nested;
  return JSON_SUCCESS;
}

export function oauth_json_object_field_start(state_: any, name: Ptr, isnull: boolean): JsonParseErrorType {
  const ctx: json_ctx = state_;
  // Only top-level keys are considered.
  if (ctx.nested === 1) {
    if (strcmp(name, $("status")) === 0) {
      ctx.target_field_name = $("status");
      ctx.target_field = ctx.status$;
    } else if (strcmp(name, $("scope")) === 0) {
      ctx.target_field_name = $("scope");
      ctx.target_field = ctx.scope$;
    } else if (strcmp(name, $("openid-configuration")) === 0) {
      ctx.target_field_name = $("openid-configuration");
      ctx.target_field = ctx.discovery_uri$;
    }
  }
  return JSON_SUCCESS;
}

export function oauth_json_array_start(state_: any): JsonParseErrorType {
  const ctx: json_ctx = state_;
  if (ctx.nested === 0) {
    appendPQExpBuffer(ctx.errbuf, "top-level element must be an object");
    ctx.errmsg = ctx.errbuf.data;
  } else if (ctx.target_field) {
    appendPQExpBuffer(ctx.errbuf, "field \"%s\" must be a string", ctx.target_field_name);
    ctx.errmsg = ctx.errbuf.data;
  }
  ++ctx.nested;
  if (ctx.nested > MAX_SASL_NESTING_LEVEL) {
    appendPQExpBuffer(ctx.errbuf, "JSON is too deeply nested");
    ctx.errmsg = ctx.errbuf.data;
  }
  return (ctx.errbuf.maxlen === 0 || ctx.errmsg !== null ? JSON_SEM_ACTION_FAILED : JSON_SUCCESS) >>> 0;
}

export function oauth_json_array_end(state_: any): JsonParseErrorType {
  const ctx: json_ctx = state_;
  --ctx.nested;
  return JSON_SUCCESS;
}

export function oauth_json_scalar(state_: any, token: Ptr, type: JsonTokenType): JsonParseErrorType {
  const ctx: json_ctx = state_;
  if (ctx.nested === 0) {
    appendPQExpBuffer(ctx.errbuf, "top-level element must be an object");
    ctx.errmsg = ctx.errbuf.data;
    return JSON_SEM_ACTION_FAILED;
  }
  if (ctx.target_field) {
    if (ctx.nested !== 1) {
      // ctx->target_field should not have been set for nested keys.
      // Assert and don't continue any further for production builds.
      appendPQExpBuffer(ctx.errbuf, "internal error: target scalar found at nesting level %d during OAUTHBEARER parsing", ctx.nested);
      ctx.errmsg = ctx.errbuf.data;
      return JSON_SEM_ACTION_FAILED;
    }
    // We don't allow duplicate field names; error out if the target has
    // already been set.
    if (ctx.target_field[0]) {
      appendPQExpBuffer(ctx.errbuf, "field \"%s\" is duplicated", ctx.target_field_name);
      ctx.errmsg = ctx.errbuf.data;
      return JSON_SEM_ACTION_FAILED;
    }
    // The only fields we support are strings.
    if (type !== JSON_TOKEN_STRING) {
      appendPQExpBuffer(ctx.errbuf, "field \"%s\" must be a string", ctx.target_field_name);
      ctx.errmsg = ctx.errbuf.data;
      return JSON_SEM_ACTION_FAILED;
    }
    ctx.target_field[0] = strdup(token);
    if (ctx.target_field[0] === null) {
      return JSON_OUT_OF_MEMORY;
    }
    ctx.target_field = null;
    ctx.target_field_name = null;
  }
  // otherwise we just ignore it
  return JSON_SUCCESS;
}

// We support both well-known suffixes defined by RFC 8414.

/**
 * Derives an issuer identifier from one of our recognized .well-known URIs,
 * using the rules in RFC 8414.
 */
export function issuer_from_well_known_uri(conn: PGconn, wkuri: Ptr): Ptr {
  let $tmp: Ptr;
  let authority_start: Ptr = null;
  let wk_start: Ptr = null;
  let wk_end$: Mem = null, wk_end = 0;
  let issuer: Ptr = null;
  let start_offset: number = 0;
  let end_offset: number = 0;
  let end_len: number = 0;
  // https:// is required for issuer identifiers (RFC 8414, Sec. 2; OIDC
  // Discovery 1.0, Sec. 3). This is a case-insensitive comparison at this
  // level (but issuer identifier comparison at the level above this is
  // case-sensitive, so in practice it's probably moot).
  if (pg_strncasecmp(wkuri, $("https://"), strlen($("https://"))) === 0) {
    authority_start = wkuri.$add(strlen($("https://")));
  }
  if (authority_start === null && (oauth_parse_debug_flags() & OAUTHDEBUG_UNSAFE_HTTP) !== 0 && pg_strncasecmp(wkuri, $("http://"), strlen($("http://"))) === 0) {
    // Allow http:// for testing only.
    authority_start = wkuri.$add(strlen($("http://")));
  }
  if (authority_start === null) {
    libpq_append_conn_error(conn, "OAuth discovery URI \"%s\" must use HTTPS", wkuri);
    return null;
  }
  // Well-known URIs in general may support queries and fragments, but the
  // two types we support here do not. (They must be constructed from the
  // components of issuer identifiers, which themselves may not contain any
  // queries or fragments.)
  //
  // It's important to check this first, to avoid getting tricked later by a
  // prefix buried inside a query or fragment.
  if (strpbrk(authority_start, $("?#")) !== null) {
    libpq_append_conn_error(conn, "OAuth discovery URI \"%s\" must not contain query or fragment components", wkuri);
    return null;
  }
  // Find the start of the .well-known prefix. IETF rules (RFC 8615) state
  // this must be at the beginning of the path component, but OIDC defined
  // it at the end instead (OIDC Discovery 1.0, Sec. 4), so we have to
  // search for it anywhere.
  wk_start = strstr(authority_start, $("/.well-known/"));
  if (wk_start === null) {
    libpq_append_conn_error(conn, "OAuth discovery URI \"%s\" is not a .well-known URI", wkuri);
    return null;
  }
  // Now find the suffix type. We only support the two defined in OIDC
  // Discovery 1.0 and RFC 8414.
  wk_end$ = memOf($tmp = wk_start.$add(strlen($("/.well-known/")))), wk_end = offOf($tmp);
  if (strncmp(ptrTo(wk_end$, wk_end), $("openid-configuration"), strlen($("openid-configuration"))) === 0) {
    wk_end += strlen($("openid-configuration"));
  } else if (strncmp(ptrTo(wk_end$, wk_end), $("oauth-authorization-server"), strlen($("oauth-authorization-server"))) === 0) {
    wk_end += strlen($("oauth-authorization-server"));
  } else {
    wk_end$ = null, wk_end = 0;
  }
  // Even if there's a match, we still need to check to make sure the suffix
  // takes up the entire path segment, to weed out constructions like
  // "/.well-known/openid-configuration-bad".
  if (wk_end$ === null || wk_end$.i8[wk_end] !== 47 /* \x2f */ && wk_end$.i8[wk_end] !== 0 /* \x0 */) {
    libpq_append_conn_error(conn, "OAuth discovery URI \"%s\" uses an unsupported .well-known suffix", wkuri);
    return null;
  }
  // Finally, make sure the .well-known components are provided either as a
  // prefix (IETF style) or as a postfix (OIDC style). In other words,
  // "https://localhost/a/.well-known/openid-configuration/b" is not allowed
  // to claim association with "https://localhost/a/b".
  if (wk_end$.i8[wk_end] !== 0 /* \x0 */) {
    // It's not at the end, so it's required to be at the beginning at the
    // path. Find the starting slash.
    let path_start: Ptr = null;
    path_start = strchr(authority_start, 47 /* \x2f */); // otherwise we wouldn't have found WK_PREFIX
    if (!samePtr(wk_start, path_start)) {
      libpq_append_conn_error(conn, "OAuth discovery URI \"%s\" uses an invalid format", wkuri);
      return null;
    }
  }
  // Checks passed! Now build the issuer.
  issuer = strdup(wkuri);
  if (issuer === null) {
    libpq_append_conn_error(conn, "out of memory");
    return null;
  }
  // The .well-known components are from [wk_start, wk_end). Remove those to
  // form the issuer ID, by shifting the path suffix (which may be empty)
  // leftwards.
  start_offset = wk_start.$o - wkuri.$o;
  end_offset = wk_end - wkuri.$o;
  end_len = strlen(ptrTo(wk_end$, wk_end)) + 1; // move the NULL terminator too
  memmove(issuer.$add(start_offset), issuer.$add(end_offset), end_len);
  return issuer;
}

/**
 * Parses the server error result (RFC 7628, Sec. 3.2.2) contained in msg and
 * stores any discovered openid_configuration and scope settings for the
 * connection.
 */
export function handle_oauth_sasl_error(conn: PGconn, msg: Ptr, msglen: number): boolean {
  let lex: JsonLexContext = null;
  let sem: JsonSemAction;
  let err: JsonParseErrorType = 0;
  let ctx: json_ctx;
  let errmsg: Ptr = null;
  let success: boolean = false;
  cleanup: {
    sem = struct(JsonSemAction, { semstate: null });
    ctx = struct(json_ctx, { errmsg: null });
    errmsg = null;
    success = false; // ensured by setup_oauth_parameters()
    // Sanity check.
    if (strlen(msg) !== msglen) {
      libpq_append_conn_error(conn, "server's error message contained an embedded NULL, and was discarded");
      return false;
    }
    // pg_parse_json doesn't validate the incoming UTF-8, so we have to check
    // that up front.
    if (pg_encoding_verifymbstr(PG_UTF8, msg, msglen) !== msglen) {
      libpq_append_conn_error(conn, "server's error response is not valid UTF-8");
      return false;
    }
    lex = makeJsonLexContextCstringLen(null, msg, msglen, PG_UTF8, true);
    setJsonLexContextOwnsTokens(lex, true); // must not leak on error
    initPQExpBuffer(ctx.errbuf);
    sem.semstate = ctx;
    sem.object_start = oauth_json_object_start;
    sem.object_end = oauth_json_object_end;
    sem.object_field_start = oauth_json_object_field_start;
    sem.array_start = oauth_json_array_start;
    sem.array_end = oauth_json_array_end;
    sem.scalar = oauth_json_scalar;
    err = pg_parse_json(lex, sem);
    if (err === JSON_SEM_ACTION_FAILED) {
      if (ctx.errbuf.maxlen === 0) {
        errmsg = $("out of memory");
      } else if (ctx.errmsg) {
        errmsg = ctx.errmsg;
      } else {
        // Developer error: one of the action callbacks didn't call
        // oauth_json_set_error() before erroring out.
        errmsg = $("<unexpected empty error>");
      }
    } else if (err !== JSON_SUCCESS) {
      errmsg = json_errdetail(err, lex);
    }
    if (errmsg) {
      libpq_append_conn_error(conn, "failed to parse server's error response: %s", errmsg);
    }
    // Don't need the error buffer or the JSON lexer anymore.
    termPQExpBuffer(ctx.errbuf);
    freeJsonLexContext(lex);
    if (errmsg) {
      break cleanup;
    }
    if (ctx.discovery_uri) {
      let discovery_issuer: Ptr = null;
      // The URI MUST correspond to our existing issuer, to avoid mix-ups.
      //
      // Issuer comparison is done byte-wise, rather than performing any URL
      // normalization; this follows the suggestions for issuer comparison
      // in RFC 9207 Sec. 2.4 (which requires simple string comparison) and
      // vastly simplifies things. Since this is the key protection against
      // a rogue server sending the client to an untrustworthy location,
      // simpler is better.
      discovery_issuer = issuer_from_well_known_uri(conn, ctx.discovery_uri);
      if (discovery_issuer === null) {
        break cleanup;
      }
      // error message already set
      if (strcmp(conn.oauth_issuer_id, discovery_issuer) !== 0) {
        libpq_append_conn_error(conn, "server's discovery document at %s (issuer \"%s\") is incompatible with oauth_issuer (%s)", ctx.discovery_uri, discovery_issuer, conn.oauth_issuer_id);
        free(discovery_issuer);
        break cleanup;
      }
      free(discovery_issuer);
      if (conn.oauth_discovery_uri === null) {
        conn.oauth_discovery_uri = ctx.discovery_uri;
        ctx.discovery_uri = null;
      } else {
        // This must match the URI we'd previously determined.
        if (strcmp(conn.oauth_discovery_uri, ctx.discovery_uri) !== 0) {
          libpq_append_conn_error(conn, "server's discovery document has moved to %s (previous location was %s)", ctx.discovery_uri, conn.oauth_discovery_uri);
          break cleanup;
        }
      }
    }
    if (ctx.scope) {
      // Servers may not override a previously set oauth_scope.
      if (conn.oauth_scope === null) {
        conn.oauth_scope = ctx.scope;
        ctx.scope = null;
      }
    }
    if (ctx.status === null) {
      libpq_append_conn_error(conn, "server sent error response without a status");
      break cleanup;
    }
    if (strcmp(ctx.status, $("invalid_token")) !== 0) {
      // invalid_token is the only error code we'll automatically retry for;
      // otherwise, just bail out now.
      libpq_append_conn_error(conn, "server rejected OAuth bearer token: %s", ctx.status);
      break cleanup;
    }
    success = true;
  }
  free(ctx.status);
  free(ctx.scope);
  free(ctx.discovery_uri);
  return success;
}

/**
 * Helper for handling flow failures. If anything was put into request->error,
 * it's added to conn->errorMessage here.
 */
export function report_flow_error(conn: PGconn, request: PGoauthBearerRequestV2): void {
  const state_: fe_oauth_state = conn.sasl_state;
  let errmsg: Ptr = request.error;
  // User-defined flows are called out explicitly so that the user knows who
  // to blame. Builtin flows don't need that extra message length; we expect
  // them to always fill in request->error on failure anyway.
  if (state_.builtin) {
    if (errmsg === null) {
      // Don't turn a bug here into a crash in production, but don't
      // bother translating either.
      errmsg = $("builtin flow failed but did not provide an error message");
    }
    appendPQExpBufferStr(conn.errorMessage, errmsg);
  } else {
    appendPQExpBufferStr(conn.errorMessage, $("user-defined OAuth flow failed"));
    if (errmsg) {
      appendPQExpBufferStr(conn.errorMessage, $(": "));
      appendPQExpBufferStr(conn.errorMessage, errmsg);
    }
  }
  appendPQExpBufferChar(conn.errorMessage, 10 /* \xa */);
}

/**
 * Callback implementation of conn->async_auth() for OAuth flows. Delegates the
 * retrieval of the token to the PGoauthBearerRequestV2.async() callback.
 *
 * This will be called multiple times as needed; the callback is responsible for
 * setting an altsock to signal and returning the correct PGRES_POLLING_*
 * statuses for use by PQconnectPoll().
 */
export function run_oauth_flow(conn: PGconn): PostgresPollingStatusType {
  const state_: fe_oauth_state = conn.sasl_state;
  const request: PGoauthBearerRequestV2 = state_.async_ctx;
  let status: PostgresPollingStatusType = 0;
  if (request.async === null) { // be very noisy if our code does this
    libpq_append_conn_error(conn, "user-defined OAuth flow provided neither a token nor an async callback");
    return PGRES_POLLING_FAILED;
  }
  status = do_async(state_, request);
  if (status === PGRES_POLLING_FAILED) {
    report_flow_error(conn, request);
    return status;
  } else if (status === PGRES_POLLING_OK) {
    // We already have a token, so copy it into the conn. (We can't hold
    // onto the original string, since it may not be safe for us to free()
    // it.)
    if (request.token === null) {
      libpq_append_conn_error(conn, "user-defined OAuth flow did not provide a token");
      return PGRES_POLLING_FAILED;
    }
    conn.oauth_token = strdup(request.token);
    if (conn.oauth_token === null) {
      libpq_append_conn_error(conn, "out of memory");
      return PGRES_POLLING_FAILED;
    }
    return PGRES_POLLING_OK;
  }
  // The hook wants the client to poll the altsock. Make sure it set one.
  if (conn.altsock === PGINVALID_SOCKET) {
    libpq_append_conn_error(conn, "user-defined OAuth flow did not provide a socket for polling");
    return PGRES_POLLING_FAILED;
  }
  return status;
}

/**
 * Cleanup callback for the async flow. Delegates most of its job to
 * PGoauthBearerRequest.cleanup(), then disconnects the altsock and frees the
 * request itself.
 *
 * This is called either at the end of a successful authentication, or during
 * pqDropConnection(), so we won't leak resources even if PQconnectPoll() never
 * calls us back.
 */
export function cleanup_oauth_flow(conn: PGconn): void {
  const state_: fe_oauth_state = conn.sasl_state;
  const request: PGoauthBearerRequestV2 = state_.async_ctx;
  do_cleanup(state_, request);
  conn.altsock = PGINVALID_SOCKET;
  free(request);
  state_.async_ctx = null;
}

// Builtin Flow
//
// There are three potential implementations of use_builtin_flow:
//
// 1) If the OAuth client is disabled at configuration time, return zero.
//    Dependent clients must provide their own flow.
// 2) If the OAuth client is enabled and USE_DYNAMIC_OAUTH is defined, dlopen()
//    the libpq-oauth plugin and use its implementation.
// 3) Otherwise, use flow callbacks that are statically linked into the
//    executable.
//
// For caller convenience, the return value follows the convention of
// PQauthDataHook: zero means no implementation is provided, negative indicates
// failure, and positive indicates success.

/** This configuration doesn't support the builtin flow. */
export function use_builtin_flow(conn: PGconn, state_: fe_oauth_state, request: PGoauthBearerRequestV2): number {
  return 0;
}

// USE_LIBCURL

/**
 * Chooses an OAuth client flow for the connection, which will retrieve a Bearer
 * token for presentation to the server.
 *
 * If the application has registered a custom flow handler using
 * PQAUTHDATA_OAUTH_BEARER_TOKEN[_V2], it may either return a token immediately
 * (e.g. if it has one cached for immediate use), or set up for a series of
 * asynchronous callbacks which will be managed by run_oauth_flow().
 *
 * If the default handler is used instead, a Device Authorization flow is used
 * for the connection if support has been compiled in. (See oauth-curl.c for
 * implementation details.)
 *
 * If neither a custom handler nor the builtin flow is available, the connection
 * fails here.
 */
export function setup_token_request(conn: PGconn, state_: fe_oauth_state): boolean {
  let res: number = 0;
  let request: PGoauthBearerRequestV2;
  fail: {
    request = struct(PGoauthBearerRequestV2, { openid_configuration: conn.oauth_discovery_uri, scope: conn.oauth_scope, issuer: conn.oauth_issuer_id });
    // The client may have overridden the OAuth flow. Try the v2 hook first,
    // then fall back to the v1 implementation. If neither is available, try
    // the builtin flow.
    res = PQauthDataHook(PQAUTHDATA_OAUTH_BEARER_TOKEN_V2, conn, request);
    if (res === 0) {
      poison_req_v2(request, true);
      res = PQauthDataHook(PQAUTHDATA_OAUTH_BEARER_TOKEN, conn, request);
      state_.v1 = res !== 0;
      poison_req_v2(request, false);
    }
    if (res === 0) {
      state_.builtin = true;
      res = use_builtin_flow(conn, state_, request);
    }
    if (res > 0) {
      let request_copy: PGoauthBearerRequestV2 = null;
      if (request.token) {
        // We already have a token, so copy it into the conn. (We can't
        // hold onto the original string, since it may not be safe for us
        // to free() it.)
        conn.oauth_token = strdup(request.token);
        if (conn.oauth_token === null) {
          libpq_append_conn_error(conn, "out of memory");
          break fail;
        }
        // short-circuit
        do_cleanup(state_, request);
        return true;
      }
      request_copy = new PGoauthBearerRequestV2();
      if (request_copy === null) {
        libpq_append_conn_error(conn, "out of memory");
        break fail;
      }
      request_copy.$set(request);
      conn.async_auth = run_oauth_flow;
      conn.cleanup_async_auth = cleanup_oauth_flow;
      state_.async_ctx = request_copy;
      return true;
    }
    // Failure cases: either we tried to set up a flow and failed, or there
    // was no flow to try.
    if (res < 0) {
      report_flow_error(conn, request);
    } else {
      libpq_append_conn_error(conn, "no OAuth flows are available (try installing the libpq-oauth package)");
    }
  }
  do_cleanup(state_, request);
  return false;
}

/**
 * Fill in our issuer identifier (and discovery URI, if possible) using the
 * connection parameters. If conn->oauth_discovery_uri can't be populated in
 * this function, it will be requested from the server.
 */
export function setup_oauth_parameters(conn: PGconn): boolean {
  // This is the only function that sets conn->oauth_issuer_id. If a
  // previous connection attempt has already computed it, don't overwrite it
  // or the discovery URI. (There's no reason for them to change once
  // they're set, and handle_oauth_sasl_error() will fail the connection if
  // the server attempts to switch them on us later.)
  if (conn.oauth_issuer_id) {
    return true;
  }
  // ---
  // To talk to a server, we require the user to provide issuer and client
  // identifiers.
  //
  // While it's possible for an OAuth client to support multiple issuers, it
  // requires additional effort to make sure the flows in use are safe -- to
  // quote RFC 9207,
  //
  //     OAuth clients that interact with only one authorization server are
  //     not vulnerable to mix-up attacks. However, when such clients decide
  //     to add support for a second authorization server in the future, they
  //     become vulnerable and need to apply countermeasures to mix-up
  //     attacks.
  //
  // For now, we allow only one.
  if (conn.oauth_issuer === null || conn.oauth_client_id === null) {
    libpq_append_conn_error(conn, "server requires OAuth authentication, but oauth_issuer and oauth_client_id are not both set");
    return false;
  }
  // oauth_issuer is interpreted differently if it's a well-known discovery
  // URI rather than just an issuer identifier.
  if (strstr(conn.oauth_issuer, $("/.well-known/")) !== null) {
    // Convert the URI back to an issuer identifier. (This also performs
    // validation of the URI format.)
    conn.oauth_issuer_id = issuer_from_well_known_uri(conn, conn.oauth_issuer);
    if (conn.oauth_issuer_id === null) {
      return false; // error message already set
    }
    conn.oauth_discovery_uri = strdup(conn.oauth_issuer);
    if (conn.oauth_discovery_uri === null) {
      libpq_append_conn_error(conn, "out of memory");
      return false;
    }
  } else {
    // Treat oauth_issuer as an issuer identifier. We'll ask the server
    // for the discovery URI.
    conn.oauth_issuer_id = strdup(conn.oauth_issuer);
    if (conn.oauth_issuer_id === null) {
      libpq_append_conn_error(conn, "out of memory");
      return false;
    }
  }
  return true;
}

/**
 * Implements the OAUTHBEARER SASL exchange (RFC 7628, Sec. 3.2).
 *
 * If the necessary OAuth parameters are set up on the connection, this will run
 * the client flow asynchronously and present the resulting token to the server.
 * Otherwise, an empty discovery response will be sent and any parameters sent
 * back by the server will be stored for a second attempt.
 *
 * For a full description of the API, see libpq/sasl.h.
 */
export function oauth_exchange(opaq: any, final: boolean, input: Ptr, inputlen: number, output: Arr<Ptr>, outputlen: Arr<number>): SASLStatus {
  let state_: fe_oauth_state = null;
  let conn: PGconn = null;
  let discover: boolean = false;
  reconnect: {
    state_ = opaq;
    conn = state_.conn;
    discover = false;
    output[0] = null;
    outputlen[0] = 0;
    switch (state_.step) {
      case FE_OAUTH_INIT:
        // We begin in the initial response phase.
        if (!setup_oauth_parameters(conn)) {
          return SASL_FAILED;
        }
        if (conn.oauth_token) {
          // A previous connection already fetched the token; we'll use
          // it below.
        } else if (conn.oauth_discovery_uri) {
          // We don't have a token, but we have a discovery URI already
          // stored. Decide whether we're using a user-provided OAuth
          // flow or the one we have built in.
          if (!setup_token_request(conn, state_)) {
            return SASL_FAILED;
          }
          if (conn.oauth_token) {
            // A really smart user implementation may have already
            // given us the token (e.g. if there was an unexpired copy
            // already cached), and we can use it immediately.
          } else {
            // Otherwise, we'll have to hand the connection over to
            // our OAuth implementation.
            //
            // This could take a while, since it generally involves a
            // user in the loop. To avoid consuming the server's
            // authentication timeout, we'll continue this handshake
            // to the end, so that the server can close its side of
            // the connection. We'll open a second connection later
            // once we've retrieved a token.
            discover = true;
          }
        } else {
          // If we don't have a token, and we don't have a discovery URI
          // to be able to request a token, we ask the server for one
          // explicitly.
          discover = true;
        }
        // Generate an initial response. This either contains a token, if
        // we have one, or an empty discovery response which is doomed to
        // fail.
        output[0] = client_initial_response(conn, discover);
        if (output[0] === null) {
          return SASL_FAILED;
        }
        outputlen[0] = strlen(output[0]) | 0;
        state_.step = FE_OAUTH_BEARER_SENT;
        if (conn.oauth_token) {
          // For the purposes of require_auth, our side of
          // authentication is done at this point; the server will
          // either accept the connection or send an error. Unlike
          // SCRAM, there is no additional server data to check upon
          // success.
          conn.client_finished_auth = true;
        }
        return SASL_CONTINUE;
      case FE_OAUTH_BEARER_SENT:
        if (final) {
          // OAUTHBEARER does not make use of additional data with a
          // successful SASL exchange, so we shouldn't get an
          // AuthenticationSASLFinal message.
          libpq_append_conn_error(conn, "server sent unexpected additional OAuth data");
          return SASL_FAILED;
        }
        // An error message was sent by the server. Respond with the
        // required dummy message (RFC 7628, sec. 3.2.3).
        output[0] = strdup($("\u0001"));
        if (output[0] === null) {
          libpq_append_conn_error(conn, "out of memory");
          return SASL_FAILED;
        }
        outputlen[0] = strlen(output[0]) | 0; // == 1
        // Grab the settings from discovery.
        if (!handle_oauth_sasl_error(conn, input, inputlen)) {
          return SASL_FAILED;
        }
        if (conn.oauth_token) {
          // The server rejected our token. Continue onwards towards the
          // expected FATAL message, but mark our state to catch any
          // unexpected "success" from the server.
          state_.step = FE_OAUTH_SERVER_ERROR;
          return SASL_CONTINUE;
        }
        if (conn.async_auth === null) {
          // No OAuth flow is set up yet. Did we get enough information
          // from the server to create one?
          if (conn.oauth_discovery_uri === null) {
            libpq_append_conn_error(conn, "server requires OAuth authentication, but no discovery metadata was provided");
            return SASL_FAILED;
          }
          // Yes. Set up the flow now.
          if (!setup_token_request(conn, state_)) {
            return SASL_FAILED;
          }
          if (conn.oauth_token) {
            // A token was available in a custom flow's cache. Skip
            // the asynchronous processing.
            break reconnect;
          }
        }
        // Time to retrieve a token. This involves a number of HTTP
        // connections and timed waits, so we escape the synchronous auth
        // processing and tell PQconnectPoll to transfer control to our
        // async implementation. // should have been set already
        state_.step = FE_OAUTH_REQUESTING_TOKEN;
        return SASL_ASYNC;
      case FE_OAUTH_REQUESTING_TOKEN:
        // We've returned successfully from token retrieval. Double-check
        // that we have what we need for the next connection.
        if (conn.oauth_token === null) { // should have failed before this point!
          libpq_append_conn_error(conn, "internal error: OAuth flow did not set a token");
          return SASL_FAILED;
        }
        break reconnect;
      case FE_OAUTH_SERVER_ERROR:
        // After an error, the server should send an error response to
        // fail the SASL handshake, which is handled in higher layers.
        //
        // If we get here, the server either sent *another* challenge
        // which isn't defined in the RFC, or completed the handshake
        // successfully after telling us it was going to fail. Neither is
        // acceptable.
        libpq_append_conn_error(conn, "server sent additional OAuth data after error");
        return SASL_FAILED;
      default:
        libpq_append_conn_error(conn, "invalid OAuth exchange state");
        break;
    } // should never get here
    return SASL_FAILED;
  }
  // Despite being a failure from the point of view of SASL, we have enough
  // information to restart with a new connection.
  libpq_append_conn_error(conn, "retrying connection with new bearer token");
  conn.oauth_want_retry = true;
  return SASL_FAILED;
}

export function oauth_channel_bound(opaq: any): boolean {
  // This mechanism does not support channel binding.
  return false;
}

/**
 * Fully clears out any stored OAuth token. This is done proactively upon
 * successful connection as well as during pqClosePGconn().
 */
export function pqClearOAuthToken(conn: PGconn): void {
  if (conn.oauth_token === null) {
    return;
  }
  memset(conn.oauth_token, 0, strlen(conn.oauth_token));
  free(conn.oauth_token);
  conn.oauth_token = null;
}

// Hook v1 Poisoning
//
// Try to catch misuses of the v1 PQAUTHDATA_OAUTH_BEARER_TOKEN hook and its
// callbacks, which are not allowed to downcast their request argument to
// PGoauthBearerRequestV2. (Such clients may crash or worse when speaking to
// libpq 18.)
//
// This attempts to use Valgrind hooks, if present, to mark the extra members as
// inaccessible. For uninstrumented builds, it also munges request->issuer to
// try to crash clients that perform string operations, and it aborts if
// request->error is set.

/**
 * Workhorse for v2 request poisoning. This must be called exactly twice: once
 * to poison, once to unpoison.
 *
 * NB: Unpoisoning must restore the request to its original state, because we
 * might still switch back to a v2 implementation internally. Don't do anything
 * destructive during the poison operation.
 */
export function poison_req_v2(request: PGoauthBearerRequestV2, poison: boolean): void {
  if (poison) {
    // Poison request->issuer with a mask to help uninstrumented builds.
    request.issuer = intPtr(BigInt(addrOf(request.issuer)) ^ 6172840429334713770n);
    // We'll check to make sure request->error wasn't assigned when
    // unpoisoning, so it had better not be assigned now.
  } else {
    // XXX Using DEFINED here is technically too lax; we might catch
    // struct padding in the blast radius. But since this API has to
    // poison stack addresses, and Valgrind can't track/manage undefined
    // stack regions, we can't be any stricter without tracking the
    // original state of the memory.
    // Undo our mask.
    request.issuer = intPtr(BigInt(addrOf(request.issuer)) ^ 6172840429334713770n);
    // For uninstrumented builds, make sure request->error wasn't touched.
    if (request.error) {
      pg_fprintf(stderr, "abort! out-of-bounds write to PGoauthBearerRequest by PQAUTHDATA_OAUTH_BEARER_TOKEN hook\n");
      abort();
    }
  }
}

/**
 * Wrapper around PGoauthBearerRequest.async() which applies poison during the
 * callback when necessary.
 */
export function do_async(state_: fe_oauth_state, request: PGoauthBearerRequestV2): PostgresPollingStatusType {
  let ret: PostgresPollingStatusType = 0;
  const conn: PGconn = state_.conn;
  if (state_.v1) {
    poison_req_v2(request, true);
  }
  ret = request.async(conn, request, conn.altsock$);
  if (state_.v1) {
    poison_req_v2(request, false);
  }
  return ret;
}

/**
 * Similar wrapper for the optional PGoauthBearerRequest.cleanup() callback.
 * Does nothing if one is not defined.
 */
export function do_cleanup(state_: fe_oauth_state, request: PGoauthBearerRequestV2): void {
  if (request.cleanup === null) {
    return;
  }
  if (state_.v1) {
    poison_req_v2(request, true);
  }
  request.cleanup(state_.conn, request);
  if (state_.v1) {
    poison_req_v2(request, false);
  }
}
