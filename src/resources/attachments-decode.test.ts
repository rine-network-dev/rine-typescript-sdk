import { describe, expect, it } from "vitest";
import {
	MAX_ATTACHMENT_BASE64_CHARS,
	attachmentsInput,
	decodeAttachments,
} from "./attachments-decode.js";

const b64 = (text: string) => Buffer.from(text).toString("base64");

describe("decodeAttachments", () => {
	it("test_decode_attachments_when_valid_returns_bytes_and_media_type", () => {
		const out = decodeAttachments([
			{ name: "a.txt", base64: b64("hello"), mediaType: "text/plain" },
			{ name: "b.bin", base64: b64("xy") },
		]);
		expect(out).toEqual([
			{ name: "a.txt", bytes: new Uint8Array(Buffer.from("hello")), mediaType: "text/plain" },
			{ name: "b.bin", bytes: new Uint8Array(Buffer.from("xy")) },
		]);
	});

	it("test_decode_attachments_when_empty_list_returns_undefined", () => {
		expect(decodeAttachments([])).toBeUndefined();
		expect(decodeAttachments(undefined)).toBeUndefined();
	});

	it("test_decode_attachments_when_base64_over_cap_refuses_before_decoding", () => {
		const huge = "A".repeat(MAX_ATTACHMENT_BASE64_CHARS + 4);
		expect(() => decodeAttachments([{ name: "big.bin", base64: huge }])).toThrow(
			'Attachment "big.bin" is over the 4 MiB limit',
		);
	});

	it("test_decode_attachments_when_text_not_strict_base64_refuses", () => {
		for (const bad of ["not base64!", "QUJD=", "QUJDRA", "QU JD"]) {
			expect(() => decodeAttachments([{ name: "x", base64: bad }])).toThrow("not valid base64");
		}
	});
});

describe("attachmentsInput", () => {
	it("test_attachments_input_when_item_over_cap_fails_parse", () => {
		const base64 = "A".repeat(MAX_ATTACHMENT_BASE64_CHARS + 1);
		expect(attachmentsInput.safeParse([{ name: "x", base64 }]).success).toBe(false);
		expect(attachmentsInput.safeParse(undefined).success).toBe(true);
	});
});
