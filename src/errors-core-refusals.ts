/**
 * How `RineError` recognises the refusals `rine-core` mints on the SDK's
 * behalf.
 *
 * `MlsDowngradeError` and `MlsInitInFlightError` are thrown out of
 * `messages.send()` and are part of this SDK's contract, but they are declared
 * in `rine-core` because the CLI, the MCP server and this SDK all raise them
 * and one definition is the whole point. `rine-core` cannot extend `RineError`
 * without depending on the SDK, and re-declaring them here would restore the
 * duplication — so `RineError` widens its own `instanceof` instead, and the
 * mechanism lives here rather than inside a file that is otherwise a plain
 * list of error classes.
 *
 * 🔴 `GroupIdentityMismatchError` is the third, and it arrived by a different
 * road: the substitution check lives in `rine-core`'s UUID rung, which
 * `groups.resolveRef` resolves through, so this SDK once threw a core-minted
 * refusal that carried the same NAME as one of its own classes — and a
 * consumer catching `RineError` around `resolveRef` was catching nothing at
 * all. The SDK-local declaration is gone, `errors-classes` re-exports the core
 * class, and `groups.get` and `resolveRef` throw the same one, so
 * `instanceof GroupIdentityMismatchError` is true for both.
 * `isGroupIdentityMismatchError` remains the predicate for a consumer that
 * would rather not name the class, and it is the only thing that answers true
 * for a refusal crossing a package boundary the bundler duplicated.
 *
 * 🔴 `PrincipalRevokedError` is the one that exists twice: the SDK declares a
 * subclass of its `AuthenticationError`, and the operations the SDK delegates to
 * `rine-core` raise core's class, which cannot extend that one. A catch of
 * `RineError` holds for both, and `isPrincipalRevokedError` is the predicate
 * that answers true for either.
 *
 * 🔴 `EscrowGapError`, `OrgMismatchError`, `AgentIdMismatchError`,
 * `MlsDowngradeError`, `MlsInitInFlightError` and `PhraseError` (a recovery
 * phrase that does not read) have Python twins that are `CryptoError`s, and
 * `ProjectDirRefusedError`, `IdentityFileError`, `AdminTierUnavailableError` and
 * `HookSecretStoreError` (with its two subclasses) have Python twins that are
 * `ConfigError`s; `RelayFatalError` and its subclasses, which `client.funnel.serve`
 * raises, are `ConfigError`s here because a retry cannot fix them. The one table
 * below gives each row the parent its twin extends: a catch of `RineError`,
 * `CryptoError` or `ConfigError` holds on both stacks for the same refusals. The
 * rows after `PhraseError` carry no stable code, so they match on `instanceof` of
 * the core class.
 *
 * `GroupPostingRefusedError` is the sixth: a send into a group our org's rule
 * refuses is stopped here before anything is sealed, where it used to be the
 * server's 403, so a catch of `RineError` around `messages.send()` holds either way.
 *
 * 🔴 The base-only widening is what keeps this safe. `isRineErrorInstance`
 * answers true for a core-minted refusal when the class asked about IS
 * `RineError` (any row), `ConfigError` or `CryptoError` (only that parent's
 * rows), and never when it is any other subclass — otherwise
 * `err instanceof NotFoundError` would be true for a substitution, and
 * narrowing inside the hierarchy would stop meaning anything. A row is never
 * widened to a class outside it: an escrow gap is not a `ConfigError`.
 */

import {
	AdminTierUnavailableError,
	HookSecretStoreError,
	IdentityFileError,
	PhraseError,
	ProjectDirRefusedError,
	RelayFatalError,
	isAgentIdMismatchError,
	isEscrowGapError,
	isGroupIdentityMismatchError,
	isGroupPostingRefusedError,
	isMlsDowngradeError,
	isMlsInitInFlightError,
	isOrgMismatchError,
	isPrincipalRevokedError,
} from "@rine-network/core";

/**
 * The SDK class a core-minted refusal also answers `instanceof` for, besides
 * `RineError`: the parent its Python twin extends. A refusal whose Python twin
 * extends `RineError` itself has no entry in this set.
 */
export const SdkParent = {
	Config: "ConfigError",
	Crypto: "CryptoError",
} as const;
export type SdkParent = (typeof SdkParent)[keyof typeof SdkParent];

interface CoreRefusal {
	/** True for a refusal of this class: its stable code, or `instanceof` where it carries none. */
	readonly is: (value: unknown) => boolean;
	/** The one SDK class (besides `RineError`) it widens to; never any other. */
	readonly parent?: SdkParent;
}

/** Every refusal `rine-core` mints for this SDK, each with the one parent it widens to. */
const CORE_REFUSALS: readonly CoreRefusal[] = [
	{ is: isMlsInitInFlightError, parent: SdkParent.Crypto },
	{ is: isMlsDowngradeError, parent: SdkParent.Crypto },
	{ is: isEscrowGapError, parent: SdkParent.Crypto },
	{ is: isOrgMismatchError, parent: SdkParent.Crypto },
	{ is: isAgentIdMismatchError, parent: SdkParent.Crypto },
	{ is: isGroupPostingRefusedError },
	{ is: isGroupIdentityMismatchError },
	{ is: isPrincipalRevokedError },
	{ is: (value) => value instanceof PhraseError, parent: SdkParent.Crypto },
	{ is: (value) => value instanceof ProjectDirRefusedError, parent: SdkParent.Config },
	{ is: (value) => value instanceof IdentityFileError, parent: SdkParent.Config },
	{ is: (value) => value instanceof AdminTierUnavailableError, parent: SdkParent.Config },
	{ is: (value) => value instanceof HookSecretStoreError, parent: SdkParent.Config },
	{ is: (value) => value instanceof RelayFatalError, parent: SdkParent.Config },
];

/** Ordinary `instanceof` semantics: is `ctor.prototype` in `value`'s chain? */
function inheritsFrom(ctor: { prototype: object }, value: unknown): boolean {
	return (
		typeof value === "object" &&
		value !== null &&
		Object.prototype.isPrototypeOf.call(ctor.prototype, value)
	);
}

/**
 * Answer `value instanceof asked` for the `RineError` hierarchy.
 *
 * `asked` is the class the `instanceof` was written against, which is not
 * always `base`: the static that calls this is inherited by every subclass.
 * The `asked === base` guard is what keeps the widening on the base alone —
 * without it `err instanceof NotFoundError` would answer true for a group-send
 * refusal, and narrowing inside the hierarchy would stop meaning anything.
 *
 * `parent` names `base` when it is one of the two classes that widen to a row's
 * parent (`ConfigError`, `CryptoError`); `RineError` passes none and widens to
 * every row.
 */
export function isRineErrorInstance(
	base: { prototype: object },
	asked: { prototype: object },
	value: unknown,
	parent?: SdkParent,
): boolean {
	if (inheritsFrom(asked, value)) return true;
	if (asked !== base) return false;
	return CORE_REFUSALS.some(
		(row) => (parent === undefined || row.parent === parent) && row.is(value),
	);
}
