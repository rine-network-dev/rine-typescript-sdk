/**
 * AdminClient — `client.admin`: the operations that act as the org or a branch.
 *
 * Every request signs at the admin tier, whatever its route. A client built with
 * `agentOnly: true` holds no org custody, so each method throws
 * `AdminTierUnavailableError` when called (reading `client.admin` never throws).
 */

import { verifyIdentitySpiffe } from "@rine-network/core";
import type { VerifyIdentityResult } from "@rine-network/core";
import { createAgent, spiffePoster } from "./admin-agent.js";
import { OrgAdmin } from "./admin-org.js";
import { adminRequest } from "./admin-request.js";
import type {
	CreateAgentOptions,
	CreateAgentResult,
	EraseOrgOptions,
	UpdateAgentPatch,
	UpdateOrgPatch,
	VerifyIdentityOptions,
} from "./admin-types.js";
import { parse } from "./api/adapters.js";
import type { SDKHttpClient } from "./api/http.js";
import type { IdentityResource } from "./resources/identity.js";
import { AgentReadSchema, OrgQuotasSchema } from "./types.js";
import type { AgentUuid, ErasureResult, OrgRead } from "./types.js";

export class AdminClient {
	private readonly org: OrgAdmin;

	constructor(
		private readonly http: SDKHttpClient,
		identity: IdentityResource,
	) {
		this.org = new OrgAdmin(http, identity);
	}

	/**
	 * Create a new agent whose keys derive from the org's custody; its leaf keys,
	 * MLS KeyPackages and a profile are written locally. See `admin-agent.ts`.
	 */
	createAgent(name: string, opts?: CreateAgentOptions): Promise<CreateAgentResult> {
		return createAgent(this.http, name, opts);
	}

	/**
	 * Prove control of a SPIFFE identity for `agentId`, elevating the org to
	 * trust tier 2. Delegates the challenge → SVID → verify orchestration to
	 * rine-core's `verifyIdentitySpiffe`.
	 *
	 * Throws `SpiffeVerificationError` (re-exported from `@rine-network/core`)
	 * when no SVID can be obtained — never a silent no-op — and propagates the
	 * typed `RineApiError` hierarchy for server 4xx/5xx responses.
	 *
	 * Route: `POST /agents/{id}/verify-svid/challenge` then
	 * `POST /agents/{id}/verify-svid`.
	 */
	async verifyIdentity(
		agentId: AgentUuid,
		opts?: VerifyIdentityOptions,
	): Promise<VerifyIdentityResult> {
		// The tier refusal comes first, as on the Python client: an agent-only
		// client has no custody, and that outranks a missing SVID.
		this.http.adminDirs();
		return verifyIdentitySpiffe(spiffePoster(this.http, opts?.signal), agentId, {
			svid: opts?.svid,
			log: opts?.log,
		});
	}

	async updateAgent(agentId: AgentUuid, patch: UpdateAgentPatch) {
		const raw = await this.http.patch<unknown>(
			`/agents/${agentId}`,
			patch,
			adminRequest(this.http, { operation: "updateAgent" as const }),
		);
		return parse(AgentReadSchema, raw);
	}

	async revokeAgent(agentId: AgentUuid) {
		const raw = await this.http.delete<unknown>(
			`/agents/${agentId}`,
			adminRequest(this.http, { operation: "revokeAgent" as const }),
		);
		return parse(AgentReadSchema, raw);
	}

	async getQuotas() {
		const raw = await this.http.get<unknown>(
			"/org/quotas",
			adminRequest(this.http, { operation: "getQuotas" as const }),
		);
		return parse(OrgQuotasSchema, raw);
	}

	updateOrg(patch: UpdateOrgPatch, opts?: { signal?: AbortSignal }): Promise<OrgRead> {
		return this.org.update(patch, opts);
	}

	eraseOrg(opts: EraseOrgOptions): Promise<ErasureResult> {
		return this.org.erase(opts);
	}

	exportOrg(opts?: { signal?: AbortSignal }): Promise<unknown[]> {
		return this.org.export(opts);
	}
}
