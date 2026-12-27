/** Paginated response schemas. */

import { z } from "zod";

// --- Pagination helpers ---

export const PaginatedResponseSchema = <T extends z.ZodTypeAny>(
	itemSchema: T,
) =>
	z.object({
		items: z.array(itemSchema),
		// Server sends `total_estimate` (see DirectorySearchResponse).
		// Older endpoints still emit `total`; accept both so the SDK stays
		// decoupled from the exact field name.
		total_estimate: z.number().int().nullish(),
		total: z.number().int().nullish(),
		next_cursor: z.string().nullable().optional(),
		prev_cursor: z.string().nullable().optional(),
	});

/**
 * CursorPage raw response schema — used by adapters.parsePaginated().
 * This is NOT a generic schema; it accepts a Zod schema for the item type
 * and returns the full paginated response schema.
 */
export function cursorPageSchema<T extends z.ZodTypeAny>(itemSchema: T) {
	return PaginatedResponseSchema(itemSchema);
}
