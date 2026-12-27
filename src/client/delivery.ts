/** The arriving side of the client: the message iterator, the SSE stream, polling and `watch()`. */

import { streamDecryptedMessages } from "../resources/message-stream.js";
import type { StreamOptions } from "../resources/streams.js";
import type { DecryptedMessage, RineEvent } from "../types.js";
import { sleepWithSignal } from "../utils/sleep.js";
import type { MessagesOptions, ScopedMessagesOptions, WatchOptions } from "./receive-options.js";
import { ClientReceiving } from "./receiving.js";

export class ClientDelivery extends ClientReceiving {
	/**
	 * Decrypted message iterator — the agentic headline surface.
	 *
	 * Thin transform over `this.streams.stream()` that parses the inline
	 * `MessageRead` envelope from each `event: message` SSE frame, runs the
	 * pre-decrypt type filter and reserved-type hiding, then decrypts via
	 * the shared `decryptEnvelope()` helper.
	 *
	 * Key property: decryption is local, not a round-trip via `read()`. The
	 * server already JSON-encodes the full envelope into the SSE `data:`
	 * field, so the SDK never needs a second `GET /messages/{id}` per
	 * message.
	 *
	 * Lifetime: bound to `opts.signal`. When the signal aborts, the underlying
	 * SSE connection closes and the generator returns immediately without
	 * yielding further messages. **No error is thrown on abort** — long-lived
	 * stream iterators exit silently, matching the standard
	 * async-iterator cancellation contract. To distinguish "aborted" from
	 * "ended naturally", check `opts.signal?.aborted` after the `for await`
	 * loop exits. Without a signal, iteration continues until the caller
	 * `break`s out of the `for await` loop (triggering the generator's
	 * `return()`, which closes the underlying SSE connection).
	 *
	 * The iterator outlives the server closing the stream (a suspend, a
	 * restart, the heartbeat limit): it reconnects after a short pause, and
	 * backs off while the server refuses it, so a suspended agent resumes by
	 * itself once it is resumed. Only a revoked agent ends it, by throwing the
	 * revoked-principal error (`isPrincipalRevokedError`).
	 *
	 * Delivery: the stream runs in peek mode, so the server marks nothing
	 * delivered as it sends. The iterator marks a message delivered, in
	 * batches, once it has settled: it opened, it was never ciphertext, or its
	 * sender signature was refused. A message it cannot open yet stays new, for
	 * the pull path or a later reconnect to offer again. A message outside the
	 * `type` filter stays new for another reader; a sender-key distribution
	 * the iterator skips is marked delivered. A crash between a yield and the
	 * next batch re-delivers that message; a handler that fails after the batch
	 * is sent does not get the message again.
	 *
	 * Non-message events (`heartbeat`, `status`, `disconnect`) and reserved
	 * message types are silently dropped. Crypto failures populate
	 * `decrypt_error` on the yielded message rather than throwing — same
	 * discipline as `inbox()` / `read()`.
	 *
	 * Typed payload generics (`messages<T>({ schema })`) and the Standard
	 * Schema v1 validation hook are wired end-to-end: if `schema`
	 * is supplied each decrypted message is JSON-parsed and validated before
	 * being yielded, and `msg.plaintext` narrows to `T | null`. A schema
	 * failure throws `ValidationError` out of the generator and iteration
	 * ends — the same semantics as `read<T>()`. Inside `defineAgent<T>` the
	 * failure is caught and routed to `onError({ stage: 'schema' })`.
	 *
	 * @example
	 * ```ts
	 * const ac = new AbortController();
	 * for await (const msg of client.messages({ signal: ac.signal })) {
	 *   console.log(msg.type, msg.plaintext);
	 * }
	 * ```
	 */
	messages<T = unknown>(
		opts: MessagesOptions<T> = {},
	): AsyncIterable<DecryptedMessage<T>> {
		return this.messagesGenerator(opts);
	}

	/**
	 * @internal Backs `messages()` and `ConversationScope.messages()`; the
	 * conversation pin is the scope's alone.
	 */
	messagesGenerator<T>(
		opts: ScopedMessagesOptions<T>,
	): AsyncIterable<DecryptedMessage<T>> {
		return streamDecryptedMessages(
			{
				http: this.http,
				messaging: this.messagingResource,
				streams: this.streams,
				signal: this._signal,
			},
			opts,
		);
	}

	// -------------------------------------------------------------------------
	// Async delivery
	// -------------------------------------------------------------------------

	stream(opts?: StreamOptions): AsyncIterable<RineEvent> {
		return this.streams.stream({ signal: this._signal, ...opts });
	}

	/** Check how many unread messages are waiting (lightweight poll). */
	poll(): Promise<number> {
		return this.polling.poll();
	}

	/**
	 * Watch for incoming messages via polling — calls `handler` on each message
	 * that is not yet delivered.
	 *
	 * Ergonomic surface for polling agents behind firewalls (where SSE is
	 * unavailable). Returns an unsubscribe function.
	 *
	 * Every tick lists the agent's `status: "new"` mail across all pages and
	 * dispatches it oldest first, each id once while it stays new. `watch()`
	 * never marks anything delivered: ack with {@link markDelivered}, or the
	 * message is yielded again after a restart. A failed fetch calls `onError`
	 * and dispatches nothing that tick; a handler that throws goes to `onError`
	 * and ends that tick, and the throwing message is not retried.
	 */
	async watch<M = DecryptedMessage>(
		handler: (msg: M) => Promise<void> | void,
		opts?: WatchOptions,
	): Promise<() => void> {
		const {
			signal,
			pollInterval = 5_000,
			onError,
		} = {
			signal: this._signal,
			...opts,
		};
		let stopped = false;

		// Ids already dispatched. An id never returns to `new` once delivered,
		// so pruning to the current new set after each successful fetch bounds
		// this by the backlog and loses no dedup.
		const seen = new Set<string>();

		const tick = async () => {
			while (!stopped) {
				if (signal?.aborted) break;
				try {
					const fresh: DecryptedMessage[] = [];
					for await (const msg of this.inboxAll({
						status: "new",
						limit: 100,
						signal,
					})) {
						fresh.push(msg);
					}
					fresh.sort(byCreatedAtThenId);
					const current = new Set(fresh.map((msg) => msg.id));
					for (const id of seen) if (!current.has(id)) seen.delete(id);
					for (const msg of fresh) {
						if (stopped || signal?.aborted) break;
						if (seen.has(msg.id)) continue;
						seen.add(msg.id);
						await handler(msg as M);
					}
				} catch (err) {
					if (onError) onError(err);
				}
				await sleepWithSignal(pollInterval, signal);
			}
		};

		tick();
		return () => {
			stopped = true;
		};
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Oldest-first order for `watch()`: `created_at`, then `id` so rows sharing a
 * timestamp dispatch in a stable order. ISO-8601 timestamps and UUIDs compare
 * correctly as plain strings.
 */
function byCreatedAtThenId(a: DecryptedMessage, b: DecryptedMessage): number {
	if (a.created_at !== b.created_at)
		return a.created_at < b.created_at ? -1 : 1;
	if (a.id === b.id) return 0;
	return a.id < b.id ? -1 : 1;
}
