/** Server-sent event envelope. */

import { z } from "zod";

// --- SSE Events ---

// The server emits `message`, `heartbeat`, `status`; the SDK synthesizes
// `disconnect` on stream close. `ack` is intentionally absent (the server
// never emits it). `data` is the raw event string — higher-level typed
// payloads are not currently surfaced on this envelope.
export const RineEventSchema = z.object({
	type: z.enum(["message", "heartbeat", "status", "disconnect"]),
	data: z.string(),
	id: z.string().nullable().optional(),
});
export type RineEvent = z.infer<typeof RineEventSchema>;
