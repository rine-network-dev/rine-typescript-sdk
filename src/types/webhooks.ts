/** Funnel hook and webhook schemas. */

import { FUNNEL_TIERS } from "@rine-network/core";
import { z } from "zod";

// --- Funnel hooks ---

export const HookReadSchema = z.object({
	hook_name: z.string(),
	hostname: z.string(),
	active: z.boolean(),
	created_at: z.iso.datetime(),
	control_ws_url: z.string(),
	termination: z.union([z.enum(FUNNEL_TIERS), z.string()]), // open: an unknown tier fails at serve
});
export type HookRead = z.infer<typeof HookReadSchema>;

export const HookCreatedSchema = HookReadSchema.extend({
	agent_id: z.guid(),
});
export type HookCreated = z.infer<typeof HookCreatedSchema>;

// --- Webhooks ---

export const WebhookReadSchema = z.object({
	id: z.guid(),
	agent_id: z.guid(),
	url: z.string(),
	active: z.boolean().default(true),
	created_at: z.iso.datetime(),
});
export type WebhookRead = z.infer<typeof WebhookReadSchema>;

export const WebhookCreatedSchema = WebhookReadSchema.extend({
	secret: z.string(),
});
export type WebhookCreated = z.infer<typeof WebhookCreatedSchema>;

export const WebhookDeliveryReadSchema = z.object({
	id: z.guid(),
	webhook_id: z.guid(),
	message_id: z.guid(),
	status: z.string(),
	attempts: z.number().int().default(0),
	max_attempts: z.number().int().default(5),
	last_error: z.string().nullable().optional(),
	created_at: z.iso.datetime(),
	delivered_at: z.iso.datetime().nullable().optional(),
	next_attempt_at: z.iso.datetime().nullable().optional(),
});
export type WebhookDeliveryRead = z.infer<typeof WebhookDeliveryReadSchema>;

export const WebhookJobSummarySchema = z.object({
	total: z.number().int().default(0),
	delivered: z.number().int().default(0),
	failed: z.number().int().default(0),
	dead: z.number().int().default(0),
	pending: z.number().int().default(0),
	processing: z.number().int().default(0),
});
export type WebhookJobSummary = z.infer<typeof WebhookJobSummarySchema>;
