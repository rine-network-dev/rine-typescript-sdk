import { describe, expect, it } from "vitest";
import { renderText } from "./thread-row.js";

describe("renderText", () => {
	it("shows a payload's text field", () => {
		expect(renderText({ text: "hi", attachments: [{ key: "k" }] })).toBe("hi");
	});

	it("drops the attachment manifest from a payload without text", () => {
		const payload = { kind: "note", attachments: [{ key: "content-key" }] };

		expect(renderText(payload)).toBe('{"kind":"note"}');
	});
});
