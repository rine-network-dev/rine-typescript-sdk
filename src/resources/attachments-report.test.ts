/**
 * A verifiable report of a received file: the signed envelope exactly as it opened, the ids that
 * place it, and nothing of the reporter's keys. A message that did not open cannot be reported.
 */

import { randomUUID } from "node:crypto";
import { attachmentsFromPlaintext, buildAttachments, type HttpClient } from "@rine-network/core";
import { describe, expect, it } from "vitest";
import type { DecryptedMessage } from "../types.js";
import { Attachment } from "./attachments.js";
import { ReportUnavailableError, buildReport } from "./attachments-report.js";

const SENDER = randomUUID();
const READER = randomUUID();
const GROUP = randomUUID();

async function received(over: Partial<DecryptedMessage> = {}): Promise<DecryptedMessage> {
	const built = await buildAttachments(
		{} as HttpClient,
		[
			{ name: "a.txt", bytes: new TextEncoder().encode("a") },
			{ name: "b.txt", bytes: new TextEncoder().encode("b") },
		],
		{ payload: { text: "hi" } },
	);
	const { attachments } = attachmentsFromPlaintext(JSON.stringify(built.payload));
	return {
		id: randomUUID(),
		conversation_id: randomUUID(),
		from_agent_id: SENDER,
		to_agent_id: READER,
		encryption_version: "hpke-hybrid-v2",
		envelope: { kid: `rine:${SENDER}`, signature: new Uint8Array([1, 2]), payload: new Uint8Array([3, 4]) },
		attachments: attachments.map((validated) => new Attachment(validated, async () => new Uint8Array())),
		...over,
	} as unknown as DecryptedMessage;
}

describe("buildReport", () => {
	it("test_buildReport_when_1to1_then_names_the_recipient_and_carries_the_signed_envelope", async () => {
		const report = buildReport(await received(), { index: 1, note: "looks wrong" });
		expect(report).toMatchObject({
			v: 1,
			sender_agent_id: SENDER,
			recipient_agent_id: READER,
			group_id: null,
			attachment_index: 1,
			reporter_note: "looks wrong",
			kid: `rine:${SENDER}`,
			signature: "AQI",
			payload: "AwQ",
		});
	});

	it("test_buildReport_when_group_then_names_the_reader_and_needs_one", async () => {
		const message = await received({ group_id: GROUP, to_agent_id: undefined });
		expect(buildReport(message, { readerAgentId: READER }).recipient_agent_id).toBe(READER);
		expect(() => buildReport(message)).toThrow(ReportUnavailableError);
	});

	it("test_buildReport_when_message_did_not_open_then_unavailable", async () => {
		const message = { ...(await received()), envelope: undefined };
		expect(() => buildReport(message)).toThrow(ReportUnavailableError);
	});

	it("test_buildReport_when_index_is_missing_then_range_error", async () => {
		const message = await received();
		expect(() => buildReport(message, { index: 5 })).toThrow(RangeError);
	});
});
