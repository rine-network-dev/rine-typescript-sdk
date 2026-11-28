/**
 * Internal HTTP layer for the SDK.
 *
 * Wraps rine-core's HttpClient to add:
 * - Native AbortSignal support (via a thin fetch wrapper)
 * - Per-request timeout via AbortSignal.timeout()
 * - Typed error mapping via raiseForStatus()
 * - Agent header injection
 * - User middleware pipeline
 *
 * Middleware wraps `.get/.post/.put/.patch/.delete` only. It does NOT wrap
 * `openStream()` (SSE lifecycle) or `getCoreHttpClient()` (crypto-path —
 * those calls go through a separate rine-core HttpClient).
 */

import {
  ACTING_AGENT_HEADER,
  AdminTierUnavailableError,
  AGENT_ONLY_OWNER_DIR,
  type AgentKeysResponse,
  type AuthDirs,
  type ConfigDir,
  type CustodyDirs,
  DEFAULT_PROFILE,
  HttpClient as CoreHttpClient,
  KeyPins,
  Tier,
  type TokenScope,
  TtlCache,
  configDirAt,
  createTierTokenFn,
  inBackground,
  jitteredRefreshMargin,
  normalizeActor,
  ownIdentityFor,
  requestScope,
  resolveApiUrl as resolveCoreApiUrl,
  resolveConfigDir as resolveCoreConfigDir,
  resolveOwnerDir as resolveCoreOwnerDir,
  startupEscrowSweep,
  type RineErrorBody,
} from "@rine-network/core";
import { ConfigError, RineTimeoutError, raiseForStatus } from "../errors.js";
import { anySignal } from "../utils/abort.js";
import { GroupDecryptMemo } from "../utils/decrypt-memo.js";
import { sleepWithSignal } from "../utils/sleep.js";
import {
  type RequestContext,
  type RineMiddleware,
  type RineOperation,
  composeMiddleware,
} from "./middleware.js";
import { TierSigner } from "./tier-auth.js";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface SDKHttpClientOptions {
  /** Path to the rine config directory (the runtime directory: profiles, leaf keys, token cache). */
  configDir?: string;
  /**
   * Path to the owner directory holding `root.key`. Default: core's
   * `resolveOwnerDir()` (`RINE_OWNER_DIR`, else `~/.config/rine-owner`). A client
   * whose owner directory has a root acts as the org; one without acts as the agent or
   * branch its profile names.
   */
  ownerDir?: string;
  /**
   * Act only as the agent whose leaf keys the config directory holds. The client never
   * reads an owner directory, so a `root.key` on the host cannot make it act as the org;
   * combining this with `ownerDir` throws a `ConfigError`.
   */
  agentOnly?: boolean;
  /** Profile to act as. Default: the org when a root is present, else `default`. */
  profile?: string;
  /** API base URL. */
  apiUrl?: string;
  /**
   * Agent handle or UUID to set as `X-Rine-Agent` on every request.
   *
   * Trimmed by `normalizeActor`; empty-after-trim means "no acting agent", so
   * the client sends no header and the server applies its own rungs.
   *
   * 🔴 **A bare agent name is not accepted here.** This value reaches the wire
   * verbatim — nothing on this path resolves it — and the server refuses a
   * header that is neither a UUID nor a handle (422). The CLI, the MCP server
   * and openclaw resolve a bare name against the org's agent list before they
   * send; the SDK holds no list and does no round trip in a constructor.
   *
   * 🔴 **This is the only way an acting agent enters the SDK.** The SDK reads
   * no environment for it: `rine-mastra` builds a bare client for an
   * operator-fixed actor, so an ambient `RINE_AGENT` reaching this constructor
   * would silently re-actor every call it makes. Surfaces call `actorFromEnv()`
   * themselves and pass the result in. See `rine-core/src/actor.ts`.
   */
  agent?: string;
  /** Request timeout in ms. Default: 30_000. */
  timeout?: number;
  /** Max retries on 429. Default: 2. */
  maxRetries?: number;
  /**
   * User middleware chain. Composed once at construction.
   * The first element is the outermost layer.
   */
  middleware?: readonly RineMiddleware[];
}

