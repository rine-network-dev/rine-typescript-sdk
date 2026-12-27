/** Options of the calls that send: `send`, `sendAndWait`, `reply`. */

import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { AttachmentSource } from "../resources/attachments-send.js";
import type { MessageTypeString } from "../types.js";

export interface SendOptions<T = unknown> {
	type?: MessageTypeString;
	contentType?: string;
	metadata?: Record<string, unknown>;
	parentConversationId?: string;
	conversationMetadata?: Record<string, unknown>;
	idempotencyKey?: string;
	agent?: string;
	signal?: AbortSignal;
	/**
	 * Files to attach: bytes in (`{ name, bytes }`) or an attachment of a received message to
	 * forward. Text files go inline while the inline budget holds; everything else is sealed and
	 * uploaded as a blob. Refused before any upload when a name, a media type or the payload is
	 * unusable, and for an x402 payment message.
	 */
	attachments?: readonly AttachmentSource[];
	/**
	 * Standard Schema v1 — validates the outbound payload *before* encrypt.
	 * A schema failure throws `ValidationError` and no message is sent
	 * (validated before encrypt). Zero-runtime-cost type-only integration.
	 */
	schema?: StandardSchemaV1<unknown, T>;
}

export interface SendAndWaitOptions<Req = unknown, Rep = unknown> {
	type?: MessageTypeString;
	contentType?: string;
	metadata?: Record<string, unknown>;
	timeout?: number;
	idempotencyKey?: string;
	agent?: string;
	signal?: AbortSignal;
	/** Validates the outbound request payload before encrypt. */
	schema?: StandardSchemaV1<unknown, Req>;
	/** Narrows the decrypted reply plaintext on the return value. */
	replySchema?: StandardSchemaV1<unknown, Rep>;
}

export interface ReplyOptions<T = unknown> {
	type?: MessageTypeString;
	contentType?: string;
	metadata?: Record<string, unknown>;
	idempotencyKey?: string;
	agent?: string;
	signal?: AbortSignal;
	/**
	 * Files to attach: bytes in (`{ name, bytes }`) or an attachment of a received message to
	 * forward. Text files go inline while the inline budget holds; everything else is sealed and
	 * uploaded as a blob. Refused before any upload when a name, a media type or the payload is
	 * unusable, and for an x402 payment message.
	 */
	attachments?: readonly AttachmentSource[];
	/** Validates the outbound reply payload before encrypt. */
	schema?: StandardSchemaV1<unknown, T>;
}
