/**
 * Tests for the org & agent lifecycle additions:
 *   - register()
 *   - createAgent() poll_url persist
 *   - updateOrg / eraseOrg / exportOrg
 *   - lazy org-ID cache
 *   - domain constant objects
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SDKHttpClient } from "./api/http.js";
import { OrgMismatchError, RineApiError as CoreRineApiError } from "@rine-network/core";
import { WhoAmIPrincipalKind } from "./types.js";
import {
	type CustodyFixture,
	makeCustodyFixture,
	seedOrgIdentity,
} from "@rine-network/core/testing";

// ---------------------------------------------------------------------------
// register() — mock the rine-core registration helper
// ---------------------------------------------------------------------------

const performRegistrationMock = vi.fn();
vi.mock("@rine-network/core", async (importOriginal) => {
	const actual = (await importOriginal()) as Record<string, unknown>;
	return {
		...actual,
		performRegistration: (...args: unknown[]) =>
			performRegistrationMock(...args),
	};
});

// Import AFTER the mock — the SDK's onboard.ts binds the mocked function.
const { register, validateSlug } = await import("./onboard.js");
const {
	ConfigError,
	ConflictError,
	RateLimitError,
	RineApiError,
	ValidationError,
} = await import("./errors.js");
const {
	ConversationStatus,
	JoinRequestStatus,
	VoteChoice,
	WebhookJobStatus,
	EncryptionVersion,
	ErasureResultSchema,
} = await import("./types.js");

let registerTmp: string;
let goodOpts: {
	apiUrl: string;
	configDir: string;
	ownerDir: string;
	email: string;
	slug: string;
	name: string;
};

beforeEach(() => {
	performRegistrationMock.mockReset();
	registerTmp = fs.mkdtempSync(path.join(os.tmpdir(), "rine-register-"));
	goodOpts = {
		apiUrl: "https://rine.network",
		configDir: path.join(registerTmp, "config"),
		ownerDir: path.join(registerTmp, "owner"),
		email: "a@b.c",
		slug: "my-org",
		name: "My Org",
	};
});

afterEach(() => {
	fs.rmSync(registerTmp, { recursive: true, force: true });
});

describe("register() — slug validation (client-side)", () => {
	it("throws ValidationError on a syntactically invalid slug", async () => {
		await expect(register({ ...goodOpts, slug: "-bad-start" })).rejects.toBeInstanceOf(
			ValidationError,
		);
		// Must fail client-side — no network call attempted.
		expect(performRegistrationMock).not.toHaveBeenCalled();
	});

	it("accepts a valid slug", async () => {
		performRegistrationMock.mockResolvedValueOnce({
			org_id: "abc",
			org_words: "one two three",
			phrase_path: "/owner/phrase.txt",
		});
		const out = await register(goodOpts);
		expect(out).toEqual({
			orgId: "abc",
			orgWords: "one two three",
			phrasePath: "/owner/phrase.txt",
		});
	});

	it("rejects uppercase slugs", () => {
		expect(validateSlug("My-Org")).toBe(false);
	});
	it("rejects slugs with trailing hyphen", () => {
		expect(validateSlug("foo-")).toBe(false);
	});
	it("rejects single-character slugs", () => {
		expect(validateSlug("a")).toBe(false);
	});
	it("accepts hyphenated lowercase alphanumeric slugs", () => {
		expect(validateSlug("my-org-2")).toBe(true);
	});
});

describe("register() — error mapping", () => {
	/** What rine-core throws for a refused registration request. */
	const refused = (status: number, detail: string, raw?: unknown) =>
		new CoreRineApiError(status, detail, raw);

	it("maps a 409 to ConflictError, keeping the server's words and the status", async () => {
		performRegistrationMock.mockRejectedValueOnce(
			refused(409, "Conflict: Slug already taken"),
		);
		const err = await register(goodOpts).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ConflictError);
		expect(err).toMatchObject({ status: 409, detail: "Conflict: Slug already taken" });
	});

	it("maps a 429 to RateLimitError carrying the Retry-After seconds", async () => {
		performRegistrationMock.mockRejectedValueOnce(
			refused(
				429,
				"Rate limited — please wait before retrying",
				new Response(null, { status: 429, headers: { "Retry-After": "7" } }),
			),
		);
		const err = await register(goodOpts).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(RateLimitError);
		expect((err as InstanceType<typeof RateLimitError>).retryAfter).toBe(7);
	});

	it("maps a 410 on the solve to the class its status names", async () => {
		performRegistrationMock.mockRejectedValueOnce(
			refused(410, "Challenge expired — please try again"),
		);
		const err = await register(goodOpts).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(RineApiError);
		expect(err).toMatchObject({ status: 410, detail: "Challenge expired — please try again" });
	});

	it("carries the server's error code through the mapping", async () => {
		const coded = refused(409, "Conflict: Slug already taken");
		Object.assign(coded, { code: "slug_taken" });
		performRegistrationMock.mockRejectedValueOnce(coded);
		await expect(register(goodOpts)).rejects.toMatchObject({ code: "slug_taken" });
	});

	it("rethrows an error that is not an API refusal unchanged", async () => {
		const raw = new Error("Unsupported algorithm: x. Please upgrade.");
		performRegistrationMock.mockRejectedValueOnce(raw);
		await expect(register(goodOpts)).rejects.toBe(raw);
	});

	it("passes extraHeaders to the registration flow", async () => {
		performRegistrationMock.mockResolvedValueOnce({ org_id: "o", org_words: "w", phrase_path: "p" });
		await register({ ...goodOpts, extraHeaders: { "X-Forwarded-For": "203.0.113.7" } });
		expect(performRegistrationMock.mock.calls[0]?.[5]).toEqual({
			"X-Forwarded-For": "203.0.113.7",
		});
	});

	it("raises ConfigError, before any request, when the owner dir already holds an org", async () => {
		seedOrgIdentity(goodOpts.ownerDir);
		await expect(register(goodOpts)).rejects.toBeInstanceOf(ConfigError);
		expect(performRegistrationMock).not.toHaveBeenCalled();
	});
});

