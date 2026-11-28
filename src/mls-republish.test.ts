/**
 * `republishMlsKeyPackages` hands core the dir, the agent and a core HTTP client
 * built from the SDK's own client, so the drain runs under the SDK's auth.
 */

import { describe, expect, it, vi } from "vitest";

const { drain } = vi.hoisted(() => ({
	drain: vi.fn(async () => ({ drained: 3, stored: 5 })),
}));

vi.mock("@rine-network/core", async () => {
	const actual =
		await vi.importActual<typeof import("@rine-network/core")>(
			"@rine-network/core",
		);
	return { ...actual, drainAndRepublishMlsKeyPackages: drain };
});

import { AGENT_ID } from "./_identity-stub.js";
import type { SDKHttpClient } from "./api/http.js";
import { republishMlsKeyPackages } from "./mls-republish.js";

describe("republishMlsKeyPackages", () => {
	it("test_republish_when_called_then_core_drains_the_dir_for_the_agent_over_the_sdks_core_client", async () => {
		const core = { marker: "core-client" };
		const getCoreHttpClient = vi.fn(() => core);
		const http = {
			configDir: "/tmp/rine-republish",
			getCoreHttpClient,
		} as unknown as SDKHttpClient;
		const signal = new AbortController().signal;

		const result = await republishMlsKeyPackages(http, AGENT_ID, { signal });

		expect(drain).toHaveBeenCalledWith("/tmp/rine-republish", AGENT_ID, core);
		expect(getCoreHttpClient).toHaveBeenCalledWith({ signal });
		expect(result).toEqual({ drained: 3, stored: 5 });
	});
});
