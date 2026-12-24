/**
 * `formatConnectorError(err, authFailed)` — turns any thrown SDK error into a
 * readable string for the LLM, never a stack trace. A connector's tools wrap
 * their one `await client.*` call in `try/catch → formatError` and RESOLVE
 * (never reject) for mapped errors; each connector's `formatError` is this
 * function with its own onboarding sentence for an authentication failure.
 *
 * Ordering matters: the SDK error classes form a hierarchy rooted at
 * `RineApiError` (e.g. `AuthenticationError extends RineApiError`), so this maps
 * MOST-SPECIFIC FIRST and lets `RineApiError` be the catch-all for API errors.
 *
 * There is no `MlsUnsupportedError` arm — MLS works; a genuine future MLS-op
 * failure surfaces as `CryptoError`/`RineApiError`, not a "can't do MLS"
 * message. A group handed to `sendAndWait` is an `UnsupportedTargetError`, which
 * the `rine_send_and_wait` tool answers with {@link GROUP_ON_WAIT_MESSAGE}
 * BEFORE it reaches this function.
 */

import {
	APIConnectionError,
	AuthenticationError,
	AuthorizationError,
	ConfigError,
	CryptoError,
	NotFoundError,
	RateLimitError,
	RineApiError,
	RineTimeoutError,
	SchemaValidationError,
	ValidationError,
} from "../errors.js";
import { groupNotFoundMessage, isGroupNotFound } from "./group-not-found.js";

/** The fixed reply for the group-on-`sendAndWait` case. */
export const GROUP_ON_WAIT_MESSAGE =
	"rine_send_and_wait is 1:1 only; use rine_send for groups.";

/**
 * Map a thrown error to the sentence a model reads. `authFailed` is the
 * connector's own answer to an authentication failure: how to onboard differs
 * per package, everything else is shared.
 */
export function formatConnectorError(err: unknown, authFailed: string): string {
	if (err instanceof AuthenticationError) {
		return authFailed;
	}
	if (err instanceof AuthorizationError) {
		return `Not authorised: ${err.detail}.`;
	}
	if (err instanceof NotFoundError) {
		if (isGroupNotFound(err.detail)) {
			return groupNotFoundMessage(err.detail);
		}
		return `Not found: ${err.detail}. Try rine_discover to find the right handle.`;
	}
	if (err instanceof RateLimitError) {
		const after = err.retryAfter ?? "a few";
		return `Rate-limited; retry after ${after}s.`;
	}
	// Both map to the same string, but read the right field: `ValidationError`
	// is a `RineApiError` (its `.message` carries a "422: …" status prefix, so
	// use `.detail`); `SchemaValidationError` is a `RineError` (use `.message`).
	if (err instanceof ValidationError) {
		return `Invalid input: ${err.detail}.`;
	}
	if (err instanceof SchemaValidationError) {
		return `Invalid input: ${err.message}.`;
	}
	if (err instanceof RineTimeoutError) {
		return "Request timed out; try again or raise the timeout.";
	}
	if (err instanceof ConfigError) {
		return String(err.message);
	}
	if (err instanceof CryptoError) {
		return `Encryption error: ${err.message} (check your agent keys are on disk).`;
	}
	if (err instanceof APIConnectionError) {
		return `Could not reach rine: ${err.message}.`;
	}
	// Catch-all for any other API error (5xx, 409, …). Must come AFTER the
	// specific subclasses above since they all extend `RineApiError`.
	if (err instanceof RineApiError) {
		return `${err.status}: ${err.detail}`;
	}
	// A plain `Error`, and the arm the SDK's own handle resolution lands in — so
	// this, not the `NotFoundError` branch above, is what a mistyped group handle
	// on `rine_send` reaches. Everything else stringifies as before.
	const message = String(messageOf(err));
	if (isGroupNotFound(message)) {
		return groupNotFoundMessage(message);
	}
	return message;
}

function messageOf(err: unknown): string {
	if (err instanceof Error) return err.message;
	return String(err ?? "unknown error");
}
