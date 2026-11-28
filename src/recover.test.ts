/**
 * `recoverOrg` against a stubbed server: the twin of rine-sdk's `test_recover.py`.
 * The derivation, certificates and key chains are real; only `fetch` is faked.
 */
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_ORG_FOR_PHRASE, PhraseError } from "@rine-network/core";
import {
	FIXTURE_ROOT,
	publishedKeys,
	seedOrgIdentity,
} from "@rine-network/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, ConfigError, CryptoError } from "./errors.js";
import { recoverOrg } from "./recover.js";

const API_URL = "https://api.test";
const AGENT = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

let tmp: string;
let configDir: string;
let ownerDir: string;
let phrase: string;
let requests: string[];
let tokenStatus: number;
let tokenBody: Record<string, unknown>;
let keysStatus: number;

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

function stubServer(): void {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: string) => {
			const url = new URL(input);
			requests.push(url.pathname);
			if (url.pathname === "/oauth/token") {
				return tokenStatus === 200
					? json(200, { access_token: "tok", expires_in: 900 })
					: json(tokenStatus, tokenBody);
			}
			if (url.pathname === "/orgs/me/branches") {
				return json(200, { branches: [{ name: "main", revoked_at: null }] });
			}
			if (url.pathname === "/agents")
				return json(200, { items: [{ id: AGENT, name: "a" }] });
			if (url.pathname === `/agents/${AGENT}/keys`) {
				if (keysStatus !== 200) return json(keysStatus, { detail: "boom" });
				const gen = url.searchParams.get("gen");
				return gen === null || gen === "0"
					? json(200, publishedKeys(AGENT))
					: json(404, { detail: "Key generation not found" });
			}
			if (url.pathname === "/groups") return json(200, { items: [] });
			throw new Error(`unexpected request ${url.pathname}`);
		}),
	);
}

beforeEach(() => {
	tmp = fs.mkdtempSync(join(tmpdir(), "rine-sdk-recover-"));
	configDir = join(tmp, "config");
	ownerDir = join(tmp, "owner");
	fs.mkdirSync(configDir, { recursive: true });
	const source = join(tmp, "source");
	seedOrgIdentity(source, FIXTURE_ROOT);
	phrase = fs.readFileSync(join(source, "recovery-phrase.txt"), "utf8").trim();
	requests = [];
	tokenStatus = 200;
	tokenBody = { detail: "unknown org" };
	keysStatus = 200;
	stubServer();
});

afterEach(() => {
	fs.rmSync(tmp, { recursive: true, force: true });
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("recoverOrg", () => {
	it("test_recoverOrg_when_the_phrase_matches_then_it_restores_the_agent_and_the_owner_root", async () => {
		const seen: number[] = [];
		const report = await recoverOrg({
			apiUrl: API_URL,
			configDir,
			phrase,
			ownerDir,
			onOrgWords: () => seen.push(requests.length),
		});

		expect(report.agents).toMatchObject([
			{ agent_id: AGENT, status: "restored" },
		]);
		expect(fs.existsSync(join(ownerDir, "root.key"))).toBe(true);
		expect(seen).toEqual([0]);
	});

	it("test_recoverOrg_when_no_org_matches_the_phrase_then_it_raises_config_error", async () => {
		tokenStatus = 401;

		const attempt = recoverOrg({
			apiUrl: API_URL,
			configDir,
			phrase,
			ownerDir,
		});

		await expect(attempt).rejects.toBeInstanceOf(ConfigError);
		await expect(attempt).rejects.toThrow(NO_ORG_FOR_PHRASE);
		expect(fs.existsSync(ownerDir)).toBe(false);
	});

	it("test_recoverOrg_when_the_phrase_is_malformed_then_it_raises_phrase_error_a_crypto_error", async () => {
		const attempt = recoverOrg({
			apiUrl: API_URL,
			configDir,
			phrase: "not a recovery phrase",
			ownerDir,
		});

		await expect(attempt).rejects.toBeInstanceOf(PhraseError);
		await expect(attempt).rejects.toBeInstanceOf(CryptoError);
		expect(requests).toEqual([]);
	});

	it("test_recoverOrg_when_the_owner_dir_is_empty_then_the_default_owner_dir_is_used", async () => {
		const defaultOwner = join(tmp, "default-owner");
		vi.stubEnv("RINE_OWNER_DIR", defaultOwner);

		await recoverOrg({ apiUrl: API_URL, configDir, phrase, ownerDir: "" });

		expect(fs.existsSync(join(defaultOwner, "root.key"))).toBe(true);
	});

	it("test_recoverOrg_when_the_clock_is_off_then_it_raises_authentication_error", async () => {
		tokenStatus = 401;
		tokenBody = {
			error: "invalid_client",
			reason: "clock_skew",
			detail: "clock skew: check the clock",
		};

		const attempt = recoverOrg({
			apiUrl: API_URL,
			configDir,
			phrase,
			ownerDir,
		});

		await expect(attempt).rejects.toBeInstanceOf(AuthenticationError);
		await expect(attempt).rejects.not.toBeInstanceOf(ConfigError);
	});

	it("test_recoverOrg_when_the_owner_dir_holds_an_org_then_it_raises_config_error_before_any_request", async () => {
		seedOrgIdentity(ownerDir, FIXTURE_ROOT);

		await expect(
			recoverOrg({ apiUrl: API_URL, configDir, phrase, ownerDir }),
		).rejects.toBeInstanceOf(ConfigError);
		expect(requests).toEqual([]);
	});

	it("test_recoverOrg_when_a_run_fails_before_the_owner_write_then_a_second_run_succeeds", async () => {
		keysStatus = 500;
		await expect(
			recoverOrg({ apiUrl: API_URL, configDir, phrase, ownerDir }),
		).rejects.toThrow();
		expect(fs.existsSync(join(ownerDir, "root.key"))).toBe(false);

		keysStatus = 200;
		const report = await recoverOrg({
			apiUrl: API_URL,
			configDir,
			phrase,
			ownerDir,
		});

		expect(report.agents).toMatchObject([
			{ agent_id: AGENT, status: "restored" },
		]);
	});
});
