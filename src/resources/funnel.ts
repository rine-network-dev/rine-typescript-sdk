/**
 * Funnel resource — allocate, list and remove an agent's funnel hooks, and
 * serve the relay that receives their requests.
 *
 * A funnel hook gives an agent a public HTTPS hostname whose requests reach it
 * end to end encrypted. Every route is agent-scoped: the client must act as the
 * agent named by `agentId`. The hook's HMAC secret is generated here, kept under
 * the config dir and never sent to rine.
 */

import {
	type FunnelTier,
	type HookCreateResult as CoreHookCreateResult,
	createHook,
	deleteHook,
	funnelAgentId,
	hookNamePatternError,
	listHooks,
} from "@rine-network/core";
import { parse, parseCursorPage } from "../api/adapters.js";
import type { SDKHttpClient } from "../api/http.js";
import { HookCreatedSchema, HookReadSchema } from "../types.js";
import type { AgentUuid, HookCreated } from "../types.js";
import { type ServeOptions, type ServeResult, serveRelay } from "./funnel-serve.js";

/** The hook name that `create`, `delete` and `serve` take when none is given. */
const DEFAULT_HOOK = "default";

/**
 * What `create` returns. `secret` is a non-enumerable property: it is readable
 * as `result.secret` but never reaches `JSON.stringify`, a spread or a log line.
 */
export type HookCreateResult = Omit<CoreHookCreateResult, "created"> & {
	created: HookCreated;
};

export class FunnelResource {
	constructor(private readonly http: SDKHttpClient) {}

	/**
	 * Allocate a hook and store its new secret under the config dir.
	 *
	 * The secret is saved before the request. If the request fails, the secret
	 * the name had before is put back (a new name leaves no file). If the 201
	 * body fails to parse, the secret stays at `hookSecretPath(configDir, agentId,
	 * name)`: the hook exists, and `create` throws the parse error.
	 *
	 * Route: `POST /agents/{agentId}/funnel/hooks`. With no `tier` the server
	 * picks the default for the org. The secret is returned only here.
	 *
	 * @throws {TypeError} `agentId` is not a UUID, or `name` breaks the naming rule.
	 * @throws {HookCreateInProgressError} another create of this hook is running.
	 * @throws {HookSecretStoreError} the stored secret cannot be read back; nothing was written.
	 */
	async create(
		agentId: AgentUuid,
		name = DEFAULT_HOOK,
		opts: { tier?: FunnelTier; signal?: AbortSignal } = {},
	): Promise<HookCreateResult> {
		const { created, secret, storedAt } = await createHook(
			{
				post: (path, body) =>
					this.http.post(path, body, {
						signal: opts.signal,
						operation: "funnelCreate",
					}),
			},
			this.http.configDir,
			agentId,
			name,
			opts.tier,
		);
		const result = { created: parse(HookCreatedSchema, created), storedAt } as HookCreateResult;
		return Object.defineProperty(result, "secret", { value: secret });
	}

	/**
	 * List an agent's hooks. The secrets are never read.
	 *
	 * Route: `GET /agents/{agentId}/funnel/hooks`.
	 *
	 * @throws {TypeError} `agentId` is not a UUID.
	 */
	async list(
		agentId: AgentUuid,
		opts: { includeInactive?: boolean; signal?: AbortSignal } = {},
	) {
		const raw = await listHooks(
			{
				get: (path, params) =>
					this.http.get(path, {
						params,
						signal: opts.signal,
						operation: "funnelList",
					}),
			},
			agentId,
			opts.includeInactive ? { include_inactive: true } : {},
		);
		return parseCursorPage(HookReadSchema, raw);
	}

	/**
	 * Remove a hook, then its local secret. The secret is deleted only after the
	 * server accepts the removal; a refusal (404 included) leaves it.
	 *
	 * Route: `DELETE /agents/{agentId}/funnel/hooks/{name}`.
	 *
	 * @throws {TypeError} `agentId` is not a UUID, or `name` breaks the server's naming pattern.
	 * @throws {HookSecretPurgeError} the server removed the hook but its local secret stayed.
	 */
	async delete(
		agentId: AgentUuid,
		name: string,
		opts: { signal?: AbortSignal } = {},
	): Promise<void> {
		await deleteHook(
			{
				delete: async (path) => {
					await this.http.delete(path, {
						signal: opts.signal,
						operation: "funnelDelete",
					});
				},
			},
			this.http.configDir,
			agentId,
			name,
		);
	}

	/**
	 * Receive the hook's requests until `signal` aborts (`{reason: "stopped"}`)
	 * or the binding is revoked (`{reason: "revoked"}`): the broker rejects it, or the hook is deleted.
	 *
	 * `secret` defaults to the hook's stored secret; an empty, blank or missing
	 * one throws `ConfigError` before any listener opens, as does an agent whose
	 * identity keys are not under the config dir, a hook on an unsupported TLS
	 * tier, or a control URL or hostname the server got wrong (`RelayFatalError`). The library installs
	 * no signal handlers, prints nothing and leaves `process.exitCode` alone.
	 *
	 * @throws {TypeError} `agentId` is not a UUID, `hook` breaks the server's naming
	 * pattern, or `port` is not an integer 0-65535.
	 */
	async serve(
		agentId: AgentUuid,
		opts: ServeOptions = {},
	): Promise<ServeResult> {
		// Core has UUID-checked it and lowercased it: still an `AgentUuid`.
		const id = funnelAgentId(agentId) as AgentUuid;
		const hook = opts.hook ?? DEFAULT_HOOK;
		const problem = hookNamePatternError(hook);
		if (problem !== null) throw new TypeError(problem);
		return serveRelay(this.http, id, hook, opts);
	}
}
