/**
 * The org-lifecycle half of `client.admin`: update, erase and export, with the
 * org id they address cached on the instance.
 */

import type { EraseOrgOptions, UpdateOrgPatch } from "./admin-types.js";
import { adminRequest } from "./admin-request.js";
import { parse } from "./api/adapters.js";
import type { SDKHttpClient } from "./api/http.js";
import type { IdentityResource } from "./resources/identity.js";
import { ErasureResultSchema, OrgReadSchema } from "./types.js";
import type { ErasureResult, OrgRead } from "./types.js";

export class OrgAdmin {
	/** Lazy-cached org id for the erase and export URL paths. */
	private cachedOrgId: string | null = null;

	constructor(
		private readonly http: SDKHttpClient,
		private readonly identity: IdentityResource,
	) {}

	/** Fetch the caller's org UUID, caching on the instance. */
	private async orgId(opts?: { signal?: AbortSignal }): Promise<string> {
		if (this.cachedOrgId) return this.cachedOrgId;
		const info = await this.identity.whoami(opts);
		this.cachedOrgId = info.org.id;
		return this.cachedOrgId;
	}

	async update(
		patch: UpdateOrgPatch,
		opts?: { signal?: AbortSignal },
	): Promise<OrgRead> {
		const body: Record<string, unknown> = {};
		if (patch.name !== undefined) body.name = patch.name;
		if (patch.contact_email !== undefined)
			body.contact_email = patch.contact_email;
		if (patch.country_code !== undefined)
			body.country_code = patch.country_code;
		if (patch.slug !== undefined) body.slug = patch.slug;
		const raw = await this.http.patch<unknown>(
			"/org",
			body,
			adminRequest(this.http, {
				signal: opts?.signal,
				operation: "updateOrg" as const,
			}),
		);
		const org = parse(OrgReadSchema, raw);
		// Warm the org-id cache so subsequent erase/export skip whoami.
		this.cachedOrgId = org.id;
		return org;
	}

	async erase(opts: EraseOrgOptions): Promise<ErasureResult> {
		if (opts.confirm !== true) {
			throw new TypeError(
				"eraseOrg() permanently destroys all data. " +
					"Pass { confirm: true } to proceed.",
			);
		}
		const del = adminRequest(this.http, {
			signal: opts.signal,
			operation: "eraseOrg" as const,
		});
		const orgId = await this.orgId({ signal: opts.signal });
		const raw = await this.http.delete<unknown>(`/orgs/${orgId}`, del);
		return parse(ErasureResultSchema, raw);
	}

	async export(opts?: { signal?: AbortSignal }): Promise<unknown[]> {
		const get = adminRequest(this.http, {
			signal: opts?.signal,
			extraHeaders: { Accept: "application/x-ndjson" },
			operation: "exportOrg" as const,
		});
		const orgId = await this.orgId(opts);
		const res = await this.http.get<unknown>(`/orgs/${orgId}/export`, get);
		// Server returns NDJSON — but the SDK HTTP layer auto-parses JSON.
		// If the response came back as an array, return it directly.
		if (Array.isArray(res)) return res;
		// If it came back as a string (raw NDJSON), parse line-by-line.
		if (typeof res === "string") {
			return res
				.split("\n")
				.filter((line) => line.trim().length > 0)
				.map((line) => JSON.parse(line) as unknown);
		}
		// Single object — wrap in array for consistent return type.
		return [res];
	}
}
