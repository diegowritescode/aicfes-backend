import { z } from 'zod';
import { TEXTO_TEMA } from './generate-request.schema';

export const GenerateMixedSectionSchema = z.object({
  area: z.enum(['MAT', 'LC', 'CN', 'SOC', 'ING']),
  dificultad: z.enum(['facil', 'media', 'alta']),
  n: z.number().int().min(1).max(25),
  tema: TEXTO_TEMA.optional(),
  plantilla: TEXTO_TEMA.optional(),
});

export const GenerateMixedSchema = z.object({
  /* Bounded at the boundary: without a cap, one request could carry a
     thousand sections, and the per-section n cap would not help — the
     spend is sections × n. The handler also checks the total against
     MAX_ITEMS, but the schema is where an oversized request should die. */
  sections: z.array(GenerateMixedSectionSchema).min(1).max(10),
  shuffle: z.boolean().optional().default(true),
  session: z
    .object({
      create: z.boolean().optional().default(false),
      mode: z.enum(['generacion_libre', 'contrarreloj', 'test']).optional(),
      startedAt: z.string().datetime().optional(),
      timezone: z.string().optional(),
      userId: z.string().optional(),
      seedAreaSummary: z.boolean().optional().default(true),
    })
    .optional(),
});

export type GenerateMixedInput = z.infer<typeof GenerateMixedSchema>;
