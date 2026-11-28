// Support for the HTTP-client suites: not part of the published surface
// (see tsconfig.build.json, `src/_*.ts`).
import type { TierAuth, TokenFn } from "@rine-network/core";

/**
 * Stands in for rine-core's `createTierTokenFn` result, so a suite that is not
 * about signing gets a bearer without reading keys or minting over the network.
 * `tokenFn` receives each `(force, scope)` the client asks the signer for.
 */
export function stubTierAuth(
	tokenFn: TokenFn = async () => "stub-token",
): TierAuth {
	return {
		tokenFn,
		canRefresh: true,
		localAgent: () => undefined,
		agentAuth: () => undefined,
		adminAuth: () => undefined,
		reset: () => {},
	};
}
