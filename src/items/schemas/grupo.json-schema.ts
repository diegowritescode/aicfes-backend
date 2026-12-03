/**
 * The JSON Schema handed to the model for grouped generation, mirroring
 * GrupoSchema in grupo.schema.ts (ADR 0038).
 *
 * Structured outputs constrain the shape: an estimulo with a text
 * and/or a shared figure, and 2..4 items. Zod still validates content
 * afterwards — the bounds (lengths, "at least one of texto/figura", a
 * drawable figure) stay the Zod layer's job.
 *
 * Strict mode requires every property in `required` and
 * `additionalProperties: false` on every object, so an optional field
 * (the estimulo's texto and figura) is expressed as a null-union and
 * still listed in `required`: the model returns null, not omission.
 */

import { ITEM_JSON_SCHEMA } from './item.json-schema';
import { FIGURA_JSON_SCHEMA } from '../../figuras/figura.json-schema';

const ESTIMULO_JSON_SCHEMA = {
  type: 'object',
  description:
    'El material compartido por las preguntas: un texto de lectura, una figura, o ambos. Debe tener al menos uno (el otro, null).',
  properties: {
    texto: {
      anyOf: [
        { type: 'string', description: 'El texto de lectura compartido (40 a 3000 caracteres)' },
        { type: 'null' },
      ],
    },
    // FIGURA_JSON_SCHEMA is itself an anyOf over the templates; the null
    // branch joins that union rather than wrapping it, same as the item
    // schema does for its own figura.
    figura: {
      description: FIGURA_JSON_SCHEMA.description,
      anyOf: [...FIGURA_JSON_SCHEMA.anyOf, { type: 'null' }],
    },
  },
  required: ['texto', 'figura'],
  additionalProperties: false,
} as const;

export const GRUPO_JSON_SCHEMA = {
  type: 'object',
  properties: {
    estimulo: ESTIMULO_JSON_SCHEMA,
    items: {
      type: 'array',
      description: 'De 2 a 4 preguntas que leen el mismo estímulo',
      minItems: 2,
      maxItems: 4,
      items: ITEM_JSON_SCHEMA,
    },
  },
  required: ['estimulo', 'items'],
  additionalProperties: false,
} as const;

export default GRUPO_JSON_SCHEMA;
