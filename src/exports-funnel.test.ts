/**
 * The package entry exports the funnel surface: the hook types and schemas a
 * caller of `client.funnel` reads, and every refusal it can catch by class.
 * `FunnelResource` stays off the entry, like every resource class.
 */

import { describe, expect, expectTypeOf, it } from "vitest";
import * as sdk from "./index.js";
import type { HookCreateResult, HookCreated, HookRead } from "./index.js";

describe("the funnel exports", () => {
	it.each([
		"RelayFatalError",
		"UnsupportedTierError",
		"EmptyHookSecretError",
		"UntrustedControlUrlError",
		"HookHostnameMismatchError",
		"HookSecretStoreError",
		"HookCreateInProgressError",
		"HookSecretPurgeError",
	])("exports_whenTheEntryIsImported_then_%s_is_a_class", (name) => {
		expect(typeof (sdk as Record<string, unknown>)[name]).toBe("function");
	});

	it("exports_whenTheEntryIsImported_then_the_hook_schemas_and_tiers_are_there", () => {
		expect(sdk.HookReadSchema.safeParse({}).success).toBe(false);
		expect(sdk.HookCreatedSchema.shape.agent_id).toBeDefined();
		expect(sdk.FUNNEL_TIERS).toEqual(["zero_trust", "shared_edge"]);
	});

	it("exports_whenTheEntryIsImported_then_FunnelResource_stays_off_it", () => {
		expect("FunnelResource" in sdk).toBe(false);
	});

	it("exports_whenTypesAreImported_then_create_returns_the_sdk_parsed_hook", () => {
		expectTypeOf<HookCreateResult["created"]>().toEqualTypeOf<HookCreated>();
		expectTypeOf<HookCreated>().toMatchTypeOf<HookRead>();
	});
});
