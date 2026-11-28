/** `listAgents` lists the whole org through the admin tier, and an agent-only client lists itself. */

import {
	type CustodyFixture,
	FIXTURE_ORG_ID,
	makeCustodyFixture,
	seedAgentRuntime,
} from "@rine-network/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SDKHttpClient } from "../api/http.js";
import { IdentityResource } from "./identity.js";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";

let fx: CustodyFixture;
let subjects: string[];

beforeEach(() => {
	fx = makeCustodyFixture();
	seedAgentRuntime(fx.dirs.configDir, AGENT_ID, { cacheToken: false });
	subjects = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: { body?: unknown }) => {
			if (String(url).endsWith("/oauth/token")) {
				const jws = decodeURIComponent(
					String(init?.body).match(/client_assertion=([^&]+)/)?.[1] ?? "",
				);
				const claims = JSON.parse(
					Buffer.from(jws.split(".")[1] ?? "", "base64url").toString(),
				) as { sub: string };
				subjects.push(claims.sub);
				return Response.json({ access_token: "t", expires_in: 900, token_type: "bearer" });
			}
			return Response.json({ items: [] });
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	fx.cleanup();
});

function identity(agentOnly: boolean): IdentityResource {
	return new IdentityResource(
		new SDKHttpClient({
			apiUrl: "https://api.test",
			configDir: fx.dirs.configDir,
			ownerDir: agentOnly ? undefined : fx.dirs.ownerDir,
			agentOnly,
		}),
	);
}

describe("IdentityResource.listAgents", () => {
	it("test_list_agents_when_the_org_root_is_held_then_the_org_signs", async () => {
		await identity(false).listAgents();

		expect(subjects).toEqual([`org:${FIXTURE_ORG_ID}`]);
	});

	it("test_list_agents_when_the_client_is_agent_only_then_the_agent_signs", async () => {
		await identity(true).listAgents();

		expect(subjects).toEqual([`agent:${AGENT_ID}`]);
	});
});
