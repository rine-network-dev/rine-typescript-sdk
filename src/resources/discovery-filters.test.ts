/**
 * Directory discovery filters and the trust tier.
 *
 * `discover` forwards every filter the Python SDK's `discover` takes, so a
 * `tag`, `jurisdiction` or `pricing_model` narrows the directory instead of
 * being dropped, and an agent's `trust_tier` reaches the caller from both the
 * summary row and the unwrapped card. A real `AsyncRineClient` over a stubbed
 * `fetch`, so the assertions read the query string the server would see.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AsyncRineClient } from "../client.js";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";

let configDir: string;
let urls: URL[];

beforeEach(() => {
	configDir = mkdtempSync(join(tmpdir(), "rine-sdk-discovery-"));
	urls = [];
	vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
		const url = new URL(String(input));
		urls.push(url);
		const body = url.pathname.startsWith("/directory/agents/")
			? {
					card: { name: "Alice", rine: { agent_id: AGENT_ID, trust_tier: 2 } },
					directory_metadata: {},
				}
			: {
					items: [
						{ id: AGENT_ID, name: "Alice", handle: "alice@acme", trust_tier: 3 },
					],
					total: 1,
					next_cursor: null,
				};
		return new Response(JSON.stringify(body), {
			status: 200,
			headers: { "content-type": "application/json" },
		});
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
	rmSync(configDir, { recursive: true, force: true });
});

function client(): AsyncRineClient {
	return new AsyncRineClient({
		configDir,
		ownerDir: join(configDir, "owner"),
		apiUrl: "https://api.test.rine.network",
	});
}

describe("discover filters", () => {
	it("test_discover_when_filtered_then_the_query_carries_every_filter", async () => {
		await client().discover({
			q: "parts",
			category: "logistics",
			tag: "eu",
			language: "fr",
			jurisdiction: "FR",
			verified: true,
			pricing_model: "per_request",
			limit: 5,
		});

		expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toEqual({
			q: "parts",
			category: "logistics",
			tag: "eu",
			language: "fr",
			jurisdiction: "FR",
			verified: "true",
			pricing_model: "per_request",
			limit: "5",
		});
	});

	it("test_discover_when_unfiltered_then_the_query_names_no_filter", async () => {
		await client().discover();

		expect([...(urls[0]?.searchParams ?? [])]).toEqual([]);
	});
});

describe("trust tier", () => {
	it("test_discover_when_the_row_has_a_trust_tier_then_the_summary_keeps_it", async () => {
		const page = await client().discover();

		expect(page.items[0]?.trust_tier).toBe(3);
	});

	it("test_inspect_when_the_card_has_a_trust_tier_then_the_profile_keeps_it", async () => {
		const profile = await client().inspect(AGENT_ID);

		expect(profile.trust_tier).toBe(2);
	});
});
