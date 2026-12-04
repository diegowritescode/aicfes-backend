import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  filasParaCola,
  faltanParaObjetivo,
  temaComoLoBuscaElBanco,
  temasDelPlan,
  DIFICULTADES_A_SEMBRAR,
  OBJETIVO_POR_TEMA,
} from '../src/calidad/model/siembra-dirigida';

/**
 * Targeted pre-generation (ADR 0039), the decisions that do not need a
 * database. The service wires these to Prisma and the generator; these
 * tests pin the rules the ADR commits to, so a refactor of the service
 * cannot quietly change them.
 */

test('un tema del plan se encola una vez por dificultad a sembrar', () => {
  const filas = filasParaCola([{ area: 'MAT', tema: 'angulos', prioridad: 40 }]);
  assert.equal(filas.length, DIFICULTADES_A_SEMBRAR.length);
  const dificultades = filas.map((f) => f.dificultad).sort();
  assert.deepEqual(dificultades, [...DIFICULTADES_A_SEMBRAR].sort());
  for (const f of filas) {
    assert.equal(f.area, 'MAT');
    assert.equal(f.tema, 'angulos');
    assert.equal(f.prioridad, 40, 'la prioridad del tema viaja a cada fila');
  }
});

test('no se siembra la dificultad fácil', () => {
  // Un tema que el estudiante falla no se practica en fácil: sería
  // gastar presupuesto en las preguntas que menos ayudan.
  const filas = filasParaCola([{ area: 'CN', tema: 'leyes-de-newton', prioridad: 60 }]);
  assert.ok(!filas.some((f) => f.dificultad === 'facil'));
});

test('sin temas no se encola nada', () => {
  assert.deepEqual(filasParaCola([]), []);
});

test('faltanParaObjetivo es el déficit, nunca negativo', () => {
  assert.equal(faltanParaObjetivo(0), OBJETIVO_POR_TEMA, 'banco vacío: faltan todas');
  assert.equal(faltanParaObjetivo(OBJETIVO_POR_TEMA), 0, 'justo en el objetivo: no falta');
  assert.equal(
    faltanParaObjetivo(OBJETIVO_POR_TEMA + 5),
    0,
    'por encima del objetivo: no falta (no se genera de más)',
  );
  assert.equal(faltanParaObjetivo(1, 4), 3, 'objetivo configurable');
});

test('el tema se busca como lo guarda el banco (igual que el draw)', () => {
  // Debe coincidir con la normalización de ItemBankService.draw:
  // trim, minúsculas, espacios a guiones. NADA más, para contar
  // exactamente lo que el draw servirá.
  assert.equal(temaComoLoBuscaElBanco('  Leyes De Newton '), 'leyes-de-newton');
  assert.equal(temaComoLoBuscaElBanco('razonamiento cuantitativo'), 'razonamiento-cuantitativo');
  // Un tema que ya viene normalizado del perfil queda igual (idempotente).
  assert.equal(temaComoLoBuscaElBanco('leyes-de-newton'), 'leyes-de-newton');
});

test('temasDelPlan sigue al plan, no a la lista entera de débiles', () => {
  const plan = [
    { area: 'MAT', tema: 'angulos' },
    { area: 'CN', tema: 'leyes-de-newton' },
  ];
  const debiles = [
    { area: 'MAT', tema: 'angulos', aciertoPorcentaje: 30 },
    { area: 'CN', tema: 'leyes-de-newton', aciertoPorcentaje: 55 },
    // Débil pero NO en el plan: no debe sembrarse.
    { area: 'LC', tema: 'inferencia', aciertoPorcentaje: 40 },
  ];
  const salida = temasDelPlan(plan, debiles);
  assert.equal(salida.length, 2, 'solo los dos que el plan nombró');
  assert.ok(!salida.some((t) => t.tema === 'inferencia'));
});

test('la prioridad de siembra es peor-acierto-primero', () => {
  const plan = [
    { area: 'MAT', tema: 'angulos' },
    { area: 'CN', tema: 'leyes-de-newton' },
  ];
  const debiles = [
    { area: 'MAT', tema: 'angulos', aciertoPorcentaje: 30 },
    { area: 'CN', tema: 'leyes-de-newton', aciertoPorcentaje: 55 },
  ];
  const salida = temasDelPlan(plan, debiles);
  const angulos = salida.find((t) => t.tema === 'angulos')!;
  const newton = salida.find((t) => t.tema === 'leyes-de-newton')!;
  assert.equal(angulos.prioridad, 70);
  assert.equal(newton.prioridad, 45);
  assert.ok(
    angulos.prioridad > newton.prioridad,
    'el tema con menos acierto se siembra antes',
  );
});

test('una acción del plan sin tema débil que la respalde se descarta', () => {
  // planConTemasReales debería haberla quitado; si una se cuela, sin
  // acierto no hay forma de ordenarla, así que no se siembra.
  const plan = [{ area: 'MAT', tema: 'inventado' }];
  const debiles = [{ area: 'MAT', tema: 'angulos', aciertoPorcentaje: 30 }];
  assert.deepEqual(temasDelPlan(plan, debiles), []);
});

test('una acción con campos vacíos no rompe ni se siembra', () => {
  const plan = [{ area: undefined, tema: undefined }, { area: 'MAT', tema: 'angulos' }];
  const debiles = [{ area: 'MAT', tema: 'angulos', aciertoPorcentaje: 30 }];
  const salida = temasDelPlan(plan, debiles);
  assert.equal(salida.length, 1);
  assert.equal(salida[0].tema, 'angulos');
});
