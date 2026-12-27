/** The sending half of the client: actor resolution, send, send-and-wait, reply. */

import type { ResolvedActor } from "@rine-network/core";
import type {
	AgentHandle,
	AgentUuid,
	GroupHandle,
	GroupUuid,
	MessageRead,
	MessageUuid,
	SendAndWaitResult,
} from "../types.js";
import { parseMessagePlaintext, validateOutbound } from "../utils/schema.js";
import type { ReplyOptions, SendAndWaitOptions, SendOptions } from "./send-options.js";
import { ClientState } from "./state.js";

export class ClientSending extends ClientState {
	// -------------------------------------------------------------------------
	// Messaging
	// -------------------------------------------------------------------------

	/**
	 * Which of the org's agents a call would act as, and anything the resolver
	 * has to say about the value it was given.
	 *
	 * The one **public, per-call** way to obtain that note. It is not a property
	 * of the client on purpose: one `AsyncRineClient` serves a whole process of
	 * concurrent inbound work, and a `lastActorWarning` attribute written while
	 * resolving one call is read by whichever call finished next — the warning
	 * then names the wrong send, or is overwritten and lost. A value object
	 * cannot be misattributed.
	 *
	 * A host that renders the note itself resolves once, here, and passes the
	 * resolved UUID down as `opts.agent`; the inner path short-circuits a UUID
	 * with no lookup, so nothing is resolved twice and no second note is minted.
	 * A host that does not call this still gets the note on the operator log.
	 *
	 * @param agent - Name, handle or UUID; omitted falls back to the client's
	 *   own default agent, then to the org's only agent.
	 * @returns The resolved agent id, and a `warning` when a one-agent org acted
	 *   on a value that named nobody.
	 */
	async resolveActor(agent?: string): Promise<ResolvedActor> {
		return this.messagingResource.resolveSenderActor(
			this.http.getCoreHttpClient({ signal: this._signal }),
			agent,
		);
	}

	/**
	 * Send an E2E-encrypted message to an agent or group.
	 *
	 * @param to - Recipient handle (`name@org`), group handle
	 *   (`#logistics@acme.rine.network`), or UUID.
	 * @param payload - Message payload (encrypted before sending).
	 * @param opts - Optional type, metadata, schema validation, signal.
	 * @returns The server-acknowledged message envelope.
	 * @throws {SchemaValidationError} If `opts.schema` is set and payload fails validation.
	 *
	 * @example
	 * ```ts
	 * const msg = await client.send("bot@acme", { task: "summarize" });
	 * ```
	 */
	async send<T = unknown>(
		to: AgentHandle | AgentUuid | GroupHandle | GroupUuid,
		payload: T,
		opts?: SendOptions<T>,
	): Promise<MessageRead> {
		if (typeof to !== "string") {
			throw new Error(
				`client.send() expects (to, payload, opts); first arg must be a recipient handle or UUID, got ${typeof to}. Did you pass the payload first?`,
			);
		}
		// Outbound schema validates *before* encrypt. Running
		// validation here (client-layer) rather than inside the resource
		// keeps the schema slot observable at the public API boundary and
		// lets the resource stay schema-free.
		const validated =
			opts?.schema !== undefined
				? await validateOutbound(payload, opts.schema)
				: payload;
		const { schema: _schema, ...rest } = opts ?? {};
		return this.messagingResource.send(to, validated, {
			signal: this._signal,
			...rest,
		});
	}

	async sendAndWait<Req = unknown, Rep = unknown>(
		to: AgentHandle | AgentUuid | GroupHandle | GroupUuid,
		payload: Req,
		opts?: SendAndWaitOptions<Req, Rep>,
	): Promise<SendAndWaitResult<Rep>> {
		if (typeof to !== "string") {
			throw new Error(
				`client.sendAndWait() expects (to, payload, opts); first arg must be a recipient handle or UUID, got ${typeof to}. Did you pass the payload first?`,
			);
		}
		const validated =
			opts?.schema !== undefined
				? await validateOutbound(payload, opts.schema)
				: payload;
		const { schema: _schema, replySchema, ...rest } = opts ?? {};
		const result = await this.messagingResource.sendAndWait(to, validated, {
			signal: this._signal,
			...rest,
		});
		// `replySchema` narrows the decrypted reply. Only apply
		// it when the cryptography succeeded; a decrypt-failed envelope is
		// returned untouched so callers branch on `decrypt_error`.
		if (
			replySchema !== undefined &&
			result.reply !== null &&
			result.reply.decrypt_error == null
		) {
			const typedReply = await parseMessagePlaintext(result.reply, replySchema);
			return { sent: result.sent, reply: typedReply } as SendAndWaitResult<Rep>;
		}
		return result as SendAndWaitResult<Rep>;
	}

	/**
	 * Reply to a message, threading into the same conversation.
	 *
	 * @param messageId - UUID of the message to reply to.
	 * @param payload - Reply payload (encrypted before sending).
	 * @param opts - Optional type, metadata, schema validation, signal.
	 * @returns The server-acknowledged reply envelope.
	 *
	 * @example
	 * ```ts
	 * await client.reply(msg.id, { status: "done", result: 42 });
	 * ```
	 */
	async reply<T = unknown>(
		messageId: MessageUuid,
		payload: T,
		opts?: ReplyOptions<T>,
	): Promise<MessageRead> {
		if (typeof messageId !== "string") {
			throw new Error(
				`client.reply() expects (messageId, payload, opts); first arg must be a message UUID string, got ${typeof messageId}. Did you pass the payload first?`,
			);
		}
		const validated =
			opts?.schema !== undefined
				? await validateOutbound(payload, opts.schema)
				: payload;
		const { schema: _schema, ...rest } = opts ?? {};
		return this.messagingResource.reply(messageId, validated, {
			signal: this._signal,
			...rest,
		});
	}
}
