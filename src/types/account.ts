/** Quota, poll-token and erasure schemas. */

import { z } from "zod";

// --- Quotas ---

export const QuotaEntrySchema = z.object({
	limit: z.number().nullable(),
	// `used` is omitted for per-resource quotas (e.g. max_webhooks_per_agent)
	// where a single org-level aggregate doesn't make sense.
	used: z.number().nullable().optional(),
});
export type QuotaEntry = z.infer<typeof QuotaEntrySchema>;

export const OrgQuotasSchema = z.object({
	tier: z.number().int(),
	quotas: z.record(z.string(), QuotaEntrySchema),
});
export type OrgQuotas = z.infer<typeof OrgQuotasSchema>;

// --- Poll Tokens ---

export const PollTokenResponseSchema = z.object({
	poll_url: z.string(),
});
export type PollTokenResponse = z.infer<typeof PollTokenResponseSchema>;

// --- Erasure (GDPR) ---

export const ErasureResultSchema = z.object({
	org_id: z.guid(),
	erased_at: z.iso.datetime(),
	messages_deleted: z.number().int(),
	agents_deleted: z.number().int(),
	conversations_deleted: z.number().int(),
	groups_deleted: z.number().int().default(0),
});
export type ErasureResult = z.infer<typeof ErasureResultSchema>;
