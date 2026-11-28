/**
 * Option and result types of the admin client (`client.admin`): the operations
 * that act as the org or a branch.
 */

import type { ExposureInput, VerifyIdentityResult } from "@rine-network/core";
import type { AgentRead } from "./types.js";

export interface CreateAgentOptions {
	/** The branch the agent is created under (default `main`). */
	branch?: string;
	human_oversight?: boolean;
	unlisted?: boolean;
	/** A preset or the four switches; sent only when set. Needs a server that has per-agent exposure. */
	exposure?: ExposureInput;
	signal?: AbortSignal;
	/**
	 * Prove control of a SPIFFE identity for the new agent immediately after
	 * creation (elevating the org to trust tier 2). Verification also runs
	 * automatically when a `svid` is supplied or a SPIFFE Workload API endpoint
	 * is detected. A verification failure never undoes agent creation — the
	 * error is surfaced on `CreateAgentResult.identityError` instead.
	 */
	verifyIdentity?: boolean;
	/** Caller-supplied SPIFFE JWT-SVID for the auto-verify step. */
	svid?: string;
}

export interface VerifyIdentityOptions {
	/**
	 * A caller-supplied SPIFFE JWT-SVID (compact JWS) whose `aud` matches the
	 * server-minted challenge audience. When absent and no SPIFFE Workload API
	 * endpoint is available, `SpiffeVerificationError` is thrown (never a silent
	 * no-op).
	 */
	svid?: string;
	/** Sink for human-readable diagnostics. */
	log?: (message: string) => void;
	signal?: AbortSignal;
}

/**
 * Result of {@link AdminClient.createAgent}: the created agent plus, when
 * verification ran, either the typed identity result or the failure message.
 * Verification failure never undoes creation.
 */
export type CreateAgentResult = AgentRead & {
	identity?: VerifyIdentityResult;
	identityError?: string;
};

export type UpdateAgentPatch = {
	human_oversight?: boolean;
	incoming_policy?: "accept_all" | "groups_only";
	outgoing_policy?: "send_all" | "groups_only";
	unlisted?: boolean;
};

export interface UpdateOrgPatch {
	name?: string;
	contact_email?: string;
	country_code?: string;
	slug?: string;
}

export interface EraseOrgOptions {
	confirm: boolean;
	signal?: AbortSignal;
}
