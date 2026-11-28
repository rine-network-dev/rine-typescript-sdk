/**
 * Per-operation signing through the SDK's HTTP client.
 *
 * Each request signs as the least principal that may make it: an agent-route
 * request as the dir's own agent, an admin-route request as the org, and an
 * agent-only client refuses the second. These tests read the `sub` claim of the
 * client assertion the token mint receives, so they pin who actually signed.
 */

import { AdminTierUnavailableError, Tier } from "@rine-network/core";
import {
	FIXTURE_ORG_ID,
	type CustodyFixture,
	makeCustodyFixture,
	seedAgentRuntime,
} from "@rine-network/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SDKHttpClient } from "./http.js";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";

let fx: CustodyFixture;
let subjects: string[];

/** The `sub` of a client assertion posted to the token route. */
function subjectOf(body: string): string {
	const assertion = decodeURIComponent(
		body.match(/client_assertion=([^&]+)/)?.[1] ?? "",
	);
	const claims = JSON.parse(
		Buffer.from(assertion.split(".")[1] ?? "", "base64url").toString(),
	) as { sub: string };
	return claims.sub;
}

beforeEach(() => {
	fx = makeCustodyFixture();
	seedAgentRuntime(fx.dirs.configDir, AGENT_ID, { cacheToken: false });
	subjects = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: { body?: unknown }) => {
			if (String(url).endsWith("/oauth/token")) {
				subjects.push(subjectOf(String(init?.body)));
				return new Response(
					JSON.stringify({
						access_token: "t",
						expires_in: 900,
						token_type: "bearer",
					}),
					{ status: 200 },
				);
			}
			return new Response("{}", {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	fx.cleanup();
});

function client(opts: { agentOnly?: boolean } = {}): SDKHttpClient {
	return new SDKHttpClient({
		apiUrl: "https://api.test",
		configDir: fx.dirs.configDir,
		ownerDir: opts.agentOnly ? undefined : fx.dirs.ownerDir,
		agentOnly: opts.agentOnly,
	});
}

describe("per-operation signing", () => {
	it("test_get_when_the_route_is_an_agent_route_then_the_dirs_agent_signs", async () => {
		await client().get("/whoami", { operation: "whoami" });

		expect(subjects).toEqual([`agent:${AGENT_ID}`]);
	});

	it("test_get_when_the_route_is_an_admin_route_then_the_org_signs", async () => {
		await client().get("/org/quotas", { operation: "getQuotas" });

		expect(subjects).toEqual([`org:${FIXTURE_ORG_ID}`]);
	});

	it("test_get_when_the_caller_forces_the_admin_tier_then_an_agent_route_signs_as_the_org", async () => {
		await client().get("/whoami", { operation: "whoami", tier: Tier.Admin });

		expect(subjects).toEqual([`org:${FIXTURE_ORG_ID}`]);
	});

	it("test_get_when_an_agent_only_client_asks_for_an_admin_route_then_it_is_refused_before_the_wire", async () => {
		const http = client({ agentOnly: true });

		await expect(
			http.get("/org/quotas", { operation: "getQuotas" }),
		).rejects.toBeInstanceOf(AdminTierUnavailableError);
		expect(subjects).toEqual([]);
	});

	it("test_get_when_an_agent_only_client_asks_for_an_agent_route_then_the_agent_signs", async () => {
		await client({ agentOnly: true }).get("/whoami", { operation: "whoami" });

		expect(subjects).toEqual([`agent:${AGENT_ID}`]);
	});
});
