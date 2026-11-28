/** `client.funnel.serve` up to the relay: what it checks and what it hands `runRelay`. */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { saveHookSecret } from "@rine-network/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_ID, type FunnelRig, makeFunnelRig } from "../_funnel-rig.js";
import { ConfigError } from "../errors.js";
import type { AgentUuid } from "../types.js";

const runRelayMock = vi.hoisted(() => vi.fn());

vi.mock("@rine-network/core", async (importOriginal) => {
	const original = (await importOriginal()) as Record<string, unknown>;
	return { ...original, runRelay: runRelayMock };
});

let rig: FunnelRig;
const SECRET = "c".repeat(64);

beforeEach(() => {
	runRelayMock.mockReset();
	runRelayMock.mockResolvedValue({ reason: "stopped" });
	rig = makeFunnelRig();
});
afterEach(() => rig.cleanup());

const lastDeps = () => runRelayMock.mock.calls[0]?.[0];

describe("FunnelResource.serve", () => {
	it("serve_whenSecretStored_runsRelayWithItAndReturnsItsResult", async () => {
		saveHookSecret(rig.configDir, AGENT_ID, "default", SECRET);
		runRelayMock.mockResolvedValue({ reason: "revoked" });
		const controller = new AbortController();
		const result = await rig.funnel.serve(AGENT_ID, { port: 0, signal: controller.signal });
		expect(result).toEqual({ reason: "revoked" });
		expect(lastDeps()).toMatchObject({
			agentId: AGENT_ID,
			hookName: "default",
			port: 0,
			secret: SECRET,
			configDir: rig.configDir,
			signal: controller.signal,
		});
		await expect(lastDeps().mintToken({ force: false })).resolves.toEqual(expect.any(String));
	});

	it("serve_whenExplicitSecretGiven_prefersItOverStored", async () => {
		saveHookSecret(rig.configDir, AGENT_ID, "default", SECRET);
		await rig.funnel.serve(AGENT_ID, { secret: "d".repeat(64) });
		expect(lastDeps().secret).toBe("d".repeat(64));
	});

	it("serve_whenAgentIdUppercase_runsRelayAsLowercaseId", async () => {
		saveHookSecret(rig.configDir, AGENT_ID, "default", SECRET);
		await rig.funnel.serve(AGENT_ID.toUpperCase() as AgentUuid);
		expect(lastDeps().agentId).toBe(AGENT_ID);
	});

	it("serve_whenHookGiven_readsThatHooksStoredSecret", async () => {
		saveHookSecret(rig.configDir, AGENT_ID, "stripe", "e".repeat(64));
		await rig.funnel.serve(AGENT_ID, { hook: "stripe" });
		expect(lastDeps()).toMatchObject({ hookName: "stripe", secret: "e".repeat(64) });
	});
});

describe("FunnelResource.serve preflight", () => {
	it.each([-1, 65_536, 1.5, Number.NaN])(
		"serve_whenPortIs%s_throwsTypeErrorBeforeAnyNetworkCall",
		async (port) => {
			const refusal = rig.funnel.serve(AGENT_ID, { port, secret: SECRET });
			await expect(refusal).rejects.toThrow(TypeError);
			await expect(refusal).rejects.toThrow(/Invalid port/);
			expect(runRelayMock).not.toHaveBeenCalled();
			expect(rig.calls).toHaveLength(0);
		},
	);

	it.each(["../x", "Bad--name"])("serve_whenHookIs%s_throwsTypeErrorBeforeTheRelay", async (hook) => {
		await expect(rig.funnel.serve(AGENT_ID, { hook, secret: SECRET })).rejects.toThrow(TypeError);
		expect(runRelayMock).not.toHaveBeenCalled();
	});

	it("serve_whenHookIsAShortLegacyName_stillRuns", async () => {
		await rig.funnel.serve(AGENT_ID, { hook: "ab", secret: SECRET });
		expect(lastDeps().hookName).toBe("ab");
	});

	it("serve_whenIdentityKeysMissing_throwsConfigErrorWithCliSentence", async () => {
		rmSync(join(rig.configDir, "keys"), { recursive: true });
		const refusal = rig.funnel.serve(AGENT_ID, { secret: SECRET });
		await expect(refusal).rejects.toBeInstanceOf(ConfigError);
		await expect(refusal).rejects.toThrow(
			`Agent identity keys not found under ${rig.configDir}/keys/${AGENT_ID}/ — register first.`,
		);
		expect(runRelayMock).not.toHaveBeenCalled();
	});
});

describe("FunnelResource.serve events and aborts", () => {
	it("serve_whenAbortedDuringBackoff_sleepSeamResolvesAtOnce", async () => {
		const controller = new AbortController();
		let slept = 0;
		runRelayMock.mockImplementation(async (deps) => {
			const started = performance.now();
			const backoff = deps.seams.sleep(30_000, controller.signal);
			controller.abort();
			await backoff;
			slept = performance.now() - started;
			return { reason: "stopped" };
		});
		await rig.funnel.serve(AGENT_ID, { secret: SECRET, signal: controller.signal });
		expect(slept).toBeLessThan(1_000);
	});

	it("serve_whenReconnectErrorEmitted_sinkSeesMessageOnly", async () => {
		runRelayMock.mockImplementation(async (deps) => {
			const token = { token: "t0k" };
			deps.onEvent({
				type: "reconnect_error",
				attempt: 2,
				error: Object.assign(new Error("tunnel refused"), token),
			});
			deps.onEvent({ type: "reconnect_error", attempt: 3, error: { secret: "s3cret" } });
			return { reason: "stopped" };
		});
		const seen: unknown[] = [];
		await rig.funnel.serve(AGENT_ID, { secret: SECRET, onEvent: (e) => void seen.push(e) });
		expect(seen).toEqual([
			{ type: "reconnect_error", attempt: 2, error: "tunnel refused" },
			{ type: "reconnect_error", attempt: 3, error: "unknown error" },
		]);
	});

	it("serve_whenSinkReturnsAPromise_relayReceivesItSoARejectionIsNotLost", async () => {
		const sink = () => Promise.resolve();
		runRelayMock.mockImplementation(async (deps) => {
			const reconnect = { type: "reconnect_error", attempt: 1, error: new Error("x") };
			expect(deps.onEvent(reconnect)).toBeInstanceOf(Promise);
			return { reason: "stopped" };
		});
		await rig.funnel.serve(AGENT_ID, { secret: SECRET, onEvent: sink });
	});
});
