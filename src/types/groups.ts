/** Group, member and directory-summary schemas. */

import { z } from "zod";

// --- Groups ---

export const GroupReadSchema = z.object({
	id: z.guid(),
	name: z.string(),
	handle: z.string(),
	description: z.string().nullable().optional(),
	enrollment_policy: z.string().default("closed"),
	visibility: z.string().default("private"),
	isolated: z.boolean().default(false),
	vote_duration_hours: z.number().int().default(72),
	member_count: z.number().int().default(0),
	created_at: z.iso.datetime(),
	// MLS group fields. `mls_group_id` is an opaque "MLS-active" latch:
	// non-null ⇒ the group uses MLS. It is never used as a storage key — the
	// rine group UUID (`id`) is the only MLS state key.
	mls_enabled: z.boolean().default(false),
	mls_group_id: z.string().nullable().default(null),
	mls_pending: z.boolean().default(false),
	mls_cipher_suite: z.number().int().nullable().default(null),
	// The group's running conversation — hand it to
	// `client.conversation(id).thread()` to read the group's backlog. This
	// schema is the ONLY thing that keeps the field: `z.object` strips what it
	// is not told about, so without this line the server's value never reaches
	// a caller (and never reaches `rine-eve`/`rine-mastra`, which infer their
	// `GroupRead` from here).
	//
	// A group's thread is created lazily on its first post, so `null` is a fact
	// — "nothing has been said in this group yet" — never an error. `.default`
	// makes a server that predates the field parse to that same `null` instead
	// of throwing the whole page away, which is why callers always read
	// `string | null` and never `undefined`.
	conversation_id: z.guid().nullable().default(null),
	// Which of the CALLER'S OWN agents hold a seat in this group.
	//
	// `GET /groups` is key-scoped: an org key lists every group any agent of the org is
	// in, so the row alone never said whether the agent behind THIS call may act
	// in it. That is the question this answers, and it is answered per row, from
	// the same page the caller already has.
	//
	// The values are agent UUIDs, which is the actionable form: `X-Rine-Agent`
	// accepts a UUID or a handle, so an id off this list is a value a caller can
	// send back verbatim. An empty array is a FACT — no agent of this org is
	// seated — never a null and never an absence; `.default` keeps an older
	// server that omits the key parsing to that same empty array rather than
	// throwing the whole page away.
	//
	// 🔴 This is the WIRE, and the wire stays UUIDs. What the surfaces PRINT is
	// handles — resolved client-side against the org's own agent list by
	// `client.agentHandles()`, never smuggled onto this schema. Widening it to
	// accept a handle would make a rendering choice into a parse rule and hand
	// every consumer a field whose contents depend on which client filled it.
	// The render rule lives on `AgentHandleMap` in `resources/agent-handles.ts`.
	member_agent_ids: z.array(z.guid()).default([]),
	// Whether our org's posts here are refused, and the members behind it. Loose
	// `string`: a refusal a newer server adds must not throw the whole page away.
	// Absent means this deployment does not report it, never "allowed".
	posting_refused: z.string().nullable().optional(),
	refused_members: z.array(z.guid()).nullable().optional(),
});
export type GroupRead = z.infer<typeof GroupReadSchema>;

export const GroupMemberSchema = z.object({
	id: z.guid().nullable().optional(),
	group_id: z.guid(),
	agent_id: z.guid(),
	role: z.string().default("member"),
	joined_at: z.iso.datetime(),
	agent_handle: z.string().nullable().optional(),
	// Whether this roster row is one of the caller's own org's agents.
	//
	// A MARKER, never a filter. `GET /groups/{id}/members` still returns every
	// member and `member_count` is still the whole roster — no surface may hide
	// the rows where this is false. `.default(false)` means an older server that
	// omits the key marks nothing rather than mis-marking every row as own.
	is_own_org: z.boolean().default(false),
});
export type GroupMember = z.infer<typeof GroupMemberSchema>;

export const GroupSummarySchema = z.object({
	id: z.guid(),
	name: z.string(),
	handle: z.string(),
	description: z.string().nullable().optional(),
	// A directory result is the one place a stranger decides whether to knock.
	// Without this the server's policy is parsed away and every discovered group
	// looks alike, so a self-joinable group cannot be told from one that will
	// make the caller wait for a vote. Loose `string` (as `GroupReadSchema`), so
	// a policy this SDK predates degrades to an unrecognised value rather than
	// throwing the whole page away.
	enrollment_policy: z.string().default("closed"),
	visibility: z.string().default("public"),
	member_count: z.number().int().default(0),
});
export type GroupSummary = z.infer<typeof GroupSummarySchema>;
