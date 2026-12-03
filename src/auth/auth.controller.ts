import { Body, Controller, Get, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegisterSchema } from './dto/register.schema';
import { LoginSchema } from './dto/login.schema';
import { ConfigService } from '@nestjs/config';
import { Response, Request } from 'express';

@Controller('auth')
@ApiTags('Auth')
export class AuthController {
  constructor(private authService: AuthService, private config: ConfigService) {}

  private parseCookie(req: Request, name: string) {
    const header = req.headers.cookie;
    if (!header) {
      return null;
    }
    const parts = header.split(';').map((part) => part.trim());
    for (const part of parts) {
      if (part.startsWith(`${name}=`)) {
        return decodeURIComponent(part.slice(name.length + 1));
      }
    }
    return null;
  }

  /**
   * Whether this caller can hold a cookie.
   *
   * A browser can: the refresh token goes in an httpOnly cookie, where
   * JavaScript cannot reach it, so an XSS cannot steal it. That is why
   * the token has never been in the response body.
   *
   * A native app cannot. There is no cookie jar the server can rely
   * on, so the same design left the mobile client with no way to
   * refresh at all: its session simply expired after seven days and
   * dropped the learner at the sign-in screen with no explanation.
   *
   * So the token goes in the body for native clients only, which
   * declare themselves with this header. On the phone it is stored in
   * `expo-secure-store` — the Keychain on iOS, EncryptedSharedPreferences
   * on Android — which is a stronger place than a cookie, not a weaker
   * one: the operating system encrypts it and no other app can read it.
   *
   * The header is a hint, not a credential, and it only chooses where
   * an already-issued token is written. A browser that sent it would
   * receive its own token in its own response, which it could already
   * use.
   */
  /**
   * The session payload, in one place.
   *
   * It was written out three times — register, login and refresh —
   * identically. Three copies is three places to forget a field, and
   * forgetting it here is a session that silently stops refreshing.
   */
  private cuerpoDeSesion(
    datos: {
      userId: string;
      email: string;
      timezone: string;
      token: string;
      tokenType: string;
      expiresIn: string;
      refreshToken: string;
      refreshTokenExpiresAt: string;
    },
    nativo: boolean,
  ) {
    return {
      userId: datos.userId,
      email: datos.email,
      timezone: datos.timezone,
      token: datos.token,
      tokenType: datos.tokenType,
      expiresIn: datos.expiresIn,
      /* Only for a client that cannot hold a cookie. A browser keeps
         receiving nothing here, so an XSS has nothing to read. */
      ...(nativo
        ? {
            refreshToken: datos.refreshToken,
            refreshTokenExpiresAt: datos.refreshTokenExpiresAt,
          }
        : {}),
    };
  }

  private esClienteNativo(req: Request): boolean {
    const declarado = req.headers['x-cliente'];
    const valor = Array.isArray(declarado) ? declarado[0] : declarado;
    return typeof valor === 'string' && valor.trim().toLowerCase() === 'movil';
  }

