/**
 * The data plane behind `client.funnel.serve`: hands rine-core's `runRelay` the
 * SDK's token mint, the caller's abort signal and event sink, and every network
 * seam. The relay itself lives in rine-core (the CLI's `rine relay` runs the
 * same loop).
 */

import { resolve4 } from "node:dns/promises";
import * as core from "@rine-network/core";
import type { RelayEvent, RelayRunResult } from "@rine-network/core";
import type { SDKHttpClient } from "../api/http.js";
import { ConfigError } from "../errors.js";
import type { AgentUuid } from "../types.js";

export interface ServeOptions {
	/** Hook name to receive for. Default `"default"`. */
	hook?: string;
	/** Local TLS listener port; `0` lets the OS pick one. Default `8443`. */
	port?: number;
	/** The HMAC secret that verifies inbound requests. Default: the hook's stored secret. */
	secret?: string;
	/** Use the Let's Encrypt staging CA. */
	staging?: boolean;
	/** Aborting stops the relay and resolves `{reason: "stopped"}`. */
	signal?: AbortSignal;
	/**
	 * Receives the relay's lifecycle and per-request events; never a body or the secret.
	 * A `reconnect_error` carries the failure's message as a string, without stack or cause.
	 * An observer only: a throw or a rejection from it never reaches the relay.
	 */
	onEvent?: (event: RelayEvent) => void | Promise<void>;
}

/** Why `serve` returned: the caller aborted it, or the binding was revoked (the broker rejected it, or its hook was deleted). */
export type ServeResult = RelayRunResult;

const DEFAULT_PORT = 8443;

/** Hands the caller's sink events whose reconnect errors are a message only. */
function redactEvents(
	onEvent: ServeOptions["onEvent"],
): (event: RelayEvent) => void | Promise<void> {
	return (event) => {
		if (event.type !== "reconnect_error") return onEvent?.(event);
		const { error } = event;
		return onEvent?.({ ...event, error: error instanceof Error ? error.message : "unknown error" });
	};
}

export async function serveRelay(
	http: SDKHttpClient,
	agentId: AgentUuid,
	hook: string,
	opts: ServeOptions,
): Promise<ServeResult> {
	const configDir = http.configDir;
	const port = core.parsePort(String(opts.port ?? DEFAULT_PORT));
	if (!core.agentKeysExist(configDir, agentId)) {
		throw new ConfigError(core.missingKeysMessage(configDir, agentId));
	}
	return core.runRelay({
		configDir,
		agentId,
		client: http.getCoreHttpClient({ signal: opts.signal }),
		hookName: hook,
		port,
		// A missing or blank secret is refused by `runRelay` (`EmptyHookSecretError`).
		secret: opts.secret ?? core.loadHookSecret(configDir, agentId, hook),
		staging: opts.staging,
		signal: opts.signal,
		onEvent: redactEvents(opts.onEvent),
		mintToken: http.agentTokenMint(agentId),
		seams: core.relaySeams(core, resolve4),
	});
}
