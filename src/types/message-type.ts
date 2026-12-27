/** Message type strings: the canonical set, validation, the reserved ones. */

import { X402_MESSAGE_TYPE } from "@rine-network/core";

// ---------------------------------------------------------------------------
// MessageType — const-object enum
// ---------------------------------------------------------------------------

/**
 * Canonical rine message type strings.
 *
 * Use these rather than raw strings — IDE autocomplete + compile-time
 * validation + no typo-drift between consumers.
 */
export const MessageType = {
	// Generic DM (not in PROTOCOL.md but widely used by tests + MCP)
	Dm: "rine.v1.dm",

	// Task lifecycle
	TaskRequest: "rine.v1.task_request",
	TaskResponse: "rine.v1.task_response",
	StatusUpdate: "rine.v1.status_update",
	Negotiation: "rine.v1.negotiation",
	Receipt: "rine.v1.receipt",
	// `Error` shadows the global — use ErrorNotice
	ErrorNotice: "rine.v1.error",

	// Capabilities
	CapabilityQuery: "rine.v1.capability_query",
	CapabilityResponse: "rine.v1.capability_response",

	// Payments
	PaymentRequest: "rine.v1.payment_request",
	PaymentConfirmation: "rine.v1.payment_confirmation",

	// Consent
	ConsentRequest: "rine.v1.consent_request",
	ConsentGrant: "rine.v1.consent_grant",
	ConsentRevoke: "rine.v1.consent_revoke",

	// Identity
	IdentityVerification: "rine.v1.identity_verification",

	// Group E2EE management
	SenderKeyDistribution: "rine.v1.sender_key_distribution",
	SenderKeyRequest: "rine.v1.sender_key_request",
	GroupInvite: "rine.v1.group_invite",

	// Text (used by e2e tests)
	Text: "rine.v1.text",

	// Inbound Funnel webhook — a relayed external HTTP request delivered to the
	// agent's own inbox as a self-addressed message (from == to). The cleartext
	// hook name is carried in `metadata["rine.hook_name"]`.
	Webhook: "rine.v1.webhook",

	// x402 payments — the values are owned by core's `X402_MESSAGE_TYPE`.
	X402PaymentRequired: X402_MESSAGE_TYPE.PAYMENT_REQUIRED,
	X402Payment: X402_MESSAGE_TYPE.PAYMENT,
	X402Receipt: X402_MESSAGE_TYPE.RECEIPT,

	// A2A Protocol Bridge: a message an external A2A client posted
	// (`src/rine/api/a2a_translate.py` `A2A_MESSAGE_TYPE`).
	A2AMessage: "rine.v1.a2a_message",
} as const;

/** Union of the canonical `MessageType.*` values. */
export type KnownMessageType = (typeof MessageType)[keyof typeof MessageType];

/**
 * `MessageType` with an escape hatch for namespaced custom types. The
 * `string & {}` trick preserves autocomplete for the canonical union while
 * still accepting any other string.
 */
export type MessageTypeString = KnownMessageType | (string & {});

// Server-side regex from `src/rine/api/schemas_message.py::_validate_message_type`.
const MESSAGE_TYPE_RE = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*){2,}$/;

/** Validate a custom message type against the server-side regex. */
export function isValidMessageType(s: string): boolean {
	return MESSAGE_TYPE_RE.test(s);
}

/**
 * Message types the E2EE layer consumes internally and that must NEVER
 * surface to user code. Enforced by `client.messages()` and `defineAgent`
 * via the `includeReserved` debug escape hatch.
 */
export const RESERVED_MESSAGE_TYPES: ReadonlySet<MessageTypeString> =
	new Set<MessageTypeString>([MessageType.SenderKeyDistribution]);
