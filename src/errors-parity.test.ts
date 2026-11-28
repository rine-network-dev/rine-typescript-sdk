/**
 * The error contract the Python SDK twins.
 *
 * Three things are pinned here with the same literals `rine-sdk/tests/test_error_parity.py`
 * uses, so a drift on either stack fails its own suite:
 *
 *   1. `code` and `body` of a `RineApiError`, parsed from one response body;
 *   2. each refusal `rine-core` mints answers `instanceof` for its Python
 *      twin's parent, and for no sibling;
 *   3. the constants carry the literals the Python module carries.
 */

import {
	AGENT_ID_MISMATCH_CODE,
	AdminTierUnavailableError,
	AgentIdMismatchError,
	ESCROW_GAP_CODE,
	EmptyHookSecretError,
	EscrowGapError,
	GROUP_IDENTITY_MISMATCH_CODE,
	GroupIdentityMismatchError,
	HookCreateInProgressError,
	HookHostnameMismatchError,
	HookSecretPurgeError,
	HookSecretStoreError,
	IdentityFileError,
	MLS_INIT_IN_FLIGHT_CODE,
	MlsDowngradeError,
	MlsInitInFlightError,
	ORG_MISMATCH_CODE,
	OrgMismatchError,
	PhraseError,
	ProjectDirRefusalCode,
	ProjectDirRefusedError,
	UnsupportedTierError,
	UntrustedControlUrlError,
} from "@rine-network/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SDKHttpClient } from "./api/http.js";
import {
	ConfigError,
	CryptoError,
	NotFoundError,
	RineApiError,
	RineError,
	raiseForStatus,
	rineErrorCode,
} from "./errors.js";

const GROUP = "board@acme.rine.network";

/** The response bodies both stacks parse, with what each must yield. */
const BODIES: ReadonlyArray<{
	name: string;
	raw: string;
	code: string | undefined;
	body: unknown;
}> = [
	{
		name: "a_body_with_an_error_code",
		raw: '{"error":"RINE_ORG_MISMATCH","detail":"wrong org"}',
		code: "RINE_ORG_MISMATCH",
		body: { error: "RINE_ORG_MISMATCH", detail: "wrong org" },
	},
	{
		name: "a_body_without_a_code",
		raw: '{"detail":"nope"}',
		code: undefined,
		body: { detail: "nope" },
	},
	{ name: "a_non_json_body", raw: "Bad Gateway", code: undefined, body: undefined },
	{ name: "a_json_array_body", raw: '["a"]', code: undefined, body: undefined },
	{
		name: "a_non_string_error_member",
		raw: '{"error":7}',
		code: undefined,
		body: { error: 7 },
	},
	{
		name: "an_empty_error_member",
		raw: '{"error":""}',
		code: undefined,
		body: { error: "" },
	},
];

