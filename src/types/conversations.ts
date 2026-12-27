/** Conversation reads and the rendered thread. */

import type { SenderClass } from "@rine-network/core";
import { z } from "zod";
import type { GroupCatchUp, VerificationStatus } from "./decrypt-outcome.js";
import { MessageReadSchema } from "./messages.js";

/** Conversation metadata, as `GET /conversations/{id}` returns it. */
export const ConversationReadSchema = z.object({
	id: z.guid(),
	status: z.string(),
	created_at: z.iso.datetime(),
	parent_conversation_id: z.guid().nullable().optional(),
	metadata: z.record(z.string(), z.unknown()).default({}),
});
export type ConversationRead = z.infer<typeof ConversationReadSchema>;

/** A participant in a conversation: `initiator`, `responder`, `observer` or `mediator`. */
export const ConversationParticipantSchema = z.object({
	id: z.guid(),
	conversation_id: z.guid(),
	agent_id: z.guid(),
	role: z.string(),
	joined_at: z.iso.datetime(),
});
export type ConversationParticipant = z.infer<
	typeof ConversationParticipantSchema
>;

/**
 * Both-sided conversation thread page returned by
 * `GET /conversations/{id}/messages`. The server emits
 * `{ messages, truncated }` (ascending, oldest→newest) — NOT a cursor page —
 * so this is parsed directly rather than through `parseCursorPage`.
 */
export const ConversationMessagesPageSchema = z.object({
	messages: z.array(MessageReadSchema),
	truncated: z.boolean().default(false),
});
export type ConversationMessagesPage = z.infer<
	typeof ConversationMessagesPageSchema
>;

/**
 * One rendered turn in a conversation thread, as returned by
 * `client.conversation(id).thread()`.
 *
 * `text` is the decoded, human-readable message body (the `{text}` payload
 * shape connectors use is unwrapped to its string; any other plaintext is
 * stringified) or `"[unavailable]"` for a row the caller cannot decrypt (a
 * legacy sent message with no self-blob, or a decrypt failure). The same shape
 * is mirrored by the Python SDK's `ThreadEntry` so every surface renders the
 * transcript identically. Entries are ordered oldest→newest.
 *
 * One closed row does NOT read `"[unavailable]"`: a row sealed under a sender
 * key this agent never received says so, because it is the only failure here
 * the reader can act on. It is said in full on the first such row of a
 * transcript and as `SENDER_KEY_UNAVAILABLE_PREVIEW` on every later one, so a
 * long thread of them stays readable. Do not match on either string — the
 * machine-readable form of that fact is `decrypt_error_code` on the message.
 *
 * `verificationStatus` reports the sender-signature outcome for the row. A
 * received turn whose signature is `"invalid"` or whose author is a
 * `"sender-mismatch"` is fail-closed to `text: "[unavailable]"` (a turn that was
 * tampered with, or attributed to an agent that did not sign it, never renders
 * as trusted content), so downstream consumers that inject the transcript into a
 * model's context can also mark or exclude `"unverifiable"` turns.
 */
export interface ThreadEntry {
	direction: "sent" | "received";
	senderHandle: string | null;
	text: string;
	verificationStatus: VerificationStatus;
	type: string;
	createdAt: string;
	/** True when the turn arrived as A2A cleartext; `text` then leads with the notice. */
	a2aCleartext: boolean;
	/** The server-authenticated sender, `null` on a row the server listed without one. */
	fromAgentId: string | null;
	/**
	 * How the turn reaches a model: `"operator"` or `"operator_history"` only for a
	 * received direct turn the pinned operator signed, and `"system_notice"` for a platform
	 * notice that seat signed (information only: no authority, never the operator). Both
	 * only when `thread` was given an `operator` context. Everything else, always, is `"other"`.
	 */
	senderClass: SenderClass;
	/**
	 * What opening this turn did to a closed group's local MLS state, as
	 * `DecryptedMessage.catch_up` reports it on the read path. It rides on the
	 * turn whose read ran the sync — one per transcript at most, since the sync
	 * is rate-floored — and that turn may be one a renderer hides, so read it
	 * across ALL entries. Absent means no sync ran, never that the agent is
	 * current; present with `processed: 0` means a sync ran and applied nothing.
	 */
	catchUp?: GroupCatchUp;
}
