import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../persistence/prisma.service';

/**
 * What each model request costs, and who it was for.
 *
 * Pricing a subscription needs the cost of serving one learner for a
 * month. Nothing recorded it, so any price would have been a guess —
 * and a subscription priced below its serving cost loses more money the
 * better it sells.
 *
 * Money is held in thousandths of a cent as integers. Floating point
 * drifts over millions of rows, and one request can cost a fraction of
 * a cent, so cents alone would round most of them to zero.
 */

/** US dollars per million tokens. */
interface Precio {
  readonly entrada: number;
  readonly salida: number;
}

const PRECIOS: Record<string, Precio> = {
  'gpt-5-mini': { entrada: 0.25, salida: 2.0 },
  'gpt-5': { entrada: 1.25, salida: 10.0 },
  'gpt-4o-mini': { entrada: 0.15, salida: 0.6 },
  'claude-opus-5-5': { entrada: 4.0, salida: 20.0 },
  'claude-sonnet-5-5': { entrada: 2.0, salida: 10.0 },
  'claude-haiku-5-5': { entrada: 0.1, salida: 0.5 },
  'text-embedding-3-small': { entrada: 0.02, salida: 0 },
};

/** Used when a model is not in the table, so cost is never silently zero. */
const PRECIO_DESCONOCIDO: Precio = { entrada: 5.0, salida: 20.0 };

export type Operacion =
  | 'generar'
  | 'verificar'
  | 'embedding'
  | 'retroalimentacion'
  | 'tutoria'
  /* The weekly report. Its own value rather than folded into
     `retroalimentacion`: it is the one call made per learner per week
     rather than per action, so it is the one whose cost has to be
     readable on its own before deciding whether it can stay. */
  | 'informe'
  /* Pre-generation the weekly plan asked for (ADR 0039), run by the
     background cron rather than by a learner. Its own value because the
     cron's daily budget is read from it alone, and because it is the
     product's spend, not a learner's — folding it into `generar` would
     make both the budget and the per-learner cost unreadable. */
  | 'generacion_dirigida'
  /* A hold written before the model is called, so concurrent requests
     see each other's intended spend and cannot all pass the same check.
     Reconciled away once the real cost lands. Counted toward the quota
     only while fresh — see RESERVA_TTL_MS. */
  | 'reserva';

/* How long a reservation counts against the quota. A generation is
   bounded by OPENAI_TIMEOUT_MS (180s); past this a reservation is a
   leak — a process that died mid-request — and must not keep a learner
   locked out, so the quota ignores it. Comfortably above the timeout. */
