import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { nanoid } from 'nanoid';
import { PrismaService } from '../persistence/prisma.service';
import { PersistenceService } from '../persistence/persistence.service';
import { ConfigService } from '@nestjs/config';
import { ItemGeneratorService } from '../items/services/item-generator.service';
import { CostosService } from './costos.service';
import {
  filasParaCola,
  faltanParaObjetivo,
  temaComoLoBuscaElBanco,
  OBJETIVO_POR_TEMA,
  type TemaParaSembrar,
} from './model/siembra-dirigida';
import type { Area, Dificultad } from '@prisma/client';

/**
 * Targeted pre-generation (ADR 0039): the weekly plan stocks the bank
 * ahead of the learner.
 *
 * Two halves. `encolar` is called when the plan is written (first open
 * of the week) and writes one queue row per weak topic and difficulty —
 * it never calls the model, so a learner who does not open the app
 * costs nothing. `drenar` is an hourly cron that generates for the
 * queue within three independent bounds: active learners only, skip
 * what the bank already stocks, and a daily budget. The training screen
 * then draws the stocked questions instead of waiting on a synchronous
 * model call.
 *
 * In-process, like the two crons that already live here, and safe there
 * for the same reason: every step is idempotent. A row is claimed
 * (`generando`) before the model call, so a second tick overlapping the
 * first does not generate it twice; a crash mid-generation leaves the
 * row `generando`, which `recuperarColgados` returns to the queue after
 * a grace period.
 */

/** Days since a learner's last answer, past which the cron skips them. */
const DIAS_ACTIVO = 14;

/** Queue rows processed per tick: one predictable burst, not a fan-out. */
const POR_TICK = 8;

/** Attempts before a row is parked as `fallido` rather than retried. */
const MAX_INTENTOS = 3;

/**
 * A row stuck in `generando` longer than this was abandoned by a crash
 * mid-tick; it is returned to `pendiente` so it is not lost. Longer than
 * any real generation, which is tens of seconds.
 */
const MINUTOS_COLGADO = 30;

/** Default daily budget for this operation, in dollars. */
const PRESUPUESTO_POR_DEFECTO = 2.0;

/** The operation tag, so this spend is visible on its own in ConsumoLlm. */
const OPERACION = 'generacion_dirigida';