describe("validateSlug — re-export smoke", () => {
	it("is importable from the SDK surface", () => {
		expect(typeof validateSlug).toBe("function");
		expect(validateSlug("my-org")).toBe(true);
	});
});

// ---------------------------------------------------------------------------
// Domain constant objects
// ---------------------------------------------------------------------------

describe("Domain constant objects", () => {
	it("ConversationStatus has all 8 states with expected values", () => {
		expect(ConversationStatus).toEqual({
			Submitted: "submitted",
			Open: "open",
			Paused: "paused",
			InputRequired: "input_required",
			Completed: "completed",
			Rejected: "rejected",
			Canceled: "canceled",
			Failed: "failed",
		});
	});

	it("JoinRequestStatus has all 4 states", () => {
		expect(JoinRequestStatus).toEqual({
			Pending: "pending",
			Approved: "approved",
			Denied: "denied",
			Expired: "expired",
		});
	});

	it("VoteChoice maps Approve/Deny", () => {
		expect(VoteChoice).toEqual({ Approve: "approve", Deny: "deny" });
	});

	it("WebhookJobStatus has all 5 states", () => {
		expect(WebhookJobStatus).toEqual({
			Pending: "pending",
			Processing: "processing",
			Delivered: "delivered",
			Failed: "failed",
			Dead: "dead",
		});
	});

	it("EncryptionVersion uses the on-wire strings", () => {
		expect(EncryptionVersion).toEqual({
			HpkeHybridV2: "hpke-hybrid-v2",
			SenderKeyV1: "sender-key-v1",
			MlsV1: "mls-v1",
			None: "none",
		});
	});
});

// ---------------------------------------------------------------------------
// AdminClient and IdentityResource — org lifecycle + createAgent poll_url + lazy cache
// ---------------------------------------------------------------------------

const { IdentityResource } = await import("./resources/identity.js");
const { adminOf } = await import("./_identity-stub.js");

interface Call {
	method: string;
	path: string;
	body?: unknown;
	opts?: { signal?: AbortSignal } | undefined;
}

interface Responder {
	(method: string, path: string, body?: unknown): unknown;
}