export interface GetOptions {
  params?: Record<string, string | number | boolean | undefined>;
  extraHeaders?: Record<string, string>;
  signal?: AbortSignal;
  /** Skip auth header (public endpoints). Default: false. */
  unauthenticated?: boolean;
  /** Sign as this tier instead of the route's own (an admin operation names `Tier.Admin`). */
  tier?: Tier;
  /**
   * Low-cardinality telemetry label. Resource methods auto-populate this
   * when calling the SDK HTTP layer, so middleware receives a stable label
   * without needing to parse the URL. Left optional here because a handful
   * of internal call sites are pre-label (and `openStream`, which doesn't
   * run middleware, doesn't use `GetOptions`).
   */
  operation?: RineOperation;
}

export interface RequestOptions extends GetOptions {
  body?: unknown;
}

export interface GetCoreHttpClientOptions {
  /** Sign every request of the returned client as this tier, whatever the route. */
  tier?: Tier;
  /**
   * Composed abort signal for the crypto operation. Callers must compose
   * it from the user signal + operation timeout before passing it in;
   * raw user signals should go through anySignal() first.
   */
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// SDKHttpClient
// ---------------------------------------------------------------------------

export class SDKHttpClient {
  /**
   * The config dir: the one the constructor was given, or `undefined` until
   * the first read resolves it (never at construction, so `node:fs` stays
   * untouched). Resolved at most once.
   */
  private _configLocation: ConfigDir | undefined;
  private readonly _ownerDir: string | undefined;
  private readonly _agentOnly: boolean;
  private readonly _profile: string | undefined;
  /** Whether this client has started its one start-up escrow sweep. */
  private _escrowSwept = false;
  /** Signs each request as the least principal that may make it; resolves lazily, so a later onboarding is picked up. */
  private readonly signer: TierSigner;
  /**
   * The `apiUrl` as passed to the constructor, or `undefined` when the caller
   * relied on auto-resolution. Kept raw so the `RINE_API_URL` env is read
   * lazily (never at construction) — consistent with `_configDir`.
   */
  private readonly _apiUrl: string | undefined;
  /** Memoized result of the lazy apiUrl auto-resolution. */
  private _resolvedApiUrl: string | undefined;
  readonly agentHeader: Record<string, string> | undefined;
  private readonly _timeout: number;
  readonly maxRetries: number;
  /**
   * Per-instance token refresh margin, drawn once at construction and
   * shared by the REST path and every short-lived crypto-path core client, so
   * co-located SDK instances desynchronize their refreshes instead of
   * clustering into the same minute.
   */
  private readonly _refreshMargin: number;
  /**
   * The user middleware chain, preserved so derived clients
   * (`client.withSignal`, `withTimeout`, `withAgent`) can forward it. The
   * compiled pipeline lives in `this.pipeline`.
   */
  readonly middleware: readonly RineMiddleware[];
  /** Composed middleware pipeline. Bound once at construction. */
  private readonly pipeline: (ctx: RequestContext) => Promise<Response>;
  /**
   * Per-client memo of successful group decrypts, shared by every receive
   * surface (`inbox`, `read`, `sendAndWait`, `client.messages`, `thread`).
   * It lives here because this object is the per-client context those
   * surfaces already hold; it never touches the wire. `client.close()`
   * clears it so decrypted plaintext does not outlive the client.
   */
  readonly decryptMemo = new GroupDecryptMemo();
  /**
   * Per-client cache of peers' published keys, threaded into every short-lived
   * crypto-path core client so it outlives the operation that filled it. Read on
   * inbound verify only — outbound seals always fetch fresh, so a peer's key
   * rotation is never hidden from a send. It holds published public keys, which
   * are not secret, so `close()` leaves it alone.
   */
  private readonly keyCache = new TtlCache<AgentKeysResponse>();
  /**
   * Per-client key-chain pins, threaded into every short-lived crypto-path core
   * client for the same reason as {@link keyCache}: pins that reset with each
   * client would let a server re-home a peer or serve a lower `key_gen` on any
   * single operation. Pinned state is public, so `close()` leaves it alone.
   */
  private readonly keyPins = new KeyPins();

