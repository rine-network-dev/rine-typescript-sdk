/**
 * Test rig for `client.funnel`: a real `SDKHttpClient` over a throwaway config dir
 * holding one agent's runtime (keys, profile, cached token), with `fetch`
 * stubbed. The funnel tests drive the real middleware and error classes through
 * it; only the wire is fake.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedAgentRuntime } from "@rine-network/core/testing";
import { vi } from "vitest";
import { SDKHttpClient } from "./api/http.js";
import { FunnelResource } from "./resources/funnel.js";
import type { AgentUuid } from "./types.js";

export const AGENT_ID = "abcdef01-2345-4789-abcd-ef0123456789" as AgentUuid;

export const HOOK = {
	hook_name: "default",
	hostname: "a.example.test",
	active: true,
	created_at: "2026-11-27T10:00:00.000Z",
	control_ws_url: "wss://funnel.example.test/_funnel/v1",
	termination: "shared_edge",
};

export interface WireCall {
	method: string;
	path: string;
	body?: unknown;
}

export interface FunnelRig {
	funnel: FunnelResource;
	configDir: string;
	calls: WireCall[];
	cleanup(): void;
}

/** What the fake server answers: a body (JSON, status 200) or a `Response`. */
export type Respond = (call: WireCall) => unknown;

export function makeFunnelRig(respond: Respond = () => ({})): FunnelRig {
	const configDir = mkdtempSync(join(tmpdir(), "funnel-sdk-"));
	seedAgentRuntime(configDir, AGENT_ID);
	const calls: WireCall[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
			const call: WireCall = {
				method: init?.method ?? "GET",
				path: new URL(String(url)).pathname,
				body: init?.body === undefined ? undefined : JSON.parse(init.body),
			};
			calls.push(call);
			const answer = respond(call);
			return answer instanceof Response ? answer : Response.json(answer);
		}),
	);
	const http = new SDKHttpClient({ apiUrl: "https://api.test", configDir, agentOnly: true });
	return {
		funnel: new FunnelResource(http),
		configDir,
		calls,
		cleanup: () => {
			vi.unstubAllGlobals();
			rmSync(configDir, { recursive: true, force: true });
		},
	};
}

/** A JSON error response in the server's problem shape. */
export function problem(status: number, detail: string): Response {
	return Response.json({ detail }, { status });
}
