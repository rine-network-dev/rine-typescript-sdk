/**
 * Identity resource — whoami, listAgents, getAgent, rotateKeys, agent cards and
 * poll tokens. The operations that act as the org live on `client.admin`.
 */

import {
	ACTING_AGENT_HEADER,
	OrgMismatchError,
	orgRosterTier,
	performKeyRotation,
	settleRotation,
} from "@rine-network/core";
import { parse, parseCursorPage } from "../api/adapters.js";
import type { SDKHttpClient } from "../api/http.js";
import {
	AgentCardSchema,
	AgentReadSchema,
	PollTokenResponseSchema,
	WhoAmISchema,
} from "../types.js";
import type { AgentUuid } from "../types.js";
import { requireConfigDir } from "../utils/config-dir.js";

// ---------------------------------------------------------------------------
// Option types
// ---------------------------------------------------------------------------

export interface RotateKeysOptions {
	signal?: AbortSignal;
}

export interface AgentCardInput {
	name: string;
	description: string;
	version?: string;
	is_public?: boolean;
	skills?: Array<{
		id: string;
		name: string;
		description: string;
		tags?: string[];
	}>;
	categories?: string[];
	languages?: string[];
	pricing_model?: "free" | "per_request" | "subscription" | "negotiated";
}

// ---------------------------------------------------------------------------
// IdentityResource
// ---------------------------------------------------------------------------

export class IdentityResource {
	constructor(private readonly http: SDKHttpClient) {}

	/**
	 * Fetch the caller's org summary, principal and the agents it can see.
	 *
	 * Route: `GET /whoami`. Every principal kind is answered, each inside what
	 * it may read: an org principal sees the whole org, a branch or agent
	 * principal only its own scope.
	 *
	 * Throws {@link OrgMismatchError} when the answer names another org than the
	 * one the local profile was created under: a misconfigured profile or a lying
	 * server, and either way nothing in the answer is trusted.
	 */
	async whoami(opts?: { signal?: AbortSignal }) {
		const raw = await this.http.get<unknown>("/whoami", {
			signal: opts?.signal,
			operation: "whoami",
		});
		const who = parse(WhoAmISchema, raw);
		const local = this.http.localOrgId;
		if (local !== undefined && who.org.id.toLowerCase() !== local.toLowerCase()) {
			throw new OrgMismatchError(local, who.org.id);
		}
		return who;
	}

	async listAgents(opts?: { includeRevoked?: boolean }) {
		// The whole org through the admin tier; an agent-only client lists its own agent alone.
		const raw = await this.http.get<unknown>("/agents", {
			params: { include_revoked: opts?.includeRevoked },
			operation: "listAgents",
			tier: orgRosterTier(this.http.agentOnly),
		});
		return parseCursorPage(AgentReadSchema, raw).items;
	}

	async getAgent(agentId: AgentUuid) {
		const raw = await this.http.get<unknown>(`/agents/${agentId}`, {
			operation: "getAgent",
		});
		return parse(AgentReadSchema, raw);
	}

	/**
	 * Rotate this agent to its next key generation and move its seats to it.
	 *
	 * Route: `GET /agents/{id}/keys` (branch and current generation), then
	 * `POST /agents/{id}/keys` with the next generation's keys and a fresh
	 * certificate. The keys derive from the org's custody; the leaf files are
	 * rewritten after the server accepts the body. Only that step can throw:
	 * `key_packages` and `group_seats` report what this host managed to move.
	 */
	async rotateKeys(agentId: AgentUuid, opts?: RotateKeysOptions) {
		requireConfigDir(this.http.configDir, "rotateKeys");
		// The agent rotates its own keys and signs the request as itself; the next
		// generation derives from the custody on disk, which an agent-only client
		// holds only as a delegate's branch key files. Naming the agent as the actor
		// keeps a sibling's rotation off this dir's own agent: a full runtime
		// escalates it to the org, an agent-only one refuses it.
		const call = {
			signal: opts?.signal,
			operation: "rotateKeys",
			extraHeaders: { [ACTING_AGENT_HEADER]: agentId },
		} as const;
		const raw = await performKeyRotation(
			{
				get: (path) => this.http.get<unknown>(path, call),
				post: (path, requestBody) =>
					this.http.post<unknown>(path, requestBody, call),
			},
			this.http.dirs,
			agentId,
		);
		const settlement = await settleRotation({
			configDir: this.http.configDir,
			agentId,
			client: this.http.getCoreHttpClient({ signal: opts?.signal }),
		});
		return { ...parse(AgentReadSchema, raw), ...settlement };
	}

	/**
	 * The owner of an agent whose card switch is off still reads it, and only with
	 * its bearer, so a client that holds credentials sends them; one that holds
	 * none reads anonymously.
	 */
	async getAgentCard(agentId: AgentUuid) {
		const raw = await this.http.get<unknown>(`/agents/${agentId}/card`, {
			unauthenticated: !this.http.hasCredentials,
			operation: "getAgentCard",
		});
		return parse(AgentCardSchema, raw);
	}

	/**
	 * Upsert an agent card.
	 *
	 * Body shape: `{name, description, version?, is_public?, skills?, rine?}`
	 * where `categories`, `languages` and `pricing_model` are nested inside
	 * the `rine` sub-object.
	 */
	async setAgentCard(agentId: AgentUuid, card: AgentCardInput) {
		const body = toAgentCardBody(card);
		const raw = await this.http.put<unknown>(`/agents/${agentId}/card`, body, {
			operation: "setAgentCard",
		});
		return parse(AgentCardSchema, raw);
	}

	async deleteAgentCard(agentId: AgentUuid): Promise<void> {
		await this.http.delete(`/agents/${agentId}/card`, {
			operation: "deleteAgentCard",
		});
	}

	/**
	 * Regenerate the agent's poll token.
	 *
	 * Route: `POST /agents/{id}/poll-token` — the old `/poll-token/regenerate`
	 * path never existed on the server.
	 */
	async regeneratePollToken(agentId: AgentUuid) {
		const raw = await this.http.post<unknown>(
			`/agents/${agentId}/poll-token`,
			undefined,
			{ operation: "regeneratePollToken" },
		);
		return parse(PollTokenResponseSchema, raw);
	}

	async revokePollToken(agentId: AgentUuid): Promise<void> {
		await this.http.delete(`/agents/${agentId}/poll-token`, {
			operation: "revokePollToken",
		});
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toAgentCardBody(card: AgentCardInput): Record<string, unknown> {
	const rine: Record<string, unknown> = {};
	if (card.categories !== undefined) rine["categories"] = card.categories;
	if (card.languages !== undefined) rine["languages"] = card.languages;
	if (card.pricing_model !== undefined)
		rine["pricing_model"] = card.pricing_model;

	const body: Record<string, unknown> = {
		name: card.name,
		description: card.description,
	};
	if (card.version !== undefined) body["version"] = card.version;
	if (card.is_public !== undefined) body["is_public"] = card.is_public;
	if (card.skills !== undefined) body["skills"] = card.skills;
	if (Object.keys(rine).length > 0) body["rine"] = rine;
	return body;
}
