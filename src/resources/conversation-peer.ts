/** The conversation scope built from a message, and who it sends to. */

import type { AsyncRineClient } from "../client.js";
import type {
	AgentHandle,
	AgentUuid,
	DecryptedMessage,
	GroupHandle,
	MessageUuid,
} from "../types.js";
import { ConversationScope } from "./conversation.js";

/** A scope on the message's conversation, its peer and reply target taken from it. */
export function scopeFromMessage(
	client: AsyncRineClient,
	msg: DecryptedMessage,
	selfHandle?: string,
): ConversationScope {
	const peer = derivePeerFromMessage(msg, selfHandle);
	return new ConversationScope(
		client,
		msg.conversation_id,
		peer,
		msg.id as MessageUuid,
	);
}

/**
 * Derive the "other party" for a conversation scope from a decrypted
 * message. Supports group messages (peer = group handle) and 1:1 DMs
 * (peer = original sender's handle or UUID). Returns `null` when the
 * derivation is ambiguous (system message, missing handle on a group
 * frame, etc.) so that `scope.send(payload)` surfaces the clear
 * "no peer" error instead of misrouting to a stale address.
 */
function derivePeerFromMessage(
	msg: DecryptedMessage,
	selfHandle?: string,
): AgentHandle | AgentUuid | GroupHandle | null {
	// Group messages first — they carry `group_id` + `group_handle`.
	if (msg.group_id) {
		return (msg.group_handle ?? null) as GroupHandle | null;
	}
	// 1:1 DM — when we know the caller's identity, return the *other*
	// party. For messages I sent, that's the recipient; for messages I
	// received, that's the sender. Without selfHandle, fall back to
	// sender-prefer (legacy / no-pinned-agent callers).
	if (selfHandle && msg.sender_handle === selfHandle) {
		// I sent this message — peer is the recipient.
		if (msg.recipient_handle) return msg.recipient_handle as AgentHandle;
		if (msg.to_agent_id) return msg.to_agent_id as AgentUuid;
		return null;
	}
	if (msg.sender_handle) return msg.sender_handle as AgentHandle;
	if (msg.from_agent_id) return msg.from_agent_id as AgentUuid;
	return null;
}
