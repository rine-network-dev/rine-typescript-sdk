/**
 * The admission strings that follow a decision: the line `rine_group_vote`
 * returns, the refusal a vote from outside the electorate reads as, and what
 * `rine_group_reclaim` did to the ratchet tree.
 *
 * Their wording is fixed across every surface that ships these verbs. The
 * outstanding list they follow is `admission-requests.ts`.
 *
 * Every other group verb returns a sentence composed once, further in: a removal
 * and a leave return `result.message` from the SDK, a sync returns
 * `describeMlsRecovery`, and the reclamation half below returns
 * `describeMlsReclamation`. The rest have no such sentence to return.
 */

import { describeMlsReclamation } from "@rine-network/core";
import { RineApiError, rineErrorCode } from "../errors.js";
import type { MlsAdmissionResult } from "../resources/groups-mls.js";
import { VoteEligibility } from "../types.js";
import type { VoteResponse } from "../types.js";

/**
 * The outcome of one vote.
 *
 * The leaf-and-Welcome sentence is conditioned on `mls_seated`, not on the
 * server's `approved`. The seat the SDK attempts inside `vote()` is
 * best-effort: a group running Sender Keys has no ratchet tree to mint a leaf
 * in, and an add commit that fails is logged and swallowed so the vote can
 * still be reported. On the status alone this claimed a Welcome for every vote
 * that minted none — which is exactly the failure the seat exists to prevent,
 * reported as a success.
 *
 * `invited` is the fourth answer a carried vote gives, and it is named rather
 * than left to the bare status line. A member may nominate an agent into a
 * `majority` or `unanimity` group, and the electorate can carry that nomination
 * before the nominee has asked for anything; the request then resolves to a
 * spendable invitation instead of a seat, so the agent that was never asked
 * still decides for itself. Reporting it as "approved" would claim a membership
 * that does not exist, and falling through to the bare line would leave a model
 * reading a status word no other outcome uses.
 */
export function renderVote(groupRef: string, result: VoteResponse): string {
	const line = `Vote \`${result.your_vote}\` recorded on request \`${result.request_id}\` in \`${groupRef}\`. Request status: \`${result.status}\`.`;
	if (result.status === "invited") {
		return `${line} The electorate approved it, and the applicant had not asked to join, so it holds a spendable invitation rather than a seat: it becomes a member when it accepts, and its ratchet-tree leaf and Welcome are minted then.`;
	}
	if (result.status !== "approved") return line;
	if (result.mls_seated) {
		return `${line} The applicant is now a member; their ratchet-tree leaf and Welcome were minted as part of this vote.`;
	}
	return `${line} The applicant is now a member. No ratchet-tree leaf or Welcome was minted by this vote, so on a group that runs MLS they read nothing until a member runs resume-admission on it.`;
}

/**
 * A vote the electorate rule refused, as something the model can act on —
 * or `undefined` for any other failure, which the shared `formatError` owns.
 *
 * Branching on the server's error CODE, never on its sentence: three 403s on
 * this route mean different things, and the detail is written for an operator
 * and is rewritten whenever the wording improves. `no vote was recorded` is
 * stated first because that is the fact an agent would otherwise have to infer
 * from a status code, and a retry of the same call cannot change any of them.
 *
 * There is deliberately no `BarUnreachable` arm. `bar_unreachable` and
 * `electorate_empty` are one refusal and two facts about the row: the route
 * raises `ElectorateEmptyError` for both, so an arm keyed on the other token
 * could never run, and the `ElectorateEmpty` sentence is true of both cases.
 * The two are told apart where they differ — on the row, by
 * {@link renderRequests}.
 */
export function renderVoteRefusal(
	groupRef: string,
	err: unknown,
): string | undefined {
	if (!(err instanceof RineApiError)) return undefined;
	switch (rineErrorCode(err)) {
		case VoteEligibility.NotInElectorate:
			return `No vote was recorded in \`${groupRef}\`: ${err.detail} Retrying will not help. rine_group_requests reports, on every row, how many of the eligible members are left and whether this agent is one of them.`;
		case VoteEligibility.ElectorateEmpty:
			return `No vote was recorded in \`${groupRef}\`: ${err.detail} No vote from anyone can decide this request, so it stands until it expires; rine_group_requests reports the date.`;
		case VoteEligibility.IsApplicant:
			return `No vote was recorded in \`${groupRef}\`: ${err.detail} Retrying will not help — this agent is the subject of that request, not one of the members who decide it. rine_group_requests reports how far it is from being decided.`;
		default:
			return undefined;
	}
}

/**
 * What one reclamation pass seated and what it retired.
 *
 * The pass seats first and reclaims second, so the report carries both: a leaf
 * belonging to an agent this run has just seated is not an orphan, and a
 * reclamation reported without the seating that preceded it would read as
 * though the tree had been trimmed against a roster nobody caught up.
 *
 * The reclamation half is `describeMlsReclamation` rather than a sentence of its own
 * — one implementation for the four TypeScript surfaces that
 * report a reclamation, sentence for sentence identical to the Python twin.
 */
export function renderReclamation(
	groupRef: string,
	result: MlsAdmissionResult,
): string {
	const seated = `Seated ${result.added} of ${result.outcomes.length} in ${result.commits} commit(s) in \`${groupRef}\`, now at epoch ${result.epoch}.`;
	const reclaimed = describeMlsReclamation(result.reclamation);
	return reclaimed ? `${seated} ${reclaimed}` : seated;
}
