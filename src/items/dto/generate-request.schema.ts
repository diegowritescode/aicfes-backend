import { z } from 'zod';

/**
 * `tema` and `plantilla` are free text from the learner, and they are
 * substituted into the model prompt and carried into the figure labels
 * the model writes. Two bounds matter here:
 *
 *   - a length cap, so one request cannot stuff the prompt (and the
 *     model bill) with a megabyte of text, and
 *   - a character allow-list, so the obvious prompt- and markup-break
 *     characters (`<`, `>`, `{`, `}`, backtick) cannot ride into the
 *     prompt or, through the model, into an SVG label. The SVG sink is
 *     escaped as well — this is defence in depth, rejecting the payload
 *     at the boundary rather than neutralising it four layers in.
 *
 * The allow-list is deliberately generous for Spanish exam topics:
 * letters (including accents and ñ), digits, spaces and the punctuation
 * a real topic uses. A `tema` that needs a `<` is not a real topic.
 */
export const TEXTO_TEMA = z
  .string()
  .trim()
  .max(120)
  .regex(
    /^[\p{L}\p{N}\s.,;:()¿?¡!%°+\-/'"]*$/u,
    'El tema solo admite letras, números y puntuación simple.',
  );

export const GenerateRequestSchema = z.object({
  area: z.enum(['MAT', 'LC', 'CN', 'SOC', 'ING']),
  dificultad: z.enum(['facil', 'media', 'alta']),
  tema: TEXTO_TEMA.optional(),
  plantilla: TEXTO_TEMA.optional(),
  n: z
    .number()
    .int()
    .min(1)
    .max(25)
    .optional()
    .transform((v) => (v === undefined ? 1 : v)),
});

export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;
