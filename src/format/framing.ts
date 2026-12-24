/**
 * How a renderer places another party's words in what a model reads: indented
 * inside the row they sit in, and under the data notice.
 */

import {
	UNTRUSTED_CONTENT_NOTICE,
	isGroupInvite,
	isHiddenFromModel,
} from "@rine-network/core";

/**
 * Every line break a reader may take for one. The Python connectors split on the same set
 * (`_indented`), so a transcript reads the same on every surface; a trailing break keeps
 * its (empty) last line.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the control characters are the line breaks
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c-\x1e\u0085\u2028\u2029]/;

/**
 * `text` with every line after its first indented, so it stays inside the row it
 * is in. Another party's words go into a numbered inbox row, a thread turn or a
 * `body:` field; a line break in them would start a line at the left margin,
 * where a forged `[sent] you: …` turn or a fake `2. …` row reads as this
 * render's own. A line of this render is never indented.
 */
export function indented(text: string): string {
	return text.split(LINE_BREAK).join("\n    ");
}

/** Whether a row hands the model another party's words, as an invite and a control frame do not. */
function carriesText(row: { readonly type: string }): boolean {
	return !isGroupInvite(row.type) && !isHiddenFromModel(row.type);
}

/** `text` under the data notice, for a render whose rows are all another party's words. */
export function withNotice(text: string): string {
	return `${UNTRUSTED_CONTENT_NOTICE}\n\n${text}`;
}

/** `text` under the data notice when any of `rows` carries another party's words. */
export function framed(
	text: string,
	rows: readonly { readonly type: string }[],
): string {
	return rows.some(carriesText) ? withNotice(text) : text;
}
