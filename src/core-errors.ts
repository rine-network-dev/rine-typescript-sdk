/**
 * The SDK's typed errors for what `rine-core` raises on the flows the SDK runs
 * through it (registration, recovery): core's `fetch` and owner-directory checks
 * throw core's own `RineApiError` and plain `Error`s, which the status table in
 * `./errors.js` has not seen.
 */

import {
	type ConfigDir,
	RineApiError as CoreRineApiError,
	assertFreshOwnerDir,
} from "@rine-network/core";
import { ConfigError, raiseForStatus } from "./errors.js";

/**
 * Throw `error` as the SDK class its status maps to (`ConflictError` for 409,
 * `RateLimitError` with `retryAfter` for 429, ...), carrying the server's code and
 * body. Anything that is not a core API error is thrown as it is.
 */
export function rethrowAsSdkError(error: unknown): never {
	if (error instanceof CoreRineApiError) {
		raiseForStatus(
			error.status,
			error.detail,
			error.raw,
			error.code,
			error.body,
		);
	}
	throw error;
}

/**
 * Refuse an owner directory that is unsafe or already holds an org, as a
 * `ConfigError` (the Python twin's `assert_fresh_owner_dir` raises that class).
 */
export function assertFreshOwner(ownerDir: string, configDir: ConfigDir): void {
	try {
		assertFreshOwnerDir(ownerDir, configDir);
	} catch (err) {
		throw new ConfigError(err instanceof Error ? err.message : String(err));
	}
}