function client(): SDKHttpClient {
	return new SDKHttpClient({
		apiUrl: "https://api.test",
		configDir: "/tmp/rine-error-parity",
		ownerDir: "/tmp/rine-error-parity-owner",
		profile: "agent",
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("RineApiError code and body", () => {
	it.each(BODIES)(
		"test_raise_for_status_when_the_response_is_$name_then_code_and_body_match_the_python_twin",
		async ({ raw, code, body }) => {
			vi.stubGlobal(
				"fetch",
				vi.fn(
					async () =>
						new Response(raw, {
							status: 400,
							headers: { "content-type": "application/json" },
						}),
				),
			);

			const raised = await client()
				.get("/public", { unauthenticated: true, operation: "poll" })
				.catch((error: unknown) => error);

			expect(raised).toBeInstanceOf(RineApiError);
			expect((raised as RineApiError).status).toBe(400);
			expect((raised as RineApiError).code).toBe(code);
			expect((raised as RineApiError).body).toEqual(body);
			expect(rineErrorCode(raised)).toBe(code);
		},
	);

	it("test_rine_error_code_when_the_error_is_foreign_then_it_is_undefined", () => {
		expect(rineErrorCode(new Error("x"))).toBeUndefined();
		expect(rineErrorCode(null)).toBeUndefined();
	});

	it("test_raise_for_status_when_no_body_is_given_then_body_is_undefined", () => {
		let raised: unknown;
		try {
			raiseForStatus(404, "missing");
		} catch (error) {
			raised = error;
		}
		expect(raised).toBeInstanceOf(NotFoundError);
		expect((raised as RineApiError).body).toBeUndefined();
	});
});

/** Each core refusal with the parent its Python twin extends. */
const SHARED_REFUSALS: ReadonlyArray<{
	name: string;
	make: () => Error;
	parent: "crypto" | "config" | "none";
}> = [
	{ name: "MlsInitInFlightError", make: () => new MlsInitInFlightError(GROUP), parent: "crypto" },
	{ name: "MlsDowngradeError", make: () => new MlsDowngradeError("f1a2b3c4"), parent: "crypto" },
	{ name: "EscrowGapError", make: () => new EscrowGapError("g1", 3, "refused"), parent: "crypto" },
	{ name: "OrgMismatchError", make: () => new OrgMismatchError("a", "b"), parent: "crypto" },
	{ name: "AgentIdMismatchError", make: () => new AgentIdMismatchError("a", "b"), parent: "crypto" },
	{ name: "PhraseError", make: () => new PhraseError("bad_checksum", "bad checksum"), parent: "crypto" },
	{ name: "ProjectDirRefusedError", make: () => new ProjectDirRefusedError({ dir: "/x", code: ProjectDirRefusalCode.NoIdentity, reason: "no identity" }), parent: "config" },
	{ name: "IdentityFileError", make: () => new IdentityFileError("/x", "bad"), parent: "config" },
	{ name: "AdminTierUnavailableError", make: () => new AdminTierUnavailableError(), parent: "config" },
	{ name: "HookSecretStoreError", make: () => HookSecretStoreError.unreadable("/x", "bad"), parent: "config" },
	{ name: "HookCreateInProgressError", make: () => new HookCreateInProgressError("hk", "a", "/x.lock"), parent: "config" },
	{ name: "HookSecretPurgeError", make: () => new HookSecretPurgeError("hk", "/x", new Error("busy")), parent: "config" },
	{ name: "UnsupportedTierError", make: () => new UnsupportedTierError("future"), parent: "config" },
	{ name: "EmptyHookSecretError", make: () => new EmptyHookSecretError("hk"), parent: "config" },
	{ name: "UntrustedControlUrlError", make: () => new UntrustedControlUrlError("hk"), parent: "config" },
	{ name: "HookHostnameMismatchError", make: () => new HookHostnameMismatchError("hk", "a"), parent: "config" },
	{ name: "GroupIdentityMismatchError", make: () => new GroupIdentityMismatchError("a", "b"), parent: "none" },
];

describe("the refusal-to-parent table", () => {
	it.each(SHARED_REFUSALS)(
		"test_instanceof_when_the_refusal_is_$name_then_it_matches_its_parent_and_no_other",
		({ make, parent }) => {
			const err = make();

			expect(err).toBeInstanceOf(RineError);
			expect(err instanceof CryptoError).toBe(parent === "crypto");
			expect(err instanceof ConfigError).toBe(parent === "config");
			expect(err instanceof NotFoundError).toBe(false);
			expect(err instanceof RineApiError).toBe(false);
		},
	);
});

describe("the in-flight init refusal", () => {
	it("test_mls_init_in_flight_error_when_built_then_the_message_equals_the_python_twin", () => {
		expect(new MlsInitInFlightError(GROUP).message).toBe(
			"Group board@acme.rine.network is initialising MLS. The server accepts only MLS " +
				"messages here, and the group has no MLS state to encrypt with yet. " +
				"Retry once the init completes; a stuck init self-clears server-side after 15 minutes.",
		);
	});
});

describe("the refusal codes", () => {
	it("test_codes_when_read_then_they_equal_the_python_literals", () => {
		expect(AGENT_ID_MISMATCH_CODE).toBe("RINE_AGENT_ID_MISMATCH");
		expect(GROUP_IDENTITY_MISMATCH_CODE).toBe("RINE_GROUP_IDENTITY_MISMATCH");
		expect(ORG_MISMATCH_CODE).toBe("RINE_ORG_MISMATCH");
		expect(MLS_INIT_IN_FLIGHT_CODE).toBe("RINE_GROUP_MLS_INIT_IN_FLIGHT");
		expect(ESCROW_GAP_CODE).toBe("mls_escrow_gap");
	});
});
