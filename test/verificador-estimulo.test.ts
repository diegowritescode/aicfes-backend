import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { AnswerVerifierService, type Verdict, type EstimuloContexto } from '../src/items/services/answer-verifier.service';
import type { Item } from '../src/items/schemas/item.schema';

/**
 * A grouped question is unanswerable without its shared stimulus. The
 * verifier must be shown that stimulus, or it solves a question that
 * reads "según el texto anterior" with no text — and its agreement
 * would prove nothing (ADR 0038).
 */

const item = {
  area: 'LC',
  dificultad: 'media',
  plantilla: 'comprensión',
  contexto: 'La pregunta se refiere a la última oración.',
  pregunta: '¿Qué pretende el autor con el cierre?',
  opciones: { A: 'Persuadir', B: 'Narrar', C: 'Describir', D: 'Ordenar' },
  respuesta_correcta: 'A',
  justificacion: 'El cierre apela al lector para moverlo a una postura, lo que corresponde a persuadir.',
  tags: ['intención'],
  distractores: { A: 'correcta', B: 'parcial', C: 'falsa', D: 'fuera' },
  explicaciones: {
    A: 'El cierre mueve al lector a una postura, por eso persuade al que lee.',
    B: 'No se narra un hecho en la oración final del texto propuesto aquí.',
    C: 'No hay una descripción en el cierre del texto que se está evaluando.',
    D: 'No se da ninguna orden explícita al lector en ese cierre del texto.',
  },
} as unknown as Item;

// A verifier whose cross-family model records the prompt it is given.
function verifierCapturando() {
  const capturado: { prompt?: string } = {};
  const claude = {
    disponible: true,
    resolver: async (prompt: string) => {
      capturado.prompt = prompt;
      return { respuesta: 'A', confianza: 'alta', problema: 'ninguno' } as Verdict;
    },
  };
  const openai = { createStructured: async () => ({ respuesta: 'A', confianza: 'alta', problema: 'ninguno' }) };
  const config = { get: (_k: string, d?: string) => d ?? 'true' };
  const svc = new AnswerVerifierService(openai as never, claude as never, config as never);
  return { svc, capturado };
}

test('el verificador ve el texto compartido del estímulo', async () => {
  const { svc, capturado } = verifierCapturando();
  const estimulo: EstimuloContexto = { texto: 'EL_TEXTO_COMPARTIDO_UNICO', figura: null };
  const res = await svc.verify(item, null, estimulo);
  assert.equal(res.accepted, true);
  assert.match(capturado.prompt ?? '', /EL_TEXTO_COMPARTIDO_UNICO/);
  // The stimulus comes before the question's own context.
  const iTexto = (capturado.prompt ?? '').indexOf('EL_TEXTO_COMPARTIDO_UNICO');
  const iCtx = (capturado.prompt ?? '').indexOf('última oración');
  assert.ok(iTexto >= 0 && iTexto < iCtx, 'el texto compartido va antes del contexto propio');
});

test('sin estímulo el prompt no inventa un texto compartido', async () => {
  const { svc, capturado } = verifierCapturando();
  await svc.verify(item, null);
  assert.doesNotMatch(capturado.prompt ?? '', /Texto compartido/);
});

test('una figura compartida entra como su descripción textual', async () => {
  const { svc, capturado } = verifierCapturando();
  const estimulo: EstimuloContexto = {
    texto: null,
    figura: { plantilla: 'graficaBarras', parametros: { datos: [{ etiqueta: 'A', valor: 3 }, { etiqueta: 'B', valor: 5 }] } },
  };
  await svc.verify(item, null, estimulo);
  assert.match(capturado.prompt ?? '', /Figura compartida/);
});
