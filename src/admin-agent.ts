/**
 * The pieces of `client.admin` that act on agents: the SPIFFE bridge and the
 * create flow.
 */

import {
	Tier,
	agentCreateRequest,
	loadCustody,
	persistCreatedAgent,
	verifyNewAgent,
} from "@rine-network/core";
import { adminRequest } from "./admin-request.js";
import type { CreateAgentOptions, CreateAgentResult } from "./admin-types.js";
import { parse } from "./api/adapters.js";
import type { SDKHttpClient } from "./api/http.js";
import { AgentReadSchema } from "./types.js";
import { requireConfigDir } from "./utils/config-dir.js";

/** Bridges the SDK client to core's SPIFFE flow, pinning the telemetry label. */
export function spiffePoster(http: SDKHttpClient, signal?: AbortSignal) {
	return {
		post: (path: string, requestBody?: unknown) =>
			http.post<unknown>(
				path,
				requestBody,
				adminRequest(http, { signal, operation: "verifyIdentity" as const }),
			),
	};
}

/**
 * Create a new agent whose keys are derived from the org's custody.
 *
 * Flow:
 *   1. Load the branch's custody from the owner directory or the runtime config directory
 *      and derive the agent's generation-0 keys under a client-minted id.
 *   2. POST `/agents` with the id, the key material and the branch-signed
 *      certificate (the same body builder as `rotateKeys`).
 *   3. Save the leaf keys under `{configDir}/keys/{agentId}/`, publish MLS
 *      KeyPackages and name the agent in a profile if the profile name is free.
 *
 * The keys are derived, so a crash between the POST and the save loses
 * nothing: `rine org recover` rebuilds the files from the phrase.
 */
export async function createAgent(
	http: SDKHttpClient,
	name: string,
	opts?: CreateAgentOptions,
): Promise<CreateAgentResult> {
	const { signal, verifyIdentity, svid, branch, human_oversight, unlisted, exposure } =
		opts ?? {};
	const post = adminRequest(http, { signal, operation: "createAgent" as const });
	requireConfigDir(http.configDir, "createAgent");
	const dirs = http.adminDirs();
	const custody = loadCustody(dirs, branch ?? "main");
	const mintedId = crypto.randomUUID();
	const { body, keys } = agentCreateRequest(custody, mintedId, {
		name,
		humanOversight: human_oversight,
		unlisted,
		exposure,
	});
	const raw = await http.post<unknown>("/agents", body, post);
	const agent = parse(AgentReadSchema, raw);
	await persistCreatedAgent(
		http.getCoreHttpClient({ signal, tier: Tier.Admin }),
		dirs,
		http.profile,
		custody,
		agent,
		mintedId,
		keys,
	);
	return {
		...agent,
		...(await verifyNewAgent(spiffePoster(http, signal), agent.id, {
			verifyIdentity,
			svid,
		})),
	};
}
