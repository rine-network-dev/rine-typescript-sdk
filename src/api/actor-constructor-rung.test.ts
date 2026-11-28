/**
 * An agent-only client given its acting agent at construction (`agent`, or
 * `withAgent`, which mastra's toolkit agent and `RINE_ACTING_AGENT` ride on) has
 * no roster lookup on that rung: the value goes out as the `X-Rine-Agent` header
 * and the token mint decides whether it is the dir's own agent. This replays the
 * shared actor-roster vectors (`rine-core/test/fixtures/actor-roster-vectors.json`)
 * through that rung, and pins what an operator reads when the mint refuses.
 *
 * Nothing of `@rine-network/core` is mocked. The token mint records the principal
 * that signed each request, so "acts as the own agent" is read from the wire.
 */

import { readFileSync } from "node:fs";
import { AdminTierUnavailableError, writeIdentityFile } from "@rine-network/core";
import {
	type CustodyFixture,
	makeCustodyFixture,
	seedAgentRuntime,
} from "@rine-network/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AsyncRineClient } from "../client.js";

type Rung = "own" | "sibling-refusal" | "bare-name-refusal";
interface Vector {
	name: string;
	named: string | null;
	tsConstructor: Rung;
}

const SHARED = JSON.parse(
	readFileSync(
		new URL("../../../rine-core/test/fixtures/actor-roster-vectors.json", import.meta.url),
		"utf8",
	),
) as { own: { id: string; handle: string }; vectors: Vector[] };
const { own: OWN, vectors: VECTORS } = SHARED;

let fx: CustodyFixture;
/** The principal each minted token was signed as. */
let signedAs: string[];

beforeEach(() => {
	fx = makeCustodyFixture();
	seedAgentRuntime(fx.dirs.configDir, OWN.id, { cacheToken: false });
	writeIdentityFile(fx.dirs.configDir, {
		home: fx.dirs.configDir,
		handle: OWN.handle,
		created_at: "2026-11-20T00:00:00Z",
	});
	signedAs = [];
	vi.stubEnv("RINE_TOKEN", "");
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: { body?: unknown }) => {
			if (String(url).endsWith("/oauth/token")) {
				const assertion = decodeURIComponent(
					String(init?.body).match(/client_assertion=([^&]+)/)?.[1] ?? "",
				);
				const claims = JSON.parse(
					Buffer.from(assertion.split(".")[1] ?? "", "base64url").toString(),
				) as { sub: string };
				signedAs.push(claims.sub);
				return Response.json({ access_token: "t", expires_in: 900, token_type: "bearer" });
			}
			return Response.json({ items: [], total: 0 });
		}),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	fx.cleanup();
});

const base = () => ({
	apiUrl: "https://api.test.rine.network",
	configDir: fx.dirs.configDir,
	agentOnly: true as const,
});

/** The two ways a caller hands an agent-only client its acting agent. */
const RUNGS: [string, (named: string | undefined) => AsyncRineClient][] = [
	["the constructor", (named) => new AsyncRineClient({ ...base(), agent: named })],
	["withAgent", (named) => new AsyncRineClient(base()).withAgent(named ?? "")],
];

const sentence = (rung: Rung, named: string): string | undefined => {
	const own = `This client acts only as ${OWN.handle}`;
	if (rung === "sibling-refusal") return `${own}; the configured agent ${named} is not that agent.`;
	if (rung === "bare-name-refusal") {
		return `${own}; an agent-only client checks an agent by handle or UUID, so give one of those instead of ${named}.`;
	}
	return undefined;
};

describe.each(RUNGS)("an agent-only client given its agent through %s", (_rung, build) => {
	it.each(VECTORS.map((v) => [v.name, v] as const))(
		"test_listAgents_when_%s_then_it_matches_the_shared_vector",
		async (_name, vector) => {
			const client = build(vector.named ?? undefined);
			const settled = client.listAgents().catch((err: unknown) => err);
			const result = await settled;

			if (vector.tsConstructor === "own") {
				expect(result).not.toBeInstanceOf(Error);
				expect(signedAs).toEqual([`agent:${OWN.id}`]);
				return;
			}
			expect(result).toBeInstanceOf(AdminTierUnavailableError);
			expect((result as AdminTierUnavailableError).message).toBe(
				sentence(vector.tsConstructor, (vector.named as string).trim()),
			);
			expect(signedAs).toEqual([]);
		},
	);
});
