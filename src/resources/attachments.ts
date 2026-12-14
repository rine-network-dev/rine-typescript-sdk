/**
 * What a reader holds of a received attachment: its signed manifest entry, the server's account of
 * its blob, and the one call that opens it. The manifest is the `attachments` array of the sealed,
 * signed payload; a reader validates it whole, so a manifest that fails is reported as malformed
 * and none of its entries are shown, while the rest of the payload stays readable.
 */

import {
	type AttachmentEntry,
	type ReplacesRef,
	type ValidatedEntry,
	fromBase64Url,
	readAttachment,
} from "@rine-network/core";
import type { HttpClient as CoreHttpClient } from "@rine-network/core";
import type { BlobRef } from "../types.js";

/** An earlier message and the zero-based manifest index in it that an attachment replaces. */
export type AttachmentRef = ReplacesRef;

export type { MalformedAttachments } from "@rine-network/core";

/** Opens the plaintext of one received entry; bound to the agent that read the message. */
export type AttachmentOpener = (
	validated: ValidatedEntry,
	signal: AbortSignal | undefined,
) => Promise<Uint8Array>;

/**
 * One attachment of a received message.
 *
 * `state` and `expiresAt` are the server's account of a blob, absent when the message carried none.
 * `granted` is `false` for a blob whose id the message's own list of blobs does not name: it is
 * shown and never fetched. It is absent when the message arrived without that list (a streamed
 * frame): the grant is then asked of the server when the blob is opened. `replacesUnresolved` is
 * `true` while the replaced message has not been looked up, and after a lookup that could not find
 * it; `replacesForeign` is `true` when it was found and another agent sent it. Only a replaced
 * message of the same sender reads as a supersession.
 *
 * The key of a blob stays off this object: it is held in a private field, so it appears in no
 * dump, `JSON.stringify` or `console.log`. Pass the attachment to `send({ attachments })` to
 * forward it, or call {@link Attachment.bytes} to read it.
 */
export class Attachment {
	readonly index: number;
	readonly kind: "inline" | "blob";
	readonly name: string;
	readonly mediaType: string;
	readonly size: number;
	readonly sha256Plain: Uint8Array;
	readonly blobId?: string;
	readonly granted?: boolean;
	readonly state?: string;
	readonly expiresAt?: string;
	readonly replaces?: AttachmentRef;
	readonly replacesForeign: boolean;
	readonly replacesUnresolved: boolean;
	readonly text?: string;
	readonly #validated: ValidatedEntry;
	readonly #open: AttachmentOpener;

	constructor(
		validated: ValidatedEntry,
		open: AttachmentOpener,
		blob?: BlobRef,
		replaces: { foreign: boolean; unresolved: boolean } | undefined = undefined,
	) {
		const { entry } = validated;
		this.#validated = validated;
		this.#open = open;
		this.index = validated.index;
		this.kind = entry.kind;
		this.name = entry.name;
		this.mediaType = entry.media_type;
		this.size = entry.size;
		this.sha256Plain = fromBase64Url(entry.sha256_plain);
		if (entry.kind === "blob") this.blobId = entry.blob_id;
		else this.text = entry.text;
		if (validated.granted !== undefined) this.granted = validated.granted;
		if (blob !== undefined) {
			this.state = blob.state;
			if (blob.expires_at != null) this.expiresAt = blob.expires_at;
		}
		if (entry.replaces !== undefined) this.replaces = entry.replaces;
		this.replacesForeign = replaces?.foreign ?? false;
		this.replacesUnresolved = replaces?.unresolved ?? entry.replaces !== undefined;
	}

	/**
	 * The plaintext. A blob is downloaded and opened against the signed manifest; nothing is
	 * returned unless every check passes, and nothing downloads until this is called.
	 *
	 * @throws {BlobNotFoundError} The message's own list of blobs does not name the blob.
	 * @throws {BlobGoneError} The blob left the store.
	 * @throws {BlobIntegrityError} The download does not match the signed manifest.
	 */
	bytes(opts: { signal?: AbortSignal } = {}): Promise<Uint8Array> {
		return this.#open(this.#validated, opts.signal);
	}

	/** The signed manifest entry this was read from, key included; for forwarding. */
	manifestEntry(): AttachmentEntry {
		return structuredClone(this.#validated.entry);
	}
}

/** A manifest entry or file for `send({ attachments })`: bytes in, no path. */
export type { AttachInput as AttachmentInput } from "@rine-network/core";

/** The opener of a message read by `agentId`: the blob is fetched as that agent. */
export function openerFor(core: CoreHttpClient, agentHeaders: Record<string, string>): AttachmentOpener {
	return (validated, signal) =>
		readAttachment(core.withSignal(signal), { attachments: [validated] }, validated.index, {
			headers: agentHeaders,
		});
}