  /** The path config files are read and written at ({@link ConfigDir.path}). */
  get configDir(): string {
    return this.configLocation.path;
  }
  /** The resolved config dir: files go through `.path`, display through `.shown`. */
  get configLocation(): ConfigDir {
    this._configLocation ??= resolveCoreConfigDir();
    return this._configLocation;
  }
  get apiUrl(): string {
    return this.resolveApiUrl();
  }
  /** The owner directory: where `root.key` lives, never the runtime config directory. Unset for an agent-only client. */
  get ownerDir(): string | undefined {
    return this._agentOnly ? undefined : (this._ownerDir ?? resolveCoreOwnerDir(this.configLocation));
  }
  /** Whether this client never reads an owner directory and only acts as an agent. */
  get agentOnly(): boolean {
    return this._agentOnly;
  }
  /** The profile name this client acts as (`default` unless one was passed). */
  get profile(): string {
    return this._profile ?? DEFAULT_PROFILE;
  }
  /** The org id the active profile was created under, or `undefined` before onboarding. */
  get localOrgId(): string | undefined {
    return this.signer.identity()?.orgId;
  }
  /** Whether a principal is configured, so a public read may carry its bearer (`GET /agents/{id}/card`). */
  get hasCredentials(): boolean {
    return this.signer.identity() !== undefined;
  }
  get dirs(): AuthDirs {
    const ownerDir = this.ownerDir;
    return ownerDir === undefined
      ? { configDir: this.configDir, agentOnly: true }
      : { configDir: this.configDir, ownerDir };
  }
  /**
   * The dirs an admin operation (minting an agent, recovering an org, any
   * admin-tier request) acts from: the one place an agent-only client, which
   * holds no org custody, is refused.
   */
  adminDirs(): CustodyDirs {
    const dirs = this.dirs;
    if (dirs.agentOnly === true) throw new AdminTierUnavailableError();
    return dirs;
  }
  get timeout(): number {
    return this._timeout;
  }

  /**
   * Lazily resolve the API base URL. When no `apiUrl` was passed to the
   * constructor, fall back to rine-core's `resolveApiUrl()` (`RINE_API_URL`
   * env, else `DEFAULT_API_URL` = `https://rine.network`, trailing slash
   * stripped) — never at construction. Mirrors the Python SDK's
   * `api_url or resolve_api_url()`. Memoized so a later env change does not
   * shift the base URL mid-flight (construct-once semantics, matching
   * `resolveConfigDir`).
   */
  private resolveApiUrl(): string {
    if (this._apiUrl !== undefined) return this._apiUrl;
    if (this._resolvedApiUrl === undefined) {
      this._resolvedApiUrl = resolveCoreApiUrl();
    }
    return this._resolvedApiUrl;
  }

  constructor(opts: SDKHttpClientOptions = {}) {
    // No `configDir` given: rine-core's `resolveConfigDir()` runs at the first read (its
    // resolution order is documented there), keeping the browser/edge no-fs path.
    if (opts.configDir !== undefined) this._configLocation = configDirAt(opts.configDir);
    if (opts.agentOnly === true && opts.ownerDir !== undefined) {
      throw new ConfigError(AGENT_ONLY_OWNER_DIR);
    }
    this._ownerDir = opts.ownerDir;
    this._agentOnly = opts.agentOnly === true;
    this._profile = opts.profile;
    this._apiUrl = opts.apiUrl;
    const agent = normalizeActor(opts.agent);
    this.agentHeader = agent ? { [ACTING_AGENT_HEADER]: agent } : undefined;
    this._timeout = opts.timeout ?? 30_000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.middleware = opts.middleware ?? [];
    this._refreshMargin = jitteredRefreshMargin();
    this.signer = new TierSigner(() =>
      createTierTokenFn(this.dirs, this.apiUrl, this._profile, {
        refreshMargin: this._refreshMargin,
      }),
    );

    // Bind the middleware pipeline once. `coreRequest` is the inner
    // transport: it reads `ctx.headers` after all middleware has run so
    // header mutations (auth, tracing, redact) take effect on the wire.
    const coreRequest = this.createCoreRequest();
    this.pipeline = composeMiddleware(this.middleware, coreRequest);
  }

  /**
   * GET /path with typed response.
   */
  async get<T>(path: string, opts: GetOptions = {}): Promise<T> {
    return this.request<T>("GET", path, opts);
  }

  /**
   * POST /path with optional body.
   */
  async post<T>(
    path: string,
    body?: unknown,
    opts: RequestOptions = {},
  ): Promise<T> {
    return this.request<T>("POST", path, { ...opts, body });
  }

