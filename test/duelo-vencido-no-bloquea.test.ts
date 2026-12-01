import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { DuelosService } from '../src/duelos/duelos.service';

/**
 * Un duelo vencido deja de contar como abierto.
 *
 * El defecto, reportado desde un navegador y reproducido contra la
 * base de producción: `expiraEn` se escribía al crear el duelo y
 * después no lo leía nada que decidiera. Un duelo que nadie responde
 * vence, la lista lo sigue mostrando como «sin responder todavía»
 * sin forma de cerrarlo, y el contador de `retar` lo cuenta como
 * abierto para siempre. El resultado es que no se puede volver a
 * retar a esa persona nunca, y no hay salida desde la app.
 *
 * La prueba no mira el mensaje ni el resultado: mira **la consulta**,
 * porque el arreglo es exactamente un filtro en el `where`. Si
 * alguien lo quita, aquí falla.
 */

function servicio(capturar: (where: unknown) => void) {
  const prisma = {
    user: {
      findUnique: async () => ({
        tutorAutorizoEn: new Date(),
        alias: 'rival',
        aliasBuscable: true,
      }),
    },
    bloqueo: { findFirst: async () => null },
    duelo: {
      count: async ({ where }: { where: Record<string, unknown> }) => {
        /* Dos `count` corren en el mismo `Promise.all`: el de duelos
           con ESTE rival y el de invitaciones de hoy. Solo interesa
           el primero, que es el que lleva `estado`. */
        if (where.estado) capturar(where);
        return 0;
      },
    },
  };

  return new DuelosService(
    prisma as never,
    { pedir: async () => [] } as never,
    null as never,
    null as never,
    { get: () => undefined } as never,
    /* PushService: `enviar` nunca lanza y aquí no se llega a usar,
       pero un null explotaría si el flujo avanzara más de lo que
       esta prueba espera — que es justo la señal que se quiere. */
    { enviar: async () => undefined } as never,
  );
}

test('el contador de duelos abiertos excluye los vencidos', async () => {
  let visto: Record<string, unknown> | null = null;
  const s = servicio((w) => {
    visto = w as Record<string, unknown>;
  });

  await s.retar('yo', 'rival').catch(() => undefined);

  assert.ok(visto, 'no se consultaron los duelos abiertos');
  const filtro = visto!.expiraEn as { gt?: Date } | undefined;
  assert.ok(
    filtro && filtro.gt instanceof Date,
    'el contador no filtra por `expiraEn`: un duelo vencido vuelve a bloquear',
  );
  /* Contra «ahora», no contra una fecha fija: un duelo que vence en
     el pasado no cuenta, uno que vence mañana sí. */
  assert.ok(
    Math.abs(filtro!.gt!.getTime() - Date.now()) < 5000,
    '`expiraEn` se compara contra algo que no es el momento actual',
  );
});
