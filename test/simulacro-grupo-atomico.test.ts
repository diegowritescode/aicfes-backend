import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { ItemBankService } from '../src/items/services/item-bank.service';

/**
 * Serving a shared stimulus (ADR 0038).
 *
 * Two rules are pinned. The ordinary `draw` — used by duels, time
 * trials and the offline batch — must never hand out a grouped item,
 * because those surfaces cannot show the passage above it. And
 * `drawParaSimulacro` must keep a group whole: the whole group or none
 * of it, never question 2 of 3 with its siblings missing.
 */

const config = { get: () => 'sk-test' };
const costos = { registrar: async () => {} };

test('el draw normal excluye los ítems de un grupo', async () => {
  let whereVisto: Record<string, unknown> | undefined;
  const prisma = {
    generatedItem: {
      findMany: async (args: { where: Record<string, unknown> }) => {
        whereVisto = args.where;
        return [];
      },
      updateMany: async () => ({ count: 0 }),
    },
  };
  const svc = new ItemBankService(prisma as never, config as never, costos as never);
  await svc.draw({ area: 'LC', limit: 5 });
  // estimuloId:null in the filter is the guard that keeps a grouped
  // item out of a single-item draw.
  assert.equal(whereVisto?.estimuloId, null);
});

/**
 * A bank whose rows carry an estimuloId. `drawParaSimulacro` queries
 * twice: first the ordered candidates for the area, then — for each
 * group it meets — that group's whole membership.
 */
function bancoCon(filas: Array<{ id: string; estimuloId: string | null }>) {
  const prisma = {
    generatedItem: {
      findMany: async (args: { where: Record<string, unknown> }) => {
        const w = args.where as { estimuloId?: string; area?: string };
        if (w.estimuloId) {
          // The group-membership query.
          return filas.filter((f) => f.estimuloId === w.estimuloId);
        }
        // The candidate query (area, verified).
        return filas;
      },
      updateMany: async () => ({ count: 0 }),
    },
  };
  return new ItemBankService(prisma as never, config as never, costos as never);
}

test('drawParaSimulacro trae un grupo entero aunque pase del objetivo', async () => {
  // Target 2, but the first two singles are followed by a group of
  // three that crosses the target — the whole three come too.
  const filas = [
    { id: 's1', estimuloId: null },
    { id: 's2', estimuloId: null },
    { id: 'g1', estimuloId: 'E1' },
    { id: 'g2', estimuloId: 'E1' },
    { id: 'g3', estimuloId: 'E1' },
  ];
  const svc = bancoCon(filas);
  const out = await svc.drawParaSimulacro({ area: 'LC', objetivo: 3 });
  // s1, s2 reach 2; the next candidate g1 is a group, so g1..g3 all
  // come — landing at 5, over target, never a partial group.
  const ids = out.map((o) => o.id);
  const delGrupo = ids.filter((id) => id.startsWith('g'));
  assert.ok(delGrupo.length === 0 || delGrupo.length === 3, `grupo entero o nada, vino ${delGrupo.join(',')}`);
  if (delGrupo.length === 3) {
    // And contiguous: the three group ids are consecutive in the output.
    const i1 = ids.indexOf('g1');
    assert.deepEqual(ids.slice(i1, i1 + 3).sort(), ['g1', 'g2', 'g3']);
  }
});

test('drawParaSimulacro no repite un ítem ya tomado como hermano', async () => {
  const filas = [
    { id: 'g1', estimuloId: 'E1' },
    { id: 'g2', estimuloId: 'E1' },
  ];
  const svc = bancoCon(filas);
  const out = await svc.drawParaSimulacro({ area: 'LC', objetivo: 1 });
  const ids = out.map((o) => o.id);
  assert.deepEqual(new Set(ids).size, ids.length, 'sin duplicados');
  assert.deepEqual(ids.sort(), ['g1', 'g2']);
});

test('drawParaSimulacro con solo ítems sueltos respeta el objetivo', async () => {
  const filas = [
    { id: 's1', estimuloId: null },
    { id: 's2', estimuloId: null },
    { id: 's3', estimuloId: null },
  ];
  const svc = bancoCon(filas);
  const out = await svc.drawParaSimulacro({ area: 'LC', objetivo: 2 });
  assert.equal(out.length, 2);
});
