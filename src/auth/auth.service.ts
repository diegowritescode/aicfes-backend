import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../persistence/prisma.service';
import { RegisterInput } from './dto/register.schema';
import { LoginInput } from './dto/login.schema';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { normalizeTimeZone } from '../dashboard/utils/dashboard-math';
import { ConfigService } from '@nestjs/config';
import { CorreoService } from '../common/correo.service';
import * as jwt from 'jsonwebtoken';

@Injectable()
export class AuthService {
  private readonly log = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private correo: CorreoService,
  ) {}

  /** Whether email verification is enforced. Off when mail is not set up:
      blocking login behind a link nobody can receive would lock every new
      learner out, so an unconfigured mailer means the gate is open and the
      account is usable immediately — the pre-verification behaviour. */
  private get verificacionActiva(): boolean {
    return this.correo.habilitado;
  }

  /** Issues a one-time verification token and emails its link. Returns
      false when nothing was sent, so the caller can decide what to tell
      the learner. */
  private async enviarVerificacion(userId: string, email: string): Promise<boolean> {
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = this.hashRefreshToken(rawToken);
    const dias = Number(this.config.get('VERIFICACION_EXPIRA_DIAS') ?? 2);
    const expiresAt = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);
    await this.prisma.verificacionEmail.create({ data: { userId, tokenHash, expiresAt } });

    const base = this.config.get<string>('APP_URL') || 'https://aicfes.deviego.xyz';
    const enlace = `${base.replace(/\/$/, '')}/verificar?token=${rawToken}`;
    const { enviado } = await this.correo.enviar({
      para: email,
      asunto: 'Confirma tu correo en AICFES',
      texto: [
        'Para empezar a usar AICFES, confirma que este correo es tuyo:',
        '',
        enlace,
        '',
        `El enlace vence en ${dias} días. Si no te registraste, ignora este correo.`,
      ].join('\n'),
    });
    return enviado;
  }

  /**
   * Confirms an account from the token in the verification link.
   *
   * The raw token is hashed and matched; a used, expired or unknown token
   * is refused with the same answer, so the endpoint cannot be used to
   * probe which tokens are live. On success the account is marked
   * verified and the token is burned. Returns the verified user so the
   * caller can issue the session the registration withheld.
   */
  async verificar(rawToken: string): Promise<
    | { ok: true; data: { userId: string; email: string | null; timezone: string; token: string; expiresIn: string; tokenType: 'Bearer'; refreshToken: string; refreshTokenExpiresAt: string } }
    | { ok: false; error: { code: string; message: string } }
  > {
    const tokenHash = this.hashRefreshToken(rawToken);
    const fila = await this.prisma.verificacionEmail.findUnique({ where: { tokenHash } });
    if (!fila || fila.usadoEn || fila.expiresAt < new Date()) {
      return { ok: false, error: { code: 'VERIFICACION_INVALIDA', message: 'Este enlace no es válido o ya venció.' } };
    }

    const user = await this.prisma.user.update({
      where: { id: fila.userId },
      data: { emailVerificadoEn: new Date() },
      select: { id: true, email: true, timezone: true },
    });
    await this.prisma.verificacionEmail.update({ where: { id: fila.id }, data: { usadoEn: new Date() } });

    const tokenPayload = this.signToken(user);
    const refreshToken = await this.createRefreshToken(user.id);
    return {
      ok: true,
      data: {
        userId: user.id,
        email: user.email,
        timezone: user.timezone,
        token: tokenPayload.token,
        expiresIn: tokenPayload.expiresIn,
        tokenType: 'Bearer',
        refreshToken: refreshToken.token,
        refreshTokenExpiresAt: refreshToken.expiresAt.toISOString(),
      },
    };
  }

  private hashPassword(password: string, salt: string) {
    return scryptSync(password, salt, 64).toString('hex');
  }

  private hashRefreshToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private getRefreshConfig() {
    const days = Number(this.config.get<string>('REFRESH_TOKEN_EXPIRES_DAYS') || '30');
    const cookieName = this.config.get<string>('REFRESH_COOKIE_NAME') || 'refresh_token';
    return { days, cookieName };
  }

  private signToken(user: { id: string; email?: string | null }) {
    const secret = (this.config.get<string>('JWT_SECRET') || '') as jwt.Secret;
    const expiresIn = this.config.get<string>('JWT_EXPIRES') || '7d';
    const signOptions: jwt.SignOptions = {
      expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
    };
    return {
      token: jwt.sign({ sub: user.id, email: user.email }, secret, signOptions),
      expiresIn,
    };
  }

  private async createRefreshToken(userId: string) {
    const { days } = this.getRefreshConfig();
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = this.hashRefreshToken(rawToken);
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        expiresAt,
      },
    });

    return { token: rawToken, expiresAt };
  }

  private async revokeRefreshToken(tokenHash: string) {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Ends a session: revokes the presented refresh token so it can never
   * be exchanged again.
   *
   * There was no logout at all — `revokeRefreshToken` was reached only
   * during rotation — so a token on a lost or shared device stayed valid
   * for its full 30-day window, renewable indefinitely, with nothing the
   * learner could do to stop it. Revoking is idempotent: an unknown or
   * already-revoked token is a no-op, and logout always reports success
   * so it cannot be used to probe which tokens are live.
   */
  async logout(rawToken: string | null | undefined): Promise<void> {
    if (!rawToken) return;
    await this.revokeRefreshToken(this.hashRefreshToken(rawToken));
  }

  /**
   * Ends every session for one account — "sign out of all devices".
   * Revokes all of the learner's live refresh tokens at once, for when a
   * device is lost rather than simply logged out of.
   */
  async logoutTodos(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async register(input: RegisterInput) {
    const existing = await this.prisma.user.findFirst({
      where: { email: input.email },
      select: { id: true },
    });

    if (existing) {
      return {
        ok: false,
        error: {
          code: 'EMAIL_IN_USE',
          message: 'Email already registered.',
        },
      };
    }

    const salt = randomBytes(16).toString('hex');
    const hash = this.hashPassword(input.password, salt);
    const timezone = normalizeTimeZone(input.timezone);

    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash: hash,
        passwordSalt: salt,
        timezone,
        /* When mail is not configured, verify on creation so the account
           is usable — the mailer being off must not lock new learners
           out. When it is configured, stay null until the link is
           clicked. */
        emailVerificadoEn: this.verificacionActiva ? null : new Date(),
      },
      select: { id: true, email: true, timezone: true },
    });

    /* Verification on: no session yet. The account exists but cannot be
       used until the email is confirmed, which is what stops a script
       from minting usable accounts in bulk to multiply the OpenAI quota.
       The client shows a "check your email" screen on this shape. */
    if (this.verificacionActiva) {
      const enviado = user.email ? await this.enviarVerificacion(user.id, user.email) : false;
      return {
        ok: true,
        data: {
          userId: user.id,
          email: user.email,
          timezone: user.timezone,
          verificacionPendiente: true,
          correoEnviado: enviado,
        },
      };
    }

    const tokenPayload = this.signToken(user);
    const refreshToken = await this.createRefreshToken(user.id);

    return {
      ok: true,
      data: {
        userId: user.id,
        email: user.email,
        timezone: user.timezone,
        token: tokenPayload.token,
        expiresIn: tokenPayload.expiresIn,
        tokenType: 'Bearer',
        refreshToken: refreshToken.token,
        refreshTokenExpiresAt: refreshToken.expiresAt.toISOString(),
      },
    };
  }

  async login(input: LoginInput) {
    const user = await this.prisma.user.findFirst({
      where: { email: input.email },
      select: { id: true, email: true, passwordHash: true, passwordSalt: true, timezone: true, emailVerificadoEn: true },
    });

    if (!user || !user.passwordHash || !user.passwordSalt) {
      return {
        ok: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect.',
        },
      };
    }

    const candidateHash = this.hashPassword(input.password, user.passwordSalt);
    const match = timingSafeEqual(Buffer.from(candidateHash, 'hex'), Buffer.from(user.passwordHash, 'hex'));

    if (!match) {
      return {
        ok: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect.',
        },
      };
    }

    /* The password is right, but an unverified account cannot hold a
       session. Checked only when verification is active, and after the
       password so this reveals nothing to someone who does not already
       hold the credentials. A distinct code lets the client offer to
       resend the link rather than showing a wrong-password error. */
    if (this.verificacionActiva && !user.emailVerificadoEn) {
      if (user.email) {
        /* Resend on the login attempt: the first email may have been
           lost, and a learner who cannot get past this screen has no
           other way to ask for another. */
        await this.enviarVerificacion(user.id, user.email);
      }
      return {
        ok: false,
        error: {
          code: 'EMAIL_SIN_VERIFICAR',
          message: 'Confirma tu correo para entrar. Te enviamos el enlace de nuevo.',
        },
      };
    }

    const tokenPayload = this.signToken(user);
    const refreshToken = await this.createRefreshToken(user.id);

    return {
      ok: true,
      data: {
        userId: user.id,
        email: user.email,
        timezone: user.timezone,
        token: tokenPayload.token,
        expiresIn: tokenPayload.expiresIn,
        tokenType: 'Bearer',
        refreshToken: refreshToken.token,
        refreshTokenExpiresAt: refreshToken.expiresAt.toISOString(),
      },
    };
  }

  async refresh(rawToken: string) {
    const tokenHash = this.hashRefreshToken(rawToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { userId: true, tokenHash: true },
    });

    if (!stored) {
      return {
        ok: false,
        error: {
          code: 'INVALID_REFRESH',
          message: 'Refresh token is invalid or expired.',
        },
      };
    }

    await this.revokeRefreshToken(stored.tokenHash);
    const user = await this.prisma.user.findUnique({
      where: { id: stored.userId },
      select: { id: true, email: true, timezone: true },
    });

    if (!user) {
      return {
        ok: false,
        error: {
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
        },
      };
    }

    const tokenPayload = this.signToken(user);
    const refreshToken = await this.createRefreshToken(user.id);

    return {
      ok: true,
      data: {
        userId: user.id,
        email: user.email,
        timezone: user.timezone,
        token: tokenPayload.token,
        expiresIn: tokenPayload.expiresIn,
        tokenType: 'Bearer',
        refreshToken: refreshToken.token,
        refreshTokenExpiresAt: refreshToken.expiresAt.toISOString(),
      },
    };
  }
}
