/**
 * The attachments of a received message: `decryptEnvelope` hands back `attachments` from the signed
 * manifest, `bytes()` opens one as the reading agent, a manifest that fails validation is reported
 * as malformed, and `replaces` reads as a supersession only when the same agent sent both.
 *
 * Core's decrypt is mocked at the module boundary: what is under test is the wiring.
 */

import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ParsedDecryptedMessage } from "./decrypt.js";

const decryptMessageMock = vi.fn();

vi.mock("@rine-network/core", async (importOriginal) => {
	const actual = (await importOriginal()) as Record<string, unknown>;
	return { ...actual, decryptMessage: (...a: unknown[]) => decryptMessageMock(...a) };
});

const core = await import("@rine-network/core");
const { decryptEnvelope } = await import("./decrypt.js");
const { Attachment } = await import("./attachments.js");

type CoreHttpClient = import("@rine-network/core").HttpClient;

const AGENT_ID = randomUUID();
const SENDER_ID = randomUUID();
const OTHER_ID = randomUUID();
const BLOB_ID = randomUUID();

function row(over: Partial<ParsedDecryptedMessage> = {}): ParsedDecryptedMessage {
	return {
		id: randomUUID(),
		conversation_id: randomUUID(),
		from_agent_id: SENDER_ID,
		to_agent_id: AGENT_ID,
		type: "rine.v1.task_request",
		content_type: "application/json",
		encrypted_payload: "not-read-the-decrypt-is-mocked",
		encryption_version: "hpke-hybrid-v2",
		created_at: "2026-08-03T00:00:00.000Z",
		...over,
	} as ParsedDecryptedMessage;
}

function opens(payload: unknown): void {
	decryptMessageMock.mockResolvedValue({
		plaintext: typeof payload === "string" ? payload : JSON.stringify(payload),
		verified: true,
		verificationStatus: "verified",
		senderKid: `rine:${SENDER_ID}`,
	});
}

/** A real manifest built by the sender side: `files` are inline, and `blob` is uploaded to a fake store. */
async function manifestOf(files: { name: string; text: string; replaces?: { message_id: string; index: number } }[]) {
	const built = await core.buildAttachments(
		{} as CoreHttpClient,
		files.map((file) => ({ name: file.name, bytes: new TextEncoder().encode(file.text), replaces: file.replaces })),
		{ payload: { text: "hi" } },
	);
	return built.payload;
}

function coreWith(get: (path: string, params?: unknown, headers?: Record<string, string>) => unknown) {
	const http = { get: vi.fn(async (...a: Parameters<typeof get>) => get(...a)), withSignal: () => http };
	return http as unknown as CoreHttpClient;
}

afterEach(() => vi.clearAllMocks());

const open = (msg: ParsedDecryptedMessage, http: CoreHttpClient = coreWith(() => ({}))) =>
	decryptEnvelope({ core: http, configDir: "/tmp/rine-attachments-recv", agentId: AGENT_ID, msg });

