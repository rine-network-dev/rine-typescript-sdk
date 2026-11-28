/**
 * The funnel surface of the public barrel (`index.ts` re-exports this file):
 * the hook types and schemas, the `serve` types, and the refusals that
 * `client.funnel` can raise. `FunnelResource` stays off the barrel like every
 * other resource class; reach it through `client.funnel`.
 */

export type { ServeOptions, ServeResult } from "./resources/funnel-serve.js";
export type { HookCreateResult } from "./resources/funnel.js";
export { HookCreatedSchema, HookReadSchema } from "./types.js";
export type { HookCreated, HookRead } from "./types.js";
export {
	EmptyHookSecretError,
	FUNNEL_TIERS,
	HookCreateInProgressError,
	HookHostnameMismatchError,
	HookSecretPurgeError,
	HookSecretStoreError,
	RelayFatalError,
	UnsupportedTierError,
	UntrustedControlUrlError,
} from "@rine-network/core";
export type { FunnelTier, RelayEvent, RelayLifecycle } from "@rine-network/core";
