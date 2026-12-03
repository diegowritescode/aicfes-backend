import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { mapConLimite } from '../src/common/concurrencia';

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('devuelve resultados en orden de entrada, no de término', async () => {
  // El primero tarda más que el resto: si el orden siguiera al término,
  // saldría al final. Debe salir primero.
  const r = await mapConLimite([30, 5, 5, 5], 4, async (ms, i) => {
    await dormir(ms);
    return i;
  });
  assert.deepEqual(r, [0, 1, 2, 3]);
});

test('nunca corre más de `limite` a la vez', async () => {
  let enVuelo = 0;
  let maximo = 0;
  await mapConLimite(Array.from({ length: 10 }, (_, i) => i), 3, async () => {
    enVuelo++;
    maximo = Math.max(maximo, enVuelo);
    await dormir(10);
    enVuelo--;
  });
  assert.ok(maximo <= 3, `máximo en vuelo ${maximo} > 3`);
  assert.equal(maximo, 3, 'usa toda la concurrencia disponible');
});

test('lista vacía no llama al mapper y devuelve []', async () => {
  let llamadas = 0;
  const r = await mapConLimite([], 3, async () => {
    llamadas++;
    return 1;
  });
  assert.deepEqual(r, []);
  assert.equal(llamadas, 0);
});

test('límite mayor que la lista no rompe', async () => {
  const r = await mapConLimite([1, 2], 10, async (x) => x * 2);
  assert.deepEqual(r, [2, 4]);
});

test('límite 0 o negativo se trata como 1, no se cuelga', async () => {
  const r = await mapConLimite([1, 2, 3], 0, async (x) => x);
  assert.deepEqual(r, [1, 2, 3]);
});

test('una rejección se propaga (fail fast)', async () => {
  await assert.rejects(
    mapConLimite([1, 2, 3], 2, async (x) => {
      if (x === 2) throw new Error('boom');
      return x;
    }),
    /boom/,
  );
});
