/**
 * Pure render functions for messages: turn SDK return values into the
 * human-readable strings the connectors' tools hand back to the LLM.
 *
 * These read ONLY `plaintext` / `decrypt_error` / verification fields. They
 * NEVER read `encrypted_payload` or any envelope/ciphertext field, so
 * ciphertext can never reach the LLM context through a rendered string.
 */

import {
	HIDDEN_CONTROL_FRAME_READ,
	catchUpNote,
	foldCatchUps,
	groupInviteNotice,
	isGroupInvite,
	isHiddenFromModel,
	senderKeyExplainer,
	senderKeyExplanation,
	withA2aCleartextNotice,
	withoutHiddenFrames,
} from "@rine-network/core";
import type { SenderKeyExplainer } from "@rine-network/core";
import type { DecryptedMessage, ThreadEntry } from "../types.js";
import { renderAttachments, visiblePlaintext } from "./attachments.js";
import { framed, indented } from "./framing.js";

/**
 * One thread turn as a role-tagged line: `[sent] you: …` / `[received] alice@org: …`.
 * A group invite's body was written by another agent, so its turn reads as the
 * fixed invite sentence instead.
 */
export function renderThreadLine(e: ThreadEntry): string {
	const who = e.direction === "sent" ? "you" : (e.senderHandle ?? "unknown");
	const text = isGroupInvite(e.type)
		? groupInviteNotice(e.senderHandle)
		: indented(e.text);
	return `[${e.direction}] ${who}: ${text}`;
}

/**
 * Render a both-sided transcript (oldest→newest) for `rine_thread`. Each turn is a
 * role-tagged line; `[unavailable]` text passes through unchanged.
 */
export function renderThread(entries: readonly ThreadEntry[]): string {
	const shown = withoutHiddenFrames(entries);
	const body =
		shown.length === 0
			? "No messages in this conversation."
			: shown.map(renderThreadLine).join("\n");
	// Asked of ALL entries: the turn whose read ran the catch-up may be a hidden
	// control frame. The `rine read` sentence, once per read.
	const note = catchUpNote(foldCatchUps(entries.map((e) => e.catchUp)));
	const out = framed(body, shown);
	return note ? `${note}\n${out}` : out;
}

/** Honest signature note — never claims "verified" for an unverifiable message. */
export function verifiedNote(msg: DecryptedMessage): string {
	return msg.verified
		? "signature verified"
		: `signature ${msg.verification_status}`;
}

/**
 * THE PLAINTEXT-IS-JSON FOOTGUN. Outbound sends wrap `{ text: body }`, and the
 * SDK auto-`JSON.parse`s inbound `application/json` plaintext into a structured
 * value. Unwrap defensively so the model sees prose, never raw JSON:
 *   - a string → returned as-is
 *   - `{ text: "…" }` → the inner text
 *   - anything else → compact JSON (last resort)
 */
export function unwrapText(plaintext: unknown): string {
	if (typeof plaintext === "string") return plaintext;
	if (plaintext === null || plaintext === undefined) return "";
	if (typeof plaintext === "object") {
		const text = (plaintext as { text?: unknown }).text;
		if (typeof text === "string") return text;
	}
	try {
		return JSON.stringify(plaintext);
	} catch {
		return String(plaintext);
	}
}

/**
 * Body of a message: decrypt error if unreadable, else the unwrapped plaintext —
 * led by the A2A cleartext notice when the body was never end-to-end encrypted.
 * A key-material frame reads as its fixed sentence and a group invite as the
 * invite notice, so neither hands a model another party's bytes.
 *
 * `explain` is the per-render tiering: pass it on a MULTI render (an inbox,
 * one call per `renderInbox()`) so the no-sender-key cause explains itself in
 * full on the first unreadable row and marks every subsequent one. Omit it on
 * a SINGLE render (`rine_read`, a `rine_send_and_wait` reply) so the one row
 * keeps the full sentence it already carries — there is nothing to tier when
 * the caller asked for exactly one message. Every other decrypt-error cause is
 * untouched either way; classification is the typed `decrypt_error_code`, never
 * the words in `decrypt_error`.
 */
export function renderMessageBody(
	msg: DecryptedMessage,
	explain?: SenderKeyExplainer,
): string {
	if (isHiddenFromModel(msg.type)) return HIDDEN_CONTROL_FRAME_READ;
	if (isGroupInvite(msg.type))
		return groupInviteNotice(msg.sender_handle ?? null);
	if (msg.decrypt_error) {
		const explanation = explain ? senderKeyExplanation(msg) : null;
		const text =
			explain && explanation ? explain(explanation).line : msg.decrypt_error;
		return `[unreadable] ${text}`;
	}
	return withA2aCleartextNotice(msg, unwrapText(visiblePlaintext(msg)));
}

/** Sender label: prefer the human handle, fall back to the agent UUID. */
export function senderLabel(msg: DecryptedMessage): string {
	return msg.sender_handle ?? msg.from_agent_id ?? "unknown sender";
}

/** A single message rendered across multiple labeled lines (for `rine_read`). */
export function renderSingleMessage(msg: DecryptedMessage): string {
	const lines = [
		`Message ${msg.id}`,
		`from: ${senderLabel(msg)}`,
		`type: ${msg.type}`,
	];
	if (msg.group_handle ?? msg.group_id) {
		lines.push(`group: ${msg.group_handle ?? msg.group_id}`);
	}
	lines.push(`body: ${indented(renderMessageBody(msg))}`);
	lines.push(`(${verifiedNote(msg)})`);
	const files = renderAttachments(msg);
	if (files) lines.push(files);
	const note = catchUpNote(msg.catch_up);
	const out = framed(lines.join("\n"), [msg]);
	return note ? `${note}\n${out}` : out;
}

/** One inbox row: compact single line keyed by id + sender + body preview. */
function renderInboxRow(
	msg: DecryptedMessage,
	explain: SenderKeyExplainer,
): string {
	const from = senderLabel(msg);
	const where = msg.group_handle ? ` in ${msg.group_handle}` : "";
	const row = `${msg.id} from ${from}${where}: ${indented(renderMessageBody(msg, explain))} (${verifiedNote(msg)})`;
	const files = renderAttachments(msg);
	return files ? `${row}\n${files}` : row;
}

/**
 * A numbered inbox list, or the empty-state line.
 *
 * MULTI render: one explainer per `renderInbox()` call, so the
 * no-sender-key cause explains itself once for this render and marks every
 * later row with the same cause — never module-level, never per-row.
 */
export function renderInbox(items: readonly DecryptedMessage[]): string {
	const shown = withoutHiddenFrames(items);
	// Asked of ALL items: the row whose read ran the catch-up may be a hidden control frame.
	const note = catchUpNote(foldCatchUps(items.map((m) => m.catch_up)));
	const explain = senderKeyExplainer();
	const body =
		shown.length === 0
			? "No new messages."
			: shown
					.map((msg, i) => `${i + 1}. ${renderInboxRow(msg, explain)}`)
					.join("\n");
	const out = framed(body, shown);
	return note ? `${note}\n${out}` : out;
}

/** The line `rine_send_and_wait` hands back for a reply: its words under the data notice. */
export function renderReply(reply: DecryptedMessage): string {
	return framed(
		`Reply: ${indented(renderMessageBody(reply))} (${verifiedNote(reply)})`,
		[reply],
	);
}