export const RESERVA_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class CostosService {
  private readonly log = new Logger(CostosService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Thousandths of a cent for a request, rounded up so it is never free. */
  static calcular(modelo: string, tokensEntrada: number, tokensSalida: number): number {
    const precio = PRECIOS[modelo] ?? PRECIO_DESCONOCIDO;
    const dolares =
      (tokensEntrada / 1_000_000) * precio.entrada + (tokensSalida / 1_000_000) * precio.salida;
    return Math.ceil(dolares * 100_000);
  }

  /**
   * Records one request. Never throws: a failure to write a cost row
   * must not fail the learner's request that produced it.
   */
  async registrar(params: {
    userId?: string | null;
    operacion: Operacion;
    modelo: string;
    tokensEntrada: number;
    tokensSalida: number;
    exito?: boolean;
  }): Promise<void> {
    try {
      await this.prisma.consumoLlm.create({
        data: {
          userId: params.userId ?? null,
          operacion: params.operacion,
          modelo: params.modelo,
          tokensEntrada: params.tokensEntrada,
          tokensSalida: params.tokensSalida,
          costoMilicent: CostosService.calcular(
            params.modelo,
            params.tokensEntrada,
            params.tokensSalida,
          ),
          exito: params.exito ?? true,
        },
      });
    } catch (error) {
      this.log.warn(`Could not record cost: ${error}`);
    }
  }

  /**
   * What one learner has cost over a window, in US dollars.
   *
   * Counts real spend (every operation) plus the reservations that are
   * still fresh: a reservation is an intended spend not yet billed, and
   * a concurrent request has to see it or two requests pass the same
   * check. A reservation older than RESERVA_TTL_MS is a leak from a
   * request that never finished and is excluded, so it cannot lock a
   * learner out forever.
   */
  async costoUsuario(userId: string, desde: Date): Promise<{ dolares: number; peticiones: number }> {
    const corteReserva = new Date(Date.now() - RESERVA_TTL_MS);
    const r = await this.prisma.consumoLlm.aggregate({
      where: {
        userId,
        createdAt: { gte: desde },
        /* A real cost row always counts; a reservation counts only while
           fresh. */
        OR: [
          { operacion: { not: 'reserva' } },
          { operacion: 'reserva', createdAt: { gte: corteReserva } },
        ],
      },
      _sum: { costoMilicent: true },
      _count: { _all: true },
    });
    return {
      dolares: (r._sum.costoMilicent ?? 0) / 100_000,
      peticiones: r._count._all,
    };
  }

  /**
   * Hold `costoMilicent` against the quota before the model is called,
   * inside a transaction so two concurrent requests cannot both read a
   * spend that does not yet include the other's intent.
   *
   * Returns the reservation's id when the hold fits under `topeMilicent`,
   * or null when it does not — the caller refuses the request on null.
   * The row is reconciled by `liberarReserva` once the real cost is
   * recorded, and falls out of the quota on its own after RESERVA_TTL_MS
   * if the process dies first.
   */
  async reservar(params: {
    userId: string;
    desde: Date;
    costoMilicent: number;
    topeMilicent: number;
  }): Promise<string | null> {
    const corteReserva = new Date(Date.now() - RESERVA_TTL_MS);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const actual = await tx.consumoLlm.aggregate({
          where: {
            userId: params.userId,
            createdAt: { gte: params.desde },
            OR: [
              { operacion: { not: 'reserva' } },
              { operacion: 'reserva', createdAt: { gte: corteReserva } },
            ],
          },
          _sum: { costoMilicent: true },
        });
        const gastado = actual._sum.costoMilicent ?? 0;
        if (gastado + params.costoMilicent > params.topeMilicent) {
          return null;
        }
        const fila = await tx.consumoLlm.create({
          data: {
            userId: params.userId,
            operacion: 'reserva',
            modelo: 'reserva',
            tokensEntrada: 0,
            tokensSalida: 0,
            costoMilicent: params.costoMilicent,
            exito: true,
          },
          select: { id: true },
        });
        return fila.id;
      });
    } catch (error) {
      /* A reservation that cannot be written must not take the learner's
         request down — but it also must not silently grant unlimited
         spend. Returning null refuses the request, which is the safe
         direction: the learner retries, rather than the owner paying for
         an unmetered burst. */
      this.log.warn(`No se pudo reservar cuota para ${params.userId}: ${error}`);
      return null;
    }
  }

  /** Drop a reservation once its real cost has been recorded (or the
      request failed). Never throws: a stuck reservation expires by TTL. */
  async liberarReserva(reservaId: string): Promise<void> {
    try {
      await this.prisma.consumoLlm.deleteMany({
        where: { id: reservaId, operacion: 'reserva' },
      });
    } catch (error) {
      this.log.warn(`No se pudo liberar la reserva ${reservaId}: ${error}`);
    }
  }

  /**
   * The number a price is set from: what the median learner costs, not
   * the mean. A handful of heavy users pull the mean far above what
   * most people actually cost.
   */
  async costoPorUsuario(desde: Date): Promise<{
    usuarios: number;
    medianaDolares: number;
    promedioDolares: number;
    p90Dolares: number;
    totalDolares: number;
  }> {
    const filas = await this.prisma.consumoLlm.groupBy({
      by: ['userId'],
      where: { userId: { not: null }, createdAt: { gte: desde } },
      _sum: { costoMilicent: true },
    });

    const costos = filas
      .map((f) => (f._sum.costoMilicent ?? 0) / 100_000)
      .sort((a, b) => a - b);

    if (costos.length === 0) {
      return { usuarios: 0, medianaDolares: 0, promedioDolares: 0, p90Dolares: 0, totalDolares: 0 };
    }

    const total = costos.reduce((s, c) => s + c, 0);
    const en = (q: number) => costos[Math.min(costos.length - 1, Math.floor(costos.length * q))] ?? 0;

    return {
      usuarios: costos.length,
      medianaDolares: en(0.5),
      promedioDolares: total / costos.length,
      p90Dolares: en(0.9),
      totalDolares: total,
    };
  }

  /** Where the money goes, by operation. */
  async porOperacion(desde: Date): Promise<Array<{ operacion: string; dolares: number; peticiones: number }>> {
    const filas = await this.prisma.consumoLlm.groupBy({
      by: ['operacion'],
      where: { createdAt: { gte: desde } },
      _sum: { costoMilicent: true },
      _count: { _all: true },
    });
    return filas
      .map((f) => ({
        operacion: f.operacion,
        dolares: (f._sum.costoMilicent ?? 0) / 100_000,
        peticiones: f._count._all,
      }))
      .sort((a, b) => b.dolares - a.dolares);
  }

  /**
   * The learners who cost the most over a window, most first.
   *
   * This is the view that catches abuse while it happens: a script that
   * created many accounts shows up as a cluster of users each near the
   * daily cap, and one account far above the rest is a leak. Nothing read
   * the cost tables before, so the first sign of a drained balance was
   * the invoice — this is what makes it visible in the app instead.
   */
  async topGastadores(
    desde: Date,
    limite = 20,
  ): Promise<Array<{ userId: string; dolares: number; peticiones: number }>> {
    const filas = await this.prisma.consumoLlm.groupBy({
      by: ['userId'],
      where: { userId: { not: null }, createdAt: { gte: desde } },
      _sum: { costoMilicent: true },
      _count: { _all: true },
    });
    return filas
      .map((f) => ({
        userId: f.userId as string,
        dolares: (f._sum.costoMilicent ?? 0) / 100_000,
        peticiones: f._count._all,
      }))
      .sort((a, b) => b.dolares - a.dolares)
      .slice(0, Math.max(1, Math.min(limite, 100)));
  }
}

export default CostosService;
