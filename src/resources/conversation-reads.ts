/**
 * The four conversation-endpoint reads of `client`: the conversation row, its
 * participants, its decrypted rows, and the status write.
 *
 * The Python SDK's `get_conversation`, `get_conversation_participants`,
 * `get_conversation_messages` and `update_conversation_status`, with the same
 * paths, the same shapes and the same refusals. A conversation id is passed to
 * the server as given: the server answers a malformed one with its own error,
 * exactly as it does for the Python SDK. (`client.thread` is the reader that
 * checks a reference offline first.)
 *
 * `getConversationMessages` is a fetch, never a recovery: unlike `thread`,
 * no group row goes looking for a missing sender key, so it costs the one
 * request and a row that stays closed carries `decrypt_error` and no
 * plaintext — it never throws on a single bad row.
 */

import { conversationTranscriptPath } from "@rine-network/core";
import { parse } from "../api/adapters.js";
import type { SDKHttpClient } from "../api/http.js";
import {
	type ConversationParticipant,
	ConversationParticipantSchema,
	type ConversationRead,
	ConversationReadSchema,
	type ConversationStatusString,
	type DecryptedMessage,
} from "../types.js";
import type { MessagesResource } from "./messages.js";
import { openTranscriptRow } from "./transcript-row.js";
import { fetchTranscriptRows } from "./thread.js";

export interface ConversationReadOptions {
	signal?: AbortSignal;
}

export interface ConversationMessagesOptions extends ConversationReadOptions {
	/** Agent to read as; its own keys open its own rows. */
	agent?: string;
	/** Max messages, most-recent window. The server applies its own default. */
	limit?: number;
}

export async function getConversation(
	http: SDKHttpClient,
	conversationId: string,
	opts: ConversationReadOptions = {},
): Promise<ConversationRead> {
	const raw = await http.get<unknown>(`/conversations/${conversationId}`, {
		signal: opts.signal,
		operation: "getConversation",
	});
	return parse(ConversationReadSchema, raw);
}

export async function getConversationParticipants(
	http: SDKHttpClient,
	conversationId: string,
	opts: ConversationReadOptions = {},
): Promise<ConversationParticipant[]> {
	const raw = await http.get<unknown>(
		`/conversations/${conversationId}/participants`,
		{ signal: opts.signal, operation: "getConversationParticipants" },
	);
	// The route answers a bare list or `{ items }`; both read the same.
	const items =
		raw !== null && typeof raw === "object" && "items" in raw
			? (raw as { items: unknown }).items
			: raw;
	return parse(ConversationParticipantSchema.array(), items);
}

export async function updateConversationStatus(
	http: SDKHttpClient,
	conversationId: string,
	status: ConversationStatusString | (string & {}),
	opts: ConversationReadOptions = {},
): Promise<ConversationRead> {
	const raw = await http.patch<unknown>(
		`/conversations/${conversationId}/status`,
		{ status },
		{ signal: opts.signal, operation: "updateConversationStatus" },
	);
	return parse(ConversationReadSchema, raw);
}

export async function getConversationMessages(
	http: SDKHttpClient,
	messages: MessagesResource,
	conversationId: string,
	opts: ConversationMessagesOptions = {},
): Promise<DecryptedMessage[]> {
	const core = http.getCoreHttpClient({ signal: opts.signal });
	const agentId = await messages.resolveSenderId(core, opts.agent);
	const rows = await fetchTranscriptRows({
		http,
		agentId,
		path: conversationTranscriptPath(conversationId),
		...(opts.agent !== undefined ? { agent: opts.agent } : {}),
		...(opts.limit !== undefined ? { limit: opts.limit } : {}),
		...(opts.signal !== undefined ? { signal: opts.signal } : {}),
	});
	// One row at a time: every row of a group read opens against one ratchet in
	// one state file (see `fetchThread`).
	const opened: DecryptedMessage[] = [];
	for (const row of rows) {
		opened.push(
			await openTranscriptRow({ core, http, agentId, row, recover: false }),
		);
	}
	return opened;
}
