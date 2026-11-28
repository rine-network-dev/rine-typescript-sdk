/**
 * `client.resolveGroup`, `client.resolveGroupForJoin` and
 * `client.resolveRecipient`, the Python SDK's resolvers on the client.
 *
 * The rungs are `rine-core`'s and tested there. What is this package's is the
 * door: that each resolver reaches its own ladder, that the refusals arrive
 * unaltered (replayed from the same committed vectors the Python clients replay
 * in `rine-sdk/tests/contract/test_recipient_client_parity.py`), and that a
 * per-call `agent` names the attribution header and nothing else. Driven
 * through the public client against a fake core client, so a rung is a request
 * this file can see.
 */

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { AsyncRineClient } from "../client.js";

const ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const HANDLE = "#ops@acme.rine.network";
const GROUP_ROW = {
	id: GROUP_ID,
	name: "ops",
	handle: HANDLE,
	created_at: "2026-04-11T12:00:00Z",
	mls_group_id: null,
};

interface Ask {
	path: string;
	params?: Record<string, string | number>;
	headers?: Record<string, string>;
}

/** A client whose core http answers from `groups` and `agents`, logging every ask. */
function clientOver(groups: unknown[], agents: unknown[] = []) {
	const asks: Ask[] = [];
	const core = {
		async get(
			path: string,
			params?: Record<string, string | number>,
			headers?: Record<string, string>,
		) {
			asks.push({ path, params, headers });
			if (path === "/groups") {
				const wanted = params?.handle;
				return {
					items:
						wanted === undefined
							? groups
							: groups.filter((g) => (g as { handle: string }).handle === wanted),
				};
			}
			if (path === "/agents") return { items: agents };
			return { items: [] };
		},
	};
	const client = new AsyncRineClient({ agent: "me@acme.rine.network" });
	// biome-ignore lint/suspicious/noExplicitAny: test override
	const internals = client as any;
	internals.http.getCoreHttpClient = () => core;
	const resolveSenderId = vi.fn(async () => ACTOR_ID);
	internals.messagingResource.resolveSenderId = resolveSenderId;
	return { client, asks, resolveSenderId };
}

describe("client.resolveGroup", () => {
	it("test_resolveGroup_when_a_handle_names_a_group_then_the_record_carries_the_row", async () => {
		const { client } = clientOver([GROUP_ROW]);

		const resolved = await client.resolveGroup(HANDLE);

		expect(resolved.id).toBe(GROUP_ID);
		expect(resolved.row?.handle).toBe(HANDLE);
	});

	it("test_resolveGroup_when_an_agent_is_named_then_only_the_attribution_header_changes", async () => {
		const { client, asks, resolveSenderId } = clientOver([GROUP_ROW]);

		await client.resolveGroup(HANDLE, { agent: "ops" });

		expect(resolveSenderId).toHaveBeenCalledWith(expect.anything(), "ops");
		expect(asks.map((a) => a.path)).toEqual(["/groups"]);
		expect(asks[0]?.params).toEqual({ handle: HANDLE });
		expect(asks[0]?.headers).toEqual({ "X-Rine-Agent": ACTOR_ID });
	});

	it("test_resolveGroup_when_no_agent_is_named_then_no_agent_is_resolved", async () => {
		const { client, asks, resolveSenderId } = clientOver([GROUP_ROW]);

		await client.resolveGroup(HANDLE);

		expect(resolveSenderId).not.toHaveBeenCalled();
		expect(asks[0]?.headers).toBeUndefined();
	});

	it("test_resolveGroup_when_nothing_answers_then_it_refuses", async () => {
		const { client } = clientOver([]);

		await expect(client.resolveGroup(HANDLE)).rejects.toThrow();
	});
});

describe("client.resolveGroupForJoin", () => {
	it("test_resolveGroupForJoin_when_given_a_uuid_then_it_asks_nothing", async () => {
		const { client, asks } = clientOver([]);

		const target = await client.resolveGroupForJoin(GROUP_ID);

		expect(target).toEqual({
			id: GROUP_ID,
			handle: undefined,
			spelling: GROUP_ID,
			row: undefined,
		});
		expect(asks).toEqual([]);
	});

	it("test_resolveGroupForJoin_when_a_handle_names_a_seat_then_it_resolves_it", async () => {
		const { client, asks } = clientOver([GROUP_ROW]);

		const target = await client.resolveGroupForJoin(HANDLE, { agent: "ops" });

		expect(target.id).toBe(GROUP_ID);
		expect(target.spelling).toBe(HANDLE);
		expect(asks[0]?.path).toBe("/groups");
		expect(asks[0]?.headers).toEqual({ "X-Rine-Agent": ACTOR_ID });
	});
});

describe("client.resolveRecipient", () => {
	it("test_resolveRecipient_when_a_handle_names_a_group_then_the_target_is_a_group_with_the_callers_spelling", async () => {
		const { client } = clientOver([GROUP_ROW]);

		const target = await client.resolveRecipient(HANDLE);

		expect(target).toMatchObject({
			kind: "group",
			id: GROUP_ID,
			handle: HANDLE,
			spelling: HANDLE,
		});
		expect(target.row?.id).toBe(GROUP_ID);
	});

	it("test_resolveRecipient_when_an_agent_is_named_then_the_ladder_asks_as_it", async () => {
		const { client, asks } = clientOver([GROUP_ROW]);

		await client.resolveRecipient(HANDLE, { agent: "ops" });

		expect(asks[0]?.headers).toEqual({ "X-Rine-Agent": ACTOR_ID });
	});
});

const FIXTURE = new URL(
	"../../../rine-core/test/fixtures/refusal-vectors.json",
	import.meta.url,
);

interface RefusalVector {
	id: string;
	slot: string;
	spelling: string;
	candidates: unknown[];
	agents: unknown[];
	expected: string;
}

/**
 * The two slots a client can be driven through end to end. Absent in a checkout
 * that does not hold `rine-core` beside this package, which costs only this
 * comparison, as it does for the Python clients.
 */
function clientDrivenVectors(): RefusalVector[] {
	const path = fileURLToPath(FIXTURE);
	if (!existsSync(path)) return [];
	const doc = JSON.parse(readFileSync(path, "utf8")) as {
		vectors: RefusalVector[];
	};
	return doc.vectors.filter((v) =>
		["bare_recipient_group", "bare_agent_collision"].includes(v.slot),
	);
}

describe("client.resolveRecipient refusals", () => {
	it.each(clientDrivenVectors().map((v) => [v.id, v] as const))(
		"test_resolveRecipient_when_%s_then_the_client_delivers_the_golden_byte_for_byte",
		async (_id, vector) => {
			const { client } = clientOver(vector.candidates, vector.agents);

			const refusal = await client
				.resolveRecipient(vector.spelling)
				.then(
					() => null,
					(err: unknown) => err,
				);

			expect(refusal).toBeInstanceOf(Error);
			expect((refusal as Error).message).toBe(vector.expected);
		},
	);
});
