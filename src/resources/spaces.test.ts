/**
 * `client.space(group)`: nothing is requested until a verb is called, and a verb reaches the space
 * of the resolved group as the resolved agent. The core HTTP client is a recording fake; the space
 * protocol behind it is the real one.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedAgentKeys } from "@rine-network/core/testing";
import { afterEach, describe, expect, it } from "vitest";
import { AsyncRineClient } from "../client.js";

const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const AGENT_ID = "11111111-1111-4111-8111-111111111111";
const NOW = "2026-04-11T12:00:00Z";

const GROUP_ROW = { id: GROUP_ID, name: "dev", handle: "#dev@acme.rine.network", created_at: NOW };
const AGENT_ROW = { id: AGENT_ID, handle: "me@acme.rine.network", name: "me", created_at: NOW };

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function clientWithFakeCore() {
	const configDir = mkdtempSync(join(tmpdir(), "rine-space-"));
	dirs.push(configDir);
	seedAgentKeys(configDir, AGENT_ID);
	const paths: string[] = [];
	const core = {
		localAgent: () => undefined,
		get: async (path: string) => {
			paths.push(path);
			if (path === "/agents") return { items: [AGENT_ROW], total: 1, next_cursor: null };
			if (path === `/groups/${GROUP_ID}`) return GROUP_ROW;
			throw new Error(`stop at ${path}`);
		},
	};
	const client = new AsyncRineClient({ configDir });
	// biome-ignore lint/suspicious/noExplicitAny: the fake stands in for the network
	(client as any).http.getCoreHttpClient = () => core;
	return { client, paths };
}

describe("client.space", () => {
	it("test_space_when_opened_then_makes_no_request", () => {
		const { client, paths } = clientWithFakeCore();
		client.space(GROUP_ID);
		expect(paths).toEqual([]);
	});

	it("test_space_when_verb_called_then_resolves_the_agent_and_group_and_reads_that_groups_space", async () => {
		const { client, paths } = clientWithFakeCore();
		await expect(client.space(GROUP_ID).usage()).rejects.toThrow(`stop at /groups/${GROUP_ID}/space`);
		expect(paths).toContain("/agents");
		expect(paths).toContain(`/groups/${GROUP_ID}`);
		expect(paths).toContain(`/groups/${GROUP_ID}/space`);
	});

	it("test_space_when_a_verb_fails_then_the_next_verb_resolves_again", async () => {
		const { client, paths } = clientWithFakeCore();
		const space = client.space(GROUP_ID);
		await expect(space.usage()).rejects.toThrow();
		const before = paths.length;
		await expect(space.ls()).rejects.toThrow();
		expect(paths.length).toBeGreaterThan(before);
	});
});
