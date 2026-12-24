/**
 * The rendering surface the TypeScript connectors (`@rine-network/mastra`,
 * `@rine-network/eve`) share, as part of the public barrel (`../index.ts`
 * re-exports this file): the pure renderers that turn SDK values into the text a
 * model reads, and the error mapping that does the same for a thrown error.
 *
 * Agent-visible wording lives here once. A connector keeps only what is truly
 * its own: its tool names' registration, its onboarding sentence, and the rows
 * whose wording differs between the two.
 */

export {
	renderAttachments,
	shownAttachments,
	visiblePlaintext,
} from "./attachments.js";
export type { ShownAttachment } from "./attachments.js";
export { renderRequests } from "./admission-requests.js";
export {
	renderReclamation,
	renderVote,
	renderVoteRefusal,
} from "./admission-votes.js";
export {
	renderDiscover,
	renderGroup,
	renderProfile,
	renderWhoAmI,
} from "./directory.js";
export { indented, withNotice } from "./framing.js";
export { GROUP_ON_WAIT_MESSAGE, formatConnectorError } from "./errors.js";
export { renderFilesUsage } from "./files.js";
export {
	NO_CONVERSATION,
	NO_OWN_AGENTS,
	groupModeLabel,
	renderOwnAgents,
} from "./group-fields.js";
export {
	renderGroupSummaries,
	renderGroups,
	renderRoster,
} from "./groups-list.js";
export {
	renderInbox,
	renderMessageBody,
	renderReply,
	renderSingleMessage,
	renderThread,
	renderThreadLine,
	senderLabel,
	unwrapText,
	verifiedNote,
} from "./messages.js";
