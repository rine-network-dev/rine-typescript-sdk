/** `client.funnel` control plane over a faked wire: the real client, middleware and error classes. */

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { saveHookSecret } from "@rine-network/core";
import { afterEach, describe, expect, it } from "vitest";
import { AGENT_ID, type FunnelRig, HOOK, makeFunnelRig, problem } from "../_funnel-rig.js";
import type { AgentUuid } from "../types.js";

let rig: FunnelRig;
afterEach(() => rig.cleanup());

const secretFile = (name = "default", agentId: string = AGENT_ID) =>
	join(rig.configDir, "funnel", agentId, `${name}.secret`);
const created = () => ({ ...HOOK, agent_id: AGENT_ID });

describe("FunnelResource.create", () => {
	it("create_whenServerAccepts_storesSecret0600AndReturnsIt", async () => {
		rig = makeFunnelRig(created);
		const result = await rig.funnel.create(AGENT_ID, "default", { tier: "shared_edge" });
		expect(rig.calls[0]).toEqual({
			method: "POST",
			path: `/agents/${AGENT_ID}/funnel/hooks`,
			body: { hook_name: "default", tier: "shared_edge" },
		});
		expect(result.secret).toMatch(/^[0-9a-f]{64}$/);
		expect(readFileSync(secretFile(), "utf8")).toBe(result.secret);
		expect(statSync(secretFile()).mode & 0o777).toBe(0o600);
		expect(statSync(join(rig.configDir, "funnel", AGENT_ID)).mode & 0o777).toBe(0o700);
		expect(result.storedAt).toBe(secretFile());
	});

	it("create_whenResultIsSerialised_thenTheSecretIsNotInIt", async () => {
		rig = makeFunnelRig(created);
		const result = await rig.funnel.create(AGENT_ID);
		const secret = result.secret;
		expect(JSON.stringify(result)).not.toContain(secret);
		expect(JSON.stringify({ ...result })).not.toContain(secret);
		expect(Object.keys(result)).toEqual(["created", "storedAt"]);
		expect(result.secret).toBe(secret);
	});

	it("create_whenServerConflicts_restoresPriorSecretAndThrowsConflict", async () => {
		rig = makeFunnelRig(() => problem(409, "Funnel hook already exists"));
		saveHookSecret(rig.configDir, AGENT_ID, "default", "a".repeat(64));
		await expect(rig.funnel.create(AGENT_ID)).rejects.toMatchObject({ name: "ConflictError" });
		expect(readFileSync(secretFile(), "utf8")).toBe("a".repeat(64));
	});

	it("create_whenNewNameFails_leavesNoSecretFile", async () => {
		rig = makeFunnelRig(() => problem(403, "Tier 0 cannot create hooks"));
		await expect(rig.funnel.create(AGENT_ID, "fresh")).rejects.toMatchObject({
			name: "AuthorizationError",
		});
		expect(existsSync(secretFile("fresh"))).toBe(false);
	});

	it("create_when201BodyFailsToParse_keepsTheSecretBecauseTheHookExists", async () => {
		rig = makeFunnelRig(() => ({ hook_name: "default" }));
		await expect(rig.funnel.create(AGENT_ID)).rejects.toMatchObject({
			name: "ZodError",
		});
		expect(readFileSync(secretFile(), "utf8")).toMatch(/^[0-9a-f]{64}$/);
	});

	it("create_whenNameOrIdRefused_throwsTypeErrorBeforeAnyRequestOrWrite", async () => {
		rig = makeFunnelRig(created);
		await expect(rig.funnel.create(AGENT_ID, "ab")).rejects.toThrow(TypeError);
		await expect(rig.funnel.create(AGENT_ID, "Bad--name")).rejects.toThrow(TypeError);
		await expect(rig.funnel.create("../etc" as AgentUuid)).rejects.toThrow(TypeError);
		expect(rig.calls).toHaveLength(0);
		expect(existsSync(join(rig.configDir, "funnel"))).toBe(false);
	});

	it("create_whenAgentIdUppercase_usesLowercasePathAndSecretDir", async () => {
		rig = makeFunnelRig(created);
		await rig.funnel.create(AGENT_ID.toUpperCase() as AgentUuid);
		expect(rig.calls[0]?.path).toBe(`/agents/${AGENT_ID}/funnel/hooks`);
		expect(existsSync(secretFile())).toBe(true);
		expect(existsSync(join(rig.configDir, "funnel", AGENT_ID.toUpperCase()))).toBe(false);
	});
});

describe("FunnelResource.list and delete", () => {
	it("list_whenIncludeInactive_sendsFlagAndParsesHooks", async () => {
		rig = makeFunnelRig(() => ({ items: [HOOK], total: 1 }));
		const page = await rig.funnel.list(AGENT_ID, { includeInactive: true });
		expect(rig.calls[0]?.path).toBe(`/agents/${AGENT_ID}/funnel/hooks`);
		expect(page.items[0]?.termination).toBe("shared_edge");
	});

	it("list_whenTierIsUnknown_stillParsesTheHook", async () => {
		rig = makeFunnelRig(() => ({ items: [{ ...HOOK, termination: "future_tier" }], total: 1 }));
		const page = await rig.funnel.list(AGENT_ID);
		expect(page.items[0]?.termination).toBe("future_tier");
	});

	it("delete_whenServerAccepts_purgesLocalSecret", async () => {
		rig = makeFunnelRig(() => new Response(null, { status: 204 }));
		saveHookSecret(rig.configDir, AGENT_ID, "default", "b".repeat(64));
		await rig.funnel.delete(AGENT_ID, "default");
		expect(rig.calls[0]).toMatchObject({
			method: "DELETE",
			path: `/agents/${AGENT_ID}/funnel/hooks/default`,
		});
		expect(existsSync(secretFile())).toBe(false);
	});

	it("delete_whenServerRefuses_keepsLocalSecretAndThrowsNotFound", async () => {
		rig = makeFunnelRig(() => problem(404, "Funnel hook not found"));
		saveHookSecret(rig.configDir, AGENT_ID, "default", "b".repeat(64));
		await expect(rig.funnel.delete(AGENT_ID, "default")).rejects.toMatchObject({
			name: "NotFoundError",
		});
		expect(existsSync(secretFile())).toBe(true);
	});

	it("delete_whenNameBreaksThePattern_throwsTypeErrorBeforeTheServer", async () => {
		rig = makeFunnelRig(() => new Response(null, { status: 204 }));
		await expect(rig.funnel.delete(AGENT_ID, "../x")).rejects.toThrow(TypeError);
		expect(rig.calls).toHaveLength(0);
	});

	it("delete_whenNameIsAShortLegacyOne_stillReachesTheServer", async () => {
		rig = makeFunnelRig(() => new Response(null, { status: 204 }));
		await rig.funnel.delete(AGENT_ID, "ab");
		expect(rig.calls[0]?.path).toBe(`/agents/${AGENT_ID}/funnel/hooks/ab`);
	});
});