describe("a received message with attachments", () => {
	it("carries the validated entries, and an inline one opens without a request", async () => {
		opens(await manifestOf([{ name: "a.txt", text: "alpha" }, { name: "b.txt", text: "beta" }]));

		const msg = await open(row());

		expect(msg.attachments).toHaveLength(2);
		expect(msg.attachments?.[1]).toBeInstanceOf(Attachment);
		expect(msg.attachments?.[1]).toMatchObject({ index: 1, kind: "inline", name: "b.txt", size: 4 });
		expect(new TextDecoder().decode(await msg.attachments?.[0]?.bytes())).toBe("alpha");
		expect(msg).not.toHaveProperty("attachments_malformed");
	});

	it("leaves a message without a manifest as it was", async () => {
		opens({ text: "just text" });

		const msg = await open(row());

		expect(msg).not.toHaveProperty("attachments");
	});

	it("reports a manifest that fails validation as malformed and shows none of its entries", async () => {
		const payload = (await manifestOf([{ name: "a.txt", text: "alpha" }])) as { attachments: { size: number }[] };
		payload.attachments[0]!.size = 99;
		opens(payload);

		const msg = await open(row());

		expect(msg.attachments).toEqual([]);
		expect(msg.attachments_malformed).toEqual({ reason: "inline_size_mismatch", index: 0 });
	});

	it("never exposes a blob key through JSON, a dump or a property", async () => {
		const entry = {
			kind: "blob",
			name: "d.bin",
			media_type: "application/octet-stream",
			size: 5,
			sha256_plain: "A".repeat(43),
			blob_id: BLOB_ID,
			alg: "rine.v1.blob",
			cipher_size: core.cipherSizeFor(5),
			sha256_cipher: "A".repeat(43),
			key: "Q".repeat(43),
			key_commit: "A".repeat(43),
		};
		opens({ text: "x", attachments: [entry] });

		const msg = await open(
			row({ blobs: [{ blob_id: BLOB_ID, cipher_size: entry.cipher_size, state: "committed", expires_at: "2026-09-01T00:00:00Z" }] }),
		);
		const [attachment] = msg.attachments ?? [];

		expect(attachment).toMatchObject({ kind: "blob", blobId: BLOB_ID, state: "committed", granted: true });
		expect(attachment?.expiresAt).toBe("2026-09-01T00:00:00Z");
		expect(JSON.stringify(attachment)).not.toContain("Q".repeat(43));
		expect(Object.values(attachment ?? {}).map(String).join()).not.toContain("Q".repeat(43));
		expect(attachment?.manifestEntry()).toMatchObject({ key: "Q".repeat(43) });
	});

	it("marks a blob its message did not grant, and refuses to open it", async () => {
		const entry = {
			kind: "blob",
			name: "d.bin",
			media_type: "application/octet-stream",
			size: 5,
			sha256_plain: "A".repeat(43),
			blob_id: BLOB_ID,
			alg: "rine.v1.blob",
			cipher_size: core.cipherSizeFor(5),
			sha256_cipher: "A".repeat(43),
			key: "Q".repeat(43),
			key_commit: "A".repeat(43),
		};
		opens({ text: "x", attachments: [entry] });

		const msg = await open(row({ blobs: [] }));

		expect(msg.attachments?.[0]?.granted).toBe(false);
		await expect(msg.attachments?.[0]?.bytes()).rejects.toBeInstanceOf(core.BlobNotFoundError);
	});

	it("carries none on a message that did not open", async () => {
		decryptMessageMock.mockRejectedValue(new Error("no key"));

		const msg = await open(row());

		expect(msg.decrypt_error).toBeTruthy();
		expect(msg).not.toHaveProperty("attachments");
	});
});

describe("replaces", () => {
	const replaced = randomUUID();

	it("reads as a supersession when the same agent sent the replaced message, with a peek by the reader", async () => {
		opens(await manifestOf([{ name: "v2.txt", text: "two", replaces: { message_id: replaced, index: 0 } }]));
		const http = coreWith(() => ({ from_agent_id: SENDER_ID }));

		const msg = await open(row(), http);

		expect(msg.attachments?.[0]).toMatchObject({ replacesForeign: false, replacesUnresolved: false });
		expect(http.get).toHaveBeenCalledWith(`/messages/${replaced}`, undefined, {
			"X-Rine-Agent": AGENT_ID,
			"X-Rine-Peek": "1",
		});
	});

	it("is foreign when another agent sent the replaced message", async () => {
		opens(await manifestOf([{ name: "v2.txt", text: "two", replaces: { message_id: replaced, index: 0 } }]));

		const msg = await open(row(), coreWith(() => ({ from_agent_id: OTHER_ID })));

		expect(msg.attachments?.[0]).toMatchObject({ replacesForeign: true, replacesUnresolved: false });
	});

	it("stays unresolved when the replaced message cannot be read", async () => {
		opens(await manifestOf([{ name: "v2.txt", text: "two", replaces: { message_id: replaced, index: 0 } }]));
		const http = coreWith(() => {
			throw new Error("404");
		});

		const msg = await open(row(), http);

		expect(msg.attachments?.[0]).toMatchObject({ replacesForeign: false, replacesUnresolved: true });
	});

	it("looks nothing up for a message whose signature did not verify", async () => {
		decryptMessageMock.mockResolvedValue({
			plaintext: JSON.stringify(
				await manifestOf([{ name: "v2.txt", text: "two", replaces: { message_id: replaced, index: 0 } }]),
			),
			verified: false,
			verificationStatus: "unverifiable",
			senderKid: `rine:${SENDER_ID}`,
		});
		const http = coreWith(() => ({ from_agent_id: SENDER_ID }));

		const msg = await open(row(), http);

		expect(http.get).not.toHaveBeenCalled();
		expect(msg.attachments?.[0]).toMatchObject({ replacesForeign: false, replacesUnresolved: true });
	});

	it("looks a replaced message up once however many attachments name it", async () => {
		opens(
			await manifestOf([
				{ name: "a.txt", text: "a", replaces: { message_id: replaced, index: 0 } },
				{ name: "b.txt", text: "b", replaces: { message_id: replaced, index: 1 } },
			]),
		);
		const http = coreWith(() => ({ from_agent_id: SENDER_ID }));

		await open(row(), http);

		expect(http.get).toHaveBeenCalledTimes(1);
	});
});
