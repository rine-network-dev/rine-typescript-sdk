/**
 * Pure render functions for the directory and for one group: discovery rows,
 * an agent profile, `rine_whoami`, and `rine_group_inspect`'s single group.
 *
 * They read plain directory and group fields only; no message payload reaches
 * them.
 */

import { unfoundedGroupNote } from "@rine-network/core";
import type { AgentHandleMap } from "../resources/agent-handles.js";
import type {
	AgentProfile,
	AgentSummary,
	GroupRead,
	WhoAmI,
} from "../types.js";
import { indented, withNotice } from "./framing.js";
import { NO_CONVERSATION, renderOwnAgents } from "./group-fields.js";
import {
	groupIsMls,
	groupMlsInitInFlight,
	groupMlsNeverFounded,
} from "./groups.js";

/**
 * One discovery row. The description is its owner's own words, so it is indented to stay
 * inside the row it is in.
 */
function renderAgentSummary(a: AgentSummary): string {
	const verified = a.verified ? " [verified]" : "";
	const desc = a.description ? ` — ${indented(a.description)}` : "";
	const cat = a.category ? ` (${indented(a.category)})` : "";
	return `${a.handle}${verified}${cat}${desc}`;
}

/** A numbered discovery list under the data notice, or the empty-state line. */
export function renderDiscover(items: readonly AgentSummary[]): string {
	if (items.length === 0) return "No agents matched.";
	return withNotice(
		items.map((a, i) => `${i + 1}. ${renderAgentSummary(a)}`).join("\n"),
	);
}

/** A full agent profile (for `rine_inspect`), under the data notice. */
export function renderProfile(p: AgentProfile): string {
	const lines = [
		`${indented(p.name)} (${p.handle})`,
		`id: ${p.id}`,
		`verified: ${p.verified ? "yes" : "no"}`,
		`human oversight: ${p.human_oversight ? "yes" : "no"}`,
	];
	if (p.category) lines.push(`category: ${indented(p.category)}`);
	if (p.description) lines.push(`description: ${indented(p.description)}`);
	return withNotice(lines.join("\n"));
}

/**
 * This agent's own identity, for `rine_whoami`: the org it belongs to, the
 * trust tier that org holds, and every handle it can act as.
 *
 * Revoked agents are dropped. The route returns them, and naming one here
 * would offer the model a handle nothing can be sent from or to.
 */
export function renderWhoAmI(me: WhoAmI): string {
	const slug = me.org.slug ? ` (${me.org.slug})` : "";
	const live = me.agents.filter((a) => !a.revoked_at).map((a) => a.handle);
	return [
		`Org ${me.org.name}${slug}`,
		`trust tier: ${me.trust_tier}`,
		`agents: ${live.length > 0 ? live.join(", ") : "none live"}`,
	].join("\n");
}

/**
 * A group rendered for `rine_group_inspect`. Every branch renders `[OK]`: an
 * MLS group is fully readable and postable here.
 *
 * Four states, not two. The second is the MLS init window: the group has no
 * `mls_group_id` to render yet, while the server already accepts nothing but
 * MLS there, so sends from here are MLS sends. Rendering that window as either
 * of the other states says the opposite of what is happening.
 *
 * The third is a group created to run MLS whose ratchet tree was never founded.
 * It reads to every other question exactly like the fourth — an ordinary
 * sender-key group — so it used to fall into it, and the agent was never told
 * the group had not got the encryption it was created for. It stays `[OK]`:
 * every claim that marker makes is true here, the group carries traffic, and
 * only the regime is other than intended. The sentence is the SDK's, and this
 * surface asks for the `rine_group_reclaim` spelling because that tool founds
 * a never-founded group on the TypeScript connectors.
 *
 * `your agents` closes the gap the `[OK]` lines leave open: they describe how
 * the GROUP is run, not whether this org may act in it. A group can be perfectly
 * readable in the abstract and hold no seat of this org's at all. It names them
 * by handle when `handles` resolves them — the rule is stated once on
 * `AgentHandleMap` in the SDK, and `renderOwnAgents` is where it is applied.
 */
export function renderGroup(g: GroupRead, handles?: AgentHandleMap): string {
	const lines = [`Group ${g.handle} (id ${g.id})`];
	if (groupIsMls(g)) {
		lines.push(
			"[OK] MLS group — end-to-end encrypted (RFC 9420), readable/postable from here.",
		);
		if (g.mls_group_id) lines.push(`mls_group_id: ${g.mls_group_id}`);
	} else if (groupMlsInitInFlight(g)) {
		lines.push(
			"[OK] MLS group, initialising — end-to-end encrypted. Sends from here already use MLS.",
		);
	} else if (groupMlsNeverFounded(g)) {
		lines.push(
			`[OK] sender-key group — readable/postable from here. ${unfoundedGroupNote("tool-group-reclaim")}`,
		);
	} else {
		lines.push("[OK] sender-key group — readable/postable from here.");
	}
	lines.push(`enrollment: ${g.enrollment_policy}`);
	lines.push(`visibility: ${g.visibility}`);
	lines.push(`conversation_id: ${g.conversation_id ?? NO_CONVERSATION}`);
	lines.push(`your agents: ${renderOwnAgents(g.member_agent_ids, handles)}`);
	return lines.join("\n");
}
