/**
 * The three reference resolvers a client answers to, aimed at the three slots.
 *
 * `client.resolveGroup`, `client.resolveGroupForJoin` and
 * `client.resolveRecipient` are the Python SDK's `resolve_group`,
 * `resolve_group_for_join` and `resolve_recipient`. They are doors, not
 * ladders: the rungs, their order and every refusal are `rine-core`'s
 * (`resolveGroup`, `resolveGroupForJoin`, `resolveRecipient`) and the
 * SDK's own `./groups-resolve.js`, so a reference resolved here is resolved
 * the way `send`, `join` and the group verbs resolve it.
 *
 * `agent` names the attribution header only. It does not select whose list a
 * ladder searches: `GET /groups` follows the key, so a bare name resolves
 * against the same groups either way.
 */

import {
	type RecipientTarget,
	normalizeHandle,
	resolveGroupForJoin,
	resolveRecipient,
} from "@rine-network/core";
import type { SDKHttpClient } from "../api/http.js";
import { asGroupUuid } from "../types.js";
import type { GroupUuid } from "../types.js";
import { actingHeaders } from "./acting-headers.js";
import { type ResolvedGroup, resolveGroupRef } from "./groups-resolve.js";
import type { MessagesResource } from "./messages.js";

/** What a reference resolver takes beyond the reference itself. */
export interface ResolveReferenceOptions {
	/** Agent to act as; sent as `X-Rine-Agent`. */
	agent?: string;
	signal?: AbortSignal;
}

/**
 * The group a JOIN reference named.
 *
 * Only the id and the caller's spelling: a join's target is a group this org
 * holds no seat in, so no rung has a row to hand back and none is invented. It
 * is the Python SDK's `GroupTarget` with `handle` and `row` unset.
 */
export interface JoinTarget {
	readonly id: GroupUuid;
	readonly handle: undefined;
	readonly spelling: string;
	readonly row: undefined;
}

/** Which of the org's agents a resolver call attributes itself to. */
async function attribution(
	http: SDKHttpClient,
	messages: MessagesResource,
	opts: ResolveReferenceOptions,
) {
	const core = http.getCoreHttpClient({ signal: opts.signal });
	return { core, extraHeaders: await actingHeaders(messages, core, opts.agent) };
}

/** The group a member-ladder reference names, with everything the resolve knows. */
export async function resolveGroupReference(
	http: SDKHttpClient,
	messages: MessagesResource,
	reference: string,
	opts: ResolveReferenceOptions = {},
): Promise<ResolvedGroup> {
	const { core, extraHeaders } = await attribution(http, messages, opts);
	return await resolveGroupRef(core, reference, extraHeaders);
}

/** The group a join reference names: the one ladder aimed outside the org. */
export async function resolveGroupForJoinReference(
	http: SDKHttpClient,
	messages: MessagesResource,
	reference: string,
	opts: ResolveReferenceOptions = {},
): Promise<JoinTarget> {
	const { core, extraHeaders } = await attribution(http, messages, opts);
	const target = await resolveGroupForJoin(core, reference, { extraHeaders });
	return {
		id: asGroupUuid(target.id),
		handle: undefined,
		spelling: target.spelling,
		row: undefined,
	};
}

/**
 * What a `send()` recipient names, and which namespace answered it.
 *
 * The reference is normalised the way `send` normalises it, and the record
 * still carries the caller's own spelling, as the Python SDK's does.
 */
export async function resolveRecipientReference(
	http: SDKHttpClient,
	messages: MessagesResource,
	to: string,
	opts: ResolveReferenceOptions = {},
): Promise<RecipientTarget> {
	const { core, extraHeaders } = await attribution(http, messages, opts);
	const target = await resolveRecipient(core, http.apiUrl, normalizeHandle(to), {
		extraHeaders,
	});
	return { ...target, spelling: to };
}
