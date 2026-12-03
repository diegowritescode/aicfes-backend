import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ModeracionGuard } from '../common/guards/moderacion.guard';
import { CostosService } from './costos.service';

/**
 * Where the OpenAI spend is read.
 *
 * The cost of every model request has been recorded for a while, and
 * nothing ever read it: the methods existed, no route reached them, so
 * the first sign of a drained balance would have been the invoice. This
 * exposes them — the day's total by operation, the per-learner
 * distribution, and the biggest spenders, which is what catches a
 * scripted burst while it is happening.
 *
 * Behind the moderation secret, the same gate as the report queue: spend
 * per learner is operational data about minors' accounts, not something
 * a session should reach. Hidden from the public API docs for the same
 * reason the queue is.
 */
@ApiExcludeController()
@Controller('gasto')
@UseGuards(ModeracionGuard)
export class GastoController {
  constructor(private readonly costos: CostosService) {}

  /** Window start: the last `dias` days (default 1, max 90). */
  private desde(diasStr?: string): Date {
    const dias = Number(diasStr);
    const n = Number.isFinite(dias) && dias > 0 ? Math.min(dias, 90) : 1;
    return new Date(Date.now() - n * 24 * 3600 * 1000);
  }

  @Get('resumen')
  async resumen(@Query('dias') diasStr?: string) {
    const desde = this.desde(diasStr);
    const [distribucion, porOperacion] = await Promise.all([
      this.costos.costoPorUsuario(desde),
      this.costos.porOperacion(desde),
    ]);
    return { ok: true, desde: desde.toISOString(), distribucion, porOperacion };
  }

  @Get('top')
  async top(@Query('dias') diasStr?: string, @Query('limite') limiteStr?: string) {
    const desde = this.desde(diasStr);
    const limite = Number(limiteStr);
    const gastadores = await this.costos.topGastadores(
      desde,
      Number.isFinite(limite) && limite > 0 ? limite : 20,
    );
    return { ok: true, desde: desde.toISOString(), gastadores };
  }
}
