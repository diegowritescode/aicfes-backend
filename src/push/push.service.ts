import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';
import { PrismaService } from '../persistence/prisma.service';
/* The shape the schema produces, so the service and the route cannot
   disagree about it. `strict` is off in this project's tsconfig, so
   Zod infers every field as optional; taking the inferred type is
   what keeps this honest without a cast. */
import type { Suscripcion } from './dto/push.schema';

/**
 * Browser notifications, and the three things that make them
 * different from the app's.
 *
 * **They only arrive while a browser is running.** A laptop closed at
 * six does not receive the seven o'clock reminder, ever — not late,
 * not at all. The app's reminder is scheduled on the device and
 * Android wakes it up; nothing here can do that. The settings screen
 * says so on the reminder's own line, because a learner who turns it
 * on and hears nothing concludes the app is broken rather than that
 * the laptop was shut.
 *
 * **A refusal is permanent.** The browser lets a site ask once; after
 * «Block» there is no second prompt and the only way back is the
 * browser's own settings, which a 17-year-old will not go looking
 * for. That is why nothing here is sent by default and why the
 * frontend never asks on its own — the prompt appears when somebody
 * turns a switch on, and not before.
 *
 * **The server cannot read what it sends.** The payload is encrypted
 * with keys the browser generated, which is how a push service can
 * route a message it cannot open. The practical consequence is that
 * nothing private belongs in a notification body anyway: it is
 * readable on a lock screen by whoever is holding the machine.
 *
 * Without VAPID keys the whole feature is off: `configurado` is
 * false, sends are skipped and the routes say so. That matches how
 * `MODERACION_TOKEN` works in this codebase — a missing secret
 * closes a feature rather than opening it.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly log = new Logger(PushService.name);
  private listo = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    const publica = this.config.get<string>('VAPID_PUBLIC_KEY');
    const privada = this.config.get<string>('VAPID_PRIVATE_KEY');
    const contacto = this.config.get<string>('VAPID_SUBJECT');

    if (!publica || !privada) {
      this.log.warn(
        'VAPID keys absent: web push is off. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.',
      );
      return;
    }

    /* `mailto:` is what the spec asks for: the push services use it
       to reach whoever runs the server when something is wrong with
       its sends. A URL is also allowed; neither is shown to anybody
       receiving a notification. */
    webpush.setVapidDetails(contacto || 'mailto:soporte@aicfes.deviego.xyz', publica, privada);
    this.listo = true;
    this.log.log('Web push ready.');
  }

  /** False when the server has no keys, so routes can say so. */
  get configurado(): boolean {
    return this.listo;
  }

  get clavePublica(): string | null {
    return this.config.get<string>('VAPID_PUBLIC_KEY') ?? null;
  }

  /**
   * Remember a browser.
   *
   * Upserted on the endpoint, which is the browser's identity: the
   * same browser re-subscribing hands back the same endpoint. Without
   * that, a learner who opens the settings page twice ends up with
   * two rows and hears every notification twice.
   */
  async guardarSuscripcion(usuarioId: string, sus: Suscripcion, agente?: string) {
    await this.prisma.pushSuscripcion.upsert({
      where: { endpoint: sus.endpoint },
      create: {
        usuarioId,
        endpoint: sus.endpoint,
        p256dh: sus.keys.p256dh,
        auth: sus.keys.auth,
        agente: agente?.slice(0, 200),
      },
      /* `usuarioId` is updated too, deliberately: a shared machine
         where a second learner signs in must move the endpoint to
         them, or the first one keeps receiving the second one's
         notifications. */
      update: {
        usuarioId,
        p256dh: sus.keys.p256dh,
        auth: sus.keys.auth,
        agente: agente?.slice(0, 200),
      },
    });
  }

  async olvidarSuscripcion(usuarioId: string, endpoint: string) {
    /* Scoped to the owner: an endpoint is not a secret — it travels
       in every subscription — so deleting by endpoint alone would let
       anybody silence anybody. */
    await this.prisma.pushSuscripcion.deleteMany({ where: { usuarioId, endpoint } });
  }

  async leerPreferencia(usuarioId: string) {
    const p = await this.prisma.pushPreferencia.findUnique({ where: { usuarioId } });
    /* Absent means everything off, which is the real default: a row
       is created the first time somebody turns something on. */
    return (
      p ?? {
        usuarioId,
        duelos: false,
        amigos: false,
        informe: false,
        recordatorio: false,
        horaLocal: 19,
        recordadoEn: null,
      }
    );
  }

  async guardarPreferencia(
    usuarioId: string,
    cambios: Partial<{
      duelos: boolean;
      amigos: boolean;
      informe: boolean;
      recordatorio: boolean;
      horaLocal: number;
    }>,
  ) {
    return this.prisma.pushPreferencia.upsert({
      where: { usuarioId },
      create: { usuarioId, ...cambios },
      update: cambios,
    });
  }

  /**
   * Send to every browser one learner has, if they asked for this
   * kind of notification.
   *
   * The check lives here and not at each call site. Four features
   * send notifications; a permission test repeated four times is a
   * permission test that will be forgotten in the fifth.
   *
   * Never throws. A notification is the least important thing
   * happening in any request that triggers one — a duel that fails
   * to save because a push service was slow would be a worse bug
   * than a notification nobody gets.
   */
  async enviar(
    usuarioId: string,
    tipo: 'duelos' | 'amigos' | 'informe' | 'recordatorio',
    carga: { titulo: string; cuerpo: string; url?: string; etiqueta?: string },
  ): Promise<void> {
    if (!this.listo) return;

    try {
      const pref = await this.prisma.pushPreferencia.findUnique({ where: { usuarioId } });
      if (!pref || !pref[tipo]) return;

      const suscripciones = await this.prisma.pushSuscripcion.findMany({ where: { usuarioId } });
      if (suscripciones.length === 0) return;

      const cuerpo = JSON.stringify({
        titulo: carga.titulo,
        cuerpo: carga.cuerpo,
        url: carga.url ?? '/',
        /* The tag collapses repeats in the browser: three duel
           invitations show as one notification, not a stack of
           three. */
        etiqueta: carga.etiqueta ?? tipo,
      });

      const muertas: string[] = [];

      await Promise.all(
        suscripciones.map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              cuerpo,
            );
            await this.prisma.pushSuscripcion.update({
              where: { id: s.id },
              data: { usadaEn: new Date() },
            });
          } catch (e: any) {
            /* 404 and 410 are the push service saying this browser
               is gone for good — site data cleared, or uninstalled.
               Any other status is this send failing, which says
               nothing about the next one. Deleting on a 500 would
               silence somebody over a bad afternoon at Google. */
            if (e?.statusCode === 404 || e?.statusCode === 410) {
              muertas.push(s.id);
            } else {
              this.log.warn(`Push failed (${e?.statusCode ?? 'sin estado'})`);
            }
          }
        }),
      );

      if (muertas.length > 0) {
        await this.prisma.pushSuscripcion.deleteMany({ where: { id: { in: muertas } } });
      }
    } catch (e) {
      this.log.warn(`Push skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
