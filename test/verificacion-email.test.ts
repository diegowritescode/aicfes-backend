import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { AuthService } from '../src/auth/auth.service';

/**
 * Email verification gates a new account: it exists but holds no session
 * until the emailed link is clicked, which is what stops a script from
 * minting usable accounts in bulk. These pin the gate — register issues
 * no token, login refuses an unverified account, and the link is
 * one-time and expiring — and the fallback: when mail is not configured
 * the gate is open, so the mailer being down never locks learners out.
 */

function base() {
  const rows = {
    users: new Map<string, any>(),
    verif: new Map<string, any>(),
  };
  let seq = 0;
  const prisma = {
    user: {
      findFirst: async ({ where }: any) =>
        [...rows.users.values()].find((u) => u.email === where.email) ?? null,
      findUnique: async ({ where }: any) => rows.users.get(where.id) ?? null,
      create: async ({ data, select }: any) => {
        seq += 1;
        const u = { id: `u${seq}`, emailVerificadoEn: null, ...data };
        rows.users.set(u.id, u);
        return select ? { id: u.id, email: u.email, timezone: u.timezone } : u;
      },
      update: async ({ where, data, select }: any) => {
        const u = { ...rows.users.get(where.id), ...data };
        rows.users.set(where.id, u);
        return select ? { id: u.id, email: u.email, timezone: u.timezone } : u;
      },
    },
    verificacionEmail: {
      create: async ({ data }: any) => {
        seq += 1;
        const v = { id: `v${seq}`, usadoEn: null, ...data };
        rows.verif.set(v.tokenHash, v);
        return v;
      },
      findUnique: async ({ where }: any) => rows.verif.get(where.tokenHash) ?? null,
      update: async ({ where, data }: any) => {
        const v = [...rows.verif.values()].find((x) => x.id === where.id);
        Object.assign(v, data);
        return v;
      },
    },
    refreshToken: { create: async () => ({}) },
  };
  return { prisma, rows };
}

function config(overrides: Record<string, string> = {}) {
  return {
    get: (k: string) =>
      ({ JWT_SECRET: 'test-secret', JWT_EXPIRES: '7d', REFRESH_TOKEN_EXPIRES_DAYS: '30', ...overrides } as any)[k],
  };
}

/** Captures the verification link so the test can "click" it. */
function correo(habilitado: boolean) {
  const enlaces: string[] = [];
  return {
    svc: {
      habilitado,
      enviar: async ({ texto }: any) => {
        const m = texto.match(/token=([a-f0-9]+)/);
        if (m) enlaces.push(m[1]);
        return { enviado: true };
      },
    },
    enlaces,
  };
}

test('con mailer activo, el registro NO entrega sesión', async () => {
  const { prisma } = base();
  const c = correo(true);
  const auth = new AuthService(prisma as never, config() as never, c.svc as never);
  const r: any = await auth.register({ email: 'a@x.com', password: 'aaaaaaaa', timezone: 'UTC' });
  assert.equal(r.ok, true);
  assert.equal(r.data.verificacionPendiente, true);
  assert.equal(r.data.token, undefined, 'no debe venir token antes de verificar');
  assert.equal(c.enlaces.length, 1, 'debe haberse enviado un enlace');
});

test('login de una cuenta sin verificar se rechaza', async () => {
  const { prisma } = base();
  const c = correo(true);
  const auth = new AuthService(prisma as never, config() as never, c.svc as never);
  await auth.register({ email: 'a@x.com', password: 'aaaaaaaa', timezone: 'UTC' });
  const r: any = await auth.login({ email: 'a@x.com', password: 'aaaaaaaa' });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'EMAIL_SIN_VERIFICAR');
});

test('tras verificar, el login entra', async () => {
  const { prisma } = base();
  const c = correo(true);
  const auth = new AuthService(prisma as never, config() as never, c.svc as never);
  await auth.register({ email: 'a@x.com', password: 'aaaaaaaa', timezone: 'UTC' });
  const v: any = await auth.verificar(c.enlaces[0]);
  assert.equal(v.ok, true);
  assert.ok(v.data.token, 'verificar entrega sesión');
  const r: any = await auth.login({ email: 'a@x.com', password: 'aaaaaaaa' });
  assert.equal(r.ok, true, 'ya verificado, el login entra');
});

test('un token de verificación no se puede usar dos veces', async () => {
  const { prisma } = base();
  const c = correo(true);
  const auth = new AuthService(prisma as never, config() as never, c.svc as never);
  await auth.register({ email: 'a@x.com', password: 'aaaaaaaa', timezone: 'UTC' });
  await auth.verificar(c.enlaces[0]);
  const otra: any = await auth.verificar(c.enlaces[0]);
  assert.equal(otra.ok, false, 'el enlace es de un solo uso');
});

test('un token desconocido se rechaza', async () => {
  const { prisma } = base();
  const auth = new AuthService(prisma as never, config() as never, correo(true).svc as never);
  const r: any = await auth.verificar('deadbeef');
  assert.equal(r.ok, false);
});

test('sin mailer, el registro entrega sesión al instante (no bloquea)', async () => {
  const { prisma } = base();
  const auth = new AuthService(prisma as never, config() as never, correo(false).svc as never);
  const r: any = await auth.register({ email: 'a@x.com', password: 'aaaaaaaa', timezone: 'UTC' });
  assert.equal(r.ok, true);
  assert.ok(r.data.token, 'sin correo configurado, no se puede bloquear al usuario');
});
