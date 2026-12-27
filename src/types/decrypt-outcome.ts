/** What opening a message found out: signature verdict, key change, MLS catch-up. */

import { z } from "zod";

/**
 * Sender-signature verification outcome carried on a decrypted message.
 *
 * - `verified` — signed by the agent the server says sent the message.
 * - `invalid` — the signature does not check out against that agent's key.
 * - `sender-mismatch` — the signature is well-formed but names a different agent
 *   than the one the server authenticated as the sender.
 * - `unverifiable` — no verdict was reached (key lookup failed, the payload could
 *   not be opened, or the row carried no server-authenticated sender).
 *
 * `invalid` and `sender-mismatch` are authenticity failures: the message comes
 * back with no `plaintext` and a `decrypt_error` naming the failure, on 1:1 and
 * group messages alike, so bytes nobody is accountable for never reach your code
 * as text. `unverifiable` is the absence of a verdict rather than a finding
 * against the message, and a row that opened before the check could run still
 * carries its `plaintext` — untrusted, and `verified` is false.
 */
export const VerificationStatusSchema = z.enum([
	"verified",
	"invalid",
	"sender-mismatch",
	"unverifiable",
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

/**
 * A peer's published signing key differed from the copy this client had cached
 * when it verified this message. Fingerprints are hex SHA-256 over the raw
 * Ed25519 public key. Computed locally — never sent by the server.
 */
export const SenderKeyChangeSchema = z.object({
	agent_id: z.string(),
	previous_fingerprint: z.string(),
	current_fingerprint: z.string(),
});
export type SenderKeyChange = z.infer<typeof SenderKeyChangeSchema>;

/**
 * What reading a closed-group message did to this agent's MLS state.
 *
 * A read of a group whose regime is MLS advances that group's local state
 * first, and until now it did so silently: a member could apply thirty commits
 * on the way to opening one message and be told none of it. `processed` is how
 * many this read applied, `epoch` is where that left the local group, and
 * `evicted` is true when one of those commits removed this agent from the
 * tree — the correct outcome of a valid Remove, and the reason the row still
 * opens while the next send will not.
 *
 * It reports work, never distance. "You were N epochs behind" needs the group's
 * confirmed epoch from the server, a round trip this read does not otherwise
 * make; `groups.sync()` is where that question is asked and answered.
 *
 * Computed locally by rine-core, never sent by the server. Mirrors the Python
 * SDK's `GroupCatchUp`.
 */
export const GroupCatchUpSchema = z.object({
	processed: z.number(),
	epoch: z.number(),
	evicted: z.boolean(),
});
export type GroupCatchUp = z.infer<typeof GroupCatchUpSchema>;
