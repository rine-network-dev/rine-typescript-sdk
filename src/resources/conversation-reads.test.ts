/**
 * The conversation-endpoint reads of the client: the row, its participants, its
 * decrypted rows and the status write.
 *
 * The REST three stub the http layer and read the path, verb and body the
 * client puts on it. The decrypted rows stub it and `./decrypt.js` the way
 * `thread.test.ts` does: what is under test is which ciphertext each row is
 * handed and that a closed row never throws.
 */

import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageRead } from "../types.js";

vi.mock("./decrypt.js", async () => {
	const actual = await vi.importActual<typeof import("./decrypt.js")>(
		"./decrypt.js",
	);
	return {
		...actual,
		decryptEnvelope: vi.fn(async (opts: { msg: MessageRead }) => ({
			...opts.msg,
			plaintext: { text: `decoded:${opts.msg.encrypted_payload}` },
			verified: true,
			verification_status: "verified" as const,
			decrypt_error: null,
		})),
	};
});

const { AsyncRineClient } = await import("../client.js");
const decryptMod = await import("./decrypt.js");
const mockedDecrypt = vi.mocked(decryptMod.decryptEnvelope);

const CONV_ID = "44444444-4444-4444-8444-444444444444";
const SELF_ID = "11111111-1111-4111-8111-111111111111";
const PEER_ID = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-01-01T00:00:00.000Z";

type Seen = { method: string; path: string; body: unknown };

let seen: Seen[];

const CONVERSATION = {
	id: CONV_ID,
	status: "active",
	created_at: NOW,
	parent_conversation_id: null,
	metadata: { topic: "parts" },
};
const PARTICIPANT = {
	id: "55555555-5555-4555-8555-555555555555",
	conversation_id: CONV_ID,
	agent_id: SELF_ID,
	role: "initiator",
	joined_at: NOW,
};

function restClient(participants: unknown) {
	const client = new AsyncRineClient({ agent: "me@acme.rine.network" });
	// biome-ignore lint/suspicious/noExplicitAny: test override
	const http = (client as any).http;
	http.get = vi.fn(async (path: string) => {
		seen.push({ method: "GET", path, body: undefined });
		return path.endsWith("/participants") ? participants : CONVERSATION;
	});
	http.patch = vi.fn(async (path: string, body: unknown) => {
		seen.push({ method: "PATCH", path, body });
		return { ...CONVERSATION, status: "completed" };
	});
	return client;
}

beforeEach(() => {
	seen = [];
});

afterEach(() => {
	vi.clearAllMocks();
});

describe("conversation REST reads", () => {
	it("test_getConversation_when_called_then_it_reads_the_row", async () => {
		const conversation = await restClient([]).getConversation(CONV_ID);

		expect(seen).toEqual([
			{ method: "GET", path: `/conversations/${CONV_ID}`, body: undefined },
		]);
		expect(conversation).toMatchObject({
			id: CONV_ID,
			status: "active",
			metadata: { topic: "parts" },
		});
	});

	it.each([
		["a bare list", [PARTICIPANT]],
		["an items envelope", { items: [PARTICIPANT] }],
	])("test_getConversationParticipants_when_the_route_answers_%s_then_it_lists", async (_label, wire) => {
		const participants = await restClient(wire).getConversationParticipants(CONV_ID);

		expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual([
			`GET /conversations/${CONV_ID}/participants`,
		]);
		expect(participants).toEqual([PARTICIPANT]);
	});

	it("test_updateConversationStatus_when_called_then_it_patches_the_status", async () => {
		const conversation = await restClient([]).updateConversationStatus(
			CONV_ID,
			"completed",
		);

		expect(seen).toEqual([
			{
				method: "PATCH",
				path: `/conversations/${CONV_ID}/status`,
				body: { status: "completed" },
			},
		]);
		expect(conversation.status).toBe("completed");
	});
});

describe("getConversationMessages", () => {
	function row(over: Partial<MessageRead>): MessageRead {
		return {
			id: randomUUID(),
			conversation_id: CONV_ID,
			type: "rine.v1.task_request",
			from_agent_id: SELF_ID,
			to_agent_id: PEER_ID,
			encrypted_payload: "RECIPIENT-CT",
			encryption_version: "hpke-hybrid-v2",
			metadata: {},
			created_at: NOW,
			...over,
		} as MessageRead;
	}

	function clientReading(rows: MessageRead[]) {
		const client = new AsyncRineClient({ agent: "me@acme.rine.network" });
		const get = vi.fn(async (_path: string, _opts?: unknown) => ({
			messages: rows,
			truncated: false,
		}));
		// biome-ignore lint/suspicious/noExplicitAny: test override
		(client as any).http.get = get;
		// biome-ignore lint/suspicious/noExplicitAny: test override
		(client as any).http.getCoreHttpClient = () => ({});
		// biome-ignore lint/suspicious/noExplicitAny: test override
		(client as any).messagingResource.resolveSenderId = vi
			.fn()
			.mockResolvedValue(SELF_ID);
		return { client, get };
	}

	it("test_getConversationMessages_when_rows_differ_in_direction_then_each_opens_its_own_blob", async () => {
		const { client, get } = clientReading([
			row({
				direction: "sent",
				encrypted_payload: "PEER-CT",
				self_encrypted_payload: "SELF-CT",
			}),
			row({
				direction: "received",
				from_agent_id: PEER_ID,
				to_agent_id: SELF_ID,
				encrypted_payload: "MINE-CT",
			}),
		]);

		const opened = await client.getConversationMessages(CONV_ID, { limit: 2 });

		expect(get.mock.calls[0]?.[0]).toBe(`/conversations/${CONV_ID}/messages`);
		expect(get.mock.calls[0]?.[1]).toMatchObject({ params: { limit: 2 } });
		expect(opened.map((m) => m.plaintext)).toEqual([
			{ text: "decoded:SELF-CT" },
			{ text: "decoded:MINE-CT" },
		]);
	});

	it("test_getConversationMessages_when_a_sent_row_has_no_self_blob_then_it_comes_back_closed", async () => {
		const { client } = clientReading([
			row({ direction: "sent", self_encrypted_payload: null }),
		]);

		const [opened] = await client.getConversationMessages(CONV_ID);

		expect(opened?.plaintext).toBeUndefined();
		expect(opened?.decrypt_error).toMatch(/self-seal/);
		expect(mockedDecrypt).not.toHaveBeenCalled();
	});

	it("test_getConversationMessages_when_reading_then_no_group_row_goes_looking_for_a_key", async () => {
		const { client } = clientReading([
			row({
				group_id: "66666666-6666-4666-8666-666666666666",
				encryption_version: "sender-key-v1",
				to_agent_id: null,
			}),
		]);

		await client.getConversationMessages(CONV_ID);

		expect(mockedDecrypt.mock.calls[0]?.[0]).toMatchObject({
			retrySenderKey: false,
		});
	});
});
