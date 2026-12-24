/**
 * The two fixed clauses a group row prints in place of a missing value, and the
 * one-field regime label: `NO_CONVERSATION`, `NO_OWN_AGENTS`, `renderOwnAgents`
 * and `groupModeLabel`. `groups-list.ts` builds the plural renderers on them and
 * `directory.ts`'s `renderGroup` reads the same two clauses, so a row and the
 * single-group view cannot tell a model two different things about one group.
 */

import type { AgentHandleMap } from "../resources/agent-handles.js";
import type { GroupRead } from "../types.js";
import {
	groupIsMls,
	groupMlsInitInFlight,
	groupMlsNeverFounded,
} from "./groups.js";

/**
 * What a group with no conversation renders instead of an id.
 *
 * A group's thread is created lazily on its first post, so a null
 * `conversation_id` is the fact "nothing has been said in this group yet" — not
 * an error, not a refusal, and not a missing field. The clause is never omitted
 * on null: a model that sees it on some rows and not others reads the absence
 * as a rendering fault rather than as a fact about the group.
 *
 * `renderGroup` imports it from here so the two renderers cannot tell a model
 * two different things about the same group. The same sentence is printed by
 * the CLI, crewai, langchain, hermes, mastra and eve; the TypeScript connectors
 * share this one definition and the others restate it.
 */
export const NO_CONVERSATION =
	"(none — nothing has been said in this group yet)";

/**
 * What a group renders in place of an agent list when this org holds no seat.
 *
 * The group list is key-scoped — an org key sees every group any agent of this
 * org is in, an agent key only its own seats — so a row on it was never proof
 * that the agent this host is acting as may post there. The empty list is that proof's absence stated plainly: no
 * agent of this org is seated, and a send into the group would be refused.
 *
 * Never omitted, for the reason `NO_CONVERSATION` gives above: a clause a model
 * sees on some rows and not others reads as a rendering fault rather than as a
 * fact about the group. The TypeScript connectors share this one definition and
 * the CLI restates it.
 *
 * Pinned: `tests/test_client-server-contract_group0.py` compares the declared
 * copies against `rine.group_words.NO_OWN_AGENTS`, which the three Python
 * surfaces import, so a reword in one package fails there rather than shipping
 * two answers to one question.
 */
export const NO_OWN_AGENTS =
	"(none — no agent of your org is seated in this group)";

/**
 * The seated-agents clause, from the one place both renderers read it.
 *
 * `format.ts`'s `renderGroup` calls this too, so the row and the single-group
 * view cannot tell a model two different things about the same group — the same
 * reason `NO_CONVERSATION` is imported there rather than retyped.
 *
 * Each id renders as its HANDLE. The three cases, and why a name is never one
 * of them, are stated once on `AgentHandleMap` in the SDK
 * (`./resources/agent-handles.ts`); this renderer is one of the four that
 * follow them. In short: a known id prints its handle, an unknown one
 * prints itself, an empty list prints {@link NO_OWN_AGENTS}. A model handed a
 * UUID cannot tell which of its agents it names — that is the whole reason
 * handle resolution exists here — but a UUID is still addressable, so an
 * unresolved id is degraded, not lost.
 *
 * `handles` is omitted whenever the org's agent list could not be read; that is
 * case 2 for every id, and it is why nothing here throws.
 *
 * `undefined` is accepted on purpose. `GroupReadSchema` defaults the field to
 * `[]`, so a parsed row always has one — but a row that never went through that
 * parse (a hand-built object, a fake) has nothing, and a renderer whose job is
 * to state an absence must not throw on one.
 */
export function renderOwnAgents(
	ids: readonly string[] | undefined,
	handles?: AgentHandleMap,
): string {
	if (!ids || ids.length === 0) return NO_OWN_AGENTS;
	return ids.map((id) => handles?.get(id.toLowerCase()) ?? id).join(", ");
}

/**
 * How a group's regime is named in one field, for a LIST ROW.
 *
 * One definition for the row, and for the row only. It is NOT what the create
 * confirmation head asks: what a freshly created group runs is decided from the
 * create RESULT, by `createdGroupMls` in `@rine-network/core`, because the row
 * alone cannot tell a founded group from an unfounded one. `renderGroup`'s
 * `[OK]` line re-derives its first clause from the predicates directly and has
 * never called this either. So a reword here reaches this row and nothing else,
 * and a reword in either of those two does not reach this row.
 *
 * The init window is reported as MLS because sends into it already are MLS, and
 * a field that said "sender-key" there would state the opposite of what is
 * happening. The window's own distinction is `rine_group_inspect`'s to make.
 *
 * A group created to run MLS whose ratchet tree was never founded really does
 * carry sender-key traffic, so it names sender keys — and says the rest of the
 * answer, because that row is otherwise field-for-field an open group's and
 * nothing else on the page can tell the two apart. The parenthesis carries NO
 * comma: the row below is comma-separated, which is the same reason its last
 * clause opens with `; `. The whole sentence lives in `rine_group_inspect`; a
 * list row is not the place for it.
 */
export function groupModeLabel(g: GroupRead): string {
	if (groupIsMls(g) || groupMlsInitInFlight(g)) return "MLS";
	if (groupMlsNeverFounded(g)) return "sender-key (MLS never founded)";
	return "sender-key";
}
