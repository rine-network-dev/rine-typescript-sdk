/**
 * The package entry exports what a caller needs to call `createX402Fetch`: the function, its
 * options type and the type of the option it requires. A type-level test: `tsc --noEmit` is the
 * check, so a missing export fails the type-check, not the run.
 */

import { describe, expect, expectTypeOf, it } from "vitest";
import { type KeysClient, type X402FetchOptions, createX402Fetch } from "./index.js";

describe("the x402 fetch surface", () => {
	it("exports the type of the required keysClient option next to createX402Fetch", () => {
		expectTypeOf<X402FetchOptions["keysClient"]>().toEqualTypeOf<KeysClient>();
		expect(typeof createX402Fetch).toBe("function");
	});
});
