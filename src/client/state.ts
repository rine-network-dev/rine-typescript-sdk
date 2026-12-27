/** What every part of {@link AsyncRineClient} works on: the connection and its resources. */

import { AdminClient } from "../admin.js";
import { SDKHttpClient } from "../api/http.js";
import type { RineMiddleware } from "../api/middleware.js";
import type { AsyncRineClient } from "../client.js";
import { AgentHandleCache } from "../resources/agent-handles.js";
import { DiscoveryResource } from "../resources/discovery.js";
import { FunnelResource } from "../resources/funnel.js";
import type { UnseatedHook } from "../resources/groups-mls-context.js";
import { GroupsResource } from "../resources/groups.js";
import { IdentityResource } from "../resources/identity.js";
import { MessagesResource } from "../resources/messages.js";
import { PollingResource } from "../resources/polling.js";
import { StreamsResource } from "../resources/streams.js";
import { WebhooksResource } from "../resources/webhooks.js";

export interface RineClientOptions {
	/** Runtime config directory: profiles, agent keys, token cache. */
	configDir?: string;
	/**
	 * Owner directory holding `root.key` (default `$RINE_OWNER_DIR`, else
	 * `~/.config/rine-owner`). A client whose owner directory has a root acts as the org.
	 */
	ownerDir?: string;
	/**
	 * Act only as the agent whose leaf keys the config directory holds: the owner directory is
	 * never read, so a `root.key` on the host cannot make this client act as the
	 * org. Combined with `ownerDir` it throws a `ConfigError`.
	 */
	agentOnly?: boolean;
	/** Profile to act as (default `default`). */
	profile?: string;
	apiUrl?: string;
	/** Agent handle or UUID, sent as `X-Rine-Agent` verbatim (no bare names). */
	agent?: string;
	/** Request timeout in ms. Default: 30_000. */
	timeout?: number;
	/** Max retries on 429. Default: 2. */
	maxRetries?: number;
	/** Global AbortSignal for all requests. */
	signal?: AbortSignal;
	/**
	 * User middleware chain. Composed once at construction and wrapped
	 * around every SDK HTTP call. The first element is the outermost
	 * layer — `[logging, retry]` logs before retrying.
	 *
	 * Scope boundary: middleware does NOT wrap SSE streams (`client.stream`,
	 * `client.messages`) or crypto-path HTTP calls.
	 */
	middleware?: readonly RineMiddleware[];
	/**
	 * Called, instead of the `console.warn` it replaces, when an MLS admission
	 * leaves agents without a leaf: `groups.create` with `members` and an invite
	 * both report it. A host that seats those agents itself (an invitee that
	 * joins in the next step takes its own leaf) shows the notice only if someone
	 * is still unseated.
	 */
	onMlsUnseated?: UnseatedHook;
}

export class ClientState {
	/** @internal */
	protected readonly http: SDKHttpClient;
	/** @internal */
	protected readonly _signal?: AbortSignal;

	// Sub-resources. The `messages` slot is reserved for the public iterator
	// method on the public surface; the underlying resource is stashed
	// privately so `send` / `inbox` / `read` / `reply` / `sendAndWait` can
	// delegate without shadowing the iterator method name.
	/** @internal */
	protected readonly messagingResource: MessagesResource;
	readonly streams: StreamsResource;
	readonly polling: PollingResource;
	readonly groups: GroupsResource;
	readonly webhooks: WebhooksResource;
	/** Funnel hooks (agent-scoped) and the relay that serves them. */
	readonly funnel: FunnelResource;
	readonly discovery: DiscoveryResource;
	readonly identity: IdentityResource;
	/** Operations that act as the org or a branch: agents, org lifecycle, recovery. */
	readonly admin: AdminClient;

	// Not `readonly`: `withOptions` hands its own cache to the client it derives,
	// which is the whole reason one exists (see `agentHandles`).
	/** @internal */
	protected handleCache: AgentHandleCache;

	constructor(opts: RineClientOptions = {}) {
		this.http = new SDKHttpClient({
			configDir: opts.configDir,
			ownerDir: opts.ownerDir,
			agentOnly: opts.agentOnly,
			profile: opts.profile,
			apiUrl: opts.apiUrl,
			agent: opts.agent,
			timeout: opts.timeout,
			maxRetries: opts.maxRetries,
			middleware: opts.middleware,
		});
		this._signal = opts.signal;

		// Initialise sub-resources
		this.messagingResource = new MessagesResource(this.http);
		this.streams = new StreamsResource(this.http);
		this.polling = new PollingResource(this.http);
		this.groups = new GroupsResource(this.http, this.messagingResource, opts.onMlsUnseated);
		this.webhooks = new WebhooksResource(this.http);
		this.funnel = new FunnelResource(this.http);
		this.discovery = new DiscoveryResource(this.http);
		this.identity = new IdentityResource(this.http);
		this.admin = new AdminClient(this.http, this.identity);
		this.handleCache = new AgentHandleCache(() => this.identity.listAgents());
	}

	/** @internal A call's own signal, else this client's. */
	protected withSignalOf<O extends { signal?: AbortSignal }>(opts: O): O {
		const signal = opts.signal ?? this._signal;
		return signal === undefined ? opts : { ...opts, signal };
	}
}
