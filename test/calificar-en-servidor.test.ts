import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { calificarEnServidor } from '../src/dashboard/utils/calificar-respuesta';

/**
 * The server must not take the client's word for whether an answer was
 * right. In contrarreloj the correct answer travels with the question,
 * so a scripted client could claim a perfect round. These cases pin the
 * rule that closes that: re-derive the verdict from the stored item.
 */

const BANCO = new Map([
  ['item-1', 'C'],
  ['item-2', 'A'],
]);

test('un cliente que miente "correcto" se recalifica a falso', () => {
  const r = calificarEnServidor(
    { itemId: 'item-1', selectedAnswer: 'B', isCorrect: true },
    BANCO,
  );
  assert.equal(r, false, 'eligió B, la correcta es C: debe ser falso pese al claim');
});

test('un acierto real se confirma', () => {
  const r = calificarEnServidor(
    { itemId: 'item-1', selectedAnswer: 'C', isCorrect: true },
    BANCO,
  );
  assert.equal(r, true);
});

test('un cliente que marca "incorrecto" un acierto real se corrige a verdadero', () => {
  const r = calificarEnServidor(
    { itemId: 'item-2', selectedAnswer: 'A', isCorrect: false },
    BANCO,
  );
  assert.equal(r, true, 'la verdad del servidor manda en ambas direcciones');
});

test('un itemId que no existe no puede puntuar como correcto', () => {
  const r = calificarEnServidor(
    { itemId: 'no-existe', selectedAnswer: 'A', isCorrect: true },
    BANCO,
  );
  assert.equal(r, false);
});

test('sin itemId, no hay con qué recalificar: se conserva el claim', () => {
  assert.equal(
    calificarEnServidor({ selectedAnswer: 'A', isCorrect: true }, BANCO),
    true,
  );
  assert.equal(
    calificarEnServidor({ selectedAnswer: 'A', isCorrect: false }, BANCO),
    false,
  );
});

test('con itemId pero sin selectedAnswer, no se puede recalcular: se conserva el claim', () => {
  const r = calificarEnServidor(
    { itemId: 'item-1', isCorrect: true },
    BANCO,
  );
  assert.equal(r, true, 'no sabemos qué marcó; no empeoramos el caso que ya existía');
});

test('sin claim ni datos, por defecto falso', () => {
  assert.equal(calificarEnServidor({}, BANCO), false);
});
