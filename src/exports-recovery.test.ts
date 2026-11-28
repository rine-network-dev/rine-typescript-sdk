/**
 * The package entry exports the free recovery function, what it reports and the refusals a caller
 * branches on. Imported from `./index.js` on purpose: a test against the source module would pass
 * while the public entry stayed silent.
 */

import { describe, expect, it } from "vitest";
import * as sdk from "./index.js";

describe("the recovery and parity exports", () => {
	it("test_index_when_read_then_it_exports_recover_org_and_its_report_values", () => {
		expect(typeof sdk.recoverOrg).toBe("function");
		expect(typeof sdk.PhraseError).toBe("function");
		expect(sdk.AgentRecoveryStatus).toBeDefined();
		expect(sdk.ReseatStatus).toBeDefined();
	});

	it("test_index_when_read_then_it_exports_the_error_class_and_conversation_schemas", () => {
		expect(typeof sdk.UnsupportedTargetError).toBe("function");
		expect(new sdk.UnsupportedTargetError("x")).toBeInstanceOf(sdk.RineError);
		expect(sdk.ConversationReadSchema).toBeDefined();
		expect(sdk.ConversationParticipantSchema).toBeDefined();
	});

	it("test_index_when_read_then_it_exports_the_project_dir_refusal_a_caller_catches", () => {
		const refusal = new sdk.ProjectDirRefusedError({
			dir: "/x",
			code: sdk.ProjectDirRefusalCode.RegistryUnreadable,
			reason: "bound-dirs.json is unreadable",
		});
		expect(refusal).toBeInstanceOf(sdk.ConfigError);
		expect(refusal.refused.code).toBe("registry_unreadable");
	});
});