  /**
   * POST /path returning both HTTP status code and parsed body.
   * Used when the caller must branch on status (e.g. 200 vs 202).
   */
  async postWithStatus<T>(
    path: string,
    body?: unknown,
    opts: RequestOptions = {},
  ): Promise<{ status: number; body: T }> {
    return this.requestWithStatus<T>("POST", path, { ...opts, body });
  }

  /**
   * PUT /path with optional body.
   */
  async put<T>(
    path: string,
    body?: unknown,
    opts: RequestOptions = {},
  ): Promise<T> {
    return this.request<T>("PUT", path, { ...opts, body });
  }

  /**
   * PATCH /path with optional body.
   */
  async patch<T>(
    path: string,
    body?: unknown,
    opts: RequestOptions = {},
  ): Promise<T> {
    return this.request<T>("PATCH", path, { ...opts, body });
  }

  /**
   * DELETE /path.
   */
  async delete<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    return this.request<T>("DELETE", path, opts);
  }

  /**
   * Open a long-lived streaming GET with auth applied. Used by the SSE
   * resource — returns the raw Response so the caller can consume the body.
   *
   * No per-request timeout is applied: streams are long-lived by design, so
   * lifetime is controlled exclusively by the caller's AbortSignal.
   *
   * **Middleware scope**: `openStream` does NOT run the user middleware
   * pipeline. SSE lifecycle (long-lived, Last-Event-ID resume, reconnect)
   * is incompatible with the one-shot request/response middleware shape.
   * Auth injection still runs via the `fetchWithAuth` path.
   *
   * @param opts.signal - REQUIRED. A long-lived stream without a cancel
   *   signal leaks a connection forever, so the type enforces it. Fire-and-
   *   forget callers can pass `new AbortController().signal` explicitly
   *   (see `neverAbortingSignal()` in `streams.ts` for the documented
   *   escape hatch).
   */
  async openStream(
    path: string,
    opts: { headers?: Record<string, string>; signal: AbortSignal },
  ): Promise<Response> {
    const url = buildUrl(this.apiUrl, path);
    const headers: Record<string, string> = {
      Accept: "text/event-stream",
      ...(this.agentHeader ?? {}),
      ...(opts.headers ?? {}),
    };
    return this.fetchWithAuth(
      "GET",
      url,
      headers,
      undefined,
      opts.signal,
      requestScope("GET", path, headers),
    );
  }

  /**
   * Returns a rine-core HttpClient bound to the same principal, base URL,
   * and agent header as this SDKHttpClient, scoped to the given signal.
   *
   * Short-lived by contract — construct one per crypto operation, do not
   * cache. Cost is one object allocation (no network, no token fetch, no
   * file I/O at construction). The tokenFn closure reads the same config
   * dir and token cache as the SDK's REST path, so a refresh on either
   * side is visible to the other, and the SDK's own key cache is passed in so
   * peer-key reads survive past the operation that made them.
   *
   * Middleware scope: calls made through the returned client do NOT run
   * the SDK middleware pipeline.
   */
  getCoreHttpClient(opts: GetCoreHttpClientOptions = {}): CoreHttpClient {
    const { tier } = opts;
    return new CoreHttpClient({
      apiUrl: this.apiUrl,
      tokenFn: (force, scope) =>
        this.signer.token(force, tier === undefined ? scope : { ...scope, tier }),
      localAgent: this.signer.localAgent,
      defaultHeaders: this.agentHeader,
      canRefresh: this.signer.canRefresh,
      signal: opts.signal,
      keyCache: this.keyCache,
      keyPins: this.keyPins,
      ownIdentity: ownIdentityFor(this.configDir, this.signer.identity()),
    });
  }

  /**
   * @internal Mints agent-tier bearers for `agentId`, for a long-lived caller that
   * signs outside the request pipeline (the funnel relay binding its tunnel).
   * `force` bypasses the token cache.
   */
  agentTokenMint(agentId: string): (opts: { force: boolean }) => Promise<string> {
    return ({ force }) => this.signer.token(force, { tier: Tier.Agent, actor: agentId });
  }

  // -------------------------------------------------------------------------
  // Internal request machinery
  // -------------------------------------------------------------------------

