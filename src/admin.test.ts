/**
 * `client.admin`: every method acts as the org or a branch.
 *
 * Each request carries the admin tier whatever its route, and a client built
 * with `agentOnly` holds no org custody, so each method throws on call while
 * reading `client.admin` stays safe.
 */

import { AdminTierUnavailableError, Tier } from "@rine-network/core";
import {
	type CustodyFixture,
	makeCustodyFixture,
} from "@rine-network/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AGENT_ID, adminOf, makeHttpStub, sampleAgentRead } from "./_identity-stub.js";
import type { AdminClient } from "./admin.js";
import { SDKHttpClient } from "./api/http.js";
import { AsyncRineClient } from "./client.js";
import type { AgentUuid } from "./types.js";

const ORG_ID = "22222222-2222-4222-8222-222222222222";

const ORG = {
	id: ORG_ID,
	name: "Acme",
	slug: "acme",
	contact_email: null,
	country_code: null,
	trust_tier: 1,
	agent_count: 0,
	created_at: "2026-04-13T12:00:00Z",
};

interface Seen {
	method: string;
	path: string;
	tier: unknown;
}

/** A transport that answers each admin route and records the tier it was asked at. */
function recordingHttp(agentOnly: boolean): { http: SDKHttpClient; seen: Seen[] } {
	const seen: Seen[] = [];
	const answer = (method: string) => async (path: string, ...rest: unknown[]) => {
		const opts = rest.find(
			(r): r is { tier?: unknown } => typeof r === "object" && r !== null && "operation" in r,
		);
		seen.push({ method, path, tier: opts?.tier });
		if (path === "/whoami") return { org: ORG, principal: { kind: "org" }, agents: [] };
		if (path === "/org/quotas") return { tier: 1, quotas: {} };
		if (path === "/org") return ORG;
		if (path.startsWith("/orgs/") && method === "DELETE") {
			return {
				org_id: ORG_ID,
				erased_at: "2026-04-13T13:00:00Z",
				messages_deleted: 0,
				agents_deleted: 0,
				conversations_deleted: 0,
				groups_deleted: 0,
			};
		}
		if (path.startsWith("/orgs/")) return [];
		return sampleAgentRead(AGENT_ID);
	};
	// A real client, so the agent-only refusal under test is the product's own.
	const http = Object.assign(
		new SDKHttpClient({
			configDir: "/tmp/rine-admin-recording",
			...(agentOnly ? { agentOnly } : { ownerDir: "/tmp/rine-admin-recording-owner" }),
		}),
		{
			get: answer("GET"),
			patch: answer("PATCH"),
			delete: answer("DELETE"),
			post: answer("POST"),
		},
	) as unknown as SDKHttpClient;
	return { http, seen };
}

const CALLS: ReadonlyArray<[string, (a: AdminClient) => Promise<unknown>]> = [
	["updateAgent", (a) => a.updateAgent(AGENT_ID, { human_oversight: false })],
	["revokeAgent", (a) => a.revokeAgent(AGENT_ID)],
	["getQuotas", (a) => a.getQuotas()],
	["updateOrg", (a) => a.updateOrg({ name: "Acme" })],
	["eraseOrg", (a) => a.eraseOrg({ confirm: true })],
	["exportOrg", (a) => a.exportOrg()],
	["verifyIdentity", (a) => a.verifyIdentity(AGENT_ID as AgentUuid)],
	["createAgent", (a) => a.createAgent("alice")],
];

describe("AdminClient tier", () => {
	it.each(CALLS.filter(([name]) => !["verifyIdentity", "createAgent"].includes(name)))(
		"test_%s_when_called_then_every_request_signs_at_the_admin_tier",
		async (_name, call) => {
			const { http, seen } = recordingHttp(false);

			await call(adminOf(http));

			// The org-id lookup is a `/whoami` read any principal may make; the rest is the operation.
			const operation = seen.filter((s) => s.path !== "/whoami");
			expect(operation.length).toBeGreaterThan(0);
			for (const s of operation) expect(s.tier, `${s.method} ${s.path}`).toBe(Tier.Admin);
		},
	);

	describe("createAgent", () => {
		let fx: CustodyFixture;
		beforeEach(() => {
			fx = makeCustodyFixture();
		});
		afterEach(() => fx.cleanup());

		it("test_create_agent_when_called_then_post_agents_signs_at_the_admin_tier", async () => {
			const { http, posts } = makeHttpStub(fx);

			await adminOf(http).createAgent("alice");

			expect(posts[0]?.path).toBe("/agents");
			expect(posts[0]?.opts).toMatchObject({ tier: Tier.Admin });
		});
	});
});

describe("AdminClient on an agent-only client", () => {
	it.each(CALLS)(
		"test_%s_when_the_client_is_agent_only_then_it_throws_before_any_request",
		async (_name, call) => {
			const { http, seen } = recordingHttp(true);

			await expect(call(adminOf(http))).rejects.toBeInstanceOf(
				AdminTierUnavailableError,
			);
			expect(seen).toEqual([]);
		},
	);

	it("test_admin_when_the_client_is_agent_only_then_reading_the_property_does_not_throw", () => {
		const client = new AsyncRineClient({
			configDir: "/tmp/rine-admin-agent-only",
			apiUrl: "https://api.test",
			agentOnly: true,
		});

		expect(() => client.admin).not.toThrow();
		expect(client.admin).toBeDefined();
	});
});
