/** Options of the calls that receive: inbox, read, thread, watch and the message iterator. */

import type { OperatorContext } from "@rine-network/core";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { AsyncRineClient } from "../client.js";
import type { MessageTypeString } from "../types.js";

export interface InboxOptions {
	limit?: number;
	cursor?: string;
	agent?: string;
	signal?: AbortSignal;
	/**
	 * Filter by delivery status. `"new"` returns undelivered mail, `"delivered"`
	 * delivered-but-unread, `"read"` already-read. When omitted, the server
	 * default applies (no `status` query param is sent — back-compat).
	 */
	status?: "new" | "delivered" | "read";
}

export interface MarkDeliveredOptions {
	agent?: string;
	signal?: AbortSignal;
}

/** What {@link RineClient.thread} takes besides the conversation id. */
export interface ThreadOptions {
	/**
	 * The group to read, as a handle (`#name@org`), a bare name, or a UUID.
	 * Name this or the conversation id, never both.
	 */
	group?: string;
	/** The agent to read as — its own keys open its own rows. */
	agent?: string;
	/** Max turns, most-recent window. The server applies its own default. */
	limit?: number;
	/**
	 * The operator classifier's context. With one, each received direct turn the
	 * pinned operator signed carries `senderClass` `"operator"` (or
	 * `"operator_history"` once its statement has been shown), and each platform
	 * notice that seat signed carries `"system_notice"`; omitted, every
	 * turn is `"other"`. A thread shows the turn's text to a model, so
	 * classifying it uses up the statement.
	 */
	operator?: OperatorContext;
	signal?: AbortSignal;
}

export interface ReadOptions<T = unknown> {
	agent?: string;
	signal?: AbortSignal;
	/**
	 * Read without consuming the message — it stays new, and stays offered by
	 * `inbox({ status: "new" })`, {@link AsyncRineClient.poll} and SSE catch-up.
	 *
	 * A plain read fetches as a peek and then marks the message delivered itself,
	 * but only once it has settled: it opened, carries no ciphertext, or its
	 * author was refused. A message this agent cannot open yet stays new either
	 * way. `peek: true` declines the mark even for a message that opens, which is
	 * what a loop that re-reads the same row wants. The acting agent is still
	 * named and still refused if it names nobody.
	 *
	 * Riding on `X-Rine-Peek`, honoured by the server from the release this
	 * option ships with. An older deployment ignores the header and consumes
	 * the row at fetch, as it always did.
	 */
	peek?: boolean;
	/**
	 * Standard Schema v1 — JSON-parses `plaintext` and validates it after
	 * decrypt. On success the returned `DecryptedMessage<T>.plaintext` is
	 * typed as `T | null`. On failure throws `ValidationError` (the
	 * cryptography succeeded; the payload shape did not).
	 */
	schema?: StandardSchemaV1<unknown, T>;
}

export interface WatchOptions {
	signal?: AbortSignal;
	pollInterval?: number;
	onError?: (err: unknown) => void;
}

/**
 * Options for `client.messages()`.
 */
export interface MessagesOptions<T = unknown> {
	/**
	 * Pre-decrypt filter on the cleartext `type` field. Exact-match only;
	 * no glob or prefix support in v0.1. Accepts a single string or an array.
	 */
	type?: MessageTypeString | readonly MessageTypeString[];
	/** External AbortSignal for cancellation. */
	signal?: AbortSignal;
	/** Agent to receive on. Defaults to the client's configured agent. */
	agent?: string;
	/** Resume token — forwarded to the underlying SSE stream. */
	lastEventId?: string;
	/**
	 * Debug escape hatch — when true, reserved message types
	 * (`rine.v1.sender_key_distribution` in v0.1) are yielded instead of
	 * filtered. Unsupported; behaviour may change between minor versions.
	 * Emits a one-shot `console.warn` on first use per process.
	 */
	includeReserved?: boolean;
	/**
	 * Standard Schema v1 — runs after decrypt, before each message is
	 * yielded. On success the iterator yields `DecryptedMessage<T>` with
	 * typed `plaintext`. A validation failure throws `ValidationError` out
	 * of the generator and iteration ends — same semantics as `read<T>()`.
	 * Inside `defineAgent<T>({ schema })` the failure is caught and routed
	 * to `onError({ stage: 'schema' })`; the loop keeps running.
	 */
	schema?: StandardSchemaV1<unknown, T>;
}

/**
 * `MessagesOptions` plus the conversation a scope pins: other conversations'
 * rows are skipped before decrypt and stay new.
 * @internal Set by `ConversationScope.messages()` only; stripped from the
 * published declarations.
 */
export interface ScopedMessagesOptions<T = unknown> extends MessagesOptions<T> {
	conversationId?: string;
}
