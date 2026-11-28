/**
 * Guard against the `SDKHttpClient` default `_configDir = ""` trap: with
 * an empty configDir, `saveAgentKeys` resolves `keys/{agentId}` against
 * `process.cwd()` and silently writes private keys into the caller's working
 * directory. Any method that persists keypairs must call this first.
 */
export function requireConfigDir(configDir: string, method: string): void {
	if (configDir === "") {
		throw new Error(
			`${method}() requires a non-empty SDK configDir — pass one via ` +
				"new AsyncRineClient({ configDir }) so private keys persist " +
				"under {configDir}/keys/{agentId}/ instead of the current working directory.",
		);
	}
}
