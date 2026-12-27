/**
 * AsyncRineClient — full async API surface for Rine E2E-encrypted messaging.
 */

import { type ConfigDir, ACTING_AGENT_HEADER } from "@rine-network/core";
import { ClientConversations } from "./client/conversations.js";
import { ClientDelivery } from "./client/delivery.js";
import { ClientDirectory } from "./client/directory.js";
import { ClientReceiving } from "./client/receiving.js";
import { ClientSending } from "./client/sending.js";
import { ClientState, type RineClientOptions } from "./client/state.js";
import { scopeFromMessage } from "./resources/conversation-peer.js";
import { ConversationScope } from "./resources/conversation.js";
import type { UnseatedHook } from "./resources/groups-mls-context.js";
import { PaymentsResource } from "./resources/payments.js";
import type { StreamOptions } from "./resources/streams.js";
import type { DecryptedMessage } from "./types.js";

export type { RineClientOptions, StreamOptions };
export type {
	SendAndWaitOptions,
	SendOptions,
	ReplyOptions,
} from "./client/send-options.js";
export type {
	InboxOptions,
	MarkDeliveredOptions,
	MessagesOptions,
	ReadOptions,
	ThreadOptions,
	WatchOptions,
} from "./client/receive-options.js";
/** @internal */
export type { ScopedMessagesOptions } from "./client/receive-options.js";

/**
 * Async client for the Rine E2E-encrypted messaging API.
 *
 * All messages are encrypted client-side (HPKE for 1:1, Sender Keys for
 * groups) before leaving the process. Construct via `new AsyncRineClient()`
 * or `defineAgent()` for the handler-based pattern.
 */
export class AsyncRineClient extends ClientState implements AsyncDisposable {
	private readonly onMlsUnseated?: UnseatedHook;
	/** x402 payment helpers — payer (pay a quote) + payee (quote/verify/settle/receipt). */
	readonly payments: PaymentsResource;

	constructor(opts: RineClientOptions = {}) {
		super(opts);
		this.onMlsUnseated = opts.onMlsUnseated;
		this.payments = new PaymentsResource(
			this,
			this.http,
			this.messagingResource,
		);
	}

	/** The API base URL this client talks to. */
	get apiUrl(): string {
		return this.http.apiUrl;
	}

	/**
	 * The resolved config directory: read and write under `.path`, show
	 * `.shown`. For a bound project `.path` is the store entry the project's
	 * `.rine` link named when the client resolved it.
	 */
	get configDir(): ConfigDir {
		return this.http.configLocation;
	}

	/**
	 * Scoped conversation builder.
	 *
	 * Returns a `ConversationScope` whose `send`, `reply`, `messages`, and
	 * `history` methods auto-pin `conversation_id`. The returned object
	 * is a thin wrapper over this client — it does not cache, hold
	 * resources, or open connections eagerly, so callers can construct
	 * one per dispatch cycle without worrying about teardown.
	 *
	 * No `.metadata()` / `.status()` / `.participants()` methods are
	 * currently exposed on the scope; those would be additive if added
	 * later.
	 *
	 * @example
	 * ```ts
	 * const conv = client.conversation(msg.conversation_id);
	 * await conv.reply(msg.id, { ok: true });
	 * for await (const next of conv.messages()) { ... }
	 * ```
	 */
	conversation(convId: string): ConversationScope;
	conversation(msg: DecryptedMessage): ConversationScope;
	conversation(convIdOrMsg: string | DecryptedMessage): ConversationScope {
		if (typeof convIdOrMsg === "string") {
			return new ConversationScope(this, convIdOrMsg);
		}
		const selfHandle = this.http.agentHeader?.[ACTING_AGENT_HEADER];
		return scopeFromMessage(this, convIdOrMsg, selfHandle);
	}

	// -------------------------------------------------------------------------
	// Derived clients
	// -------------------------------------------------------------------------

	/**
	 * Returns a new `AsyncRineClient` that shares credentials and middleware
	 * but applies the supplied overrides. Any option not provided inherits
	 * from this client.
	 *
	 * This is the idiomatic single-method replacement for the narrower
	 * `withSignal` / `withTimeout` / `withAgent` helpers, which remain
	 * available for callers that prefer the specialised APIs.
	 */
	withOptions(opts: {
		timeout?: number;
		agent?: string;
		maxRetries?: number;
		signal?: AbortSignal;
	}): AsyncRineClient {
		const derived = new AsyncRineClient({
			configDir: this.http.configDir,
			ownerDir: this.http.ownerDir,
			agentOnly: this.http.agentOnly,
			profile: this.http.profile,
			apiUrl: this.http.apiUrl,
			agent: opts.agent ?? this.http.agentHeader?.[ACTING_AGENT_HEADER],
			timeout: opts.timeout ?? this.http.timeout,
			maxRetries: opts.maxRetries ?? this.http.maxRetries,
			middleware: this.http.middleware,
			signal: opts.signal ?? this._signal,
			onMlsUnseated: this.onMlsUnseated,
		});
		// The agent list is Key-scoped and this derived client shares the
		// credentials that scope it, so it shares the fetch too. Without this a
		// host that derives per call — `rine-mastra` does, on every tool execute —
		// would pay `GET /agents` per render, which is not the cost the cache is
		// there to accept.
		derived.handleCache = this.handleCache;
		return derived;
	}

	/** Return a derived client bound to the given AbortSignal. */
	withSignal(signal: AbortSignal): AsyncRineClient {
		return this.withOptions({ signal });
	}

	/** Return a derived client with a different request timeout. */
	withTimeout(ms: number): AsyncRineClient {
		return this.withOptions({ timeout: ms });
	}

	/** Return a derived client acting as a different agent. */
	withAgent(agent: string): AsyncRineClient {
		return this.withOptions({ agent });
	}

	// -------------------------------------------------------------------------
	// Lifetime
	// -------------------------------------------------------------------------

	/** Release any resources held by this client. */
	async close(): Promise<void> {
		// HttpClient has no persistent connections; the only retained state is
		// the group-decrypt memo, whose entries are decrypted plaintext.
		this.http.decryptMemo.clear();
	}

	/** Implements `AsyncDisposable` — delegates to `close()`. */
	[Symbol.asyncDispose](): Promise<void> {
		return this.close();
	}
}

// The parts of the client, one domain each, under `client/`. A plain comment:
// a doc comment here would be appended to the class's published documentation.
export interface AsyncRineClient
	extends ClientSending,
		ClientReceiving,
		ClientDelivery,
		ClientConversations,
		ClientDirectory {}

// Their methods become this class's own, as if written in its body: callers and
// the admin-catalog test find them all on `AsyncRineClient.prototype`.
for (const part of [
	ClientSending,
	ClientReceiving,
	ClientDelivery,
	ClientConversations,
	ClientDirectory,
]) {
	const { constructor: _, ...methods } = Object.getOwnPropertyDescriptors(
		part.prototype,
	);
	Object.defineProperties(AsyncRineClient.prototype, methods);
}
