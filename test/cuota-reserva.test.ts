import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { CuotaService } from '../src/calidad/cuota.service';
import { CostosService, RESERVA_TTL_MS } from '../src/calidad/costos.service';

/**
 * The reservation is what stops two concurrent requests from both
 * passing the same spend check and overrunning the OpenAI quota. These
 * pin the two halves: CuotaService refuses when the hold does not fit,
 * and CostosService.reservar writes the hold atomically against the
 * current spend — including other fresh reservations — and excludes a
 * stale one so a crashed request cannot lock a learner out.
 */

function servicioCuota(opciones: {
  gastado: number;
  reservaDevuelve: string | null;
}): { cuota: CuotaService; reservasPedidas: number } {
  let reservasPedidas = 0;
  const costos = {
    costoUsuario: async () => ({ dolares: opciones.gastado, peticiones: 1 }),
    reservar: async () => {
      reservasPedidas += 1;
      return opciones.reservaDevuelve;
    },
    liberarReserva: async () => {},
  };
  const config = {
    get: (clave: string) => {
      if (clave === 'CUOTA_DIARIA_GRATIS_USD') return 0.25;
      if (clave === 'COSTO_ESTIMADO_PREGUNTA_USD') return 0.009;
      return undefined;
    },
  };
  const prisma = { user: { findUnique: async () => null } };
  const cuota = new CuotaService(costos as never, config as never, prisma as never);
  return {
    cuota,
    get reservasPedidas() {
      return reservasPedidas;
    },
  } as never;
}

test('reservarGeneracion acepta y devuelve id cuando el hold cabe', async () => {
  const { cuota } = servicioCuota({ gastado: 0, reservaDevuelve: 'res-1' });
  const r = await cuota.reservarGeneracion('u1', 5, 'gratis');
  assert.equal(r.permitido, true);
  assert.equal(r.reservaId, 'res-1');
});

test('reservarGeneracion rechaza cuando la reserva no cupo (null)', async () => {
  // reservar devuelve null = otra petición concurrente tomó el cupo.
  const { cuota } = servicioCuota({ gastado: 0, reservaDevuelve: null });
  const r = await cuota.reservarGeneracion('u1', 5, 'gratis');
  assert.equal(r.permitido, false);
  assert.equal(r.reservaId, null);
});

test('reservarGeneracion no intenta reservar si ya agotó el día', async () => {
  const stub = servicioCuota({ gastado: 1.0, reservaDevuelve: 'res-x' });
  const r = await stub.cuota.reservarGeneracion('u1', 1, 'gratis');
  assert.equal(r.permitido, false);
  // No debe ni pedir reserva: el día ya está gastado.
  assert.equal((stub as never as { reservasPedidas: number }).reservasPedidas, 0);
});

/* ---- El núcleo atómico de CostosService.reservar ---- */

/** Fake de prisma: una lista de filas en memoria, con transacción y
    aggregate que respetan el filtro de reserva fresca. */
function prismaFake(filas: Array<{ operacion: string; costoMilicent: number; createdAt: Date }>) {
  let seq = 0;
  const tx = {
    consumoLlm: {
      aggregate: async (args: any) => {
        const corte: Date | undefined = args.where.OR?.[1]?.createdAt?.gte;
        const suma = filas
          .filter((f) => {
            if (f.operacion !== 'reserva') return true;
            return corte ? f.createdAt >= corte : true;
          })
          .reduce((s, f) => s + f.costoMilicent, 0);
        return { _sum: { costoMilicent: suma } };
      },
      create: async (args: any) => {
        seq += 1;
        filas.push({
          operacion: args.data.operacion,
          costoMilicent: args.data.costoMilicent,
          createdAt: new Date(),
        });
        return { id: `res-${seq}` };
      },
    },
  };
  return {
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
}

test('reservar escribe el hold y cuenta contra reservas frescas', async () => {
  const filas: Array<{ operacion: string; costoMilicent: number; createdAt: Date }> = [];
  const costos = new CostosService(prismaFake(filas) as never);

  // Tope 1000. Primera reserva de 600 cabe.
  const a = await costos.reservar({
    userId: 'u1',
    desde: new Date(Date.now() - 3600_000),
    costoMilicent: 600,
    topeMilicent: 1000,
  });
  assert.ok(a, 'la primera reserva cabe');

  // Segunda de 600: 600 ya reservado + 600 = 1200 > 1000 -> rechaza.
  const b = await costos.reservar({
    userId: 'u1',
    desde: new Date(Date.now() - 3600_000),
    costoMilicent: 600,
    topeMilicent: 1000,
  });
  assert.equal(b, null, 'la segunda reserva concurrente NO cabe: la primera ya cuenta');
});

test('una reserva vencida no cuenta contra la cuota', async () => {
  const vieja = new Date(Date.now() - RESERVA_TTL_MS - 1000);
  const filas = [{ operacion: 'reserva', costoMilicent: 900, createdAt: vieja }];
  const costos = new CostosService(prismaFake(filas) as never);

  // La reserva vieja (900) debe ignorarse, así que 600 cabe bajo 1000.
  const r = await costos.reservar({
    userId: 'u1',
    desde: new Date(Date.now() - 3600_000),
    costoMilicent: 600,
    topeMilicent: 1000,
  });
  assert.ok(r, 'una reserva huérfana no debe bloquear a un learner para siempre');
});
