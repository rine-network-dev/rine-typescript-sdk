/**
 * The attachments of a decrypted message: the manifest in its payload, checked whole, and for each
 * `replaces` a lookup of who sent the message it names. `replaces` is the sender's own claim, so it
 * reads as a supersession only when the signed sender of both messages is the same agent. The
 * lookup is a peek, which marks nothing, and a message that cannot be read, for any reason, leaves
 * the claim unresolved.
 */

import {
	type HttpClient as CoreHttpClient,
	ACTING_AGENT_HEADER,
	attachmentsFromPayload,
	attachmentsFromPlaintext,
	replacedMessageIds,
	resolveReplaces,
	withPeekHeader,
} from "@rine-network/core";
import type { DecryptedMessage } from "../types.js";
import { Attachment, openerFor } from "./attachments.js";

type Replaced = { foreign: boolean; unresolved: boolean };

async function senderOf(
	core: CoreHttpClient,
	messageId: string,
	headers: Record<string, string>,
): Promise<string | null> {
	try {
		const row = await core.get(`/messages/${messageId}`, undefined, headers);
		const sender = (row as { from_agent_id?: unknown } | null)?.from_agent_id;
		return typeof sender === "string" ? sender : null;
	} catch (err) {
		if (err instanceof Error && err.name === "AbortError") throw err;
		return null;
	}
}

/** Each replaced message is looked up once, however many attachments name it. */
async function lookUpReplaced(
	core: CoreHttpClient,
	agentId: string,
	currentSender: string,
	messageIds: Iterable<string>,
): Promise<Map<string, Replaced>> {
	const headers = withPeekHeader({ [ACTING_AGENT_HEADER]: agentId }, true);
	const views = new Map<string, Replaced>();
	for (const id of new Set(messageIds)) {
		const sender = await senderOf(core, id, headers);
		const view = resolveReplaces(currentSender, sender === null ? null : { sender_agent_id: sender });
		views.set(id, {
			foreign: view.render === "foreign",
			unresolved: view.render === "unresolved",
		});
	}
	return views;
}

/**
 * `msg` with its `attachments` (and `attachments_malformed`) set when its payload has an
 * `attachments` member; any other message comes back as it is. A message that did not open, or
 * that arrived as unverified cleartext, carries none.
 */
export async function withReceivedAttachments(
	core: CoreHttpClient,
	agentId: string,
	msg: DecryptedMessage,
): Promise<DecryptedMessage> {
	if (msg.decrypt_error || msg.a2a_cleartext) return msg;
	// A JSON payload arrives already parsed; anything else is text for core to read.
	const manifest =
		typeof msg.plaintext === "string"
			? attachmentsFromPlaintext(msg.plaintext, msg.blobs)
			: attachmentsFromPayload(msg.plaintext, msg.blobs);
	if (manifest.malformed === null && manifest.attachments.length === 0) return msg;
	if (manifest.malformed) return { ...msg, attachments: [], attachments_malformed: manifest.malformed };
	const open = openerFor(core, { [ACTING_AGENT_HEADER]: agentId });
	const named = replacedMessageIds(
		manifest.attachments.map(({ entry }) => entry.replaces),
		{ verified: msg.verified },
	);
	const views =
		named.length === 0 || !msg.from_agent_id
			? new Map<string, Replaced>()
			: await lookUpReplaced(core, agentId, msg.from_agent_id, named);
	const byBlob = new Map(msg.blobs?.map((blob) => [blob.blob_id, blob]));
	const attachments = manifest.attachments.map((validated) => {
		const { entry } = validated;
		return new Attachment(
			validated,
			open,
			entry.kind === "blob" ? byBlob.get(entry.blob_id) : undefined,
			entry.replaces ? views.get(entry.replaces.message_id) : undefined,
		);
	});
	return { ...msg, attachments };
}
