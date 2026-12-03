import { z } from 'zod';
import { validarFigura } from '../../figuras/registro';
import { ItemSchema } from './item.schema';

/**
 * A group of questions that share one stimulus — a reading passage, a
 * chart, or both — generated in a single model call so the questions
 * agree with each other and with the text (ADR 0038).
 *
 * The estimulo must carry at least one of `texto` or `figura`: an
 * empty stimulus is not a thing, and refusing it here means a bad
 * generation never reaches the database. A present figure must describe
 * a drawing that can actually be produced, the same check an item's own
 * figura passes.
 *
 * Each item is an ordinary item minus the shared material: its own
 * `contexto` holds what is specific to that one question (a sub-setup),
 * and it may still carry its own `figura` for a per-question diagram.
 * The shared text and figure live only on the estimulo.
 */

const FiguraCompartidaSchema = z
  .object({
    plantilla: z.string(),
    parametros: z.record(z.unknown()),
    alt: z.string().optional(),
  })
  .refine((f) => validarFigura(f).valida, {
    message: 'la figura compartida no se puede dibujar con esos parámetros',
  });

export const EstimuloSchema = z
  .object({
    /// A real passage, longer than an item's contexto. Up to 3000
    /// characters: a Lectura Crítica text runs several paragraphs,
    /// well past the 1200 an item allows.
    texto: z.string().min(40, 'Texto del estímulo muy corto').max(3000, 'Texto del estímulo muy largo').nullable().optional(),
    figura: FiguraCompartidaSchema.nullable().optional(),
  })
  .strict()
  .refine((e) => Boolean(e.texto) || Boolean(e.figura), {
    message: 'el estímulo debe tener al menos texto o figura',
  });

export const GrupoSchema = z
  .object({
    estimulo: EstimuloSchema,
    // Two to four questions: fewer is not worth a shared stimulus, more
    // than the real exam ever hangs on one text.
    items: z.array(ItemSchema).min(2, 'Un grupo tiene al menos 2 preguntas').max(4, 'Un grupo tiene a lo sumo 4 preguntas'),
  })
  .strict()
  .refine((g) => g.items.every((it) => it.area === g.items[0].area), {
    message: 'todas las preguntas de un grupo comparten área',
    path: ['items'],
  });

export type Estimulo = z.infer<typeof EstimuloSchema>;
export type Grupo = z.infer<typeof GrupoSchema>;

export default GrupoSchema;