  private setRefreshCookie(res: Response, token: string, expiresAtIso: string) {
    const cookieName = this.config.get<string>('REFRESH_COOKIE_NAME') || 'refresh_token';
    const expiresAt = new Date(expiresAtIso);
    const isProd = (this.config.get<string>('NODE_ENV') || 'development') === 'production';
    res.cookie(cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      expires: expiresAt,
      path: '/api/auth',
    });
  }

  private setAccessCookie(res: Response, token: string, expiresIn: string) {
    const cookieName = this.config.get<string>('ACCESS_COOKIE_NAME') || 'access_token';
    const isProd = (this.config.get<string>('NODE_ENV') || 'development') === 'production';
    const maxAgeSeconds = this.parseExpiresInSeconds(expiresIn);
    res.cookie(cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      maxAge: maxAgeSeconds * 1000,
      path: '/',
    });
  }

  private parseExpiresInSeconds(expiresIn: string) {
    const match = expiresIn.match(/^(\d+)([smhd])$/);
    if (!match) {
      return 7 * 24 * 60 * 60;
    }
    const value = Number(match[1]);
    const unit = match[2];
    switch (unit) {
      case 's':
        return value;
      case 'm':
        return value * 60;
      case 'h':
        return value * 60 * 60;
      case 'd':
        return value * 24 * 60 * 60;
      default:
        return 7 * 24 * 60 * 60;
    }
  }

  /* Account creation is rare for a real user and the lever an abuser
     pulls to multiply the OpenAI quota by N. Five per hour per IP. */
  @Throttle({ default: { ttl: 3600_000, limit: 5 } })
  @Post('register')
  @ApiOperation({ summary: 'Register user' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', minLength: 8 },
        timezone: { type: 'string' },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'User created.' })
  async register(
    @Body() body: any,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid register payload.',
          details: parsed.error.errors,
        },
        meta: {},
      };
    }

    const result = await this.authService.register(parsed.data);
    if (!result.ok) {
      return {
        ...result,
        meta: {},
      };
    }

    /* With verification on, registration issues no session: the account
       exists but is unusable until the emailed link is clicked. No token
       comes back, so there is nothing to set cookies from — the client
       reads `verificacionPendiente` and shows "check your email". */
    const datos = result.data;
    if (!tieneSesion(datos)) {
      return { ok: true, data: datos, meta: {} };
    }

    this.setRefreshCookie(res, datos.refreshToken, datos.refreshTokenExpiresAt);
    this.setAccessCookie(res, datos.token, datos.expiresIn);

    return {
      ok: true,
      data: this.cuerpoDeSesion(datos, this.esClienteNativo(req)),
      meta: {},
    };
  }

  /* Brute-force brake: ten attempts a minute per IP. */
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('login')
  @ApiOperation({ summary: 'Login user' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', minLength: 8 },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'User authenticated.' })
  async login(
    @Body() body: any,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid login payload.',
          details: parsed.error.errors,
        },
        meta: {},
      };
    }

    const result = await this.authService.login(parsed.data);
    if (!result.ok) {
      return {
        ...result,
        meta: {},
      };
    }

    this.setRefreshCookie(res, result.data.refreshToken, result.data.refreshTokenExpiresAt);
    this.setAccessCookie(res, result.data.token, result.data.expiresIn);

    return {
      ok: true,
      data: this.cuerpoDeSesion(result.data, this.esClienteNativo(req)),
      meta: {},
    };
  }

  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('refresh')
  @ApiOperation({ summary: 'Refresh access token' })
  @ApiResponse({ status: 200, description: 'New access token issued.' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body?: { refreshToken?: string },
  ) {
    const cookieName = this.config.get<string>('REFRESH_COOKIE_NAME') || 'refresh_token';
    /* The cookie first, so a browser keeps behaving exactly as before.
       The body is for native clients, which have no cookie jar: reading
       only the cookie is why the mobile app could never refresh. */
    const delCuerpo = typeof body?.refreshToken === 'string' ? body.refreshToken.trim() : '';
    const refreshToken = this.parseCookie(req, cookieName) || delCuerpo || null;

    if (!refreshToken) {
      return {
        ok: false,
        error: {
          code: 'REFRESH_REQUIRED',
          message: 'No llegó el refresh token: ni en la cookie ni en el cuerpo.',
        },
        meta: {},
      };
    }

    const result = await this.authService.refresh(refreshToken);
    if (!result.ok) {
      return {
        ...result,
        meta: {},
      };
    }

    this.setRefreshCookie(res, result.data.refreshToken, result.data.refreshTokenExpiresAt);
    this.setAccessCookie(res, result.data.token, result.data.expiresIn);

    return {
      ok: true,
      data: this.cuerpoDeSesion(result.data, this.esClienteNativo(req)),
      meta: {},
    };
  }

  /**
   * Ends the session. Revokes the refresh token so it can never be
   * exchanged again, and clears both cookies.
   *
   * There was no logout before, so a token on a lost or shared phone
   * stayed valid for 30 days with nothing the learner could do. Pass
   * `{ todos: true }` to end every session for the account at once —
   * "sign out of all devices". Always answers ok, even with no token, so
   * it cannot be used to probe which tokens are live, and so a client
   * can call it to clear local state without needing a valid session.
   */
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('logout')
  @ApiOperation({ summary: 'Log out', description: 'Revokes the refresh token and clears the session cookies.' })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body?: { refreshToken?: string; todos?: boolean },
  ) {
    const refreshCookieName = this.config.get<string>('REFRESH_COOKIE_NAME') || 'refresh_token';
    const accessCookieName = this.config.get<string>('ACCESS_COOKIE_NAME') || 'access_token';
    const delCuerpo = typeof body?.refreshToken === 'string' ? body.refreshToken.trim() : '';
    const refreshToken = this.parseCookie(req, refreshCookieName) || delCuerpo || null;

    if (body?.todos) {
      /* End every session for the account. Needs a verified identity,
         which AuthUserMiddleware has already put on the request from the
         access token or cookie. Without one, fall back to revoking just
         the presented token — a lost-device logout still works from the
         token alone. */
      const userId = typeof (req as any).userId === 'string' ? (req as any).userId : null;
      if (userId) {
        await this.authService.logoutTodos(userId);
      } else {
        await this.authService.logout(refreshToken);
      }
    } else {
      await this.authService.logout(refreshToken);
    }

    /* Clear both cookies on the same paths they were set with, or the
       browser keeps sending a cookie whose server-side token is dead. */
    res.clearCookie(refreshCookieName, { path: '/api/auth' });
    res.clearCookie(accessCookieName, { path: '/' });

    return { ok: true, data: { cerrada: true }, meta: {} };
  }

  /**
   * Confirms an account from the token in the verification email.
   *
   * The email links to the client's /verificar?token=… page, which posts
   * the token here. On success this issues the session the registration
   * withheld — cookies for the browser, token in the body for native —
   * so the learner lands signed in. Throttled: the token is unguessable,
   * but there is no reason to allow a burst.
   */
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('verificar')
  @ApiOperation({ summary: 'Verify email', description: 'Confirms the account from the emailed token and issues a session.' })
  async verificar(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body?: { token?: string },
  ) {
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    if (!token) {
      return { ok: false, error: { code: 'TOKEN_REQUERIDO', message: 'Falta el token de verificación.' }, meta: {} };
    }

    const result = await this.authService.verificar(token);
    if (!result.ok) {
      return { ...result, meta: {} };
    }

    this.setRefreshCookie(res, result.data.refreshToken, result.data.refreshTokenExpiresAt);
    this.setAccessCookie(res, result.data.token, result.data.expiresIn);

    return {
      ok: true,
      data: this.cuerpoDeSesion(result.data, this.esClienteNativo(req)),
      meta: {},
    };
  }
}

/** Narrows a register/verify result to the shape that carries a session.
 *  A `verificacionPendiente` result has no token and must not have
 *  cookies set from it. */
interface DatosSesion {
  userId: string;
  email: string;
  timezone: string;
  token: string;
  tokenType: string;
  expiresIn: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}
function tieneSesion(datos: { token?: string | undefined }): datos is DatosSesion {
  return typeof datos.token === 'string' && datos.token.length > 0;
}
