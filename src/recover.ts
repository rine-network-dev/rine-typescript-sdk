/**
 * Standalone recovery from the 24-word phrase.
 *
 * Module-level function (not a client method) because recovery runs on a new
 * machine, where there is no credential to build a client from until it has
 * run. Delegates to rine-core's `performRecovery`; the Python twin is
 * `rine.recover_org`. `restoreOwnerFromPhrase` is the owner-only half.
 */

import {
	DEFAULT_PROFILE,
	NO_ORG_FOR_PHRASE,
	type RecoveryReport,
	configDirAt,
	performRecovery,
	resolveOwnerDir,
	restoreOwnerFromPhrase as coreRestoreOwnerFromPhrase,
} from "@rine-network/core";
import { assertFreshOwner, rethrowAsSdkError } from "./core-errors.js";
import { ConfigError } from "./errors.js";

export interface RecoverOptions {
	/** API base URL (e.g. "https://rine.network"). */
	apiUrl: string;
	/** The runtime config directory; each restored agent's leaf keys are written here. */
	configDir: string;
	/** The 24-word recovery phrase. It is never echoed in an error or the report. */
	phrase: string;
	/**
	 * The owner directory that receives `root.key`. Defaults to `$RINE_OWNER_DIR` or
	 * `~/.config/rine-owner/`; it must hold no org yet.
	 */
	ownerDir?: string;
	/** Profile name for the org profile (default `default`). */
	profile?: string;
	/** Called with the 8 org verification words before the first request. */
	onOrgWords?: (words: string) => void;
}

/**
 * Rebuild the org and its agents from the recovery phrase.
 *
 * Nothing is written until the server has confirmed the org and every agent was
 * checked, and a failed closed-group reseat leaves the owner directory without an
 * org, so running it again is not refused.
 *
 * @throws {ConfigError} The owner directory is unsafe or holds an org, or no org
 *   matches the phrase.
 * @throws {AuthenticationError} The token request names clock skew.
 */
export async function recoverOrg(
	opts: RecoverOptions,
): Promise<RecoveryReport> {
	const configDir = configDirAt(opts.configDir);
	const ownerDir = opts.ownerDir || resolveOwnerDir(configDir);
	assertFreshOwner(ownerDir, configDir);
	try {
		return await performRecovery(
			opts.apiUrl,
			{ configDir: opts.configDir, ownerDir },
			opts.profile ?? DEFAULT_PROFILE,
			opts.phrase,
			opts.onOrgWords,
		);
	} catch (err) {
		if (err instanceof Error && err.message === NO_ORG_FOR_PHRASE) {
			throw new ConfigError(NO_ORG_FOR_PHRASE);
		}
		return rethrowAsSdkError(err);
	}
}

export interface RestoreOwnerOptions {
	/** The runtime config directory; it is read for the owner-directory default and never written. */
	configDir: string;
	/** The 24-word recovery phrase. It is never echoed in an error. */
	phrase: string;
	/**
	 * The owner directory that receives `root.key`. Defaults to `$RINE_OWNER_DIR` or
	 * `~/.config/rine-owner/`; it must hold no org yet.
	 */
	ownerDir?: string;
	/** Profile name for the org profile (default `default`). */
	profile?: string;
}

/** The org the phrase derives: its id and its 8 verification words. */
export interface OwnerRestore {
	orgId: string;
	orgWords: string;
}

/**
 * Write the org root and its profile into a fresh owner directory from the phrase,
 * and nothing else. It makes no request and touches no leaf key, token or group
 * state, so it is safe on a live org where `recoverOrg` would rewrite leaf keys
 * and reseat closed groups. The Python twin is `rine.restore_owner_from_phrase`.
 *
 * @throws {ConfigError} The owner directory is unsafe or already holds an org.
 * @throws {PhraseError} The phrase is malformed.
 */
export function restoreOwnerFromPhrase(opts: RestoreOwnerOptions): OwnerRestore {
	const configDir = configDirAt(opts.configDir);
	const ownerDir = opts.ownerDir || resolveOwnerDir(configDir);
	assertFreshOwner(ownerDir, configDir);
	return coreRestoreOwnerFromPhrase(
		{ configDir: opts.configDir, ownerDir },
		opts.profile ?? DEFAULT_PROFILE,
		opts.phrase,
	);
}
