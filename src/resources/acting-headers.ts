/**
 * The `X-Rine-Agent` header a verb's per-call `agent` puts on its own request.
 *
 * One door for every group verb and every client-level resolver, so a name, a
 * handle and a UUID all go through the acting-agent path `leave` and `send`
 * use (`MessagesResource.resolveSenderId`, then `actingAgentHeader`) and reach
 * the wire as the same thing. No `agent` answers `undefined` and costs
 * nothing: the client's own actor stands, exactly as before this option.
 */

import { ACTING_AGENT_HEADER, type HttpClient as CoreHttpClient } from "@rine-network/core";
import { actingAgentHeader } from "../api/acting-agent.js";
import type { MessagesResource } from "./messages.js";

/**
 * The attribution header for a per-call actor, or `undefined` for none.
 *
 * @throws {Error} The caller named an agent and this resource has no messages
 *   resource to resolve it with, or the name resolves to nobody this org owns.
 */
export async function actingHeaders(
	messages: Pick<MessagesResource, "resolveSenderId"> | undefined,
	core: CoreHttpClient,
	agent: string | undefined,
): Promise<Record<string, string> | undefined> {
	if (agent === undefined || agent.trim() === "") return undefined;
	if (messages === undefined) {
		throw new Error(
			`Cannot act as ${agent}: this client has no way to resolve which agent ` +
				`that names. Pass the agent's UUID through a client built with a ` +
				`config directory.`,
		);
	}
	return actingAgentHeader(agent, await messages.resolveSenderId(core, agent));
}

/**
 * The attribution header of the agent a call acts as, always present: `agent` resolved, else the
 * client's own actor, else the org's only agent. For a call whose answer is scoped to that agent
 * (the files verbs), where a header-less call would be refused or answered for the wrong scope.
 */
export async function resolvedActingHeaders(
	messages: Pick<MessagesResource, "resolveSenderActor">,
	core: CoreHttpClient,
	agent: string | undefined,
): Promise<{ headers: Record<string, string> }> {
	const { agentId } = await messages.resolveSenderActor(core, agent);
	return { headers: { [ACTING_AGENT_HEADER]: agentId } };
}
