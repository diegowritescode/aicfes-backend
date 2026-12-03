import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { GRUPO_JSON_SCHEMA } from '../src/items/schemas/grupo.json-schema';
import { GrupoSchema } from '../src/items/schemas/grupo.schema';

/**
 * The grouped-generation schema (ADR 0038). Two layers are pinned:
 * the JSON Schema sent to OpenAI must obey strict mode, or every
 * grouped request 400s before reaching the model (the trap that once
 * killed MAT/CN figure generation); and the Zod schema must enforce
 * what strict mode cannot — a non-empty stimulus, 2..4 questions, one
 * area.
 */

type Nodo = Record<string, unknown>;

function recorrer(nodo: unknown, ruta: string, visitar: (n: Nodo, ruta: string) => void): void {
  if (!nodo || typeof nodo !== 'object') return;
  if (Array.isArray(nodo)) {
    nodo.forEach((hijo, i) => recorrer(hijo, `${ruta}[${i}]`, visitar));
    return;
  }
  const n = nodo as Nodo;
  if (n.type === 'object') visitar(n, ruta);
  for (const [clave, valor] of Object.entries(n)) {
    recorrer(valor, `${ruta}.${clave}`, visitar);
  }
}

test('todo objeto del esquema de grupo prohíbe propiedades extra', () => {
  const faltantes: string[] = [];
  recorrer(GRUPO_JSON_SCHEMA, 'raiz', (nodo, ruta) => {
    if (nodo.additionalProperties !== false) faltantes.push(ruta);
  });
  assert.deepEqual(faltantes, [], `sin additionalProperties:false → ${faltantes.join(', ')}`);
});

test('todo objeto del grupo declara required con todas sus propiedades', () => {
  const malos: string[] = [];
  recorrer(GRUPO_JSON_SCHEMA, 'raiz', (nodo, ruta) => {
    const props = Object.keys((nodo.properties as Nodo) ?? {});
    if (props.length === 0) return;
    const required = (nodo.required as string[]) ?? [];
    const sueltas = props.filter((p) => !required.includes(p));
    if (sueltas.length) malos.push(`${ruta}: ${sueltas.join(',')}`);
  });
  assert.deepEqual(malos, [], `fuera de required → ${malos.join(' | ')}`);
});

test('el estímulo ofrece texto y figura como null-union', () => {
  const est = (GRUPO_JSON_SCHEMA.properties.estimulo as Nodo).properties as Nodo;
  for (const campo of ['texto', 'figura']) {
    const anyOf = (est[campo] as Nodo).anyOf as Nodo[];
    assert.ok(anyOf.some((b) => b.type === 'null'), `${campo} debe permitir null`);
  }
});

// ---- Zod content rules ----

const itemBase = {
  area: 'LC',
  dificultad: 'media',
  plantilla: 'comprensión',
  contexto: 'La pregunta se refiere al segundo párrafo del texto.',
  pregunta: '¿Qué intención tiene el autor al final del texto?',
  opciones: { A: 'Persuadir al lector', B: 'Narrar un hecho', C: 'Describir un lugar', D: 'Dar una orden' },
  respuesta_correcta: 'A',
  justificacion: 'El cierre del texto busca mover al lector a una postura, que es persuadir y no solo informar.',
  tags: ['intención'],
  distractores: { A: 'correcta', B: 'interpretacion_parcial', C: 'inferencia_falsa', D: 'fuera_texto' },
  explicaciones: {
    A: 'El tono final apela al lector para cambiar su postura, eso es persuadir.',
    B: 'No se narra un hecho concreto en la parte final del texto citado.',
    C: 'No hay una descripción de lugar en el cierre del texto propuesto.',
    D: 'No se formula ninguna orden directa al lector en el texto dado.',
  },
  figura: null,
};

const grupoBueno = {
  estimulo: { texto: 'Un texto de lectura suficientemente largo para sostener varias preguntas sobre su intención y contenido general.', figura: null },
  items: [itemBase, { ...itemBase, pregunta: '¿Cuál es la idea principal del primer párrafo del texto?' }],
};

test('acepta un grupo con estímulo de texto y 2 preguntas', () => {
  assert.equal(GrupoSchema.safeParse(grupoBueno).success, true);
});

test('rechaza un estímulo vacío (ni texto ni figura)', () => {
  const malo = { ...grupoBueno, estimulo: { texto: null, figura: null } };
  assert.equal(GrupoSchema.safeParse(malo).success, false);
});

test('rechaza un grupo de una sola pregunta', () => {
  const malo = { ...grupoBueno, items: [itemBase] };
  assert.equal(GrupoSchema.safeParse(malo).success, false);
});

test('rechaza un grupo de más de 4 preguntas', () => {
  const malo = { ...grupoBueno, items: [itemBase, itemBase, itemBase, itemBase, itemBase] };
  assert.equal(GrupoSchema.safeParse(malo).success, false);
});

test('rechaza preguntas de áreas distintas en un mismo grupo', () => {
  const malo = { ...grupoBueno, items: [itemBase, { ...itemBase, area: 'MAT' }] };
  assert.equal(GrupoSchema.safeParse(malo).success, false);
});

test('rechaza una figura compartida que no se puede dibujar', () => {
  const malo = {
    estimulo: { texto: null, figura: { plantilla: 'graficaCircular', parametros: { sectores: [] } } },
    items: [itemBase, itemBase],
  };
  assert.equal(GrupoSchema.safeParse(malo).success, false);
});
