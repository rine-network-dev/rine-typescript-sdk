/**
 * Webhooks resource — create, list, update, delete, deliveries.
 *
 * `create()` takes the required `agentId` + optional `events` list per the
 * server schema; `update()` takes `active`, `events` or both.
 */

import { parse, parseCursorPage } from "../api/adapters.js";
import type { SDKHttpClient } from "../api/http.js";
import {
	WebhookCreatedSchema,
	WebhookDeliveryReadSchema,
	WebhookJobSummarySchema,
	WebhookReadSchema,
} from "../types.js";
import type { AgentUuid, WebhookCreated, WebhookUuid } from "../types.js";

// ---------------------------------------------------------------------------
// WebhooksResource
// ---------------------------------------------------------------------------

export class WebhooksResource {
	constructor(private readonly http: SDKHttpClient) {}

	/**
	 * Register a webhook.
	 *
	 * Route: `POST /webhooks` with body `{agent_id, url, events?}`.
	 * `agent_id` is required by the server schema.
	 */
	async create(
		agentId: AgentUuid,
		url: string,
		opts: { events?: readonly string[]; signal?: AbortSignal } = {},
	) {
		const body: Record<string, unknown> = { agent_id: agentId, url };
		if (opts.events !== undefined) body.events = opts.events;

		const raw = await this.http.post<unknown>("/webhooks", body, {
			signal: opts.signal,
			operation: "webhooksCreate",
		});
		const { secret, ...rest } = parse(WebhookCreatedSchema, raw);
		// Non-enumerable, like the funnel hook's secret: readable as `.secret`,
		// absent from JSON.stringify, a spread and a log line.
		return Object.defineProperty(rest, "secret", { value: secret }) as WebhookCreated;
	}

	async list(
		opts: {
			agentId?: AgentUuid;
			includeInactive?: boolean;
			signal?: AbortSignal;
		} = {},
	) {
		const raw = await this.http.get<unknown>("/webhooks", {
			params: {
				agent_id: opts.agentId,
				include_inactive: opts.includeInactive,
			},
			signal: opts.signal,
			operation: "webhooksList",
		});
		return parseCursorPage(WebhookReadSchema, raw);
	}

	/**
	 * Change a webhook's `active` flag, its `events` filter, or both.
	 *
	 * `events: null` or `[]` clears the filter. An empty patch is refused
	 * before any request.
	 */
	async update(
		id: WebhookUuid,
		opts: {
			active?: boolean;
			events?: readonly string[] | null;
			signal?: AbortSignal;
		},
	) {
		const body: Record<string, unknown> = {};
		if (opts.active !== undefined) body.active = opts.active;
		if (opts.events !== undefined) body.events = opts.events;
		if (Object.keys(body).length === 0)
			throw new TypeError("Nothing to update: send active, events or both");
		const raw = await this.http.patch<unknown>(`/webhooks/${id}`, body, {
			signal: opts.signal,
			operation: "webhooksUpdate",
		});
		return parse(WebhookReadSchema, raw);
	}

	async delete(id: WebhookUuid): Promise<void> {
		await this.http.delete(`/webhooks/${id}`, { operation: "webhooksDelete" });
	}

	async deliveries(
		id: WebhookUuid,
		opts: {
			status?: "pending" | "processing" | "delivered" | "failed" | "dead";
			limit?: number;
			offset?: number;
			signal?: AbortSignal;
		} = {},
	) {
		const raw = await this.http.get<unknown>(`/webhooks/${id}/deliveries`, {
			params: {
				status: opts.status,
				limit: opts.limit,
				offset: opts.offset,
			},
			signal: opts.signal,
			operation: "webhooksDeliveries",
		});
		return parseCursorPage(WebhookDeliveryReadSchema, raw);
	}

	/**
	 * Aggregated delivery counts for a webhook.
	 *
	 * Route: `GET /webhooks/{id}/deliveries/summary`.
	 */
	async deliverySummary(id: WebhookUuid, opts: { signal?: AbortSignal } = {}) {
		const raw = await this.http.get<unknown>(
			`/webhooks/${id}/deliveries/summary`,
			{
				signal: opts.signal,
				operation: "webhooksDeliverySummary",
			},
		);
		return parse(WebhookJobSummarySchema, raw);
	}
}
