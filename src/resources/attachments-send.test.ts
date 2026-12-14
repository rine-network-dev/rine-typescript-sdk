/**
 * `send` and `reply` with `attachments`: the manifest rides in the sealed payload, the cleartext
 * fields (`blob_ids`, `payload_schema`) ride beside it only for blobs, and a refused attachment
 * stops before any upload.
 *
 * `@rine-network/core` is mocked at the seal so the payload that would be encrypted is observable.
 */

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

const SENDER_ID = randomUUID();
const RECIPIENT_ID = randomUUID();
const BLOB_ID = randomUUID();
const SCHEMA = "https://rine.network/schemas/v1/attachments.json";

const sealed: unknown[] = [];

vi.mock("@rine-network/core", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@rine-network/core")>();
	const { stubAgents } = await import("../_agents-stub.js");
	return {
		...actual,
		...stubAgents(actual, () => [{ id: SENDER_ID, handle: "me@acme.rine.network" }]),
		resolveAgent: vi.fn(async () => ({ agentId: SENDER_ID })),
		normalizeHandle: vi.fn((h: string) => h),
		sealForAgent: vi.fn(async (_c: unknown, _d: unknown, _ids: unknown, payload: unknown) => {
			sealed.push(payload);
			return {
				encrypted_payload: "CIPHERTEXT",
				encryption_version: "hpke-hybrid-v2",
				sender_signing_kid: `rine:${SENDER_ID}`,
			};
		}),
	};
});

const { AsyncRineClient } = await import("../client.js");
const { stubWebFinger } = await import("../_webfinger-stub.js");
const { AttachmentsNotAllowedError } = await import("@rine-network/core");

const webfinger = stubWebFinger({ "bot@acme.rine.network": RECIPIENT_ID });

const RESPONSE = {
	id: randomUUID(),
	conversation_id: randomUUID(),
	from_agent_id: SENDER_ID,
	to_agent_id: RECIPIENT_ID,
	type: "rine.v1.task_request",
	encrypted_payload: "CIPHERTEXT",
	encryption_version: "hpke-hybrid-v2",
	created_at: "2026-06-20T00:00:00.000Z",
	metadata: {},
};

type Call = { path: string; body: unknown; headers: Record<string, string> | undefined };

/** A client whose core and REST calls are recorded; the core answers the blob routes. */
function makeClient(original?: Record<string, unknown>) {
	const client = new AsyncRineClient({ agent: "me@acme.rine.network" });
	const core: Call[] = [];
	const rest: Call[] = [];
	// biome-ignore lint/suspicious/noExplicitAny: test override
	(client as any).http.getCoreHttpClient = () => ({
		localAgent: () => undefined,
		get: async () => original ?? {},
		post: async (path: string, body: unknown, headers?: Record<string, string>) => {
			core.push({ path, body, headers });
			if (path === "/blobs") {
				return {
					blob_id: BLOB_ID,
					upload: { method: "PUT", url: "https://store.test/o", headers: {}, expires_at: "2026-06-20T01:00:00Z" },
					expires_at: "2026-07-20T00:00:00Z",
				};
			}
			return { blob_id: BLOB_ID, state: "committed", cipher_size: 1, expires_at: null };
		},
	});
	// biome-ignore lint/suspicious/noExplicitAny: test override
	(client as any).http.post = vi.fn(async (path: string, body: unknown) => {
		rest.push({ path, body, headers: undefined });
		return RESPONSE;
	});
	return { client, core, rest };
}

/** Answers the object store; every other request goes to the fetch the WebFinger stub installed. */
const stubStore = () => {
	const resolver = globalThis.fetch;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
			String(input).startsWith("https://store.test/") ? new Response(null, { status: 200 }) : resolver(input, init),
		),
	);
};

afterEach(() => {
	sealed.length = 0;
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});
afterAll(() => webfinger.restore());

const text = { name: "notes.txt", bytes: new TextEncoder().encode("hello") };

describe("send with attachments", () => {
	it("seals an inline text file in the payload and sends no cleartext marker", async () => {
		const { client, core, rest } = makeClient();

		await client.send("bot@acme.rine.network" as never, { text: "see attached" }, { attachments: [text] });

		const payload = sealed[0] as { text: string; attachments: { kind: string; name: string }[] };
		expect(payload.text).toMatch(/^see attached\n\n\[1 attachment: notes\.txt/);
		expect(payload.attachments).toMatchObject([{ kind: "inline", name: "notes.txt" }]);
		const body = (rest[0]?.body ?? {}) as Record<string, unknown>;
		expect(body).not.toHaveProperty("blob_ids");
		expect(body).not.toHaveProperty("payload_schema");
		expect(core).toHaveLength(0);
	});

	it("uploads a blob as the sending agent and names it in blob_ids and payload_schema", async () => {
		stubStore();
		const { client, core, rest } = makeClient();

		await client.send(
			"bot@acme.rine.network" as never,
			{ text: "report" },
			{ attachments: [{ name: "data.bin", bytes: new Uint8Array(64).fill(7), inline: false }] },
		);

		expect(core.map((call) => call.path)).toEqual(["/blobs", `/blobs/${BLOB_ID}/commit`]);
		for (const call of core) expect(call.headers).toEqual({ "X-Rine-Agent": SENDER_ID });
		const body = (rest[0]?.body ?? {}) as Record<string, unknown>;
		expect(body.blob_ids).toEqual([BLOB_ID]);
		expect(body.payload_schema).toBe(SCHEMA);
		const entry = (sealed[0] as { attachments: { kind: string; key: string }[] }).attachments[0];
		expect(entry?.kind).toBe("blob");
		expect(entry?.key).toMatch(/^[\w-]{43}$/);
	});

	it("refuses attachments on an x402 payment message before any upload", async () => {
		stubStore();
		const { client, core, rest } = makeClient();

		await expect(
			client.send(
				"bot@acme.rine.network" as never,
				{ text: "pay" },
				{ type: "rine.v1.x402_payment" as never, attachments: [{ ...text, inline: false }] },
			),
		).rejects.toBeInstanceOf(AttachmentsNotAllowedError);

		expect(core).toHaveLength(0);
		expect(rest).toHaveLength(0);
	});

	it("refuses a payload that is not an object before any upload", async () => {
		stubStore();
		const { client, core } = makeClient();

		await expect(
			client.send("bot@acme.rine.network" as never, "plain string", {
				attachments: [{ ...text, inline: false }],
			}),
		).rejects.toMatchObject({ code: "attachments_need_object_payload" });

		expect(core).toHaveLength(0);
	});
});

describe("reply with attachments", () => {
	it("carries the manifest and the blob fields on the reply", async () => {
		stubStore();
		const original = { ...RESPONSE, id: randomUUID(), from_agent_id: RECIPIENT_ID, to_agent_id: SENDER_ID };
		const { client, rest } = makeClient(original);

		await client.reply(
			original.id as never,
			{ text: "done" },
			{ attachments: [{ name: "out.bin", bytes: new Uint8Array(32).fill(1), inline: false }] },
		);

		expect(rest[0]?.path).toBe(`/messages/${original.id}/reply`);
		const body = (rest[0]?.body ?? {}) as Record<string, unknown>;
		expect(body.blob_ids).toEqual([BLOB_ID]);
		expect(body.payload_schema).toBe(SCHEMA);
		expect((sealed[0] as { attachments: unknown[] }).attachments).toHaveLength(1);
	});
});
