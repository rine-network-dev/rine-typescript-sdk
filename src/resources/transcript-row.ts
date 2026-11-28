/**
 * Opening ONE transcript row: pick the ciphertext the caller can open with its
 * OWN keys, decrypt it, and never throw.
 *
 * The half of a transcript that `thread-row.ts` (a rendered turn) and
 * `conversation-reads.ts` (the decrypted rows themselves) share, so a row opens
 * one way whichever reader asked. The ciphertext is selected first:
 *
 *   - `direction === "sent"`     → `self_encrypted_payload` (sealed to self)
 *   - `direction === "received"` → `encrypted_payload` (sealed to the caller)
 *   - group rows (`group_id` set, `sender-key-v1`/`mls-v1`) → fall through to
 *     the normal group decrypt (the caller self-reads via its key cache).
 *
 * Decryption reuses `decryptEnvelope` (the helper `inbox()`/`read()` use) by
 * overriding `encrypted_payload` with the selected ciphertext, so no new decrypt
 * path exists. A row that cannot be opened — a `"sent"` row with no self-blob
 * (legacy, pre-self-seal), a row with no server-authenticated sender to check
 * the envelope against, any decrypt failure — comes back with `decrypt_error`
 * set and no plaintext, mirroring `decryptEnvelope`'s non-throw contract and
 * the Python SDK's `_decrypt_thread_row`.
 */

import {
	type HttpClient as CoreHttpClient,
	isA2aCleartext,
} from "@rine-network/core";
import type { SDKHttpClient } from "../api/http.js";
import type { DecryptedMessage, MessageRead } from "../types.js";
import { applyDecryptError, decryptEnvelope } from "./decrypt.js";

/** Why a legacy sent row stays closed. The Python SDK says the same sentence. */
const NO_SELF_SEAL = "No self-seal blob for this sent message.";

/** Why a row with no server-authenticated sender stays closed; `decryptEnvelope` says it too. */
const NO_SENDER = "missing from_agent_id";

export interface OpenRowOptions {
	readonly core: CoreHttpClient;
	readonly http: SDKHttpClient;
	/** The agent whose keys open the row. */
	readonly agentId: string;
	readonly row: MessageRead;
	/**
	 * Whether a group row sealed under a key this agent lacks may go looking for
	 * it (one key-material refresh) before it is called closed. A transcript
	 * renderer says yes; a reader that hands rows to a caller's own renderer says
	 * no, because a caller cannot be charged for a fetch it did not ask for.
	 */
	readonly recover: boolean;
}

/** Decrypt one transcript row, direction-aware. Never throws. */
export async function openTranscriptRow(
	opts: OpenRowOptions,
): Promise<DecryptedMessage> {
	const { core, http, agentId, row, recover } = opts;
	const direction = row.direction ?? "received";
	const isGroup = row.group_id != null;

	// A sent 1:1 row with no self-blob is a legacy (pre-self-seal) send the
	// caller can never re-open — closed here rather than fed to `decryptEnvelope`
	// as an empty payload, which would report a noisier "missing
	// encrypted_payload". Group sent rows self-read via the key cache, so they
	// skip this guard and run the group path.
	if (direction === "sent" && !isGroup && row.self_encrypted_payload == null) {
		return applyDecryptError(row, NO_SELF_SEAL);
	}

	// A `sent` row's sender is the caller. With neither that nor the row's own
	// `from_agent_id` there is nothing to check the envelope's claim of
	// authorship against, so `decryptEnvelope` leaves the turn closed rather than
	// quietly trusted (a cleartext A2A turn has no envelope and is exempt).
	const fromAgentId =
		row.from_agent_id ?? (direction === "sent" ? agentId : null);

	if (fromAgentId == null && !isA2aCleartext(row)) {
		return applyDecryptError(row, NO_SENDER);
	}

	// For a sent 1:1 row the caller can only open the self-sealed copy; swap it
	// in. Received rows and group rows decrypt from `encrypted_payload` as usual.
	const ciphertext =
		direction === "sent" && !isGroup
			? (row.self_encrypted_payload as string)
			: row.encrypted_payload;

	return decryptEnvelope({
		core,
		configDir: http.configDir,
		agentId,
		msg: { ...row, encrypted_payload: ciphertext, from_agent_id: fromAgentId },
		retrySenderKey: isGroup && recover,
		memo: http.decryptMemo,
		// The self-sealed copy of a sent row is signed for the peer it went to.
		scopeAgentId:
			direction === "sent" ? (row.to_agent_id ?? undefined) : undefined,
	});
}
