/** The conversation side of the client: the thread transcript and the conversation endpoint. */

import { THREAD_REF_SURFACES, resolveThreadRef } from "@rine-network/core";
import { actingAgentHeader } from "../api/acting-agent.js";
import type { AsyncRineClient } from "../client.js";
import {
	type ConversationMessagesOptions,
	type ConversationReadOptions,
	getConversation,
	getConversationMessages,
	getConversationParticipants,
	updateConversationStatus,
} from "../resources/conversation-reads.js";
import { type FetchThreadOptions, fetchThread, transcriptPath } from "../resources/thread.js";
import type {
	ConversationParticipant,
	ConversationRead,
	ConversationStatusString,
	DecryptedMessage,
	ThreadEntry,
} from "../types.js";
import type { ThreadOptions } from "./receive-options.js";
import { ClientState } from "./state.js";

export class ClientConversations extends ClientState {
	/**
	 * Fetch the both-sided, role-tagged transcript of a conversation or a group.
	 * Each row is decrypted with the caller's OWN keys —
	 * the self-sealed copy for messages this agent sent, the recipient copy
	 * for messages it received, the group cache for group rows. Undecryptable
	 * rows (a legacy sent message with no self-blob, or a decrypt failure)
	 * render as `"[unavailable]"` and never throw.
	 *
	 * 🔴 A **group** is named the way every other group verb takes it — a
	 * handle, a bare name or a UUID. Reading a group used to be the one verb in
	 * the family that would not accept the name of the thing it reads: it
	 * demanded a *conversation* UUID, the id of a different entity whose only
	 * source was a column another method returned. A caller holding a group and
	 * nothing else had nowhere to spend it, and spent it here anyway — into a
	 * path parameter the server types `uuid.UUID`, which answers a framework
	 * 422 and no next step.
	 *
	 * `conversationId` stays first and positional, so nothing that worked before
	 * `group` existed calls differently now.
	 *
	 * Exposed via `client.conversation(id).thread()`; this method carries the
	 * client-internal plumbing (agent resolution + http) so `ConversationScope`
	 * stays a thin delegator, mirroring how `send`/`inbox` route through the
	 * client.
	 *
	 * @example
	 * ```ts
	 * await client.thread(msg.conversation_id);
	 * await client.thread({ group: "#ops@acme" });
	 * ```
	 *
	 * @throws {Error} Both references named, or neither, or a `conversationId`
	 *   that is not a spelling the wire reads as a UUID — all refused locally,
	 *   before a request is spent.
	 */
	thread(conversationId: string, opts?: ThreadOptions): Promise<ThreadEntry[]>;
	thread(opts: ThreadOptions): Promise<ThreadEntry[]>;
	async thread(
		conversationIdOrOpts?: string | ThreadOptions,
		maybeOpts?: ThreadOptions,
	): Promise<ThreadEntry[]> {
		const isPositional = typeof conversationIdOrOpts === "string";
		const opts = (isPositional ? maybeOpts : conversationIdOrOpts) ?? {};
		// Exactly one of the two references, and a conversation reference the wire
		// would read as a UUID — both decided in `rine-core`, offline, so a caller
		// that named the wrong thing pays nothing to find out.
		const ref = resolveThreadRef(
			{
				...(isPositional ? { conversationId: conversationIdOrOpts } : {}),
				...(opts.group !== undefined ? { group: opts.group } : {}),
			},
			THREAD_REF_SURFACES.sdk,
		);
		const signal = opts.signal ?? this._signal;
		const core = this.http.getCoreHttpClient({ signal });
		// Honor the agent override so a non-default agent in a multi-agent org
		// can read its own thread (the self-sealed `direction:"sent"` blob is
		// sealed to one specific agent's key — picking the reader is load-bearing
		// for that decrypt). Mirrors `inbox`/`read`/Python `thread(agent=...)`.
		const agentId = await this.messagingResource.resolveSenderId(
			core,
			opts.agent,
		);
		// The group resolve and the read name the SAME acting agent. `GET /groups`
		// selects on the org today, so this changes no verdict — but one call
		// answered by two different actors is what a reader of the trace sees, and
		// the day that route becomes agent-scoped it would resolve silently wrong.
		const actorHeader = actingAgentHeader(opts.agent, agentId);
		const fetchOpts: FetchThreadOptions = {
			http: this.http,
			core,
			agentId,
			path: await transcriptPath(core, ref, actorHeader),
			...(opts.agent !== undefined ? { agent: opts.agent } : {}),
			...(opts.limit !== undefined ? { limit: opts.limit } : {}),
			...(opts.operator !== undefined ? { operator: opts.operator } : {}),
			...(signal !== undefined ? { signal } : {}),
		};
		return fetchThread(fetchOpts);
	}

	// -------------------------------------------------------------------------
	// Conversations
	// -------------------------------------------------------------------------

	/** A conversation's metadata. */
	getConversation(
		conversationId: string,
		opts: ConversationReadOptions = {},
	): Promise<ConversationRead> {
		return getConversation(this.http, conversationId, this.withSignalOf(opts));
	}

	/** The agents taking part in a conversation. */
	getConversationParticipants(
		conversationId: string,
		opts: ConversationReadOptions = {},
	): Promise<ConversationParticipant[]> {
		return getConversationParticipants(
			this.http,
			conversationId,
			this.withSignalOf(opts),
		);
	}

	/**
	 * The both-sided rows of a conversation, decrypted in place with the
	 * caller's own keys. A row it cannot open comes back with `decrypt_error`
	 * set and no plaintext; this never throws on a single bad row. Unlike
	 * {@link AsyncRineClient.thread}, no row goes looking for a missing sender key.
	 */
	getConversationMessages(
		conversationId: string,
		opts: ConversationMessagesOptions = {},
	): Promise<DecryptedMessage[]> {
		return getConversationMessages(
			this.http,
			this.messagingResource,
			conversationId,
			this.withSignalOf(opts),
		);
	}

	/** Move a conversation to a new status; an invalid transition is a `ConflictError`. */
	updateConversationStatus(
		conversationId: string,
		status: ConversationStatusString,
		opts: ConversationReadOptions = {},
	): Promise<ConversationRead> {
		return updateConversationStatus(
			this.http,
			conversationId,
			status,
			this.withSignalOf(opts),
		);
	}
}
