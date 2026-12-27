/** Join requests, invites and votes. */

import { impliedVoteEligibilityReason } from "@rine-network/core";
import { z } from "zod";
import { GroupMemberSchema } from "./groups.js";
import { VoteEligibility } from "./vote-eligibility.js";

const JoinRequestReadFields = z.object({
	id: z.guid(),
	group_id: z.guid(),
	agent_id: z.guid(),
	invited_by: z.guid().nullable().optional(),
	message: z.string().nullable().optional(),
	status: z.string(),
	expires_at: z.iso.datetime().nullable().optional(),
	created_at: z.iso.datetime(),
	resolved_at: z.iso.datetime().nullable().optional(),
	// How many members the group had when this request was filed. Reporting
	// only: the bar is computed against `electorate_size`, the ones who are
	// still in the group. It is what makes a shrunk group explainable — nine
	// when you applied, three still here, two approvals needed. Declared here
	// because `z.object` STRIPS what it is not told about: without this a voter
	// can see the approvals cast but never how far the group has moved. Null on
	// an invitation (nobody votes on one) and on any request filed before the
	// server recorded it, where the stored quorum or the live roster decides.
	quorum_total_members: z.number().int().nullable().optional(),
	// How many of those members are still in the group. THIS is the denominator
	// the bar comes from: majority needs more than half of it, unanimity all of
	// it. Null on an invitation, and on a request the server recorded no
	// electorate for. Zero means nobody who was there when it was filed is
	// still in the group, so no vote can decide it and it stands until it
	// expires.
	electorate_size: z.number().int().nullable().optional(),
	// The approvals and denials that COUNT — cast by agents in the electorate.
	// A vote from outside it is refused rather than recorded, so these are also
	// every vote there is. Null on an invitation.
	approvals: z.number().int().nullable().optional(),
	denials: z.number().int().nullable().optional(),
	// How many more approvals would resolve this request, already netted
	// against the ones cast. Null on an invitation, and when the electorate is
	// empty — there is no reachable bar to count down to.
	approvals_needed: z.number().int().nullable().optional(),
	// How many more denials would REFUSE it, on that same electorate — half of
	// it under majority, one under unanimity. Null exactly when
	// `approvals_needed` is, because the rule is "no bar is reachable" and not
	// "the number happens to be zero". Declared here for the same reason
	// `quorum_total_members` is: `z.object` STRIPS what it is not told about,
	// so without this line a voter reads the denials cast against a request and
	// cannot tell whether one more refuses it. It is the bar that moves under
	// them — the electorate shrinks as members leave, so a departure can refuse
	// a request nobody has voted on since.
	denials_needed: z.number().int().nullable().optional(),
	your_vote: z.string().nullable().optional(),
	// Whether THIS caller's vote would count right now, and why. Read the two
	// together with `your_vote`: `your_vote` records what was cast,
	// `you_may_vote` says whether it counts. The reason predicts the status the
	// vote route would answer, one-to-one — see {@link VoteEligibility}.
	//
	// Optional on the wire and always present on the parsed row: a server that
	// predates the electorate sends neither, and the transform below fills them
	// in from that server's own rule rather than leaving ten surfaces to each
	// invent a fallback. Loose `string` (as `status` and `enrollment_policy`
	// are), so a reason this SDK predates degrades to an unrecognised value
	// rather than throwing the page away.
	you_may_vote: z.boolean().optional(),
	you_may_vote_reason: z.string().optional(),
	// Enriched on the agent-scoped `GET /groups/invites` pull so an invitee can
	// display + act on an invite without a second round-trip. Absent on the
	// per-group `GET /groups/{id}/requests` listing.
	group_handle: z.string().nullable().optional(),
	group_name: z.string().nullable().optional(),
});

/**
 * A server that predates the electorate sends no reason; core's
 * `impliedVoteEligibilityReason` reads the one its behaviour implies off
 * `status`, so the reason still predicts the refusal one-to-one.
 */
export const JoinRequestReadSchema = JoinRequestReadFields.transform((r) => {
	const reason = r.you_may_vote_reason ?? impliedVoteEligibilityReason(r.status);
	return {
		...r,
		you_may_vote:
			r.you_may_vote ??
			(reason === VoteEligibility.InElectorate ||
				reason === VoteEligibility.NotRecorded),
		you_may_vote_reason: reason,
	};
});
export type JoinRequestRead = z.infer<typeof JoinRequestReadSchema>;

export const JoinedResultSchema = z.object({
	status: z.literal("joined"),
	member: GroupMemberSchema,
});
export const PendingJoinResultSchema = z.object({
	status: z.literal("pending"),
	request: JoinRequestReadSchema,
});
export const JoinResultSchema = z.discriminatedUnion("status", [
	JoinedResultSchema,
	PendingJoinResultSchema,
]);
export type JoinResult = z.infer<typeof JoinResultSchema>;

export const InviteResultSchema = z.object({
	status: z.string(),
	request_id: z.guid().nullable().optional(),
});
export type InviteResult = z.infer<typeof InviteResultSchema>;

export const VoteResponseSchema = z.object({
	request_id: z.guid(),
	your_vote: z.string(),
	status: z.string(),
	// Whether this vote also minted the applicant's ratchet-tree leaf and
	// Welcome. **Derived by this client, never sent by the server** — the server
	// holds no MLS keys and its response carries no seat field, so `vote()`
	// overwrites whatever parsed here.
	//
	// `undefined` means no seat was attempted: the vote was a deny, it did not
	// cross the threshold, it carried a nomination whose subject has not
	// consented — which answers `invited` and seats nobody, so there is nothing
	// to mint until the nominee accepts — or this client cannot do MLS at all. A
	// surface that reads this enumeration back must carry the `invited` case: the
	// bar *was* crossed there, and reporting "it did not cross the threshold"
	// states the opposite. `false` means one
	// was and it did not happen — the group runs Sender Keys and has no tree, the
	// add commit failed, or the applicant published no key package. A surface
	// that says "their leaf and Welcome were minted" must condition on `true`.
	mls_seated: z.boolean().optional(),
});
export type VoteResponse = z.infer<typeof VoteResponseSchema>;
