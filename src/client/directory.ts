/** Who is there: reference resolution, identity, agent cards, spend policy and discovery. */

import type { PolicyRead, RecipientTarget, Space } from "@rine-network/core";
import { republishMlsKeyPackages } from "../mls-republish.js";
import type { AgentHandleMap } from "../resources/agent-handles.js";
import type { DiscoverGroupsOptions, DiscoveryFilters } from "../resources/discovery.js";
import type { ResolvedGroup } from "../resources/groups-resolve.js";
import type { AgentCardInput } from "../resources/identity.js";
import {
	type JoinTarget,
	type ResolveReferenceOptions,
	resolveGroupForJoinReference,
	resolveGroupReference,
	resolveRecipientReference,
} from "../resources/reference-resolvers.js";
import { type SpaceOptions, openClientSpace } from "../resources/spaces.js";
import { readSpendPolicy } from "../resources/spend-policy.js";
import type { AgentUuid } from "../types.js";
import { ClientState } from "./state.js";

export class ClientDirectory extends ClientState {
	/**
	 * This org's agent ids resolved to handles, fetched at most once per client
	 * lifetime and never throwing.
	 *
	 * The rule every caller renders by — handle, else the id, else the surface's
	 * own "none seated" sentence — is stated once, on {@link AgentHandleMap} in
	 * `resources/agent-handles.ts`. Read it there before adding a fourth case.
	 *
	 * It exists for `member_agent_ids`: a group row reports which of *your*
	 * agents are seated as UUIDs, and a UUID is not something an operator or a
	 * model can act on. Resolution is client-side, against the org's own agent
	 * list, so it depends on no field the deployed server does not already send.
	 */
	agentHandles(): Promise<AgentHandleMap> {
		return this.handleCache.get();
	}

	// -------------------------------------------------------------------------
	// Reference resolution
	// -------------------------------------------------------------------------

	/**
	 * The group a handle (`#name@org`), bare name or UUID names, through the
	 * ladder every group verb resolves with. `groups.resolveRef` is the same call.
	 */
	resolveGroup(
		reference: string,
		opts: ResolveReferenceOptions = {},
	): Promise<ResolvedGroup> {
		return resolveGroupReference(
			this.http,
			this.messagingResource,
			reference,
			this.withSignalOf(opts),
		);
	}

	/** The group a join reference names: the ladder aimed outside the org. */
	resolveGroupForJoin(
		reference: string,
		opts: ResolveReferenceOptions = {},
	): Promise<JoinTarget> {
		return resolveGroupForJoinReference(
			this.http,
			this.messagingResource,
			reference,
			this.withSignalOf(opts),
		);
	}

	/**
	 * The shared space of a group, as one agent works on it; no request is made until a verb is
	 * called. The group is a UUID, handle or bare name; `opts.agent` must hold a seat in it.
	 */
	space(group: string, opts: SpaceOptions = {}): Space {
		const resolve = (ref: string, o: ResolveReferenceOptions) => this.resolveGroup(ref, o);
		return openClientSpace(this.http, this.messagingResource, resolve, group, opts);
	}

	/**
	 * What a `send()` recipient names and which namespace answered it, resolved
	 * the way `send` resolves it.
	 */
	resolveRecipient(
		to: string,
		opts: ResolveReferenceOptions = {},
	): Promise<RecipientTarget> {
		return resolveRecipientReference(
			this.http,
			this.messagingResource,
			to,
			this.withSignalOf(opts),
		);
	}

	// -------------------------------------------------------------------------
	// Identity
	// -------------------------------------------------------------------------

	/** Fetch the current org identity, agent list, and trust tier. */
	whoami() {
		return this.identity.whoami();
	}
	listAgents(opts?: { includeRevoked?: boolean }) {
		return this.identity.listAgents(opts);
	}
	getAgent(agentId: AgentUuid) {
		return this.identity.getAgent(agentId);
	}
	rotateKeys(agentId: AgentUuid) {
		return this.identity.rotateKeys(agentId);
	}
	/**
	 * Discard the agent's MLS KeyPackage pool and publish a fresh one: run it once
	 * when upgrading from a release whose KeyPackages the current core cannot read.
	 */
	republishMlsKeyPackages(agentId: AgentUuid, opts?: { signal?: AbortSignal }) {
		return republishMlsKeyPackages(this.http, agentId, opts);
	}
	getAgentCard(agentId: AgentUuid) {
		return this.identity.getAgentCard(agentId);
	}
	setAgentCard(agentId: AgentUuid, card: AgentCardInput) {
		return this.identity.setAgentCard(agentId, card);
	}
	deleteAgentCard(agentId: AgentUuid): Promise<void> {
		return this.identity.deleteAgentCard(agentId);
	}
	regeneratePollToken(agentId: AgentUuid) {
		return this.identity.regeneratePollToken(agentId);
	}
	revokePollToken(agentId: AgentUuid): Promise<void> {
		return this.identity.revokePollToken(agentId);
	}

	/**
	 * An agent's spend policy and how far to trust it. A policy that cannot be
	 * trusted reads as "confirm every payment", never as a refusal of its caps;
	 * `RINE_SPEND_POLICY=signed` makes an unsigned one untrusted.
	 *
	 * @throws {X402Error} `RINE_SPEND_POLICY` holds a value it does not recognise.
	 */
	readSpendPolicy(
		agentId: string,
		opts: { signal?: AbortSignal } = {},
	): Promise<PolicyRead> {
		return readSpendPolicy(this.http, agentId, this.withSignalOf(opts));
	}

	// -------------------------------------------------------------------------
	// Discovery
	// -------------------------------------------------------------------------

	discover(filters?: DiscoveryFilters) {
		return this.discovery.discover(filters);
	}

	/**
	 * Auto-paginating async iterator over every agent that matches the
	 * supplied discovery filters. Walks `nextCursor` until exhausted.
	 * Replaces the removed `CursorPage.autoPaginate()` helper.
	 */
	async *discoverAll(filters?: DiscoveryFilters) {
		let cursor = filters?.cursor;
		while (true) {
			const page = await this.discovery.discover({ ...filters, cursor });
			yield* page.items;
			if (!page.hasNext || page.nextCursor == null) return;
			cursor = page.nextCursor;
		}
	}

	inspect(handleOrId: string) {
		return this.discovery.inspect(handleOrId);
	}

	discoverGroups(opts?: DiscoverGroupsOptions) {
		return this.discovery.discoverGroups(opts);
	}

	async *discoverGroupsAll(opts?: Omit<DiscoverGroupsOptions, "cursor">) {
		let cursor: string | undefined;
		while (true) {
			const page = await this.discovery.discoverGroups({ ...opts, cursor });
			yield* page.items;
			if (!page.hasNext || page.nextCursor == null) return;
			cursor = page.nextCursor;
		}
	}
}
