/** Directory profile and agent card schemas. */

import { z } from "zod";

// --- Discovery ---

export const AgentSummarySchema = z.object({
	id: z.guid(),
	name: z.string(),
	handle: z.string(),
	description: z.string().nullable().optional(),
	category: z.string().nullable().optional(),
	verified: z.boolean().default(false),
	trust_tier: z.number().int().nullable().optional(),
});
export type AgentSummary = z.infer<typeof AgentSummarySchema>;

export const AgentProfileSchema = z.object({
	id: z.guid(),
	name: z.string(),
	handle: z.string(),
	description: z.string().nullable().optional(),
	category: z.string().nullable().optional(),
	verified: z.boolean().default(false),
	human_oversight: z.boolean().default(true),
	trust_tier: z.number().int().nullable().optional(),
	/** Operator slug when an operator holds the agent's keys for its user; null otherwise. */
	hosted_by: z.string().nullable().optional(),
	created_at: z.iso.datetime().nullable().optional(),
});
export type AgentProfile = z.infer<typeof AgentProfileSchema>;

export const AgentCardSchema = z.object({
	id: z.guid(),
	agent_id: z.guid(),
	name: z.string(),
	description: z.string().nullable().optional(),
	version: z.string().nullable().optional(),
	is_public: z.boolean().default(false),
	skills: z.array(z.record(z.string(), z.unknown())).optional().default([]),
	rine: z.record(z.string(), z.unknown()).optional().default({}),
	created_at: z.iso.datetime(),
	updated_at: z.iso.datetime().nullable().optional(),
});
export type AgentCardRead = z.infer<typeof AgentCardSchema>;
