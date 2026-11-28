/**
 * The acting agent goes through core's shared acting-roster rule — the one the
 * CLI, core `resolveActor` and the Python SDK use. A client that signs per tier
 * knows its dir's agent without a list; at the agent tier `GET /agents` lists
 * only that agent, so a sibling is listed again as admin, which an agent-only
 * client refuses instead of falling back to its own agent.
 *
 * Nothing of `@rine-network/core` is mocked: a real core `HttpClient` signs
 * through a token function that answers per tier, and the HTTP stub answers
 * `GET /agents` the way the server does at each tier. The agents are the shared
 * actor-roster vectors' (`rine-core/test/fixtures/actor-roster-vectors.json`),
 * which this file also replays through the send path.
 */

import { readFileSync } from "node:fs";
import {
	AdminTierUnavailableError,
	HttpClient as CoreHttpClient,
	Tier,
	type TokenScope,
} from "@rine-network/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SDKHttpClient } from "../api/http.js";
import { MessagesResource } from "./messages.js";

type Answer = "own" | "sibling" | "refused";
interface RosterVector {
	name: string;
	named: string | null;
	adminLookup: boolean;
	resolvesTo: Answer;
	agentOnlyResolvesTo: Answer;
	tsSdkSend?: { adminLookup: boolean; agentOnlyResolvesTo: Answer };
}
interface Agent {
	id: string;
	name: string;
	handle: string;
}

const SHARED = JSON.parse(
	readFileSync(
		new URL("../../../rine-core/test/fixtures/actor-roster-vectors.json", import.meta.url),
		"utf8",
	),
) as { own: Agent; sibling: Agent; vectors: RosterVector[] };
const { own: OWN, sibling: SIBLING, vectors: VECTORS } = SHARED;

let tiers: string[];

beforeEach(() => {
	tiers = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit = {}) => {
			const auth = (init.headers as Record<string, string>).Authorization;
			const tier = auth === `Bearer ${Tier.Admin}` ? Tier.Admin : Tier.Agent;
			tiers.push(tier);
			const items = tier === Tier.Admin ? [OWN, SIBLING] : [OWN];
			return new Response(JSON.stringify({ items, total: items.length }), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/** The SDK's actor resolution over a core client whose dir holds the own agent; `agentOnly` refuses the admin tier. */
function resolverAs(agentOnly: boolean) {
	const core = new CoreHttpClient({
		apiUrl: "https://api.test.rine.network",
		tokenFn: async (_force: boolean, scope: TokenScope) => {
			if (agentOnly && scope.tier === Tier.Admin) throw new AdminTierUnavailableError();
			return scope.tier;
		},
		localAgent: () => ({ agentId: OWN.id, handle: OWN.handle }),
	});
	const messages = new MessagesResource({ getCoreHttpClient: () => core } as unknown as SDKHttpClient);
	return (named: string | undefined) => messages.resolveSenderActor(core, named);
}

describe("the acting agent follows the shared acting-roster rule", () => {
	it("refuses a sibling on an agent-only client instead of acting as its own agent", async () => {
		const refused = await resolverAs(true)(SIBLING.name).catch((err: unknown) => err);

		expect(refused).toBeInstanceOf(AdminTierUnavailableError);
		expect((refused as AdminTierUnavailableError).message).toBe(
			`This client acts only as ${OWN.handle}; the configured agent ${SIBLING.name} is not that agent.`,
		);
		expect(tiers).toEqual([Tier.Agent]);
	});

	it("resolves the dir's own agent with no agent list", async () => {
		const resolved = await resolverAs(true)(undefined);

		expect(resolved).toEqual({ agentId: OWN.id });
		expect(tiers).toEqual([]);
	});

	it("lists a sibling as admin on a client that holds the org's custody", async () => {
		const resolved = await resolverAs(false)(SIBLING.name);

		expect(resolved.agentId).toBe(SIBLING.id);
		expect(tiers).toEqual([Tier.Agent, Tier.Admin]);
	});
});

const idOf = (answer: Answer) => (answer === "own" ? OWN.id : SIBLING.id);

describe("the shared actor-roster vectors through the send path", () => {
	it.each(VECTORS.map((v) => [v.name, v] as const))(
		"test_resolveSenderActor_when_%s_then_it_matches_core_and_the_python_twin",
		async (_name, vector) => {
			const settled = resolverAs(false)(vector.named ?? undefined);

			if (vector.resolvesTo === "refused") await expect(settled).rejects.toThrow();
			else expect((await settled).agentId).toBe(idOf(vector.resolvesTo));
			const adminLookup = vector.tsSdkSend?.adminLookup ?? vector.adminLookup;
			expect(tiers.includes(Tier.Admin)).toBe(adminLookup);
		},
	);

	it.each(VECTORS.map((v) => [v.name, v] as const))(
		"test_resolveSenderActor_when_agent_only_and_%s_then_it_matches_core_and_the_python_twin",
		async (_name, vector) => {
			const settled = resolverAs(true)(vector.named ?? undefined);
			const answer = vector.tsSdkSend?.agentOnlyResolvesTo ?? vector.agentOnlyResolvesTo;

			if (answer === "refused") {
				const refused = await settled.catch((err: unknown) => err);
				expect(refused).toBeInstanceOf(AdminTierUnavailableError);
				expect((refused as AdminTierUnavailableError).message).toBe(
					`This client acts only as ${OWN.handle}; the configured agent ${vector.named?.trim()} is not that agent.`,
				);
			} else expect((await settled).agentId).toBe(idOf(answer));
		},
	);
});
