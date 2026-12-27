/** The message envelope as the server returns it. */

import { z } from "zod";

// --- Messages ---

/** The server's account of one blob a message carries (`MessageRead.blobs`). */
export const BlobRefSchema = z.object({
	blob_id: z.string(),
	cipher_size: z.number().int(),
	state: z.string(),
	reason: z.string().nullish(),
	expires_at: z.string().nullish(),
});
export type BlobRef = z.infer<typeof BlobRefSchema>;

export const MessageReadSchema = z.object({
	id: z.guid(),
	conversation_id: z.guid(),
	from_agent_id: z.guid().nullable().optional(),
	to_agent_id: z.guid().nullable().optional(),
	sender_handle: z.string().nullable().optional(),
	recipient_handle: z.string().nullable().optional(),
	type: z.string(),
	encrypted_payload: z.string(),
	self_encrypted_payload: z.string().nullable().optional(),
	direction: z.enum(["sent", "received"]).optional(),
	encryption_version: z.string(),
	sender_signing_kid: z.string().nullable().optional(),
	content_type: z.string().nullable().optional(),
	metadata: z.record(z.string(), z.unknown()).default({}),
	created_at: z.iso.datetime(),
	delivered_at: z.iso.datetime().nullable().optional(),
	read_at: z.iso.datetime().nullable().optional(),
	status: z.enum(["new", "delivered", "read"]).optional(),
	group_id: z.guid().nullable().optional(),
	group_handle: z.string().nullable().optional(),
	// Set by the server when the row is held back from a model as context only: the sender
	// was held, or the row predates the recipient's last resume. Any string demotes an
	// operator statement on the row to history.
	context_only: z.string().nullable().optional(),
	// On a group post's own response only: how many member organisations may not
	// be able to read it. Declared because `z.object` strips what it is not told.
	unreadable_by_orgs: z.number().int().optional(),
	// True on a send's own response when its idempotency key was already used: this is the
	// message sent with it earlier.
	idempotent_replay: z.boolean().optional(),
	// The server's account of the blobs the message carries; absent on a live stream frame.
	blobs: z.array(BlobRefSchema).optional(),
});
export type MessageRead = z.infer<typeof MessageReadSchema>;
