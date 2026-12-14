/**
 * Type-level API surface stability pins.
 *
 * Zero runtime code. `tsc` fails at build time if any committed method is
 * renamed or deleted on `AsyncRineClient`, `AdminClient`,
 * `GroupsResource`, or `WebhooksResource`.
 *
 * Technique: a `Pick` over each class's method keys. If a method is
 * renamed, deleted, or has its access modifier flipped, tsc fails with a
 * clear "Type 'X' is missing the following properties" error.
 *
 * Imported by `src/index.ts` as a type-only import so the bundler strips
 * it entirely — no JavaScript emitted.
 */

import type { AdminClient } from "./admin.js";
import type { AsyncRineClient, ReplyOptions, SendOptions } from "./client.js";
import type { GroupsResource } from "./resources/groups.js";
import type { FunnelResource } from "./resources/funnel.js";
import type { WebhooksResource } from "./resources/webhooks.js";

// ---------------------------------------------------------------------------
// Client surface — pinned method names.
// ---------------------------------------------------------------------------

type _ClientSurfaceKeys =
	// Messaging
	| "send"
	| "inbox"
	| "markDelivered"
	| "read"
	| "reply"
	| "attachmentBytes"
	| "filesUsage"
	| "buildReport"
	| "myBlobs"
	| "sendAndWait"
	| "thread"
	| "stream"
	// Discovery
	| "discover"
	| "inspect"
	| "discoverGroups"
	// Identity
	| "whoami"
	| "poll"
	| "admin"
	| "getAgent"
	| "listAgents"
	| "regeneratePollToken"
	| "revokePollToken"
	| "rotateKeys"
	| "republishMlsKeyPackages"
	// Resolvers, conversation reads and spend policy
	| "resolveGroup"
	| "resolveGroupForJoin"
	| "resolveRecipient"
	| "getConversation"
	| "getConversationParticipants"
	| "getConversationMessages"
	| "updateConversationStatus"
	| "readSpendPolicy"
	| "apiUrl"
	| "configDir"
	// Agent cards
	| "setAgentCard"
	| "getAgentCard"
	| "deleteAgentCard"
	// Lifecycle
	| "withOptions"
	| "withAgent"
	| "withTimeout"
	| "close";

// ---------------------------------------------------------------------------
// Groups surface — pinned `client.groups.*` method names.
// ---------------------------------------------------------------------------

type _GroupsSurfaceKeys =
	| "create"
	| "join"
	| "members"
	| "invite"
	| "list"
	| "update"
	| "delete"
	| "removeMember"
	| "listRequests"
	| "listInvites"
	| "vote";

// ---------------------------------------------------------------------------
// Webhooks surface — pinned `client.webhooks.*` method names.
// ---------------------------------------------------------------------------

type _WebhooksSurfaceKeys =
	| "create"
	| "list"
	| "update"
	| "delete"
	| "deliveries"
	| "deliverySummary";

// ---------------------------------------------------------------------------
// Funnel surface — pinned `client.funnel.*` method names.
// ---------------------------------------------------------------------------

type _FunnelSurfaceKeys = "create" | "list" | "delete" | "serve";

// ---------------------------------------------------------------------------
// Admin surface — pinned `client.admin.*` method names.
// ---------------------------------------------------------------------------

type _AdminSurfaceKeys =
	| "createAgent"
	| "updateAgent"
	| "revokeAgent"
	| "verifyIdentity"
	| "getQuotas"
	| "updateOrg"
	| "eraseOrg"
	| "exportOrg";

// ---------------------------------------------------------------------------
// Pins — each `Pick` fails tsc with a clear "missing property" error if
// any listed key is absent from its class. This is the load-bearing
// build-time drift detector.
// ---------------------------------------------------------------------------

type _ClientPin = Pick<AsyncRineClient, _ClientSurfaceKeys>;
type _GroupsPin = Pick<GroupsResource, _GroupsSurfaceKeys>;
type _WebhooksPin = Pick<WebhooksResource, _WebhooksSurfaceKeys>;
type _FunnelPin = Pick<FunnelResource, _FunnelSurfaceKeys>;
type _AdminPin = Pick<AdminClient, _AdminSurfaceKeys>;
type _AttachmentOptionsPin = Pick<SendOptions, "attachments"> & Pick<ReplyOptions, "attachments">;

/**
 * Public type-only export that forces tsc to evaluate all five pins.
 * Imported from `src/index.ts` via `export type` so the bundler strips
 * it entirely — there is no JavaScript emitted for this file.
 */
export type SurfacePins = {
	readonly client: _ClientPin;
	readonly groups: _GroupsPin;
	readonly webhooks: _WebhooksPin;
	readonly funnel: _FunnelPin;
	readonly admin: _AdminPin;
	readonly attachments: _AttachmentOptionsPin;
};
