/**
 * `client.funnel.serve` through the real `runRelay`. Only the wire is fake: the
 * hook lookup answers over a stubbed `fetch`, and the tunnel is core's
 * `connectTunnel` replaced on the module the SDK hands to `relaySeams`, which is
 * also what proves the seams reach it.
 */

import { saveHookSecret } from "@rine-network/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_ID, type FunnelRig, HOOK, makeFunnelRig } from "../_funnel-rig.js";
import { ConfigError } from "../errors.js";

const connectTunnelMock = vi.hoisted(() => vi.fn());

vi.mock("@rine-network/core", async (importOriginal) => {
	const original = (await importOriginal()) as Record<string, unknown>;
	return { ...original, connectTunnel: connectTunnelMock };
});

const { RelayFatalError, UnsupportedTierError, EmptyHookSecretError } = await import(
	"@rine-network/core"
);

const SECRET = "c".repeat(64);
let rig: FunnelRig;
let hook: Record<string, unknown>;

beforeEach(() => {
	hook = { ...HOOK };
	connectTunnelMock.mockReset();
	connectTunnelMock.mockResolvedValue({ caps: {}, close() {}, onClose() {} });
	rig = makeFunnelRig(() => ({ items: [hook], total: 1 }));
	saveHookSecret(rig.configDir, AGENT_ID, "default", SECRET);
});
afterEach(() => rig.cleanup());

/** Aborts the relay on its first tunnel, then runs the caller's own sink. */
function stopOnTunnel(sink: (event: unknown) => void | Promise<void>) {
	const controller = new AbortController();
	const events: unknown[] = [];
	return {
		signal: controller.signal,
		events,
		onEvent: (event: { type: string; data?: { state?: string } }) => {
			events.push(event);
			if (event.data?.state === "tunnel_connected") controller.abort();
			return sink(event);
		},
	};
}

describe("serve over the real relay", () => {
	it("serve_whenHookResolves_thenTheTunnelIsDialledWithTheServersRowAndAnAgentToken", async () => {
		const run = stopOnTunnel(() => {});
		await expect(rig.funnel.serve(AGENT_ID, run)).resolves.toEqual({ reason: "stopped" });
		expect(connectTunnelMock).toHaveBeenCalledWith(
			expect.objectContaining({
				controlWsUrl: HOOK.control_ws_url,
				hostname: HOOK.hostname,
				agentId: AGENT_ID,
				token: expect.any(String),
			}),
		);
	});

	it.each([
		["throws", () => { throw new Error("sink bug"); }],
		["rejects", () => Promise.reject(new Error("sink bug"))],
	])("serve_whenTheSink%s_thenTheRelayRunsOnAndStopsNormally", async (_name, sink) => {
		const run = stopOnTunnel(sink);
		await expect(rig.funnel.serve(AGENT_ID, run)).resolves.toEqual({ reason: "stopped" });
		expect(run.events.length).toBeGreaterThan(1);
	});
});

describe("serve refusals are ConfigErrors", () => {
	it("serve_whenTierIsUnknown_thenUnsupportedTierErrorAndNoTunnel", async () => {
		hook.termination = "future_tier";
		const refusal = rig.funnel.serve(AGENT_ID);
		await expect(refusal).rejects.toBeInstanceOf(UnsupportedTierError);
		await expect(refusal).rejects.toBeInstanceOf(ConfigError);
		await expect(refusal).rejects.toBeInstanceOf(RelayFatalError);
		expect(connectTunnelMock).not.toHaveBeenCalled();
	});

	it("serve_whenNoSecretOrABlankOne_thenEmptyHookSecretErrorBeforeAnyRequest", async () => {
		const other = makeFunnelRig();
		try {
			const refusal = other.funnel.serve(AGENT_ID, { secret: " \n" });
			await expect(refusal).rejects.toBeInstanceOf(EmptyHookSecretError);
			await expect(refusal).rejects.toBeInstanceOf(ConfigError);
			expect(other.calls).toHaveLength(0);
		} finally {
			other.cleanup();
		}
	});

	it("serve_whenControlUrlIsNotWss_thenRefusedBeforeTheTokenIsSent", async () => {
		hook.control_ws_url = "ws://funnel.example.test/_funnel/v1";
		const refusal = rig.funnel.serve(AGENT_ID);
		await expect(refusal).rejects.toBeInstanceOf(ConfigError);
		await expect(refusal).rejects.toThrow(/not a wss:\/\/ URL/);
		expect(connectTunnelMock).not.toHaveBeenCalled();
	});

	it("serve_whenZeroTrustHostnameIsAnotherAgents_thenRefusedBeforeAnyCert", async () => {
		Object.assign(hook, { termination: "zero_trust", hostname: "default.notmine.hook.rine.network" });
		const refusal = rig.funnel.serve(AGENT_ID);
		await expect(refusal).rejects.toBeInstanceOf(ConfigError);
		await expect(refusal).rejects.toThrow(/does not belong to agent/);
		expect(connectTunnelMock).not.toHaveBeenCalled();
	});
});
