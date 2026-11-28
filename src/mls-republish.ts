/** Discard an agent's MLS KeyPackage pool and publish a fresh one. */

import { drainAndRepublishMlsKeyPackages } from "@rine-network/core";
import type { MlsCutoverResult } from "@rine-network/core";
import type { SDKHttpClient } from "./api/http.js";
import type { AgentUuid } from "./types.js";

/**
 * Claim the agent's whole KeyPackage pool out of the server, discard it, and
 * publish a fresh one minted by the current MLS core. Run it once when
 * upgrading from a release whose KeyPackages the current core cannot read: a
 * peer adding this agent to a group would otherwise fail on every stale entry.
 *
 * The device must hold the agent's current key generation, or this throws
 * `MlsKeyNotCurrentError` before anything is claimed.
 */
export function republishMlsKeyPackages(
	http: SDKHttpClient,
	agentId: AgentUuid,
	opts?: { signal?: AbortSignal },
): Promise<MlsCutoverResult> {
	return drainAndRepublishMlsKeyPackages(
		http.configDir,
		agentId,
		http.getCoreHttpClient({ signal: opts?.signal }),
	);
}
