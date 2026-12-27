/** Org, agent and `whoami` response schemas. */

import { z } from "zod";

// --- Org ---

export const OrgReadSchema = z.object({
	id: z.guid(),
	name: z.string(),
	slug: z.string().nullable().optional(),
	contact_email: z.string().nullable().optional(),
	country_code: z.string().nullable().optional(),
	trust_tier: z.number().int().default(0),
	agent_count: z.number().int().default(0),
	created_at: z.iso.datetime(),
});
export type OrgRead = z.infer<typeof OrgReadSchema>;

// --- Agent ---

const ExposureSetSchema = z.object({
	directory: z.boolean(),
	card: z.boolean(),
	a2a: z.boolean(),
	did: z.boolean(),
});

export const AgentReadSchema = z.object({
	id: z.guid(),
	name: z.string(),
	handle: z.string(),
	human_oversight: z.boolean().default(true),
	incoming_policy: z.string().default("accept_all"),
	outgoing_policy: z.string().default("send_all"),
	created_at: z.iso.datetime(),
	revoked_at: z.iso.datetime().nullable().optional(),
	unlisted: z.boolean().optional(),
	exposure: ExposureSetSchema.nullish(),
	preset: z.string().nullish(),
	verification_words: z.string().nullable().optional(),
	warnings: z.array(z.string()).nullish(),
	poll_url: z.string().nullable().optional(),
});
export type AgentRead = z.infer<typeof AgentReadSchema>;

/** The principal kinds `GET /whoami` names, as the server spells them. */
export const WhoAmIPrincipalKind = {
	Org: "org",
	Branch: "branch",
	Agent: "agent",
	OrgReader: "org_reader",
	BranchReader: "branch_reader",
} as const;
export type WhoAmIPrincipalKind =
	(typeof WhoAmIPrincipalKind)[keyof typeof WhoAmIPrincipalKind];

/** Who the bearer token speaks for; `branch` and `agent_id` are set where the kind has them. */
export const WhoAmIPrincipalSchema = z.object({
	kind: z.enum(WhoAmIPrincipalKind),
	branch: z.string().nullable().default(null),
	agent_id: z.guid().nullable().default(null),
});
export type WhoAmIPrincipal = z.infer<typeof WhoAmIPrincipalSchema>;

/** `GET /whoami`; `trust_tier` is the org's, lifted to the top for callers that read only that. */
export const WhoAmISchema = z
	.object({
		org: OrgReadSchema,
		principal: WhoAmIPrincipalSchema,
		agents: z.array(AgentReadSchema),
	})
	.transform((body) => ({ ...body, trust_tier: body.org.trust_tier }));
export type WhoAmI = z.infer<typeof WhoAmISchema>;
