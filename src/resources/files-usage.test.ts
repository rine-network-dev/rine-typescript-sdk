/**
 * `filesUsage` is answered for one agent: the `X-Rine-Agent` of the call is the agent named by
 * `opts.agent`, else the client's own agent, resolved to an id the way `myBlobs` resolves it.
 */

import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AsyncRineClient } from "../client.js";

const OWN_ID = randomUUID();
const SIBLING_ID = randomUUID();
const AGENTS = [
	{ id: OWN_ID, handle: "me@acme.rine.network", name: "me" },
	{ id: SIBLING_ID, handle: "scout@acme.rine.network", name: "scout" },
];
const USAGE = { used_bytes: 0 };

type Get = { path: string; headers: Record<string, string> | undefined };

function makeClient() {
	const client = new AsyncRineClient({ agent: "me@acme.rine.network" });
	const gets: Get[] = [];
	// biome-ignore lint/suspicious/noExplicitAny: test override
	(client as any).http.getCoreHttpClient = () => ({
		localAgent: () => undefined,
		get: async (path: string, _query: unknown, headers?: Record<string, string>) => {
			gets.push({ path, headers });
			return path === "/agents" ? { items: AGENTS } : USAGE;
		},
	});
	return { client, usageHeaders: () => gets.filter((g) => g.path === "/org/files/usage").map((g) => g.headers) };
}

describe("filesUsage's acting agent", () => {
	it("is the agent named in opts.agent, resolved to its id", async () => {
		const { client, usageHeaders } = makeClient();

		await client.filesUsage({ agent: "scout@acme.rine.network" });

		expect(usageHeaders()).toEqual([{ "X-Rine-Agent": SIBLING_ID }]);
	});

	it("is the client's own agent when none is named, never the org-wide view", async () => {
		const { client, usageHeaders } = makeClient();

		await client.filesUsage();

		expect(usageHeaders()).toEqual([{ "X-Rine-Agent": OWN_ID }]);
	});
});
