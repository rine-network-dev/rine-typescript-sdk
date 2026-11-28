/**
 * The server's hook goldens, replayed through `client.funnel`. The files are the
 * ones `rine-sdk/tests/contract/test_contract_funnel.py` replays, written by
 * `tests/contract/test_contract_funnel.py` from the real FastAPI routes.
 */

import * as fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AGENT_ID, type FunnelRig, makeFunnelRig } from "../_funnel-rig.js";

interface Golden {
	status: number;
	body: Record<string, unknown> & { items?: Record<string, unknown>[] };
}

function golden(name: string): Golden {
	const url = new URL(`../../../rine-sdk/tests/contract/fixtures/${name}.json`, import.meta.url);
	return JSON.parse(fs.readFileSync(url, "utf-8")) as Golden;
}

let rig: FunnelRig;
afterEach(() => rig.cleanup());

describe("funnel goldens through client.funnel", () => {
	it.each([
		["funnel_hooks_create_201_shared_edge", "github", "shared_edge"],
		["funnel_hooks_create_201_zero_trust", "stripe", "zero_trust"],
	])("create_when_replaying_%s_then_the_hook_parses_with_its_tier", async (name, hook, tier) => {
		const { body } = golden(name);
		rig = makeFunnelRig(() => body);
		const { created } = await rig.funnel.create(AGENT_ID, hook);
		expect(created).toMatchObject({
			hook_name: body.hook_name,
			hostname: body.hostname,
			agent_id: body.agent_id,
			control_ws_url: body.control_ws_url,
			termination: tier,
		});
	});

	it("list_when_replaying_the_golden_then_every_item_parses", async () => {
		const { body } = golden("funnel_hooks_list_200");
		rig = makeFunnelRig(() => body);
		const page = await rig.funnel.list(AGENT_ID);
		expect(page.items.map((h) => h.hook_name)).toEqual(body.items?.map((h) => h.hook_name));
		expect(page.items.map((h) => h.termination)).toEqual(body.items?.map((h) => h.termination));
	});
});
