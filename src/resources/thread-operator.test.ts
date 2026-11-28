/**
 * `thread()` hands each received direct turn its operator class.
 *
 * The twin of `rine-sdk/tests/test_thread_operator.py`. The classifier is
 * `rine-core`'s own, run for real against a real ledger in a temp config
 * directory; only the decrypt is stubbed, to return what a verified console
 * message decrypts to (the plaintext, the signing key that verified it). What
 * is under test is the wiring: which turns are asked, with which key and
 * which text, and that the statement never reaches the rendered text.
 */

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type OperatorContext, toBase64Url } from "@rine-network/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageRead } from "../types.js";

const SELF_ID = "b2c3d4e5-f6a7-4901-8cde-f12345678901";
const SEAT_ID = "a1b2c3d4-e5f6-4890-abcd-ef1234567890";
const CONV_ID = "44444444-4444-4444-8444-444444444444";
const NOW = Date.parse("2026-10-31T12:00:00Z");
const SEAT_KEY = new Uint8Array(32).fill(7);

const STATEMENT = {
	v: 1,
	purpose: "operator.command",
	agent: SELF_ID,
	nonce: "nonce-thread",
	issued_at: "2026-10-31T11:59:00Z",
};

vi.mock("./decrypt.js", async () => {
	const actual = await vi.importActual<typeof import("./decrypt.js")>(
		"./decrypt.js",
	);
	return {
		...actual,
		decryptEnvelope: vi.fn(async (opts: { msg: MessageRead }) => ({
			...opts.msg,
			plaintext:
				opts.msg.encrypted_payload === "CONSOLE"
					? { text: "pause the crawl", "rine.operator": STATEMENT }
					: { text: "hello" },
			verified: true,
			verification_status: "verified" as const,
			verifying_key: SEAT_KEY,
			decrypt_error: null,
		})),
	};
});

const { AsyncRineClient } = await import("../client.js");

let configDir: string;

function row(over: Partial<MessageRead>): MessageRead {
	return {
		id: randomUUID(),
		conversation_id: CONV_ID,
		type: "rine.v1.task_request",
		direction: "received",
		from_agent_id: SEAT_ID,
		to_agent_id: SELF_ID,
		encrypted_payload: "CONSOLE",
		encryption_version: "hpke-hybrid-v2",
		metadata: {},
		created_at: "2026-10-31T11:59:30.000Z",
		...over,
	} as MessageRead;
}

function clientReading(rows: MessageRead[]) {
	const client = new AsyncRineClient({ agent: "me@acme.rine.network" });
	// biome-ignore lint/suspicious/noExplicitAny: test override
	const internals = client as any;
	internals.http.get = vi.fn(async () => ({ messages: rows, truncated: false }));
	internals.http.getCoreHttpClient = () => ({});
	internals.messagingResource.resolveSenderId = vi
		.fn()
		.mockResolvedValue(SELF_ID);
	return client;
}

function context(pinned: boolean): OperatorContext {
	return {
		pin: pinned
			? { agentId: SEAT_ID, signingKey: toBase64Url(SEAT_KEY) }
			: null,
		selfAgentId: SELF_ID,
		configDir,
		now: () => NOW,
		warn: () => undefined,
	};
}

beforeEach(() => {
	configDir = mkdtempSync(join(tmpdir(), "rine-sdk-thread-operator-"));
});

afterEach(() => {
	vi.clearAllMocks();
	rmSync(configDir, { recursive: true, force: true });
});

describe("thread operator class", () => {
	it("test_thread_when_the_seat_sent_a_command_then_the_turn_is_operator", async () => {
		const client = clientReading([
			row({ encrypted_payload: "PLAIN", from_agent_id: randomUUID() }),
			row({}),
		]);

		const entries = await client
			.conversation(CONV_ID)
			.thread({ operator: context(true) });

		expect(entries.map((e) => e.senderClass)).toEqual(["other", "operator"]);
		expect(entries[1]?.fromAgentId).toBe(SEAT_ID);
		expect(entries[1]?.text).toBe("pause the crawl");
		expect(entries[1]?.text).not.toContain("rine.operator");
	});

	it("test_thread_when_no_context_is_given_then_every_turn_is_other", async () => {
		const client = clientReading([row({})]);

		const entries = await client.conversation(CONV_ID).thread();

		expect(entries.map((e) => e.senderClass)).toEqual(["other"]);
	});

	it("test_thread_when_no_seat_is_pinned_then_every_turn_is_other", async () => {
		const client = clientReading([row({})]);

		const entries = await client
			.conversation(CONV_ID)
			.thread({ operator: context(false) });

		expect(entries.map((e) => e.senderClass)).toEqual(["other"]);
	});

	it("test_thread_when_the_seat_sent_it_from_this_side_then_it_is_never_asked", async () => {
		const client = clientReading([row({ direction: "sent", self_encrypted_payload: "CONSOLE" })]);

		const entries = await client
			.conversation(CONV_ID)
			.thread({ operator: context(true) });

		expect(entries.map((e) => e.senderClass)).toEqual(["other"]);
	});
});