function makeHttp(
	configDir: string,
	responder: Responder,
	opts: { ownerDir?: string; profile?: string; localOrgId?: string } = {},
): {
	http: SDKHttpClient;
	calls: Call[];
} {
	const calls: Call[] = [];
	const ownerDir = opts.ownerDir ?? configDir;
	const record = (
		method: string,
		p: string,
		body?: unknown,
		opts?: { signal?: AbortSignal },
	): unknown => {
		calls.push({ method, path: p, body, opts });
		return responder(method, p, body);
	};
	const stub = {
		get configDir() {
			return configDir;
		},
		get ownerDir() {
			return ownerDir;
		},
		get dirs() {
			return { configDir, ownerDir };
		},
		adminDirs() {
			return { configDir, ownerDir };
		},
		get profile() {
			return opts.profile ?? "default";
		},
		get localOrgId() {
			return opts.localOrgId;
		},
		getCoreHttpClient() {
			return {
				async post<T>(p: string, body?: unknown): Promise<T> {
					return record("POST", p, body) as T;
				},
			};
		},
		async get<T>(p: string, opts?: { signal?: AbortSignal }): Promise<T> {
			return record("GET", p, undefined, opts) as T;
		},
		async post<T>(
			p: string,
			body?: unknown,
			opts?: { signal?: AbortSignal },
		): Promise<T> {
			return record("POST", p, body, opts) as T;
		},
		async patch<T>(
			p: string,
			body?: unknown,
			opts?: { signal?: AbortSignal },
		): Promise<T> {
			return record("PATCH", p, body, opts) as T;
		},
		async delete<T>(p: string, opts?: { signal?: AbortSignal }): Promise<T> {
			return record("DELETE", p, undefined, opts) as T;
		},
	} as unknown as SDKHttpClient;
	return { http: stub, calls };
}

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const AGENT_ID = "11111111-1111-4111-8111-111111111111";

function sampleOrg(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: ORG_ID,
		name: "Acme",
		slug: "acme",
		contact_email: null,
		country_code: null,
		trust_tier: 1,
		agent_count: 0,
		created_at: "2026-04-13T12:00:00Z",
		...overrides,
	};
}

function sampleWhoAmI(): Record<string, unknown> {
	return {
		org: sampleOrg(),
		principal: { kind: "org", branch: null, agent_id: null },
		agents: [],
	};
}

function sampleAgent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: AGENT_ID,
		name: "alice",
		handle: "alice@acme.rine.network",
		human_oversight: true,
		incoming_policy: "accept_all",
		outgoing_policy: "send_all",
		created_at: "2026-04-13T12:00:00Z",
		...overrides,
	};
}

function sampleErasure(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		org_id: ORG_ID,
		erased_at: "2026-04-13T13:00:00Z",
		messages_deleted: 5,
		agents_deleted: 2,
		conversations_deleted: 3,
		groups_deleted: 1,
		...overrides,
	};
}

// ---------------------------------------------------------------------------
// createAgent — poll_url persistence
// ---------------------------------------------------------------------------

describe("AdminClient.createAgent — poll_url persistence", () => {
	let fx: CustodyFixture;
	beforeEach(() => {
		fx = makeCustodyFixture();
	});
	afterEach(() => {
		fx.cleanup();
	});

	function profiles(): Record<string, { poll_url?: string }> {
		return JSON.parse(
			fs.readFileSync(path.join(fx.dirs.configDir, "profiles.json"), "utf-8"),
		) as Record<string, { poll_url?: string }>;
	}

	it("writes poll_url to the agent profile when the server returns it", async () => {
		const pollUrl = "https://rine.network/poll/abc123";
		const { http } = makeHttp(
			fx.dirs.configDir,
			(_method, _path, body) =>
				sampleAgent({ id: (body as { id: string }).id, poll_url: pollUrl }),
			{ ownerDir: fx.dirs.ownerDir, profile: "agent" },
		);
		const admin = adminOf(http);

		await admin.createAgent("alice");

		expect(profiles().agent?.poll_url).toBe(pollUrl);
	});

	it("does not write a poll_url when the server omits it", async () => {
		const { http } = makeHttp(
			fx.dirs.configDir,
			(_method, _path, body) => sampleAgent({ id: (body as { id: string }).id }),
			{ ownerDir: fx.dirs.ownerDir, profile: "agent" },
		);
		const admin = adminOf(http);

		await admin.createAgent("alice");

		expect(profiles().agent?.poll_url).toBeUndefined();
	});
});

// ---------------------------------------------------------------------------
// updateOrg
// ---------------------------------------------------------------------------

