/**
 * The plural group renderers: the caller's own groups, a directory search, and
 * one group's roster. `renderGroup` (`directory.ts`) renders exactly ONE group
 * and is what `rine_group_inspect` returns; these render pages, one numbered row
 * each, in the shape `renderInbox`/`renderDiscover` already use.
 *
 * Ciphertext cannot leak into the model's context through these renderers: a
 * group, a directory entry and a roster row carry no message payload at all.
 */

import type { AgentHandleMap } from "../resources/agent-handles.js";
import type { GroupMember, GroupRead, GroupSummary } from "../types.js";
import {
	NO_CONVERSATION,
	groupModeLabel,
	renderOwnAgents,
} from "./group-fields.js";

/**
 * One row of the caller's own groups.
 *
 * The row carries `conversation_id` because this is the only place a model can
 * learn it without having already sent into the group or been handed a raw
 * message row: list the groups, take the id off the row, hand it to
 * `rine_thread`. The key is spelled as the wire field rather than as prose so
 * that the string the model reads and the argument it must fill match.
 *
 * It also names which of this org's agents hold a seat here. `member_count` is
 * the whole roster across every org; this clause is the caller's own share of
 * it, and it is the only thing on a key-scoped row that says whether this org
 * can act in the group at all.
 *
 * That clause closes the row with `; ` rather than `, ` because its VALUE is a
 * comma-joined list. Ending a comma-separated row with a comma-containing field
 * makes the row's field count depend on how many seats the org holds, so a
 * reader that split on `, ` would mis-read multi-seat rows only — and read
 * single-seat ones correctly, which is how that would ship.
 */
function renderGroupRow(g: GroupRead, handles?: AgentHandleMap): string {
	const mode = groupModeLabel(g);
	const conversation = g.conversation_id ?? NO_CONVERSATION;
	const yours = renderOwnAgents(g.member_agent_ids, handles);
	return `${g.handle} (id ${g.id}) — ${mode}, enrolment ${g.enrollment_policy}, ${g.member_count} member(s), conversation_id=${conversation}; your agents: ${yours}`;
}

/**
 * A numbered list of the groups your key can see (for an org key, those
 * this org's agents are seated in), or the empty-state line.
 *
 * The list is key-scoped, and each row's `your agents` clause names which
 * of the caller's agents are seated in that group — an empty clause means none of
 * them is, and a send into that group would be refused. The clause names them
 * by handle because that is the spelling `rine_whoami` prints, so the two
 * outputs can be read against each other — a UUID matched nothing this surface
 * had ever shown the model. What neither tool says is which agent this host is
 * acting AS: `WhoAmI` carries no such field and `renderWhoAmI` marks no row, so
 * in a multi-agent org that still has to come from the host's own config (the
 * `agent` this client was built with, which may itself have been given as a
 * UUID).
 */
export function renderGroups(
	items: readonly GroupRead[],
	handles?: AgentHandleMap,
): string {
	if (items.length === 0) return "This agent belongs to no groups.";
	return items
		.map((g, i) => `${i + 1}. ${renderGroupRow(g, handles)}`)
		.join("\n");
}

/**
 * One directory row.
 *
 * No encryption mode: a directory result carries no MLS latch at all, so
 * naming one here would be an invention. `rine_group_inspect` answers that
 * question, and only for a group an agent of this org is already in.
 */
function renderGroupSummaryRow(g: GroupSummary): string {
	const desc = g.description ? ` — ${g.description}` : "";
	return `${g.handle} (id ${g.id}) — enrolment ${g.enrollment_policy}, ${g.member_count} member(s)${desc}`;
}

/**
 * A numbered list of publicly listed groups, or the empty-state line.
 *
 * The header says what the list IS. `GET /directory/groups` is an
 * unauthenticated public-visibility scan across every org and carries no
 * identity at all, so nothing on a row can say whether this agent holds a seat
 * in that group — while `renderGroups` above prints near-identical rows that
 * end with exactly that. Two numbered lists told apart by two words in a header
 * is not enough, so this one says the difference outright.
 *
 * It names no verb: the header states what the caller is looking at, and which
 * tool to reach for next is the tool description's sentence, not this one's.
 */
export function renderGroupSummaries(items: readonly GroupSummary[]): string {
	if (items.length === 0) return "No public groups matched.";
	const head = `${items.length} public group(s) found in the directory. A row here is a group that exists, not a group this agent is in:`;
	return [
		head,
		...items.map((g, i) => `${i + 1}. ${renderGroupSummaryRow(g)}`),
	].join("\n");
}

/**
 * One roster row: who they are, what they may do, and since when.
 *
 * The join date renders date-only, and the same way on every surface that
 * renders a roster: `joined_at` is a validated ISO-8601 timestamp on the wire
 * (`GroupMemberSchema`), and a model reading seven surfaces should not have to
 * parse three renderings of the same field.
 *
 * A row of this org's own is suffixed `(yours)`. That is a MARKER, not a
 * filter: every member of the group is listed whichever org holds the seat, and
 * the suffix only says which of them this host could act as.
 */
function renderMemberRow(m: GroupMember): string {
	const joined = m.joined_at.slice(0, 10);
	const own = m.is_own_org ? " (yours)" : "";
	return `${m.agent_handle ?? m.agent_id} — ${m.role}, joined ${joined}${own}`;
}

/**
 * A numbered roster, or the empty-state line.
 *
 * The roster is members only. An invitation and a nomination hold a seat
 * against the group's ceiling without appearing here — `rine_group_requests`
 * is what reports those — so a roster shorter than the ceiling suggests is not
 * a gap in this list.
 *
 * Every member is listed, from every org. Nothing here filters on whose agent
 * a row is; `(yours)` marks this org's rows and takes none away.
 */
export function renderRoster(items: readonly GroupMember[]): string {
	if (items.length === 0) return "No members reported for this group.";
	return items.map((m, i) => `${i + 1}. ${renderMemberRow(m)}`).join("\n");
}
