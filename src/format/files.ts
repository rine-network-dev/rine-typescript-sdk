/** `rine_files_usage` as text: the org's storage meter, then this agent's own uploads. */

import { type BlobPage, type FilesUsage, formatSize } from "@rine-network/core";

export function renderFilesUsage(usage: FilesUsage, sent: BlobPage): string {
	const { d3, d14 } = usage.expiring;
	const frees = usage.frees_at ? `; next space frees ${usage.frees_at}` : "";
	const lines = [
		`Storage: ${formatSize(usage.used_bytes)} used of ${formatSize(usage.limit_bytes)}${frees}. Expiring within 3 days: ${d3.count} (${formatSize(d3.bytes)}); within 14 days: ${d14.count} (${formatSize(d14.bytes)}).`,
		sent.items.length === 0
			? "This agent has sent no attachments."
			: "Attachments this agent has sent:",
	];
	for (const blob of sent.items) {
		const expires = blob.expires_at ? `, expires ${blob.expires_at}` : "";
		lines.push(
			`- ${blob.blob_id} ${blob.state} (${formatSize(blob.cipher_size)}${expires})`,
		);
	}
	if (sent.next_cursor) lines.push(`next cursor: ${sent.next_cursor}`);
	return lines.join("\n");
}
