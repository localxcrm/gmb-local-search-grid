import { z } from 'zod';

/** Input of `generate()` for every LLM provider. */
export const GenerateInputSchema = z.object({
  system: z.string().max(20_000),
  user: z.string().min(1).max(100_000),
  maxTokens: z.number().int().min(1).max(8_192).default(1_024),
  model: z
    .string()
    .regex(/^[A-Za-z0-9._:-]{1,100}$/)
    .optional(),
});
export type GenerateInput = z.input<typeof GenerateInputSchema>;

export interface GenerateOutput {
  text: string;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export const GENERATE_TIMEOUT_MS = 60_000;
export const TEST_TIMEOUT_MS = 15_000;
