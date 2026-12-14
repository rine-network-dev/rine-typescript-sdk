/**
 * Rendering ONE transcript row: open it, then decide the text and the class.
 *
 * Split out of `thread.ts`, which owns only where a transcript comes FROM (its
 * two routes) and the page-level render. Opening a row is `transcript-row.ts`,
 * shared with the raw reader; this owns what an opened row becomes, and the two
 * halves share nothing but `ClassifiedEntry` — the split `thread.ts`'s own
 * header cites the file-size budget for, applied to itself.
 *
 * Fail-closed on authenticity: the server is a passthrough and never verifies
 * signatures, so the SDK is the only verification point. `decryptEnvelope`
 * refuses an authenticity failure on every path — `invalid` (the bytes do not
 * match the signature) and `sender-mismatch` (the signature names an agent other
 * than the row's sender) both come back with no plaintext and a `decrypt_error`,
 * matching the Python SDK. The status is checked here as well as the plaintext,
 * so the transcript's own rule that a tampered-with or misattributed turn renders
 * as `[unavailable]` holds on this side of the call too.
 *
 * The one exception to `[unavailable]` is a row sealed under a sender key this
 * agent does not hold, the only failure here the reader can do something about.
 * The tiering that decides how it READS is applied by `thread.ts`, because "the
 * first row" is a fact about the caller's row ORDER; what each row reports here
 * is the explanation it WOULD carry. The sentinel and that policy both come from
 * `@rine-network/core`, so this transcript and the CLI's read identically.
 */

import {
	type HttpClient as CoreHttpClient,
	type OperatorContext,
	type SenderClass,
	THREAD_UNAVAILABLE,
	classifyOperatorRow,
	isA2aCleartext,
	isAuthenticityFailure,
	senderKeyExplanation,
	stripOperatorStatement,
	withA2aCleartextNotice,
	withoutManifest,
} from "@rine-network/core";
import type { SDKHttpClient } from "../api/http.js";
import type {
	DecryptedMessage,
	MessageRead,
	ThreadEntry,
} from "../types.js";
import { openTranscriptRow } from "./transcript-row.js";

/**
 * A rendered turn plus the refusal it would explain if it turns out to be the
 * first in this render to carry the no-sender-key cause. The tiering cannot be
 * decided per row: "the first row" is a fact about the caller's row ORDER, not
 * about which decrypt settled first.
 */
export interface ClassifiedEntry {
	readonly entry: ThreadEntry;
	readonly explanation: string | null;
}

export async function toThreadEntry(opts: {
	core: CoreHttpClient;
	http: SDKHttpClient;
	agentId: string;
	row: MessageRead;
	/** The operator classifier's context; absent, every turn is `"other"`. */
	operator?: OperatorContext;
}): Promise<ClassifiedEntry> {
	const { row, operator } = opts;
	const opened = await openTranscriptRow({ ...opts, recover: true });
	const readable =
		opened.decrypt_error == null &&
		opened.plaintext != null &&
		!isAuthenticityFailure(opened.verification_status);
	const a2aCleartext = readable && isA2aCleartext(row);
	return {
		entry: {
			direction: row.direction ?? "received",
			senderHandle: row.sender_handle ?? null,
			text: readable
				? withA2aCleartextNotice(row, renderText(opened.plaintext))
				: THREAD_UNAVAILABLE,
			verificationStatus: opened.verification_status ?? "unverifiable",
			type: row.type,
			createdAt: row.created_at,
			a2aCleartext,
			fromAgentId: row.from_agent_id ?? null,
			senderClass:
				readable && operator !== undefined
					? await senderClassOf(operator, row, opened)
					: "other",
			...(opened.catch_up ? { catchUp: opened.catch_up } : {}),
		},
		// The one closed row with a move to offer, recognised by the typed code the
		// SDK set beside the sentence and never by the sentence's words. Everything
		// else keeps `[unavailable]`, which named neither cause nor remedy and is
		// still the right answer where there is no remedy to name.
		explanation: readable ? null : senderKeyExplanation(opened),
	};
}

/**
 * How a readable turn reaches a model. Only a received direct turn with a sender
 * is ever a candidate; the verdict is `rine-core`'s classifier, the same function
 * the wake path and the MCP read run, so the surfaces cannot disagree about one
 * message. Reading shows the text to a model, which is what uses a statement up.
 */
async function senderClassOf(
	operator: OperatorContext,
	row: MessageRead,
	opened: DecryptedMessage,
): Promise<SenderClass> {
	if (row.direction === "sent" || row.from_agent_id == null) return "other";
	const { plaintext } = opened;
	const verdict = await classifyOperatorRow(operator, {
		rowId: row.id,
		fromAgentId: row.from_agent_id,
		encryptionVersion: row.encryption_version,
		encryptedPayload: row.encrypted_payload,
		contextOnly: row.context_only,
		rendersText: true,
		result: {
			// The classifier reads the statement out of the raw JSON text.
			plaintext:
				typeof plaintext === "string" ? plaintext : JSON.stringify(plaintext),
			senderKid: opened.sender_kid ?? "",
			verified: opened.verified,
			verificationStatus: opened.verification_status,
			verifyingKey: opened.verifying_key ?? null,
		},
	});
	return verdict.senderClass;
}

/**
 * Render decrypted plaintext to the human-readable body string.
 *
 * Connectors wrap the message body as `{ text: "..." }`; surface that string
 * directly so every surface renders the same content. Any other shape (a bare
 * string, or a structured payload) is stringified. This rule is mirrored
 * verbatim by the Python SDK's `thread()` so the transcript reads identically
 * across surfaces.
 */
export function renderText(plaintext: unknown): string {
	if (typeof plaintext === "string") return plaintext;
	if (
		plaintext != null &&
		typeof plaintext === "object" &&
		typeof (plaintext as { text?: unknown }).text === "string"
	) {
		return (plaintext as { text: string }).text;
	}
	// No turn shows a sender's own `rine.operator` statement or the manifest's content keys.
	return JSON.stringify(withoutManifest(stripOperatorStatement(plaintext)));
}
