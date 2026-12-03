import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { hashEstimulo } from '../src/common/estimulo-hash';

/**
 * The dedup key for a shared stimulus (ADR 0038). Two generations that
 * land on the same passage must reuse one Estimulo row, so the hash has
 * to be stable across spelling and key-order noise while still telling
 * genuinely different stimuli apart.
 */

test('same text hashes alike despite case, accents and whitespace', () => {
  const a = hashEstimulo('LC', 'El  Río  Crecía.', null);
  const b = hashEstimulo('LC', 'el rio crecia', null);
  assert.equal(a, b);
});

test('different numbers in the text are different stimuli', () => {
  const a = hashEstimulo('MAT', 'La gráfica muestra 3 ciudades', null);
  const b = hashEstimulo('MAT', 'La gráfica muestra 4 ciudades', null);
  assert.notEqual(a, b);
});

test('area is part of the identity', () => {
  const a = hashEstimulo('LC', 'mismo texto', null);
  const b = hashEstimulo('SOC', 'mismo texto', null);
  assert.notEqual(a, b);
});

test('figura key order does not change the hash', () => {
  const uno = { plantilla: 'graficaBarras', parametros: { titulo: 'x', barras: [{ etiqueta: 'a', valor: 1 }] } };
  const dos = { parametros: { barras: [{ valor: 1, etiqueta: 'a' }], titulo: 'x' }, plantilla: 'graficaBarras' };
  assert.equal(hashEstimulo('SOC', null, uno), hashEstimulo('SOC', null, dos));
});

test('array order in a figura IS meaning and changes the hash', () => {
  const uno = { plantilla: 'graficaBarras', parametros: { barras: [{ etiqueta: 'a', valor: 1 }, { etiqueta: 'b', valor: 2 }] } };
  const dos = { plantilla: 'graficaBarras', parametros: { barras: [{ etiqueta: 'b', valor: 2 }, { etiqueta: 'a', valor: 1 }] } };
  assert.notEqual(hashEstimulo('SOC', null, uno), hashEstimulo('SOC', null, dos));
});

test('text-only and figure-only stimuli never collide', () => {
  const soloTexto = hashEstimulo('CN', 'agua', null);
  const soloFigura = hashEstimulo('CN', null, { plantilla: 'x', parametros: {} });
  assert.notEqual(soloTexto, soloFigura);
});

test('text plus figure differs from either part alone', () => {
  const fig = { plantilla: 'x', parametros: { n: 1 } };
  const ambos = hashEstimulo('CN', 'agua', fig);
  assert.notEqual(ambos, hashEstimulo('CN', 'agua', null));
  assert.notEqual(ambos, hashEstimulo('CN', null, fig));
});

test('stays total on an empty stimulus rather than throwing', () => {
  const h = hashEstimulo('LC', null, null);
  assert.equal(typeof h, 'string');
  assert.equal(h.length, 64);
  assert.equal(h, hashEstimulo('LC', '', null));
});
