import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../persistence/prisma.service';
import { PushService } from './push.service';
import { tocaRecordar } from './model/cuando-recordar';

/**
 * The daily nudge, swept hourly.
 *
 * **This works worse in a browser than on a phone, and the settings
 * screen says so.** A notification only arrives while a browser is
 * running: a laptop closed at six never receives the seven o'clock
 * reminder — not late, not at all. The app schedules its reminder on
 * the device and Android wakes it up; nothing on a server can do
 * that. Saying it plainly in the UI is the difference between a
 * learner who understands the limit and one who concludes the app is
 * broken.
 *
 * Hourly rather than per-minute because the preference is an hour,
 * not a time. `tocaRecordar` owns whether somebody is due, and it is
 * tested without a clock or a database — the three bugs here are the
 * wrong hour, twice in one day and never at all, and all three are
 * silent.
 *
 * Idempotent on purpose: `recordadoEn` is compared by local day, so
 * running twice in an hour, or running late after a restart, sends
 * nothing extra. That is what lets this live in the API process with
 * no lock.
 */
@Injectable()
export class RecordatorioService {
  private readonly log = new Logger(RecordatorioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async barrer() {
    if (!this.push.configurado) return;

    const ahora = new Date();

    try {
      /* Only those who asked. The index on
         `(recordatorio, horaLocal)` covers this, and the timezone
         comes along so the decision needs no second query. */
      const candidatos = await this.prisma.pushPreferencia.findMany({
        where: { recordatorio: true },
        select: {
          usuarioId: true,
          horaLocal: true,
          recordadoEn: true,
          usuario: { select: { timezone: true } },
        },
      });

      let enviados = 0;

      for (const c of candidatos) {
        const toca = tocaRecordar(
          {
            usuarioId: c.usuarioId,
            zona: c.usuario.timezone,
            horaLocal: c.horaLocal,
            recordadoEn: c.recordadoEn,
          },
          ahora,
        );
        if (!toca) continue;

        /* Marked BEFORE sending, not after.

           A send that throws halfway would otherwise be retried on
           the next sweep, and the learner who did receive it gets a
           second one. One missed reminder is a smaller harm than a
           duplicate — and `push.enviar` never throws anyway, so the
           only way to land here twice is a crash between the two
           statements. */
        await this.prisma.pushPreferencia.update({
          where: { usuarioId: c.usuarioId },
          data: { recordadoEn: ahora },
        });

        await this.push.enviar(c.usuarioId, 'recordatorio', {
          titulo: 'Un rato de práctica',
          /* No figures. This text is written hours before it is read
             and a count can be stale by then — «llevas 3 días sin
             entrar» to somebody who studied this morning is worse
             than saying nothing. */
          cuerpo: 'Unas preguntas hoy valen más que seis horas el domingo.',
          url: '/dashboard',
          etiqueta: 'recordatorio',
        });
        enviados++;
      }

      if (enviados > 0) this.log.log(`Recordatorios enviados: ${enviados}`);
    } catch (e) {
      /* A failed sweep must not take the process with it. The next
         one is an hour away and `recordadoEn` makes it safe. */
      this.log.warn(`Sweep failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
