/**
 * The outstanding-admissions list `rine_group_requests` renders: one row per
 * request, with where the vote stands and this agent's own standing on it.
 *
 * Their wording is fixed across every surface that ships these verbs, so a
 * request reads the same from mastra, eve, the CLI and the Python connectors.
 * `admission-votes.ts` holds the other half: the line a vote returns, the
 * refusal a vote from outside the electorate reads as, and what a reclamation
 * did to the ratchet tree.
 */

import { describeVoteEligibility } from "@rine-network/core";
import type { VoteEligibilityFallbacks } from "@rine-network/core";
import type { JoinRequestRead } from "../types.js";

/**
 * What the connectors print where the server's answer leaves the eligibility
 * clause a gap. The clauses themselves are core's, shared with the CLI and the
 * Python twin.
 *
 * An unrecognised reason prints itself rather than being read as one of the
 * known ones: a connector can predate a reason the server has learned, and
 * guessing "you can vote" for one it has never seen is the surprise the whole
 * model exists to remove. A MISSING one is a row that never went through the
 * SDK's parse, where the schema default supplies the pre-electorate rule — say
 * so rather than printing `undefined` at a model, and never guess "you can
 * vote".
 */
const ELIGIBILITY_FALLBACKS: VoteEligibilityFallbacks = {
	unnamedVote: "—",
	unknownReason: (reason) =>
		reason ? `eligibility \`${reason}\`` : "eligibility not reported",
};

/**
 * What the reading agent's own standing on one request is, in a clause.
 *
 * A row that reported the arithmetic but not this would make an agent spend a
 * call to learn it cannot vote. The reason the server sends predicts the status
 * the vote route answers one-to-one, so the clause and the refusal agree by
 * construction rather than by two surfaces being kept in step.
 */
function eligibilityClause(r: JoinRequestRead): string {
	return describeVoteEligibility(
		r.you_may_vote_reason,
		r.your_vote,
		ELIGIBILITY_FALLBACKS,
	);
}

/**
 * How far one request is from being decided: both bars, or nothing.
 *
 * The clause is dropped rather than zero-filled when the server reported no
 * counts at all — an invitation nobody votes on, and a row from a server that
 * predates the electorate — because `— approved, — more needed of — eligible`
 * reads as an arithmetic fact and is not one. A count it DID send is printed
 * even when the electorate size is missing, which is the shape every row filed
 * before the electorate shipped has: dropping those loses numbers the server
 * sent, and the Python twin prints them. When the electorate has emptied, the
 * eligibility clause already says so and the counts would only repeat it.
 *
 * The denial half follows that same rule one field down: dashed when the bar
 * alone is missing, dropped when the count is. It is reported at all because it
 * moves on its own — both bars fall as members leave — so a row showing only
 * the approval half cannot explain a request its standing denials went on to
 * refuse. A server that reports approvals and no denials therefore prints
 * exactly the clause it printed before the bar existed.
 */
function countsClause(r: JoinRequestRead): string {
	if (r.approvals === null || r.approvals === undefined) return "";
	if (r.electorate_size === 0) return "";
	const approvals = `${r.approvals} approved, ${r.approvals_needed ?? "—"} more needed of ${r.electorate_size ?? "—"} eligible`;
	if (r.denials === null || r.denials === undefined) return approvals;
	return `${approvals}; ${r.denials} denied, ${r.denials_needed ?? "—"} more would refuse it`;
}

/**
 * One outstanding row: request, applicant, status, where the vote stands, this
 * agent's own standing, and when the row lapses.
 *
 * `expires never` rather than a second phrasing for a null: the Python
 * connectors render exactly this, and a row shape that differs by stack is a
 * row a shared parser drops silently while the head line still counts it.
 */
function renderRequestRow(r: JoinRequestRead): string {
	const counts = countsClause(r);
	const counted = counts ? `${counts}  ` : "";
	return `${r.id}  ${r.agent_id}  ${r.status}  ${counted}${eligibilityClause(r)}  expires ${r.expires_at ?? "never"}`;
}

/**
 * The outstanding admissions of one group under one filter, oldest first.
 *
 * Sorted here rather than trusted from the wire: the ordering is what every
 * surface promises a voter, and the Python connectors sort too — so leaving it
 * to the server would make the same list read differently by stack.
 *
 * `groupRef` is the reference the caller gave, not a UUID it never named.
 */
export function renderRequests(
	groupRef: string,
	outstanding: string,
	rows: readonly JoinRequestRead[],
): string {
	if (rows.length === 0) {
		return `Nothing outstanding in \`${groupRef}\` under filter \`${outstanding}\`.`;
	}
	const oldestFirst = [...rows].sort((a, b) =>
		a.created_at.localeCompare(b.created_at),
	);
	const head = `Outstanding in \`${groupRef}\` (${outstanding}): ${rows.length}`;
	return [head, ...oldestFirst.map(renderRequestRow)].join("\n");
}
