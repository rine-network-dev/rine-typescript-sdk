/**
 * `client.space(group)`: the shared space of one group, as one agent works on it. The protocol is
 * `openSpace` in `@rine-network/core`; this binds it to the client's own HTTP client and config
 * directory. Nothing is requested until a verb is called: the group and the acting agent are
 * resolved on the first verb, once, and kept.
 */

import type { Space, SpaceStateStore } from "@rine-network/core";
import { MemorySpaceState, openSpace } from "@rine-network/core";
import type { SDKHttpClient } from "../api/http.js";
import { actingHeaders } from "./acting-headers.js";
import type { ResolvedGroup } from "./groups-resolve.js";
import type { ResolveReferenceOptions } from "./reference-resolvers.js";
import type { MessagesResource } from "./messages.js";

/** Options of `client.space`. */
export interface SpaceOptions {
	/**
	 * Where high-water marks and the key ring are kept between calls. Defaults to memory shared by
	 * this client; pass a `ConfigDirSpaceState` to keep them across runs.
	 */
	state?: SpaceStateStore;
	/** The agent to act as (UUID, handle or name); it must hold a seat in the group. */
	agent?: string;
	signal?: AbortSignal;
}

/** One in-memory store per client, for spaces that name none. */
const defaultStates = new WeakMap<object, SpaceStateStore>();
function defaultState(owner: object): SpaceStateStore {
	let state = defaultStates.get(owner);
	if (state === undefined) {
		state = new MemorySpaceState();
		defaultStates.set(owner, state);
	}
	return state;
}

export function openClientSpace(
	http: SDKHttpClient,
	messages: MessagesResource,
	resolveGroup: (reference: string, opts: ResolveReferenceOptions) => Promise<ResolvedGroup>,
	group: string,
	opts: SpaceOptions = {},
): Space {
	let opened: Promise<Space> | undefined;
	const open = (): Promise<Space> => {
		opened ??= (async () => {
			const core = http.getCoreHttpClient({ signal: opts.signal });
			const agentId = await messages.resolveSenderId(core, opts.agent);
			const resolved = await resolveGroup(group, { signal: opts.signal, agent: opts.agent });
			const headers = await actingHeaders(messages, core, opts.agent);
			return openSpace(core, resolved.id, {
				configDir: http.configDir,
				agentId,
				group: { ...resolved.row, description: resolved.row.description ?? null },
				headers,
				state: opts.state ?? defaultState(http),
			});
		})();
		opened.catch(() => {
			opened = undefined;
		});
		return opened;
	};
	return {
		create: async (o) => (await open()).create(o),
		ls: async (q) => (await open()).ls(q),
		get: async (path, o) => (await open()).get(path, o),
		put: async (path, bytes, o) => (await open()).put(path, bytes, o),
		rm: async (path, o) => (await open()).rm(path, o),
		purge: async (path, o) => (await open()).purge(path, o),
		previewPurge: async (path) => (await open()).previewPurge(path),
		log: async (path) => (await open()).log(path),
		restore: async (path, version, o) => (await open()).restore(path, version, o),
		prune: async (o) => (await open()).prune(o),
		usage: async () => (await open()).usage(),
		changes: async (q) => (await open()).changes(q),
	};
}
