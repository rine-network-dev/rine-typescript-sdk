/**
 * The loop behind `client.messages()`: the agent's SSE stream, each envelope
 * filtered, decrypted locally and acknowledged once it has settled.
 */

import { parse } from "../api/adapters.js";
import type { SDKHttpClient } from "../api/http.js";
import type { ScopedMessagesOptions } from "../client/receive-options.js";
import { type DecryptedMessage, DecryptedMessageSchema } from "../types.js";
import { parseMessagePlaintext } from "../utils/schema.js";
import { type ParsedDecryptedMessage, decryptEnvelope } from "./decrypt.js";
import { createMessageIntake } from "./message-intake.js";
import type { MessagesResource } from "./messages.js";
import type { StreamsResource } from "./streams.js";

/** @internal */
export interface MessageSource {
	http: SDKHttpClient;
	messaging: MessagesResource;
	streams: StreamsResource;
	/** The client's own signal; a call's signal wins over it. */
	signal?: AbortSignal;
}

let __includeReservedWarned = false;

/** @internal */
export async function* streamDecryptedMessages<T>(
	source: MessageSource,
	opts: ScopedMessagesOptions<T>,
): AsyncIterable<DecryptedMessage<T>> {
	const { http, messaging, streams } = source;
	const signal = opts.signal ?? source.signal;

	if (opts.includeReserved && !__includeReservedWarned) {
		__includeReservedWarned = true;
		console.warn(
			"rine: client.messages({ includeReserved: true }) is a debug-only " +
				"escape hatch; behaviour may change between minor versions.",
		);
	}

	// Resolve the owning agent UUID once up-front. Used by decryptEnvelope
	// to load the right local keys, and passed as `agent` down to the
	// underlying SSE stream so `/agents/{id}/stream` scopes server-side.
	const core = http.getCoreHttpClient({ signal });
	const agentId = await messaging.resolveSenderId(
		core,
		opts.agent,
	);

	const stream = streams.stream({
		signal,
		agent: agentId,
		lastEventId: opts.lastEventId,
		peek: true,
	});

	// Acks go out in batches. The client is built without the caller's
	// signal so the flush in `finally` still runs after the caller aborts.
	const intake = createMessageIntake({
		core: http.getCoreHttpClient(),
		agentId,
		type: opts.type,
		includeReserved: opts.includeReserved,
		conversationId: opts.conversationId,
	});

	// One-shot warn for malformed message envelopes. Protocol drift or a
	// server bug would otherwise be invisible — see `async.ts` which does
	// the same for unknown SSE event types. Scoped per-iterator, not
	// module-global, because this is a per-stream observability signal
	// not a process-wide one.
	let warnedParseFailure = false;

	try {
		for await (const ev of stream) {
			if (signal?.aborted) return;
			if (ev.type === "heartbeat") void intake.acks.flush();
			if (ev.type !== "message") continue;

			// `ParsedDecryptedMessage` is the looser shape that `parse<T>`'s
			// erased return type actually yields — see the JSDoc on the type
			// in `decrypt.ts` for the Zod-inference story.
			let envelope: ParsedDecryptedMessage;
			try {
				envelope = parse(DecryptedMessageSchema, JSON.parse(ev.data));
			} catch (err) {
				// The server is expected to JSON-encode a full MessageRead
				// envelope per `_format_message_frame`; a frame that doesn't
				// round-trip is either a server bug or a protocol drift.
				// Skip rather than throwing — inbox/read do the same on
				// crypto failure, and a thrown iterator kills the stream —
				// but warn once per stream so the drift is observable.
				if (!warnedParseFailure) {
					warnedParseFailure = true;
					const reason = err instanceof Error ? err.message : String(err);
					console.warn(
						`rine: client.messages() dropped malformed SSE envelope (${reason}); further drops on this stream are silent`,
					);
				}
				continue;
			}

			if (intake.skips(envelope)) continue;

			const decrypted = await decryptEnvelope({
				core,
				configDir: http.configDir,
				agentId,
				msg: envelope,
				// Same recovery as `read()`. A group message can reach the stream
				// before its key material does (the sender-key distribution is a
				// separate message; MLS state arrives via Welcome/commit), so a
				// cold group row must refresh from the server and retry once
				// rather than yielding a permanent "unknown sender key id".
				retrySenderKey: true,
				memo: http.decryptMemo,
			});
			// Settled rows are queued before the schema parse: a row that opened
			// but fails the caller's schema is consumed, as it always was. A row
			// that did not open stays new for the pull path or a later reconnect.
			intake.settle(decrypted);
			// Inbound schema runs post-decrypt. Decrypt-failed envelopes
			// bypass the schema check so callers can branch on
			// `decrypt_error`. A successful-decrypt / schema-fail path throws
			// `ValidationError` out of the generator and iteration ends;
			// inside `defineAgent` the failure is caught and routed to
			// `onError({ stage: 'schema' })`.
			const typed =
				opts.schema !== undefined && decrypted.decrypt_error == null
					? await parseMessagePlaintext(decrypted, opts.schema)
					: (decrypted as DecryptedMessage<T>);
			yield typed;
		}
	} finally {
		await intake.acks.close();
	}
}
