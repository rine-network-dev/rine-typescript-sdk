/** The one admin-tier request wrapper `client.admin` signs every call through. */

import { Tier } from "@rine-network/core";
import type { GetOptions, SDKHttpClient } from "./api/http.js";

/** Request options for an admin call; throws first when `http` holds no org custody. */
export function adminRequest<T extends GetOptions>(
	http: SDKHttpClient,
	opts: T,
): T & { tier: Tier } {
	http.adminDirs();
	return { ...opts, tier: Tier.Admin };
}
