// Support for the suites that mock `@rine-network/core`: not part of the published
// surface (see tsconfig.build.json, `src/_*.ts`).
import type * as Core from "@rine-network/core";
import { vi } from "vitest";

/**
 * The org's agent list, stubbed, with core's real acting-roster rule run over it.
 *
 * Mocking `fetchAgents` alone does not reach `actingRoster`, which calls core's
 * own copy; so `actingRoster` here is the real one, handed the stubbed list. A
 * suite spreads both into its `vi.mock` factory and keeps `fetchAgents` as the
 * one seam it can re-stub per test. `agents` is read per call, because the
 * factory runs hoisted, before the suite's constants exist.
 */
export function stubAgents(actual: typeof Core, agents: () => Partial<Core.AgentRead>[]) {
	const fetchAgents = vi.fn(async (_client: Core.HttpClient) => agents() as Core.AgentRead[]);
	const actingRoster = async (
		client: Core.HttpClient,
		named: string | undefined,
		listed?: Core.AgentRead[],
	): Promise<Core.AgentRead[]> => actual.actingRoster(client, named, listed ?? (await fetchAgents(client)));
	return { fetchAgents, actingRoster };
}
