/**
 * Every group verb takes a per-call `agent`, and says so on the wire.
 *
 * The Python SDK accepts `agent=` on every group verb. A table, so a verb
 * added later without the option is a visible gap rather than a silent one:
 * each REST verb's own request carries the resolved agent's `X-Rine-Agent`, and
 * each verb that acts through the MLS hooks resolves that agent for them. A
 * client that names no agent sends no header, so the client's own actor stands.
 * `leave` and `removeMember` took the option before this table and have their
 * own tests (`groups-leave.test.ts`, `groups-removal-commit.test.ts`).
 */

import { afterEach, describe, expect, it, vi } from "vitest";

const recoverGroupMock = vi.fn();

vi.mock("@rine-network/core", async (importOriginal) => {
	const actual = (await importOriginal()) as Record<string, unknown>;
	return {
		...actual,
		recoverGroup: (...a: unknown[]) => recoverGroupMock(...a),
	};
});

const { GroupsResource } = await import("./groups.js");

type SDKHttpClient = import("../api/http.js").SDKHttpClient;
type MessagesResource = import("./messages.js").MessagesResource;
type GroupUuid = import("../types.js").GroupUuid;
type AgentUuid = import("../types.js").AgentUuid;

const GROUP_ID = "33333333-3333-4333-8333-333333333333" as GroupUuid;
const OTHER_ID = "22222222-2222-4222-8222-222222222222" as AgentUuid;
const ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const NOW = "2026-04-11T12:00:00Z";

const GROUP_ROW = {
	id: GROUP_ID,
	name: "dev",
	handle: "#dev@acme.rine.network",
	created_at: NOW,
};

interface Seen {
	method: string;
	path: string;
	headers: Record<string, string> | undefined;
}

/** An http whose every verb records itself and answers a body every parser takes. */
function recordingHttp(configDir: string | undefined) {
	const seen: Seen[] = [];
	const answer = (method: string) => async (path: string, ...rest: unknown[]) => {
		const opts = rest[rest.length - 1] as
			| { extraHeaders?: Record<string, string> }
			| undefined;
		seen.push({ method, path, headers: opts?.extraHeaders });
		return path.endsWith("/groups") && method === "GET"
			? { items: [GROUP_ROW], total: 1, next_cursor: null }
			: { ...GROUP_ROW, items: [], status: "approved", agent_id: OTHER_ID };
	};
	const http = {
		configDir,
		getCoreHttpClient: () => ({ __core: true }),
		get: answer("GET"),
		post: answer("POST"),
		put: answer("PUT"),
		patch: answer("PATCH"),
		delete: answer("DELETE"),
		postWithStatus: async (path: string, _body: unknown, opts: unknown) => {
			seen.push({
				method: "POST",
				path,
				headers: (opts as { extraHeaders?: Record<string, string> }).extraHeaders,
			});
			return {
				status: 200,
				body: { agent_id: OTHER_ID, group_id: GROUP_ID, role: "member", joined_at: NOW },
			};
		},
	} as unknown as SDKHttpClient;
	return { http, seen };
}

function messagesResolving() {
	const resolveSenderId = vi.fn(async () => ACTOR_ID);
	return {
		messages: { resolveSenderId } as unknown as MessagesResource,
		resolveSenderId,
	};
}

type Verb = (groups: InstanceType<typeof GroupsResource>, agent: string) => Promise<unknown>;

const REST_VERBS: ReadonlyArray<[string, Verb, string]> = [
	["list", (g, agent) => g.list({ agent }), "/groups"],
	["get", (g, agent) => g.get(GROUP_ID, { agent }), `/groups/${GROUP_ID}`],
	["update", (g, agent) => g.update(GROUP_ID, { description: "x", agent }), `/groups/${GROUP_ID}`],
	["delete", (g, agent) => g.delete(GROUP_ID, { agent }), `/groups/${GROUP_ID}`],
	["join", (g, agent) => g.join(GROUP_ID, { agent }), `/groups/${GROUP_ID}/join`],
	[
		"create",
		(g, agent) => g.create("dev", { visibility: "private", agent }),
		"/groups",
	],
	["members", (g, agent) => g.members(GROUP_ID, { agent }), `/groups/${GROUP_ID}/members`],
	[
		"invite",
		(g, agent) => g.invite(GROUP_ID, OTHER_ID, { agent }),
		`/groups/${GROUP_ID}/invite`,
	],
	[
		"listRequests",
		(g, agent) => g.listRequests(GROUP_ID, { agent }),
		`/groups/${GROUP_ID}/requests`,
	],
	["listInvites", (g, agent) => g.listInvites({ agent }), "/groups/invites"],
	[
		"vote",
		(g, agent) => g.vote(GROUP_ID, "r1", "deny", { agent }),
		`/groups/${GROUP_ID}/requests/r1/vote`,
	],
];

afterEach(() => vi.clearAllMocks());

describe("GroupsResource per-call agent", () => {
	it.each(REST_VERBS)(
		"test_%s_when_an_agent_is_named_then_its_request_carries_that_actor",
		async (_name, call, path) => {
			const { http, seen } = recordingHttp(undefined);
			const { messages, resolveSenderId } = messagesResolving();

			await call(new GroupsResource(http, messages), "ops").catch(() => undefined);

			const own = seen.find((s) => s.path.split("?")[0] === path);
			expect(own?.headers).toEqual({ "X-Rine-Agent": ACTOR_ID });
			expect(resolveSenderId).toHaveBeenCalledWith({ __core: true }, "ops");
		},
	);

	it.each(REST_VERBS)(
		"test_%s_when_no_agent_is_named_then_no_actor_header_is_sent",
		async (_name, call, path) => {
			const { http, seen } = recordingHttp(undefined);
			const { messages } = messagesResolving();

			await call(new GroupsResource(http, messages), undefined as never).catch(
				() => undefined,
			);

			expect(seen.find((s) => s.path === path)?.headers).toBeUndefined();
		},
	);

	it.each([
		[
			"sync",
			(g: InstanceType<typeof GroupsResource>, agent: string) =>
				g.sync(GROUP_ID, { agent }),
		],
		[
			"resumeMlsAdmission",
			(g: InstanceType<typeof GroupsResource>, agent: string) =>
				g.resumeMlsAdmission(GROUP_ID, { agent }),
		],
	])(
		"test_%s_when_an_agent_is_named_then_the_hooks_act_as_it",
		async (_name, call) => {
			const { http } = recordingHttp("/tmp/rine-groups-acting-agent");
			const { messages, resolveSenderId } = messagesResolving();

			await call(new GroupsResource(http, messages), "ops").catch(() => undefined);

			expect(resolveSenderId).toHaveBeenCalledWith({ __core: true }, "ops");
		},
	);
});