  private async request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    opts: GetOptions & { body?: unknown } = {},
  ): Promise<T> {
    const res = await this.executeRequest(method, path, opts);
    if (res.status === 204 || res.headers.get("content-length") === "0") {
      return undefined as T;
    }
    return (await res.json()) as T;
  }

  /**
   * Like `request()` but also returns the HTTP status code. Used when
   * the caller must branch on status (e.g. 200 vs 202 for group join).
   */
  private async requestWithStatus<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    opts: GetOptions & { body?: unknown } = {},
  ): Promise<{ status: number; body: T }> {
    const res = await this.executeRequest(method, path, opts);
    if (res.status === 204 || res.headers.get("content-length") === "0") {
      return { status: res.status, body: undefined as T };
    }
    return { status: res.status, body: (await res.json()) as T };
  }

  /**
   * Clear the escrow files a previous process left behind (a leave or a
   * recovery ends the process that wrote them), once per client, on its first
   * request, for the agent this client's principal can act as (an agent
   * principal acts only as itself; the others sweep every local agent). Not
   * awaited and never throws: with nothing to clear it costs two
   * directory reads, and a pass that fails is retried by the MLS heartbeat.
   */
  private sweepEscrowOnce(): void {
    if (this._escrowSwept) return;
    this._escrowSwept = true;
    inBackground(() =>
      startupEscrowSweep(
        this.getCoreHttpClient(),
        this.configDir,
        this.signer.identity()?.agentId,
      ),
    );
  }

  /**
   * Shared request execution: builds context, runs middleware pipeline,
   * handles errors and timeouts, returns the validated Response.
   */
  private async executeRequest(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    opts: GetOptions & { body?: unknown } = {},
  ): Promise<Response> {
    this.sweepEscrowOnce();
    const { params, extraHeaders, signal, body, operation } = opts;
    const url = buildUrl(this.apiUrl, path, params);
    const headers = buildHeaders(this.agentHeader, extraHeaders, body);

    const ac = new AbortController();
    const timeoutId = setTimeout(() => ac.abort(), this.timeout);
    const fetchSignal = signal ? anySignal(signal, ac.signal) : ac.signal;

    if (operation === undefined) {
      throw new Error(
        `SDKHttpClient.${method.toLowerCase()}(${path}) was called without opts.operation — every resource method must set a RineOperation label.`,
      );
    }

    const ctx: RequestContext = {
      method,
      url,
      headers: new Headers(headers),
      body,
      signal: fetchSignal,
      operation,
      transport: "rest",
    };
    callMeta.set(ctx, {
      unauthenticated: opts.unauthenticated === true,
      path,
      tier: opts.tier,
    });

    try {
      const res = await this.pipeline(ctx);
      clearTimeout(timeoutId);

      if (!res.ok) {
        const { detail, code, body } = await parseError(res);
        raiseForStatus(res.status, detail, res, code, body);
      }

      return res;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === "AbortError") {
        if (signal?.aborted) {
          if (signal.reason instanceof RineTimeoutError) throw signal.reason;
          throw err;
        }
        throw new RineTimeoutError(
          `Request to ${method} ${path} timed out after ${this.timeout}ms`,
        );
      }
      throw err;
    }
  }

  /**
   * Build the innermost "core" transport function handed to
   * `composeMiddleware`. It reads from `ctx` *after* middleware has run
   * so header mutations (auth, tracing, redact) take effect on the wire.
   *
   * Core handles auth injection + 401 refresh — these are transport
   * concerns, so middleware sees one logical call, not per-retry
   * attempts.
   */
  private createCoreRequest(): (ctx: RequestContext) => Promise<Response> {
    return async (ctx: RequestContext) => {
      const meta = callMeta.get(ctx);
      const headers = headersToRecord(ctx.headers);
      const scope =
        meta === undefined || meta.unauthenticated
          ? undefined
          : requestScope(ctx.method, meta.path, headers, meta.tier);
      return this.fetchWithAuth(
        ctx.method,
        ctx.url,
        headers,
        serializeBody(ctx.body),
        ctx.signal,
        scope,
      );
    };
  }

  private async fetchWithAuth(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: string | undefined,
    fetchSignal: AbortSignal,
    scope: TokenScope | undefined,
  ): Promise<Response> {
    const doFetch = async (): Promise<Response> => {
      if (scope === undefined) {
        return fetch(url, { method, headers, body, signal: fetchSignal });
      }

      headers.Authorization = `Bearer ${await this.signer.requestToken(false, scope)}`;
      const res = await fetch(url, {
        method,
        headers,
        body,
        signal: fetchSignal,
      });

      // 401 → retry once (token might have just expired)
      if (res.status === 401) {
        headers.Authorization = `Bearer ${await this.signer.requestToken(true, scope)}`;
        return fetch(url, {
          method,
          headers,
          body,
          signal: fetchSignal,
        });
      }

      return res;
    };

    // 429 → honor Retry-After, backoff capped at 30s, cap at `maxRetries`
    // attempts. The 401 refresh branch inside `doFetch` is
    // independent of this loop: a refresh success returns directly and
    // does not consume a retry slot, matching the "one transport, one
    // logical call" principle that keeps middleware simple.
    let attempt = 0;
    while (true) {
      const res = await doFetch();
      if (res.status !== 429 || attempt >= this.maxRetries) {
        return res;
      }
      attempt += 1;
      const delayMs = parseRetryAfter(res.headers.get("Retry-After"), attempt);
      if (fetchSignal.aborted) return res;
      await sleepWithSignal(delayMs, fetchSignal);
    }
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Per-call metadata stashed outside the public `RequestContext` shape.
 * Keyed on the ctx via a WeakMap so GC cleans up after the call finishes.
 * Middleware authors can't accidentally depend on this — it's pure
 * transport bookkeeping.
 */
interface CallMeta {
  readonly unauthenticated: boolean;
  /** The route path, for the tier the request signs as. */
  readonly path: string;
  readonly tier: Tier | undefined;
}
const callMeta = new WeakMap<RequestContext, CallMeta>();

function buildUrl(
  baseUrl: string,
  path: string,
  params?: Record<string, string | number | boolean | undefined>,
): string {
  // Absolute URLs (e.g. poll_url from a profile) bypass base URL prepend.
  let url =
    path.startsWith("http://") || path.startsWith("https://")
      ? path
      : baseUrl + path;
  if (params) {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    if (qs) url += `?${qs}`;
  }
  return url;
}

function buildHeaders(
  agentHeader: Record<string, string> | undefined,
  extraHeaders: Record<string, string> | undefined,
  body?: unknown,
): Record<string, string> {
  const headers: Record<string, string> = {
    ...(agentHeader ?? {}),
    ...(extraHeaders ?? {}),
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

function headersToRecord(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

function serializeBody(body: unknown): string | undefined {
  if (body === undefined) return undefined;
  return JSON.stringify(body);
}

/**
 * The operator sentence, the machine-readable code and the parsed body out of
 * one error response.
 *
 * All three come from the same parse because the body can only be read once: a
 * second `res.json()` on a consumed Response yields nothing, which is how a
 * caller that reaches for the code afterwards silently gets none. `body` is the
 * JSON object the server sent, and absent for any other JSON value.
 */
async function parseError(
  res: Response,
): Promise<{ detail: string; code?: string; body?: RineErrorBody }> {
  try {
    const parsed = (await res.json()) as RineErrorBody & {
      detail?: string | unknown[];
    };
    const body =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? parsed
        : undefined;
    const code = typeof parsed.error === "string" ? parsed.error : undefined;
    if (typeof parsed.detail === "string")
      return { detail: parsed.detail, code, body };
    if (Array.isArray(parsed.detail)) {
      const detail = parsed.detail
        .map((e) => (typeof e === "string" ? e : (e as { msg: string }).msg))
        .join("; ");
      return { detail, code, body };
    }
    return { detail: res.statusText, code, body };
  } catch {
    // ignore parse failures
  }
  return { detail: res.statusText };
}

/**
 * Parse the `Retry-After` response header and pick a delay, capped at 30s.
 * Supports both numeric "seconds" and RFC 7231 HTTP-date forms;
 * falls back to exponential backoff (1s, 2s, 4s, ...) keyed on the attempt
 * counter when the server omits or emits an unparseable value.
 */
function parseRetryAfter(header: string | null, attempt: number): number {
  const MAX_DELAY_MS = 30_000;
  const fallback = Math.min(MAX_DELAY_MS, 2 ** (attempt - 1) * 1000);
  if (!header) return fallback;
  const asNumber = Number(header);
  if (Number.isFinite(asNumber) && asNumber >= 0) {
    return Math.min(MAX_DELAY_MS, asNumber * 1000);
  }
  const asDate = Date.parse(header);
  if (!Number.isNaN(asDate)) {
    return Math.max(0, Math.min(MAX_DELAY_MS, asDate - Date.now()));
  }
  return fallback;
}
