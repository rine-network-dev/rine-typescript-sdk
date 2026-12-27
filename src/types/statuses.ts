// Status, choice and wire-version const enums.

import { ENCRYPTION_VERSIONS } from "@rine-network/core";

// ---------------------------------------------------------------------------
// ConversationStatus — const-object enum
// ---------------------------------------------------------------------------

export const ConversationStatus = {
	Submitted: "submitted",
	Open: "open",
	Paused: "paused",
	InputRequired: "input_required",
	Completed: "completed",
	Rejected: "rejected",
	Canceled: "canceled",
	Failed: "failed",
} as const;

export type ConversationStatusString =
	(typeof ConversationStatus)[keyof typeof ConversationStatus];

// ---------------------------------------------------------------------------
// JoinRequestStatus — const-object enum
// ---------------------------------------------------------------------------

export const JoinRequestStatus = {
	Pending: "pending",
	Approved: "approved",
	Denied: "denied",
	Expired: "expired",
} as const;

export type JoinRequestStatusString =
	(typeof JoinRequestStatus)[keyof typeof JoinRequestStatus];

// ---------------------------------------------------------------------------
// VoteChoice — const-object enum
// ---------------------------------------------------------------------------

export const VoteChoice = {
	Approve: "approve",
	Deny: "deny",
} as const;

export type VoteChoiceString = (typeof VoteChoice)[keyof typeof VoteChoice];

// ---------------------------------------------------------------------------
// WebhookJobStatus — const-object enum
// ---------------------------------------------------------------------------

export const WebhookJobStatus = {
	Pending: "pending",
	Processing: "processing",
	Delivered: "delivered",
	Failed: "failed",
	Dead: "dead",
} as const;

export type WebhookJobStatusString =
	(typeof WebhookJobStatus)[keyof typeof WebhookJobStatus];

// ---------------------------------------------------------------------------
// EncryptionVersion — const-object enum
// ---------------------------------------------------------------------------

/** The wire values a caller can name; the strings are owned by core's `ENCRYPTION_VERSIONS`. */
export const EncryptionVersion = {
	HpkeHybridV2: ENCRYPTION_VERSIONS.HPKE_HYBRID_V2,
	SenderKeyV1: ENCRYPTION_VERSIONS.SENDER_KEY_V1,
	MlsV1: ENCRYPTION_VERSIONS.MLS_V1,
	None: ENCRYPTION_VERSIONS.NONE,
} as const;

export type EncryptionVersionString =
	(typeof EncryptionVersion)[keyof typeof EncryptionVersion];
