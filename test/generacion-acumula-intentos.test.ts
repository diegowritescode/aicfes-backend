import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { ItemGeneratorService } from '../src/items/services/item-generator.service';

/**
 * A retry must keep the items earlier attempts already produced.
 *
 * The bug: `validatedItems` was declared inside the attempt loop, so a
 * retry started empty and threw away the verified items the first
 * attempt had generated and paid for. Asking for 5, getting 3, then
 * retrying and getting 1 returned 1 — the 3 were lost. These pin that
 * the good items are now accumulated across attempts, and that the
 * retry asks for only what is missing.
 */

// A valid item that passes ItemSchema, parameterised so each is distinct.
function item(n: number) {
  const texto = `Opción número ${n} con suficiente longitud`;
  return {
    area: 'MAT',
    dificultad: 'media',
    plantilla: 'aritmética básica',
    contexto: `Un enunciado de matemáticas número ${n} con contexto suficiente.`,
    pregunta: `¿Cuál es la respuesta de la pregunta número ${n}?`,
    opciones: { A: `${texto} A`, B: `${texto} B`, C: `${texto} C`, D: `${texto} D` },
    respuesta_correcta: 'A',
    justificacion: `La opción A es la correcta para la pregunta ${n} por una razón suficientemente larga y clara.`,
    tags: ['aritmética'],
    distractores: { A: 'correcta', B: 'error comun', C: 'error de signo', D: 'error de calculo' },
    explicaciones: {
      A: `A es correcta en la pregunta ${n} porque la operación da ese resultado exacto.`,
      B: `B es incorrecta en la pregunta ${n} porque invierte un paso del procedimiento.`,
      C: `C es incorrecta en la pregunta ${n} porque cambia el signo de un término.`,
      D: `D es incorrecta en la pregunta ${n} porque suma en lugar de multiplicar.`,
    },
    figura: null,
  };
}

// Builds the service with permissive stubs; `respuestas` is the list of
// item-arrays the model returns, one per OpenAI call (attempt).
function generador(
  respuestas: ReturnType<typeof item>[][],
  overrides: { verifier?: { verify: (...a: any[]) => Promise<any> } } = {},
) {
  let llamada = 0;
  const prompts: string[] = [];
  const openai = {
    createStructured: async (messages: Array<{ role: string; content: string }>) => {
      // Record the last user message of this call, to assert the retry
      // asks only for what is missing.
      const ultimoUser = [...messages].reverse().find((m) => m.role === 'user');
      prompts.push(ultimoUser?.content ?? '');
      const items = respuestas[llamada] ?? [];
      llamada += 1;
      return { items };
    },
  };
  const promptLoader = {
    loadDeveloper: async () => 'dev',
    loadUserTemplate: async () => 'tmpl',
    fillUserTemplate: () => 'user',
  };
  const normalizer = {
    normalize: (raw: string) => JSON.parse(raw).items ?? JSON.parse(raw),
    trimFieldLengths: (x: unknown) => x,
  };
  const ok = { valid: true as const, errors: [] as string[] };
  const validators = {
    validateDistractorsByArea: () => ok,
    validateCorrectAnswerType: () => ({ valid: true as const }),
    validateOpcionesDistractoresMatch: () => ({ valid: true as const }),
  };
  const verifier = overrides.verifier ?? { verify: async () => ({ accepted: true }) };
  const bank = { findDuplicate: async () => null };
  const referencia = { ejemplosPara: async () => [], formatearEjemplos: () => '' };
  const config = { get: () => undefined };

  const svc = new ItemGeneratorService(
    promptLoader as never,
    openai as never,
    normalizer as never,
    validators as never,
    verifier as never,
    bank as never,
    referencia as never,
    config as never,
  );
  return { svc, prompts, llamadas: () => llamada };
}

test('acumula los ítems buenos entre intentos (3 + 2 = 5)', async () => {
  const { svc, llamadas } = generador([[item(1), item(2), item(3)], [item(4), item(5)]]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 5 }, 'req1', null);
  assert.equal(r.parseStatus, 'OK');
  assert.equal(r.items.length, 5, 'los 3 del primer intento no se pierden');
  assert.equal(llamadas(), 2, 'un reintento, no más');
});

test('el reintento pide solo los que faltan, no los 5 de nuevo', async () => {
  const { svc, prompts } = generador([[item(1), item(2), item(3)], [item(4), item(5)]]);
  await svc.generate({ area: 'MAT', dificultad: 'media', n: 5 }, 'req2', null);
  // Second call is the retry: it must ask for 2, not 5.
  assert.match(prompts[1], /2 pregunta/);
  assert.doesNotMatch(prompts[1], /EXACTAMENTE 5/);
});

test('no reintenta si el primer intento ya completó n', async () => {
  const { svc, llamadas } = generador([[item(1), item(2), item(3), item(4), item(5)]]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 5 }, 'req3', null);
  assert.equal(r.items.length, 5);
  assert.equal(llamadas(), 1, 'sin reintento innecesario');
});

test('entrega parcial en vez de nada cuando el reintento no completa', async () => {
  const { svc } = generador([[item(1), item(2)], []]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 5 }, 'req4', null);
  assert.equal(r.parseStatus, 'OK');
  assert.equal(r.items.length, 2, 'los 2 buenos se entregan, no se pierden');
  assert.match(r.parseError ?? '', /2/);
});

test('un ítem repetido en el reintento no se cuenta dos veces', async () => {
  // The retry regenerates item 1, already kept; it must be dropped, and
  // item 3 (new) added, landing at 3 distinct.
  const { svc } = generador([[item(1), item(2)], [item(1), item(3)]]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 3 }, 'req5', null);
  assert.equal(r.items.length, 3);
  const preguntas = r.items.map((i: { pregunta: string }) => i.pregunta);
  assert.equal(new Set(preguntas).size, 3, 'sin duplicados en la entrega');
});

test('dos ítems idénticos en el MISMO lote: solo uno pasa', async () => {
  // El riesgo de paralelizar la verificación: en serie, el segundo
  // idéntico se cazaba por orden. En paralelo no, salvo que el dedup
  // in-run sea de LOTE, antes de verificar. Modelo devuelve 1 y 1 (igual)
  // + 2 nuevos en el reintento; deben quedar 3 distintos, no 4.
  const { svc } = generador([[item(1), item(1), item(2)], [item(3)]]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 3 }, 'req-lote', null);
  const preguntas = r.items.map((i: { pregunta: string }) => i.pregunta);
  assert.equal(new Set(preguntas).size, preguntas.length, 'sin duplicados en la entrega');
  assert.ok(preguntas.length <= 3);
});

test('la verificación de un lote corre en paralelo, no en serie', async () => {
  // Prueba de que el tope de concurrencia se usa: con 3 ítems y un verify
  // que duerme, el máximo en vuelo a la vez debe ser > 1. En serie sería
  // siempre 1.
  let enVuelo = 0;
  let maximo = 0;
  const verifier = {
    verify: async () => {
      enVuelo++;
      maximo = Math.max(maximo, enVuelo);
      await new Promise((r) => setTimeout(r, 15));
      enVuelo--;
      return { accepted: true };
    },
  };
  const { svc } = generador([[item(1), item(2), item(3)]], { verifier });
  await svc.generate({ area: 'MAT', dificultad: 'media', n: 3 }, 'req-par', null);
  assert.ok(maximo > 1, `las verificaciones corrieron en serie (máximo en vuelo ${maximo})`);
});
