/**
 * `restoreOwnerFromPhrase` through the package entry: the twin of rine-sdk's owner-only
 * recovery tests. Nothing is faked because nothing is requested; `fetch` is stubbed to
 * fail so a network call would show.
 */
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfiles } from "@rine-network/core";
import { FIXTURE_ROOT, seedOrgIdentity } from "@rine-network/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigError, restoreOwnerFromPhrase } from "./index.js";

let tmp: string;
let configDir: string;
let ownerDir: string;
let phrase: string;
let fetchStub: ReturnType<typeof vi.fn>;

beforeEach(() => {
	tmp = fs.mkdtempSync(join(tmpdir(), "rine-sdk-restore-owner-"));
	configDir = join(tmp, "config");
	ownerDir = join(tmp, "owner");
	fs.mkdirSync(configDir, { recursive: true });
	const source = join(tmp, "source");
	seedOrgIdentity(source, FIXTURE_ROOT);
	phrase = fs.readFileSync(join(source, "recovery-phrase.txt"), "utf8").trim();
	fetchStub = vi.fn(() => {
		throw new Error("restoreOwnerFromPhrase must not make a request");
	});
	vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
	fs.rmSync(tmp, { recursive: true, force: true });
	vi.unstubAllGlobals();
});

describe("restoreOwnerFromPhrase", () => {
	it("test_restoreOwnerFromPhrase_when_the_owner_dir_is_fresh_then_it_writes_root_and_profile_without_a_request", () => {
		const restored = restoreOwnerFromPhrase({
			configDir,
			phrase,
			ownerDir,
			profile: "work",
		});

		expect(fs.existsSync(join(ownerDir, "root.key"))).toBe(true);
		expect(loadProfiles(ownerDir).work?.org_id).toBe(restored.orgId);
		expect(restored.orgWords.split(" ")).toHaveLength(8);
		expect(fs.readdirSync(configDir)).toEqual([]);
		expect(fetchStub).not.toHaveBeenCalled();
	});

	it("test_restoreOwnerFromPhrase_when_no_owner_dir_is_given_then_the_default_owner_dir_is_used", () => {
		const defaultOwner = join(tmp, "default-owner");
		vi.stubEnv("RINE_OWNER_DIR", defaultOwner);

		const restored = restoreOwnerFromPhrase({ configDir, phrase });

		expect(fs.existsSync(join(defaultOwner, "root.key"))).toBe(true);
		expect(loadProfiles(defaultOwner).default?.org_id).toBe(restored.orgId);
		vi.unstubAllEnvs();
	});

	it("test_restoreOwnerFromPhrase_when_the_owner_dir_holds_an_org_then_it_raises_config_error", () => {
		seedOrgIdentity(ownerDir, FIXTURE_ROOT);

		expect(() => restoreOwnerFromPhrase({ configDir, phrase, ownerDir })).toThrow(
			ConfigError,
		);
	});
});
