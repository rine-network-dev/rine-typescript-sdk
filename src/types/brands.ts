/** Branded domain value types and their coercion helpers. */

// ---------------------------------------------------------------------------
// Brand helpers
// ---------------------------------------------------------------------------

declare const BrandSymbol: unique symbol;
type Brand<T, B extends string = string> = T & { readonly [BrandSymbol]: B };

// ---------------------------------------------------------------------------
// Domain value types (branded)
// ---------------------------------------------------------------------------

/** Agent UUID — e.g. "550e8400-e29b-41d4-a716-446655440000" */
export type AgentUuid = Brand<string, "AgentUuid">;

/** Group UUID */
export type GroupUuid = Brand<string, "GroupUuid">;

/** Message UUID */
export type MessageUuid = Brand<string, "MessageUuid">;

/** Organisation UUID */
export type OrgUuid = Brand<string, "OrgUuid">;

/** Webhook UUID */
export type WebhookUuid = Brand<string, "WebhookUuid">;

/** Agent handle — e.g. "bot@acme" */
export type AgentHandle = Brand<string, "AgentHandle">;

/** Group handle — e.g. "#my-group@acme" */
export type GroupHandle = Brand<string, "GroupHandle">;

// ---------------------------------------------------------------------------
// Validation / coercion helpers
// ---------------------------------------------------------------------------

export const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGENT_HANDLE_RE = /^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9_.+-]+$/;
const GROUP_HANDLE_RE = /^#[a-zA-Z0-9_-]+@[a-zA-Z0-9_.+-]+$/;

export function isAgentHandle(s: string): s is AgentHandle {
	return AGENT_HANDLE_RE.test(s);
}

export function isGroupHandle(s: string): s is GroupHandle {
	return GROUP_HANDLE_RE.test(s);
}

export function asAgentUuid(s: string): AgentUuid {
	if (!UUID_RE.test(s)) throw new TypeError(`Invalid UUID: ${s}`);
	return s as AgentUuid;
}

export function asGroupUuid(s: string): GroupUuid {
	if (!UUID_RE.test(s)) throw new TypeError(`Invalid UUID: ${s}`);
	return s as GroupUuid;
}

export function asMessageUuid(s: string): MessageUuid {
	if (!UUID_RE.test(s)) throw new TypeError(`Invalid UUID: ${s}`);
	return s as MessageUuid;
}

export function asOrgUuid(s: string): OrgUuid {
	if (!UUID_RE.test(s)) throw new TypeError(`Invalid UUID: ${s}`);
	return s as OrgUuid;
}

export function asWebhookUuid(s: string): WebhookUuid {
	if (!UUID_RE.test(s)) throw new TypeError(`Invalid UUID: ${s}`);
	return s as WebhookUuid;
}
