/**
 * Verifiable reports: what a recipient hands the operator about a file it received. The report
 * carries the message's signed inner envelope exactly as it opened, so the operator checks the
 * sender's signature and opens the blob the signed manifest names without any key of the
 * reporter's. Sending one discloses the reported file, and the rest of the message.
 */

import { type MessageReport, buildReport as buildCoreReport } from "@rine-network/core";
import { RineError } from "../errors-classes.js";
import type { DecryptedMessage } from "../types.js";

export type { MessageReport };

/** The stable code of {@link ReportUnavailableError}. */
export const REPORT_UNAVAILABLE_CODE = "report_unavailable";

/** The message did not open as a signed envelope, so an operator has nothing to verify. */
export class ReportUnavailableError extends RineError {
	readonly code = REPORT_UNAVAILABLE_CODE;

	constructor() {
		super("Only a message that opened and named its sender can be reported.");
		this.name = "ReportUnavailableError";
	}
}

export interface BuildReportOptions {
	/** The attachment reported (zero-based, in `message.attachments`); absent reports all of them. */
	index?: number;
	/** What the reporter wants the operator to know. */
	note?: string;
	/** The agent that read the message; a group report names it as the recipient and needs it. */
	readerAgentId?: string;
}

/**
 * The report on attachment `options.index` of a received message, or on all of it. The signature
 * covers the 1:1 recipient, so a 1:1 report names the message's recipient and a group report the
 * reader filing it.
 *
 * @throws {ReportUnavailableError} The message did not open, so it has no signed envelope, or a
 *   group report has no `readerAgentId`.
 * @throws {RangeError} The message has no attachment `index`.
 */
export function buildReport(message: DecryptedMessage, options: BuildReportOptions = {}): MessageReport {
	const { envelope, from_agent_id: sender } = message;
	if (envelope === undefined || !sender) throw new ReportUnavailableError();
	const readerAgentId = options.readerAgentId ?? (message.group_id == null ? message.to_agent_id : undefined);
	if (!readerAgentId) throw new ReportUnavailableError();
	const attachments = (message.attachments ?? []).map((attachment) => ({
		index: attachment.index,
		entry: attachment.manifestEntry(),
	}));
	const reported = {
		id: message.id,
		conversation_id: message.conversation_id,
		encryption_version: message.encryption_version,
		to_agent_id: message.to_agent_id,
		group_id: message.group_id,
		from_agent_id: sender,
	};
	return buildCoreReport(reported, envelope, { attachments }, {
		readerAgentId,
		index: options.index,
		note: options.note,
	});
}
