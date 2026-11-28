/**
 * `client.readSpendPolicy`: the spend policy on disk and how far to trust it.
 *
 * The verdicts are `rine-core`'s (`loadPolicyWithTrust`), and the vectors are
 * the committed ones both stacks replay (`rine-core/test/policy-trust.test.ts`,
 * `rine-sdk/tests/test_x402/test_policy_trust.py`). Replayed here through the
 * public client (a checkout without `rine-core` beside it skips the replay and
 * keeps the environment test), so what is proved is the door: which mode the environment
 * selects, which directory the policy is read from, and that an environment
 * value core does not know is an `X402Error`, as on the Python SDK.
 */

import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	DEFAULT_PROFILE,
	X402Error,
	X402_ERROR,
	saveProfiles,
} from "@rine-network/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AsyncRineClient } from "../client.js";

interface Vectors {
	agent_id: string;
	org_id: string;
	published_keys: unknown;
	cases: {
		name: string;
		file: unknown;
		mode: "any" | "signed";
		trust: string;
		policy: unknown;
	}[];
}

const FIXTURE = fileURLToPath(
	new URL(
		"../../../rine-core/test/fixtures/spend-policy-vectors.json",
		import.meta.url,
	),
);
const HAS_VECTORS = fs.existsSync(FIXTURE);
const VECTORS = (
	HAS_VECTORS ? JSON.parse(fs.readFileSync(FIXTURE, "utf-8")) : { cases: [] }
) as Vectors;
const AGENT = VECTORS.agent_id;

let dir: string;
let priorMode: string | undefined;

/** A client over `dir` whose core http serves the agent's published key chain and nothing else. */
function clientOverDir(): AsyncRineClient {
	const client = new AsyncRineClient({ configDir: dir, apiUrl: "https://api.test" });
	// biome-ignore lint/suspicious/noExplicitAny: test override
	(client as any).http.getCoreHttpClient = () => ({
		get: async (path: string) => {
			if (path !== `/agents/${AGENT}/keys`) throw new Error(`unexpected GET ${path}`);
			return structuredClone(VECTORS.published_keys);
		},
	});
	return client;
}

beforeEach(() => {
	priorMode = process.env.RINE_SPEND_POLICY;
	delete process.env.RINE_SPEND_POLICY;
	dir = fs.mkdtempSync(join(tmpdir(), "rine-sdk-spend-policy-"));
	if (HAS_VECTORS) {
		saveProfiles(dir, {
			[DEFAULT_PROFILE]: {
				org_id: VECTORS.org_id,
				principal: `agent:${AGENT}`,
				agent_id: AGENT,
			},
		});
	}
});

afterEach(() => {
	if (priorMode === undefined) delete process.env.RINE_SPEND_POLICY;
	else process.env.RINE_SPEND_POLICY = priorMode;
	fs.rmSync(dir, { recursive: true, force: true });
});

describe("client.readSpendPolicy", () => {
	it.each(VECTORS.cases.map((c) => [c.name, c] as const))(
		"test_readSpendPolicy_when_%s_then_the_vector_verdict",
		async (_name, vector) => {
			if (vector.file !== null) {
				fs.mkdirSync(join(dir, "keys", AGENT), { recursive: true });
				fs.writeFileSync(
					join(dir, "keys", AGENT, "payments.json"),
					JSON.stringify(vector.file),
				);
			}
			if (vector.mode === "signed") process.env.RINE_SPEND_POLICY = "signed";

			const read = await clientOverDir().readSpendPolicy(AGENT);

			expect(read).toEqual({ trust: vector.trust, policy: vector.policy });
		},
	);

	it("test_readSpendPolicy_when_the_environment_names_no_known_mode_then_it_is_an_invalid_policy_refusal", async () => {
		process.env.RINE_SPEND_POLICY = "sometimes";

		const refusal = await clientOverDir()
			.readSpendPolicy("11111111-1111-4111-8111-111111111111")
			.then(
				() => null,
				(err: unknown) => err,
			);

		expect(refusal).toBeInstanceOf(X402Error);
		expect((refusal as X402Error).code).toBe(X402_ERROR.INVALID_POLICY);
	});
});
