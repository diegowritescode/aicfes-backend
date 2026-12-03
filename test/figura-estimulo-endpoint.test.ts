import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { FigurasController } from '../src/figuras/figuras.controller';

/**
 * Serving a shared stimulus's figure (ADR 0038). A group of questions
 * reads one figure, drawn once from the stored spec — the same way an
 * item's own figure is served, but looked up on Estimulo.
 */

function controladorCon(estimulo: { figura: unknown } | null) {
  const prisma = {
    estimulo: {
      findUnique: async () => estimulo,
    },
  };
  return new FigurasController(prisma as never);
}

const figuraBuena = {
  plantilla: 'graficaBarras',
  parametros: { datos: [{ etiqueta: 'A', valor: 3 }, { etiqueta: 'B', valor: 5 }] },
};

test('dibuja la figura de un estímulo como SVG bien formado', async () => {
  const c = controladorCon({ figura: figuraBuena });
  const svg = await c.svgEstimulo('E1', {} as never);
  assert.match(svg, /^<svg/);
  assert.match(svg, /<\/svg>$/);
});

test('un estímulo sin figura responde 404', async () => {
  const c = controladorCon({ figura: null });
  await assert.rejects(() => c.svgEstimulo('E1', {} as never), /no tiene figura/);
});

test('un estímulo inexistente responde 404', async () => {
  const c = controladorCon(null);
  await assert.rejects(() => c.svgEstimulo('nope', {} as never), /no tiene figura/);
});

test('una figura guardada que ya no se puede dibujar responde 404', async () => {
  // sectores vacío: graficaCircular exige al menos 2, así que la
  // validación guarda contra un spec que un cambio de plantilla rompió.
  const c = controladorCon({ figura: { plantilla: 'graficaCircular', parametros: { sectores: [] } } });
  await assert.rejects(() => c.svgEstimulo('E1', {} as never), /no se puede dibujar/);
});

test('el alt del estímulo es su descripción textual', async () => {
  const c = controladorCon({ figura: figuraBuena });
  const res = await c.altEstimulo('E1');
  assert.equal(res.ok, true);
  assert.ok(res.data.alt.length > 0);
});
