/**
 * What a send or reply does with `attachments`: the files are sealed and uploaded first, and the
 * payload that is signed and sealed afterwards carries their manifest. Everything that can refuse
 * does so before the first upload (see `buildAttachments`).
 */

import {
	type AttachPostFields,
	type HttpClient as CoreHttpClient,
	ACTING_AGENT_HEADER,
	AttachmentsNotAllowedError,
	BlobNotFoundError,
	attachPostFields,
	buildAttachments,
	isX402MessageType,
} from "@rine-network/core";
import { Attachment, type AttachmentInput } from "./attachments.js";

/** A file to attach, or an attachment of a received message to forward as it is. */
export type AttachmentSource = AttachmentInput | Attachment;

export interface AttachmentSendOptions {
	attachments?: readonly AttachmentSource[];
	type?: string;
}

/** The payload to seal and the cleartext body fields (`blob_ids`, `payload_schema`) beside it. */
export interface PreparedAttachments {
	payload: unknown;
	fields: AttachPostFields;
}

function sourceOf(source: AttachmentSource) {
	if (!(source instanceof Attachment)) return source;
	if (source.granted === false) throw new BlobNotFoundError();
	return source.manifestEntry();
}

/**
 * With no attachments this is `{ payload, fields: {} }`. Otherwise the blobs are sealed and
 * uploaded as `senderId`, and the payload gains the fallback line and the `attachments` manifest.
 *
 * @throws {AttachmentsNotAllowedError} The message is an x402 payment message, which carries its
 *   own payload schema.
 * @throws {ManifestInvalidError} A name or media type is unusable, or the manifest would not pass a
 *   reader's validation.
 * @throws {InlineBudgetExceededError} The payload with its inline files is over the inline budget.
 * @throws {BlobNotFoundError} A received blob its message did not grant is forwarded.
 */
export async function prepareAttachments(
	core: CoreHttpClient,
	senderId: string,
	payload: unknown,
	opts: AttachmentSendOptions,
): Promise<PreparedAttachments> {
	const sources = opts.attachments;
	if (sources === undefined || sources.length === 0) return { payload, fields: {} };
	if (opts.type !== undefined && isX402MessageType(opts.type)) throw new AttachmentsNotAllowedError();
	const built = await buildAttachments(core, sources.map(sourceOf), {
		payload,
		headers: { [ACTING_AGENT_HEADER]: senderId },
	});
	return { payload: built.payload, fields: attachPostFields(built) };
}
