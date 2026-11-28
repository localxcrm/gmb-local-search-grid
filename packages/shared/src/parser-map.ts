import { z } from 'zod';

/**
 * Index path into a nested JSON array payload, e.g. `[6, 11]` means `payload[6][11]`.
 * Indices are non-negative integers.
 */
export const ParserPathSchema = z.array(z.number().int().nonnegative());
export type ParserPath = z.infer<typeof ParserPathSchema>;

/**
 * Remote-configurable map of field name -> index path into the Maps payload.
 * Served by `/api/config`, with a bundled fallback in the extension.
 */
export const ParserMapSchema = z.object({
  /** Monotonic version of the map; higher wins. */
  version: z.number().int().nonnegative(),
  paths: z.record(z.string().min(1), ParserPathSchema),
});

export type ParserMap = z.infer<typeof ParserMapSchema>;
