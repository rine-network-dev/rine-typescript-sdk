/** The decrypted message envelope and the send-and-wait result that carries one. */

import { z } from "zod";
import type { Attachment, MalformedAttachments } from "../resources/attachments.js";
import {
	GroupCatchUpSchema,
	SenderKeyChangeSchema,
	VerificationStatusSchema,
} from "./decrypt-outcome.js";
import { type MessageRead, MessageReadSchema } from "./messages.js";

/** The signed inner envelope of an opened message, as decrypt returns it. */
type SignedEnvelope = { kid: string; signature: Uint8Array; payload: Uint8Array };

export const DecryptedMessageSchema = MessageReadSchema.extend({
	plaintext: z.unknown().nullable().optional(),
	verified: z.boolean().default(false),
	verification_status: VerificationStatusSchema.default("unverifiable"),
	/**
	 * The signing key id carried inside the envelope, as read during
	 * verification. On a `verified` message this key belongs to `from_agent_id`;
	 * `null` on a row the client did not open and on a refused one. Distinct from
	 * the `sender_signing_kid` header, which the sender supplies and the server
	 * relays without checking.
	 */
	sender_kid: z.string().nullable().optional(),
	/**
	 * The full public key whose signature verified this message, set only when it
	 * `verified`. In-process only: it never travels on the wire, and it is what an
	 * operator pin is compared with (a pin names a key, not a key id).
	 */
	verifying_key: z.custom<Uint8Array>((v) => v instanceof Uint8Array).nullable().optional(),
	/**
	 * The signed inner envelope exactly as it opened (key id, signature, payload): what
	 * `buildReport` hands the operator. In-process only; absent on a row that did not open.
	 */
	envelope: z.custom<SignedEnvelope>((v) => typeof v === "object" && v !== null).optional(),
	decrypt_error: z.string().nullable().optional(),
	/**
	 * Stable machine-readable cause for `decrypt_error`, set only where the SDK
	 * reached a NAMED verdict about why the row stayed closed. Absent on every
	 * other failure — a renderer must treat "no code" as "no claim", never as a
	 * default cause.
	 *
	 * It exists so a surface can pick how to say it without matching on the
	 * sentence: `decrypt_error` is prose meant for a reader and is free to be
	 * re-worded, this is the identity that survives that. The only value today is
	 * `SENDER_KEY_UNAVAILABLE_CODE` (`sender_key_unavailable`) — re-exported from
	 * this package, imported and compared against, never retyped.
	 *
	 * 🔴 It is a verdict, not a symptom: it is set only after the one-shot
	 * recovery has run and come back with nothing. A decrypt that never went
	 * looking (`retrySenderKey: false`) reports the same prose reason without a
	 * code, because it does not know the answer.
	 */
	decrypt_error_code: z.string().nullable().optional(),
	key_changed: SenderKeyChangeSchema.optional(),
	/**
	 * Present (`true`) only on an A2A message that arrived as cleartext: its body
	 * travelled without end-to-end encryption and is never `verified`. Absent on
	 * every other row. `a2a_cleartext_notice` is the sentence to show beside it.
	 */
	a2a_cleartext: z.literal(true).optional(),
	a2a_cleartext_notice: z.string().optional(),
	/**
	 * Present only on a closed-group row whose read ran an MLS catch-up. Absent
	 * therefore means "this read applied nothing" — never "you are current".
	 */
	catch_up: GroupCatchUpSchema.optional(),
	/**
	 * The message's attachments, set only when its payload carries a manifest. An
	 * `Attachment` is in-process only: it never travels on the wire.
	 */
	attachments: z.custom<Attachment[]>().optional(),
	/** Set instead of `attachments` when the manifest failed validation; none of its entries are shown. */
	attachments_malformed: z.custom<MalformedAttachments>().optional(),
});

/**
 * Decrypted message envelope. The `T` generic narrows `plaintext` end-to-end
 * when a `StandardSchemaV1<T>` is supplied to `read<T>`, `messages<T>`,
 * `sendAndWait<Req, Rep>`, `conversation(id).{messages,history}<T>`, or
 * `defineAgent<T>`.
 *
 * Default `T = unknown` forces callers to narrow before use. Without a
 * schema the runtime plaintext is whatever rine-core's decrypt helpers
 * returned (a string on the happy path, absent when `decrypt_error` is
 * populated — which includes every refused row) — the type stays `unknown`
 * so callers can't blindly treat it as a specific shape without opting in.
 *
 * The Zod-inferred shape is preserved on `DecryptedMessage<unknown>` for
 * all fields except `plaintext`, which is replaced with `T | null` so
 * `msg.plaintext` is assignment-compatible with the user's validated
 * output type.
 */
export type DecryptedMessage<T = unknown> = Omit<
	z.infer<typeof DecryptedMessageSchema>,
	"plaintext"
> & {
	plaintext?: T | null;
};

/**
 * Wire-format Zod schema for `{ sent, reply }` — retained for symmetry with
 * the other `*Schema` exports even though the resource layer no longer calls
 * `parse(SendAndWaitResultSchema, …)` directly (Step 19 replaced that with
 * an explicit object literal so the generic `Rep` narrowing could flow
 * through). The hand-rolled `SendAndWaitResult<Rep>` below is the type
 * `client.sendAndWait<Req, Rep>()` returns; the two are structurally
 * equivalent at `Rep = unknown` but the Zod inference does not carry
 * the generic, so consumers that want typed plaintext should rely on
 * the function return type, not `z.infer<typeof SendAndWaitResultSchema>`.
 */
export const SendAndWaitResultSchema = z.object({
	sent: MessageReadSchema,
	// Server returns null reply on long-poll timeout (SyncMessageResponse.reply).
	// Callers that require a reply should check `result.reply !== null`.
	reply: DecryptedMessageSchema.nullable(),
});
/**
 * Result of `client.sendAndWait<Req, Rep>()`. The `Rep` generic narrows the
 * decrypted reply plaintext end-to-end when `opts.replySchema` is supplied.
 */
export type SendAndWaitResult<Rep = unknown> = {
	sent: MessageRead;
	reply: DecryptedMessage<Rep> | null;
};
