import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { FuentePreguntasService } from '../src/items/services/fuente-preguntas.service';

/**
 * The topic reaching the bank.
 *
 * The draw was once inline in contrarreloj and accepted a topic but
 * passed it only to the generator, so the bank — which answers first
 * and most of the time — served the whole area and the weakness
 * profile changed nothing a learner saw. The bank-first logic now
 * lives in `FuentePreguntasService`, shared by contrarreloj and
 * Entrenar, so the pin moved here: the topic argument reaches
 * `bank.draw`.
 */

function servicio() {
  const pedidoAlBanco: Array<Record<string, unknown>> = [];
  const bank = {
    draw: async (params: Record<string, unknown>) => {
      pedidoAlBanco.push(params);
      // A full draw on purpose: an empty one would send the method on
      // to the generator, and the assertion is about what the bank was
      // asked for, which has already happened.
      return Array.from({ length: Number(params.limit) }, (_, i) => ({
        id: `item-${i}`,
        area: params.area,
        dificultad: params.dificultad,
        pregunta: 'q',
        opciones: { A: 'a', B: 'b', C: 'c', D: 'd' },
        respuesta_correcta: 'A',
        justificacion: 'j',
        tags: ['angulos'],
      }));
    },
    indexItem: async () => {},
  };
  const generator = { generate: async () => ({ items: [], parseStatus: 'OK' as const }) };
  const persistence = {
    itemsRespondidosPor: async () => [],
    createGenerationRequest: async () => {},
    saveGeneratedItems: async () => [],
    markGenerationError: async () => {},
  };

  const svc = new FuentePreguntasService(
    generator as never,
    bank as never,
    persistence as never,
  );
  return { svc, pedidoAlBanco };
}

test('el tema de la sección llega al banco', async () => {
  const { svc, pedidoAlBanco } = servicio();
  await svc.obtener({ area: 'MAT', dificultad: 'media', n: 5, tema: 'angulos', excluirRespondidas: false });
  assert.equal(pedidoAlBanco.length, 1);
  assert.equal(pedidoAlBanco[0]!.tema, 'angulos');
});

test('sin tema, el banco lo recibe como undefined y filtra por área', async () => {
  // Simulacro y duelos piden sin tema y no deben cambiar.
  const { svc, pedidoAlBanco } = servicio();
  await svc.obtener({ area: 'LC', dificultad: 'media', n: 3, excluirRespondidas: false });
  assert.equal(pedidoAlBanco[0]!.tema, undefined);
  assert.equal(pedidoAlBanco[0]!.area, 'LC');
});
