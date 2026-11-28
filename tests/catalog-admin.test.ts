/**
 * The operation catalog and `client.admin` agree: every admin operation the catalog gives an
 * SDK name exists on `AdminClient`, every public `AdminClient` method is one of them, and the
 * client carries none of those names at the top level.
 */

import { OpTier, listOperations } from "@rine-network/core";
import { describe, expect, it } from "vitest";
import { AdminClient } from "../src/admin.js";
import { AsyncRineClient } from "../src/client.js";

/** Non-public helpers of `AdminClient`; TypeScript `private` still leaves them on the prototype. */
const PRIVATE_HELPERS = new Set(["constructor", "admin", "getOrgId"]);

/** Top-level admin names kept on the client as deprecated delegations. None remain. */
const DEPRECATED_TOP_LEVEL_ADMIN = new Set<string>();

const adminOps = listOperations().filter((op) => op.tier === OpTier.Admin);
const catalogNames = new Set(
	adminOps.flatMap((op) => (op.sdkAdmin ? [op.sdkAdmin.ts] : [])),
);

/** Reads descriptors, so an accessor (`apiUrl`, `configDir`) is never invoked on a bare prototype. */
const methodsOf = (proto: object) =>
	Object.entries(Object.getOwnPropertyDescriptors(proto))
		.filter(([, descriptor]) => typeof descriptor.value === "function")
		.map(([name]) => name);

describe("catalog and AdminClient", () => {
	it("gives every public AdminClient method an admin-tier operation", () => {
		const methods = methodsOf(AdminClient.prototype).filter(
			(n) => !PRIVATE_HELPERS.has(n),
		);
		expect(methods.filter((name) => !catalogNames.has(name))).toEqual([]);
	});

	it("puts every admin operation that has an SDK name on AdminClient", () => {
		const missing = [...catalogNames].filter(
			(name) =>
				typeof AdminClient.prototype[name as keyof AdminClient] !== "function",
		);
		expect(missing).toEqual([]);
	});

	it("keeps the admin names off the client except the listed delegations", () => {
		const onClient = methodsOf(AsyncRineClient.prototype).filter((name) =>
			catalogNames.has(name),
		);
		expect(new Set(onClient)).toEqual(DEPRECATED_TOP_LEVEL_ADMIN);
	});
});
