import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { CostosService } from './costos.service';
import { CorreoService } from '../common/correo.service';

/**
 * Warns when the day's OpenAI spend crosses a threshold.
 *
 * Spend is recorded and now readable, but nothing watches it: catching a
 * drained balance still depended on someone opening the spend view. This
 * checks the running day's total each hour and emails the moderator once
 * it crosses GASTO_ALERTA_USD — so a scripted burst raises a flag on its
 * own, well before the invoice.
 *
 * It alerts at most once per UTC day: the check runs hourly so the alarm
 * is timely, but a day already over the line does not re-send every hour
 * and bury the signal. The whole thing is off unless both a threshold
 * and an email are configured — like every other optional capability
 * here, absent configuration means silent, not half-working.
 */
@Injectable()
export class AlertaGastoService {
  private readonly log = new Logger(AlertaGastoService.name);
  private ultimoDiaAlertado: string | null = null;

  constructor(
    private readonly costos: CostosService,
    private readonly correo: CorreoService,
    private readonly config: ConfigService,
  ) {}

  /** The day's spend ceiling before a warning is sent, in USD. */
  private get umbral(): number | null {
    const v = Number(this.config.get('GASTO_ALERTA_USD'));
    return Number.isFinite(v) && v > 0 ? v : null;
  }

  private get destino(): string | null {
    const v = this.config.get<string>('MODERACION_CORREO')?.trim();
    return v && v.length > 0 ? v : null;
  }

  private inicioDelDiaUTC(ahora = new Date()): Date {
    return new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate()));
  }

  @Cron(CronExpression.EVERY_HOUR)
  async revisar(): Promise<void> {
    const umbral = this.umbral;
    const destino = this.destino;
    /* Off unless configured, and off if mail is not set up: an alert
       that cannot be delivered is worse than none, because it reads as
       "all clear". */
    if (umbral === null || !destino || !this.correo.habilitado) return;

    const inicio = this.inicioDelDiaUTC();
    const dia = inicio.toISOString().slice(0, 10);
    if (this.ultimoDiaAlertado === dia) return; // already warned today

    let total: number;
    try {
      const porOperacion = await this.costos.porOperacion(inicio);
      total = porOperacion.reduce((s, o) => s + o.dolares, 0);
    } catch (error) {
      this.log.warn(`No se pudo leer el gasto del día para la alerta: ${error}`);
      return;
    }

    if (total < umbral) return;

    this.ultimoDiaAlertado = dia;
    const { enviado, motivo } = await this.correo.enviar({
      para: destino,
      asunto: `AICFES: gasto del día en $${total.toFixed(2)} (umbral $${umbral.toFixed(2)})`,
      texto: [
        `El gasto de modelos de hoy (UTC ${dia}) llegó a $${total.toFixed(2)},`,
        `por encima del umbral de $${umbral.toFixed(2)}.`,
        '',
        'Revisa /api/gasto/top para ver qué cuentas están consumiendo,',
        'y /api/gasto/resumen para el desglose por operación.',
        '',
        'Esta alerta se envía una vez al día. Si no la esperabas, puede',
        'ser un script creando cuentas y generando en masa.',
      ].join('\n'),
    });
    if (!enviado) {
      /* Let it try again next hour rather than swallowing the day. */
      this.ultimoDiaAlertado = null;
      this.log.warn(`No se pudo enviar la alerta de gasto: ${motivo ?? 'desconocido'}`);
    }
  }
}
