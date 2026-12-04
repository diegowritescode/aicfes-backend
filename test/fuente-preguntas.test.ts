import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { FuentePreguntasService } from '../src/items/services/fuente-preguntas.service';

/**
 * Where a practice question comes from: the bank first, generation for
 * the shortfall.
 *
 * These pin the policy the service exists to hold — the bank is drawn
 * before the model is called, only the gap is generated, a learner's
 * already-answered items are kept out of the draw (for Entrenar), and
 * generation still feeds the bank. Driving the real bank, generator and
 * db would mean standing up Postgres and OpenAI, so each collaborator is
 * a stub and the assertions are on what the service does with them.
 */

function filaBanco(id: string) {
  return {
    id,
    area: 'MAT',
    dificultad: 'media',
    contexto: null,
    pregunta: `Pregunta de banco ${id}`,
    opciones: { A: '1', B: '2', C: '3', D: '4' },
    respuesta_correcta: 'A',
    explicaciones: null,
    distractores: null,
    figura: null,
    tags: [],
  };
}

function itemGenerado(n: number) {
  return {
    area: 'MAT',
    dificultad: 'media',
    contexto: `Contexto generado ${n}`,
    pregunta: `Pregunta generada ${n}`,
    opciones: { A: '1', B: '2', C: '3', D: '4' },
    respuesta_correcta: 'A',
    distractores: {},
    explicaciones: {},
    figura: null,
  };
}

function servicio(opts: {
  banco?: Record<string, unknown>[];
  generados?: ReturnType<typeof itemGenerado>[];
  respondidas?: string[];
  bancoRoto?: boolean;
} = {}) {
  const llamadas = { draw: 0, generate: 0, respondidasLeidas: 0, index: 0 };
  let drawExcludeIds: string[] = [];

  const bank = {
    draw: async (p: { excludeIds?: string[] }) => {
      llamadas.draw++;
      drawExcludeIds = p.excludeIds ?? [];
      if (opts.bancoRoto) throw new Error('banco caído');
      return opts.banco ?? [];
    },
    indexItem: async () => {
      llamadas.index++;
    },
  };
  const generator = {
    generate: async () => {
      llamadas.generate++;
      const items = opts.generados ?? [];
      return { items, rawModelOutput: '{}', parseStatus: 'OK' as const };
    },
  };
  const persistence = {
    itemsRespondidosPor: async () => {
      llamadas.respondidasLeidas++;
      return opts.respondidas ?? [];
    },
    createGenerationRequest: async () => {},
    saveGeneratedItems: async ({ items }: { items: unknown[] }) =>
      items.map((_, i) => ({ id: `gen-${i}` })),
    markGenerationError: async () => {},
  };

  const svc = new FuentePreguntasService(
    generator as never,
    bank as never,
    persistence as never,
  );
  return { svc, llamadas, excludeIdsDelDraw: () => drawExcludeIds };
}

test('banco cubre todo: no llama al generador', async () => {
  const { svc, llamadas } = servicio({ banco: [filaBanco('a'), filaBanco('b')] });
  const r = await svc.obtener({ area: 'MAT', dificultad: 'media', n: 2, userId: 'u1' });
  assert.equal(r.items.length, 2);
  assert.equal(r.requestId, null, 'sin generación, sin requestId');
  assert.equal(llamadas.generate, 0, 'no debió generar nada');
});

test('banco parcial: genera solo el faltante', async () => {
  const { svc, llamadas } = servicio({
    banco: [filaBanco('a'), filaBanco('b')],
    generados: [itemGenerado(1), itemGenerado(2), itemGenerado(3)],
  });
  const r = await svc.obtener({ area: 'MAT', dificultad: 'media', n: 5, userId: 'u1' });
  assert.equal(r.items.length, 5, '2 del banco + 3 generadas');
  assert.equal(llamadas.generate, 1, 'una sola generación, del faltante');
  assert.notEqual(r.requestId, null);
});

test('banco vacío: genera todo', async () => {
  const { svc, llamadas } = servicio({
    banco: [],
    generados: [itemGenerado(1), itemGenerado(2)],
  });
  const r = await svc.obtener({ area: 'MAT', dificultad: 'media', n: 2, userId: 'u1' });
  assert.equal(r.items.length, 2);
  assert.equal(llamadas.generate, 1);
});

test('Entrenar excluye lo que el usuario ya respondió', async () => {
  const { svc, llamadas, excludeIdsDelDraw } = servicio({
    banco: [filaBanco('a')],
    respondidas: ['vieja-1', 'vieja-2'],
  });
  await svc.obtener({ area: 'MAT', dificultad: 'media', n: 1, userId: 'u1' });
  assert.equal(llamadas.respondidasLeidas, 1, 'leyó el historial');
  assert.deepEqual(
    excludeIdsDelDraw().sort(),
    ['vieja-1', 'vieja-2'],
    'las respondidas se pasaron al banco como excludeIds',
  );
});

test('Contrarreloj (excluirRespondidas:false) no mira el historial', async () => {
  const { svc, llamadas } = servicio({ banco: [filaBanco('a')], respondidas: ['x'] });
  await svc.obtener({
    area: 'MAT',
    dificultad: 'media',
    n: 1,
    userId: 'u1',
    excluirRespondidas: false,
  });
  assert.equal(llamadas.respondidasLeidas, 0, 'no leyó el historial');
});

test('las respondidas se combinan con el excluir explícito', async () => {
  const { svc, excludeIdsDelDraw } = servicio({
    banco: [filaBanco('a')],
    respondidas: ['resp-1'],
  });
  await svc.obtener({
    area: 'MAT',
    dificultad: 'media',
    n: 1,
    userId: 'u1',
    excluir: ['explicita-1'],
  });
  assert.deepEqual(
    excludeIdsDelDraw().sort(),
    ['explicita-1', 'resp-1'],
    'excluir explícito + respondidas, sin duplicar',
  );
});

test('un fallo del banco no detiene: cae a generación', async () => {
  const { svc, llamadas } = servicio({ bancoRoto: true, generados: [itemGenerado(1)] });
  const r = await svc.obtener({ area: 'MAT', dificultad: 'media', n: 1, userId: 'u1' });
  assert.equal(r.items.length, 1, 'generó pese al banco caído');
  assert.equal(llamadas.generate, 1);
});
