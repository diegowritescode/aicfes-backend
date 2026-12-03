import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { ItemGeneratorService } from '../src/items/services/item-generator.service';

/**
 * Asking for three questions and receiving two is the normal outcome
 * when the quality checks do their job: an item is a duplicate of one
 * already in the bank, or the cross-model verifier will not confirm
 * its answer.
 *
 * The generator used to answer that case with an empty list. A learner
 * asking for three practice questions was told "no se pudo generar"
 * while the verified, already-paid-for questions were thrown away —
 * which is also how this was found, running the app as a student.
 *
 * These drive the real generator with permissive stubs and read its
 * decision from the result, not from the source text. An earlier
 * version grepped the file for `if (validatedItems.length !== n)`, and
 * the accumulate fix renamed that branch, so the tests failed on a
 * string that moved while the behaviour they meant to protect was
 * intact. Behaviour is what must hold, so behaviour is what is pinned.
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
function generador(respuestas: ReturnType<typeof item>[][]) {
  let llamada = 0;
  const openai = {
    createStructured: async () => {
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
  const verifier = { verify: async () => ({ accepted: true }) };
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
  return svc;
}

test('un resultado incompleto se entrega, no se descarta', async () => {
  // Pide 3, el modelo nunca da más de 2 (ni en el reintento).
  const svc = generador([[item(1), item(2)], [item(2)]]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 3 }, 'req-parcial', null);
  assert.equal(r.parseStatus, 'OK', 'lo que pasó las verificaciones es un resultado válido');
  assert.equal(r.items.length, 2, 'las 2 verificadas se entregan, no se tiran');
});

test('se informa cuántas preguntas se entregaron', async () => {
  const svc = generador([[item(1), item(2)], [item(2)]]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 3 }, 'req-informa', null);
  assert.match(
    r.parseError ?? '',
    /2/,
    'la respuesta dice que llegaron menos de las pedidas',
  );
});

test('las preguntas parciales también pasan por el barajado', async () => {
  // Sin barajar, la correcta queda en la posición que dio el modelo, un
  // patrón explotable. No se puede afirmar «cambió de sitio» (Math.random
  // puede dejarla igual), pero sí el invariante que el barajado preserva:
  // cada opción conserva su distractor, incluida la correcta.
  const svc = generador([[item(1), item(2)], [item(2)]]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 3 }, 'req-baraja', null);
  for (const it of r.items as Array<{
    respuesta_correcta: string;
    distractores: Record<string, string>;
  }>) {
    assert.equal(
      it.distractores[it.respuesta_correcta],
      'correcta',
      'la opción marcada como correcta sigue siendo la del distractor «correcta»',
    );
  }
});

test('sin ningún ítem válido sigue siendo un fallo', async () => {
  // Nada usable es un fallo real y debe seguir siéndolo: al estudiante
  // se le avisa, no se le entrega una práctica vacía.
  const svc = generador([[], []]);
  const r = await svc.generate({ area: 'MAT', dificultad: 'media', n: 3 }, 'req-vacio', null);
  assert.equal(r.parseStatus, 'FAIL');
  assert.equal(r.items.length, 0);
});