@Injectable()
export class GeneracionDirigidaService {
  private readonly log = new Logger(GeneracionDirigidaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly persistence: PersistenceService,
    private readonly generator: ItemGeneratorService,
    private readonly costos: CostosService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Write the plan's weak topics into the queue. Idempotent: the unique
   * key means opening the plan twice in a week leaves one row per topic.
   * Never calls the model. Never throws — enqueueing is a side effect of
   * generating the report and must not break it.
   */
  async encolar(userId: string, temas: readonly TemaParaSembrar[]): Promise<void> {
    if (temas.length === 0) return;
    const filas = filasParaCola(temas);
    try {
      await this.prisma.colaGeneracionDirigida.createMany({
        data: filas.map((f) => ({
          userId,
          area: f.area as Area,
          tema: temaComoLoBuscaElBanco(f.tema),
          dificultad: f.dificultad as Dificultad,
          prioridad: f.prioridad,
        })),
        /* A topic already queued this week is left as it is — its
           status and attempt count are the live ones, not reset to
           pendiente by a second open. */
        skipDuplicates: true,
      });
    } catch (error) {
      const detalle = error instanceof Error ? error.message : String(error);
      this.log.warn(`No se pudo encolar siembra de ${userId}: ${detalle}`);
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async drenar(): Promise<void> {
    /* Turned off by setting the budget to 0: a deploy that does not want
       to spend on pre-generation yet sets GEN_DIRIGIDA_USD=0 and the
       cron does nothing but tidy up hung rows. */
    const presupuesto = this.presupuestoDiario();

    await this.recuperarColgados();

    if (presupuesto <= 0) return;

    if ((await this.gastoDeHoy()) >= presupuesto) {
      this.log.log(`Siembra dirigida: presupuesto del día agotado (${presupuesto} USD)`);
      return;
    }

    const filas = await this.prisma.colaGeneracionDirigida.findMany({
      where: { estado: 'pendiente' },
      orderBy: { prioridad: 'desc' },
      take: POR_TICK,
    });
    if (filas.length === 0) return;

    for (const fila of filas) {
      /* Re-check the budget each row: one row's generation can push the
         day over the line, and the next must not start. */
      if ((await this.gastoDeHoy()) >= presupuesto) {
        this.log.log('Siembra dirigida: presupuesto alcanzado a mitad del tick');
        break;
      }

      if (!(await this.estaActivo(fila.userId))) {
        /* Left pendiente, not failed: it drains the week the learner
           comes back. */
        continue;
      }

      await this.procesar(fila);
    }
  }

  /**
   * One queued row: skip if the bank already has enough, otherwise
   * generate the shortfall and persist it to the bank. Claims the row
   * first so overlapping ticks do not double-generate it.
   */
  private async procesar(fila: {
    id: string;
    userId: string;
    area: Area;
    tema: string;
    dificultad: Dificultad;
    intentos: number;
  }): Promise<void> {
    const enBanco = await this.stockEnBanco(fila.area, fila.tema, fila.dificultad);
    const faltan = faltanParaObjetivo(enBanco);

    if (faltan === 0) {
      await this.marcar(fila.id, 'hecho');
      this.log.debug(
        `Siembra ${fila.area}/${fila.tema}/${fila.dificultad}: banco ya tiene ${enBanco}/${OBJETIVO_POR_TEMA}`,
      );
      return;
    }

    /* Claim before the slow call. A row already `generando` is not
       re-taken by findMany (it filters on `pendiente`). */
    const reclamada = await this.prisma.colaGeneracionDirigida.updateMany({
      where: { id: fila.id, estado: 'pendiente' },
      data: { estado: 'generando', procesadoEn: new Date() },
    });
    if (reclamada.count === 0) return; // another tick took it

    const requestId = nanoid();
    try {
      await this.persistence.createGenerationRequest({
        requestId,
        area: fila.area,
        dificultad: fila.dificultad,
        tema: fila.tema,
        n: faltan,
        /* System-initiated: the spend is the product's, not a learner's,
           so it does not touch anyone's daily quota. It is tagged
           `generacion_dirigida` in ConsumoLlm and capped by this
           service's own budget instead. */
        userId: null,
      });

      const resultado = await this.generator.generate(
        {
          area: fila.area,
          dificultad: fila.dificultad,
          tema: fila.tema,
          n: faltan,
        },
        requestId,
        null,
        /* Tag the spend as targeted generation, not a learner's own. */
        OPERACION,
      );

      if (resultado.items.length === 0) {
        await this.persistence.markGenerationError(
          requestId,
          resultado.parseError || 'sin ítems',
          resultado.rawModelOutput,
        );
        await this.fallarOReintentar(fila.id, fila.intentos);
        return;
      }

      await this.persistence.saveGeneratedItems({
        requestId,
        items: resultado.items,
        rawModelOutput: resultado.rawModelOutput,
        parseStatus: resultado.parseStatus,
        parseError: resultado.parseError,
      });

      await this.marcar(fila.id, 'hecho');
      this.log.log(
        `Siembra ${fila.area}/${fila.tema}/${fila.dificultad}: +${resultado.items.length} al banco`,
      );
    } catch (error) {
      const detalle = error instanceof Error ? error.message : String(error);
      this.log.warn(`Siembra falló en ${fila.area}/${fila.tema}: ${detalle}`);
      try {
        await this.persistence.markGenerationError(requestId, detalle);
      } catch {
        /* The request row may not exist if createGenerationRequest is
           what threw; nothing to mark. */
      }
      await this.fallarOReintentar(fila.id, fila.intentos);
    }
  }

  /** How many verified items the bank already holds for this topic. */
  private async stockEnBanco(
    area: Area,
    tema: string,
    dificultad: Dificultad,
  ): Promise<number> {
    return this.prisma.generatedItem.count({
      where: {
        area,
        dificultad,
        verified: true,
        retirado: false,
        /* The same shape the draw matches on, so this counts what the
           draw will actually be able to serve. */
        tags: { array_contains: [temaComoLoBuscaElBanco(tema)] },
      },
    });
  }

  /** Did this learner answer anything in the active window? */
  private async estaActivo(userId: string): Promise<boolean> {
    const desde = new Date(Date.now() - DIAS_ACTIVO * 24 * 60 * 60 * 1000);
    const reciente = await this.prisma.answer.findFirst({
      where: { session: { userId }, createdAt: { gte: desde } },
      select: { id: true },
    });
    return reciente !== null;
  }

  private async fallarOReintentar(id: string, intentos: number): Promise<void> {
    const siguiente = intentos + 1;
    if (siguiente >= MAX_INTENTOS) {
      await this.prisma.colaGeneracionDirigida.update({
        where: { id },
        data: { estado: 'fallido', intentos: siguiente, procesadoEn: new Date() },
      });
    } else {
      /* Back to pendiente so a later tick retries, attempt count raised. */
      await this.prisma.colaGeneracionDirigida.update({
        where: { id },
        data: { estado: 'pendiente', intentos: siguiente, procesadoEn: new Date() },
      });
    }
  }

  private async marcar(id: string, estado: 'hecho' | 'fallido'): Promise<void> {
    await this.prisma.colaGeneracionDirigida.update({
      where: { id },
      data: { estado, procesadoEn: new Date() },
    });
  }

  /**
   * Return rows abandoned mid-generation to the queue. A crash between
   * claiming a row and finishing it leaves it `generando` forever
   * otherwise. Runs at the top of every tick, before new work.
   */
  private async recuperarColgados(): Promise<void> {
    const limite = new Date(Date.now() - MINUTOS_COLGADO * 60 * 1000);
    const { count } = await this.prisma.colaGeneracionDirigida.updateMany({
      where: { estado: 'generando', procesadoEn: { lt: limite } },
      data: { estado: 'pendiente' },
    });
    if (count > 0) {
      this.log.warn(`Siembra dirigida: ${count} filas colgadas devueltas a la cola`);
    }
  }

  private async gastoDeHoy(): Promise<number> {
    const inicio = new Date();
    inicio.setUTCHours(0, 0, 0, 0);
    try {
      const porOperacion = await this.costos.porOperacion(inicio);
      return porOperacion.find((o) => o.operacion === OPERACION)?.dolares ?? 0;
    } catch (error) {
      /* If the cost read fails, treat the budget as spent: better to
         stock nothing this tick than to generate uncapped. */
      this.log.warn(`No se pudo leer el gasto de siembra: ${error}`);
      return Number.POSITIVE_INFINITY;
    }
  }

  private presupuestoDiario(): number {
    const bruto = this.config.get<string>('GEN_DIRIGIDA_USD');
    if (bruto === undefined || bruto === '') return PRESUPUESTO_POR_DEFECTO;
    const n = Number(bruto);
    return Number.isFinite(n) && n >= 0 ? n : PRESUPUESTO_POR_DEFECTO;
  }
}
