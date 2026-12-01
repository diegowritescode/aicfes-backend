import { Body, Controller, Delete, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SesionRequeridaGuard } from '../common/guards/sesion-requerida.guard';
import { PushService } from './push.service';
import { bajaDeSuscripcion, preferencia, suscripcion } from './dto/push.schema';

/**
 * Turning browser notifications on, and off.
 *
 * Everything here is behind a session: a subscription belongs to a
 * learner, and an endpoint is not a secret — it travels in the
 * subscription object — so an anonymous route taking one would let
 * anybody register or silence anybody.
 */
@ApiTags('push')
@Controller('push')
@UseGuards(SesionRequeridaGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  private userId(req: any): string {
    const bruto = req?.userId;
    return typeof bruto === 'string' ? bruto.trim() : '';
  }

  private invalido(mensaje: string) {
    return { ok: false, error: { code: 'VALIDATION_ERROR', message: mensaje } };
  }

  /**
   * What the browser needs before it can subscribe, and whether it
   * is worth asking at all.
   *
   * `configurado: false` when the server has no VAPID keys. The
   * frontend hides the switches entirely in that case rather than
   * offering one that cannot work — a control that is permanently
   * inert reads as broken, not as «not set up».
   */
  @Get('config')
  @ApiOperation({ summary: 'La llave pública y si el push está encendido' })
  async config(@Req() req: any) {
    const pref = await this.push.leerPreferencia(this.userId(req));
    return {
      configurado: this.push.configurado,
      clavePublica: this.push.clavePublica,
      preferencia: {
        duelos: pref.duelos,
        amigos: pref.amigos,
        informe: pref.informe,
        recordatorio: pref.recordatorio,
        horaLocal: pref.horaLocal,
      },
    };
  }

  @Post('suscripcion')
  @ApiOperation({ summary: 'Registrar este navegador' })
  async suscribir(@Req() req: any, @Body() body: unknown) {
    const r = suscripcion.safeParse(body);
    if (!r.success) return this.invalido('La suscripción del navegador no es válida.');

    await this.push.guardarSuscripcion(
      this.userId(req),
      r.data,
      typeof req?.headers?.['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    );
    return { ok: true };
  }

  @Delete('suscripcion')
  @ApiOperation({ summary: 'Olvidar este navegador' })
  async desuscribir(@Req() req: any, @Body() body: unknown) {
    const r = bajaDeSuscripcion.safeParse(body);
    if (!r.success) return this.invalido('Falta el endpoint del navegador.');

    await this.push.olvidarSuscripcion(this.userId(req), r.data.endpoint);
    return { ok: true };
  }

  @Post('preferencia')
  @ApiOperation({ summary: 'Qué avisos quiero, y a qué hora' })
  async preferencia(@Req() req: any, @Body() body: unknown) {
    const r = preferencia.safeParse(body);
    if (!r.success) return this.invalido(r.error.issues[0]?.message ?? 'Preferencia inválida.');

    const guardada = await this.push.guardarPreferencia(this.userId(req), r.data);
    return {
      ok: true,
      preferencia: {
        duelos: guardada.duelos,
        amigos: guardada.amigos,
        informe: guardada.informe,
        recordatorio: guardada.recordatorio,
        horaLocal: guardada.horaLocal,
      },
    };
  }

  /**
   * Send one to myself.
   *
   * The only way to tell «the switch is on» from «notifications
   * actually arrive on this machine», which are very different
   * facts and look identical from the settings screen. Scoped to
   * the caller: it cannot be aimed at anybody else.
   */
  @Post('prueba')
  @ApiOperation({ summary: 'Mandarme un aviso de prueba' })
  async prueba(@Req() req: any) {
    const usuarioId = this.userId(req);
    if (!this.push.configurado) {
      return { ok: false, error: { code: 'PUSH_APAGADO', message: 'El push no está configurado.' } };
    }

    /* Through the same path as a real one, including the permission
       check: a test that bypassed it would pass on an account that
       has everything switched off. The learner has just pressed a
       button, so `duelos` is the honest channel to borrow — and if
       it is off, hearing nothing IS the correct answer. */
    await this.push.enviar(usuarioId, 'duelos', {
      titulo: 'Funciona',
      cuerpo: 'Así se van a ver tus avisos de AICFES.',
      url: '/ajustes',
      etiqueta: 'prueba',
    });
    return { ok: true };
  }
}
