/**
 * `client.readSpendPolicy`: an agent's spend policy and how far to trust it.
 *
 * The Python SDK's `read_spend_policy`, backed by the same core function
 * (`loadPolicyWithTrust`), so both judge the policy on disk against the org key
 * the agent's published key chain names. `RINE_SPEND_POLICY=signed` makes an
 * unsigned policy untrusted; a policy that cannot be trusted reads as "confirm
 * every payment", never as a refusal of its caps.
 */

import {
	ConsentEnvError,
	type PolicyRead,
	type SpendPolicyMode,
	X402Error,
	X402_ERROR,
	loadPolicyWithTrust,
	spendPolicyModeFromEnv,
} from "@rine-network/core";
import type { SDKHttpClient } from "../api/http.js";

/**
 * The mode `RINE_SPEND_POLICY` names. A value core does not recognise is an
 * `X402Error` (`invalid-policy`) here, as it is on the Python SDK, rather than
 * the `ConsentEnvError` core's env readers throw.
 */
function modeFromEnv(): SpendPolicyMode {
	try {
		return spendPolicyModeFromEnv();
	} catch (err) {
		if (err instanceof ConsentEnvError) {
			throw new X402Error(X402_ERROR.INVALID_POLICY, err.message);
		}
		throw err;
	}
}

/**
 * @throws {X402Error} `RINE_SPEND_POLICY` holds a value it does not recognise.
 */
export async function readSpendPolicy(
	http: SDKHttpClient,
	agentId: string,
	opts: { signal?: AbortSignal } = {},
): Promise<PolicyRead> {
	return loadPolicyWithTrust(
		http.configDir,
		agentId,
		http.getCoreHttpClient({ signal: opts.signal }),
		modeFromEnv(),
	);
}
