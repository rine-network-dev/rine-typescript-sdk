/** The pull side of the client: inbox, read, delivery marks, attachments and files. */

import { type BlobPage, type FilesUsage, filesUsage, listBlobs } from "@rine-network/core";
import { resolvedActingHeaders } from "../resources/acting-headers.js";
import { type MessageReport, buildReport } from "../resources/attachments-report.js";
import type { DecryptedMessage, MessageUuid } from "../types.js";
import { parseMessagePlaintext } from "../utils/schema.js";
import type { InboxOptions, ReadOptions } from "./receive-options.js";
import { ClientSending } from "./sending.js";

export class ClientReceiving extends ClientSending {
	/** Fetch the current agent's inbox with automatic decryption. */
	inbox(opts?: InboxOptions) {
		return this.messagingResource.inbox({ signal: this._signal, ...opts });
	}

	/**
	 * Auto-paginating async iterator over every message in the inbox.
	 *
	 * Walks `nextCursor` until exhausted and yields each `DecryptedMessage` as
	 * it arrives. Lazy — holds at most one page in memory. Replaces the
	 * removed `CursorPage.autoPaginate(fetchPage)` helper.
	 *
	 * @example
	 * ```ts
	 * for await (const msg of client.inboxAll({ limit: 100 })) {
	 *   console.log(msg.plaintext);
	 * }
	 * ```
	 */
	async *inboxAll(opts?: InboxOptions): AsyncGenerator<DecryptedMessage> {
		let cursor = opts?.cursor;
		while (true) {
			const page = await this.inbox({ ...opts, cursor });
			yield* page.items;
			if (!page.hasNext || page.nextCursor == null) return;
			cursor = page.nextCursor;
		}
	}

	/**
	 * Mark messages as delivered for an agent (idempotent).
	 *
	 * Lets a poller acknowledge messages so a subsequent
	 * `inbox({ status: "new" })` returns only newer mail. The acting agent is
	 * resolved internally (same precedence as `inbox`/`send`), so callers pass
	 * a handle/name/UUID via `opts.agent` (or omit it for the default agent),
	 * never a pre-resolved ID.
	 *
	 * @param messageIds - Message UUIDs to mark delivered.
	 * @param opts.agent - Agent to mark deliveries for. Omit to use the
	 *   client's configured/default agent.
	 * @returns The number of messages newly marked delivered.
	 */
	markDelivered(
		messageIds: MessageUuid[] | string[],
		opts?: { agent?: string },
	): Promise<number> {
		return this.messagingResource.markDelivered(messageIds, {
			signal: this._signal,
			...opts,
		});
	}

	/** The org's file storage: used, limit, what expires next; breakdowns cover `opts.agent`'s own files. */
	async filesUsage(opts?: { agent?: string; signal?: AbortSignal }): Promise<FilesUsage> {
		const core = this.http.getCoreHttpClient({ signal: opts?.signal ?? this._signal });
		return filesUsage(core, await resolvedActingHeaders(this.messagingResource, core, opts?.agent));
	}

	/** One page of the agent's own uploads, newest first; `cursor` is the previous page's `next_cursor`. */
	async myBlobs(cursor?: string, opts?: { agent?: string; signal?: AbortSignal }): Promise<BlobPage> {
		const core = this.http.getCoreHttpClient({ signal: opts?.signal ?? this._signal });
		const acting = await resolvedActingHeaders(this.messagingResource, core, opts?.agent);
		return listBlobs(core, { cursor, ...acting });
	}

	/**
	 * The plaintext of attachment `index` of a message returned by `read`, `inbox` or `thread`:
	 * `message.attachments[index].bytes()`. A blob is downloaded as the agent that read the message
	 * and opened against its signed manifest; nothing is returned unless every check passes.
	 */
	attachmentBytes(message: DecryptedMessage, index: number, opts?: { signal?: AbortSignal }): Promise<Uint8Array> {
		const attachment = message.attachments?.[index];
		if (attachment === undefined) throw new RangeError(`The message has no attachment ${index}`);
		return attachment.bytes(opts);
	}

	/**
	 * The verifiable report on attachment `index` of a message returned by `read`, `inbox` or
	 * `thread`, or on all of it. `JSON.stringify` of it is what the operator receives: it shows them
	 * the reported file, and the rest of the message, so they can check the sender's signature.
	 *
	 * @throws {ReportUnavailableError} The message did not open as a signed envelope.
	 * @throws {RangeError} The message has no attachment `index`.
	 */
	async buildReport(
		message: DecryptedMessage,
		index?: number,
		opts?: { note?: string; agent?: string },
	): Promise<MessageReport> {
		const readerAgentId = message.group_id == null ? undefined : (await this.resolveActor(opts?.agent)).agentId;
		return buildReport(message, { index, note: opts?.note, readerAgentId });
	}

	/** Fetch and decrypt a single message by ID. */
	async read<T = unknown>(
		messageId: MessageUuid,
		opts?: ReadOptions<T>,
	): Promise<DecryptedMessage<T>> {
		const { schema, ...rest } = opts ?? {};
		const msg = await this.messagingResource.read(messageId, {
			signal: this._signal,
			...rest,
		});
		// Inbound schema runs *after* decrypt. On a decrypt-
		// failed envelope the message is returned untouched so the caller
		// can branch on `decrypt_error`.
		if (schema !== undefined && msg.decrypt_error == null) {
			return parseMessagePlaintext(msg, schema);
		}
		return msg as DecryptedMessage<T>;
	}
}