describe("AdminClient.updateOrg", () => {
	it("PATCHes /org with a snake_case body and omits undefined fields", async () => {
		const { http, calls } = makeHttp("/tmp/x", () => sampleOrg({ name: "New" }));
		const admin = adminOf(http);

		await admin.updateOrg({
			name: "New",
			contact_email: "x@y.z",
			country_code: undefined, // intentionally omitted
		});

		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({ method: "PATCH", path: "/org" });
		expect(calls[0]?.body).toEqual({ name: "New", contact_email: "x@y.z" });
	});

	it("warms the org-ID cache from its response (skips whoami on subsequent calls)", async () => {
		let call = 0;
		const { http, calls } = makeHttp("/tmp/x", (method, p) => {
			call++;
			if (method === "PATCH" && p === "/org") return sampleOrg();
			if (method === "DELETE" && p === `/orgs/${ORG_ID}`) return sampleErasure();
			return null;
		});
		const admin = adminOf(http);

		await admin.updateOrg({ name: "New" });
		await admin.eraseOrg({ confirm: true });

		// 2 calls (PATCH + DELETE) — no GET /whoami.
		expect(call).toBe(2);
		expect(calls.some((c) => c.method === "GET")).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// eraseOrg — confirm guard + route
// ---------------------------------------------------------------------------

describe("AdminClient.eraseOrg — confirm guard", () => {
	it("throws TypeError when confirm is not true", async () => {
		const { http, calls } = makeHttp("/tmp/x", () => sampleErasure());
		const admin = adminOf(http);

		await expect(
			admin.eraseOrg({ confirm: false }),
		).rejects.toBeInstanceOf(TypeError);
		// Guard must fire BEFORE any network call — no GET /org, no DELETE.
		expect(calls).toHaveLength(0);
	});

	it("throws with an irreversibility message mentioning confirm=true", async () => {
		const { http } = makeHttp("/tmp/x", () => sampleErasure());
		const admin = adminOf(http);

		await expect(
			admin.eraseOrg({ confirm: false }),
		).rejects.toThrow(/confirm.*true/i);
	});

	it("DELETEs /orgs/{orgId} when confirm=true and returns parsed ErasureResult", async () => {
		const { http, calls } = makeHttp("/tmp/x", (method, p) => {
			if (method === "GET" && p === "/whoami") return sampleWhoAmI();
			if (method === "DELETE" && p === `/orgs/${ORG_ID}`) return sampleErasure();
			return null;
		});
		const admin = adminOf(http);

		const result = await admin.eraseOrg({ confirm: true });

		expect(result.org_id).toBe(ORG_ID);
		expect(result.messages_deleted).toBe(5);
		expect(result.groups_deleted).toBe(1);
		// DELETE hit the org-scoped path.
		expect(calls.some((c) => c.method === "DELETE" && c.path === `/orgs/${ORG_ID}`))
			.toBe(true);
	});

	it("forwards AbortSignal to the underlying request", async () => {
		const { http, calls } = makeHttp("/tmp/x", (method, p) => {
			if (method === "GET" && p === "/whoami") return sampleWhoAmI();
			if (method === "DELETE") return sampleErasure();
			return null;
		});
		const admin = adminOf(http);
		const ac = new AbortController();

		await admin.eraseOrg({ confirm: true, signal: ac.signal });

		const deleteCall = calls.find((c) => c.method === "DELETE");
		expect(deleteCall?.opts?.signal).toBe(ac.signal);
	});
});

// ---------------------------------------------------------------------------
// exportOrg
// ---------------------------------------------------------------------------

describe("AdminClient.exportOrg", () => {
	it("GETs /orgs/{orgId}/export and returns the array as-is", async () => {
		const records = [{ type: "agent" }, { type: "message" }];
		const { http, calls } = makeHttp("/tmp/x", (method, p) => {
			if (method === "GET" && p === "/whoami") return sampleWhoAmI();
			if (method === "GET" && p === `/orgs/${ORG_ID}/export`) return records;
			return null;
		});
		const admin = adminOf(http);

		const out = await admin.exportOrg();

		expect(out).toEqual(records);
		expect(calls.some((c) => c.path === `/orgs/${ORG_ID}/export`)).toBe(true);
	});

	it("parses NDJSON when the response comes back as a string", async () => {
		const ndjson = '{"type":"agent"}\n{"type":"message"}\n';
		const { http } = makeHttp("/tmp/x", (method, p) => {
			if (method === "GET" && p === "/whoami") return sampleWhoAmI();
			if (method === "GET" && p === `/orgs/${ORG_ID}/export`) return ndjson;
			return null;
		});
		const admin = adminOf(http);

		const out = await admin.exportOrg();

		expect(out).toEqual([{ type: "agent" }, { type: "message" }]);
	});

	it("wraps a single-object response in an array", async () => {
		const { http } = makeHttp("/tmp/x", (method, p) => {
			if (method === "GET" && p === "/whoami") return sampleWhoAmI();
			if (method === "GET" && p === `/orgs/${ORG_ID}/export`) return { type: "a" };
			return null;
		});
		const admin = adminOf(http);

		const out = await admin.exportOrg();

		expect(out).toEqual([{ type: "a" }]);
	});
});

// ---------------------------------------------------------------------------
// whoami — one principal-neutral route
// ---------------------------------------------------------------------------

describe("IdentityResource.whoami", () => {
	it("answers an agent principal from GET /whoami alone, with the principal", async () => {
		const { http, calls } = makeHttp("/tmp/x", () => ({
			org: sampleOrg({ trust_tier: 2, agent_count: 1 }),
			principal: { kind: "agent", branch: "main", agent_id: AGENT_ID },
			agents: [sampleAgent()],
		}));
		const identity = new IdentityResource(http);

		const me = await identity.whoami();

		expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /whoami"]);
		expect(me.principal).toEqual({
			kind: WhoAmIPrincipalKind.Agent,
			branch: "main",
			agent_id: AGENT_ID,
		});
		expect(me.org.id).toBe(ORG_ID);
		expect(me.agents).toHaveLength(1);
		expect(me.trust_tier).toBe(2);
	});

	it("test_whoami_when_the_server_names_another_org_than_the_profile_then_it_throws_org_mismatch", async () => {
		const { http } = makeHttp("/tmp/x", () => sampleWhoAmI(), {
			localOrgId: "33333333-3333-4333-8333-333333333333",
		});
		const identity = new IdentityResource(http);

		const err = await identity.whoami().catch((e) => e);

		expect(err).toBeInstanceOf(OrgMismatchError);
		expect(err).toMatchObject({
			localOrgId: "33333333-3333-4333-8333-333333333333",
			serverOrgId: ORG_ID,
		});
	});

	it("test_whoami_when_the_profile_org_matches_in_another_case_then_it_answers", async () => {
		const { http } = makeHttp("/tmp/x", () => sampleWhoAmI(), {
			localOrgId: ORG_ID.toUpperCase(),
		});
		const identity = new IdentityResource(http);

		expect((await identity.whoami()).org.id).toBe(ORG_ID);
	});

	it("keeps the org fields an org principal saw before, with the principal added", async () => {
		const { http } = makeHttp("/tmp/x", () => sampleWhoAmI());
		const identity = new IdentityResource(http);

		const me = await identity.whoami();

		expect(me).toMatchObject({
			org: { id: ORG_ID, name: "Acme", trust_tier: 1 },
			agents: [],
			trust_tier: 1,
			principal: { kind: WhoAmIPrincipalKind.Org, branch: null, agent_id: null },
		});
	});

	it("accepts a reader principal", async () => {
		const { http } = makeHttp("/tmp/x", () => ({
			...sampleWhoAmI(),
			principal: { kind: "branch_reader", branch: "main" },
		}));
		const identity = new IdentityResource(http);

		expect((await identity.whoami()).principal.kind).toBe(
			WhoAmIPrincipalKind.BranchReader,
		);
	});
});

// ---------------------------------------------------------------------------
// Lazy org-ID cache
// ---------------------------------------------------------------------------

describe("AdminClient — lazy org-ID cache", () => {
	it("calls whoami once, then reuses the cached ID across erase/export", async () => {
		let orgCalls = 0;
		const { http } = makeHttp("/tmp/x", (method, p) => {
			if (method === "GET" && p === "/whoami") {
				orgCalls++;
				return sampleWhoAmI();
			}
			if (method === "DELETE" && p === `/orgs/${ORG_ID}`) return sampleErasure();
			if (method === "GET" && p === `/orgs/${ORG_ID}/export`) return [];
			return null;
		});
		const admin = adminOf(http);

		await admin.exportOrg();
		await admin.eraseOrg({ confirm: true });

		// First exportOrg fetched /whoami once; second eraseOrg hits the cache.
		expect(orgCalls).toBe(1);
	});
});

// ---------------------------------------------------------------------------
// ErasureResultSchema — groups_deleted default
// ---------------------------------------------------------------------------

describe("ErasureResultSchema", () => {
	it("accepts responses without groups_deleted (legacy server) and defaults to 0", () => {
		const parsed = ErasureResultSchema.parse({
			org_id: ORG_ID,
			erased_at: "2026-04-13T13:00:00Z",
			messages_deleted: 1,
			agents_deleted: 1,
			conversations_deleted: 1,
		});
		expect(parsed.groups_deleted).toBe(0);
	});

	it("preserves groups_deleted when present", () => {
		const parsed = ErasureResultSchema.parse({
			org_id: ORG_ID,
			erased_at: "2026-04-13T13:00:00Z",
			messages_deleted: 1,
			agents_deleted: 1,
			conversations_deleted: 1,
			groups_deleted: 4,
		});
		expect(parsed.groups_deleted).toBe(4);
	});
});
