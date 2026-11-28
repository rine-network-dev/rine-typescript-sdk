/**
 * `client.apiUrl` and `client.configDir`: where a client talks and where it keeps
 * its keys, readable the way the Python SDK's `api_url` and `config_dir` are.
 */

import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AsyncRineClient } from "./client.js";

let dir: string | undefined;

afterEach(() => {
	if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
	dir = undefined;
});

describe("client location", () => {
	it("test_apiUrl_when_the_client_names_a_server_then_it_reads_it_back", () => {
		dir = mkdtempSync(join(tmpdir(), "rine-sdk-location-"));
		const client = new AsyncRineClient({
			configDir: dir,
			apiUrl: "https://api.test.rine.network",
		});

		expect(client.apiUrl).toBe("https://api.test.rine.network");
	});

	it("test_configDir_when_the_client_names_a_directory_then_it_reads_it_back", () => {
		dir = mkdtempSync(join(tmpdir(), "rine-sdk-location-"));
		const client = new AsyncRineClient({
			configDir: dir,
			apiUrl: "https://api.test.rine.network",
		});

		expect(client.configDir.path).toBe(realpathSync(dir));
	});
});
