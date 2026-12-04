import { z } from 'zod';

const envSchema = z.object({
  /* An enum, not a free string: a misspelled value (`prod`, `Production`)
     must fail at boot rather than fall through to `development`, which is
     what decides whether Swagger is public and whether the session
     cookies carry the `Secure` flag. */
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_MODEL: z.string().default('gpt-5-mini'),
  /* Esfuerzo de razonamiento de los modelos gpt-5 en la generación.
     Por defecto 'low': gpt-5-mini razona de más si no se le fija, y eso
     añade decenas de segundos por llamada sin mejorar un ítem de opción
     múltiple. Configurable por si hace falta subirlo: 'low'|'medium'|
     'high'. */
  OPENAI_REASONING_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
  /* Esfuerzo de razonamiento SOLO para dificultad 'alta'. Medido en
     producción: con 'low', el verificador rechazaba ~la mitad de los
     ítems generados y casi todos los rechazos eran de 'alta' (clave-
     respuesta mal puesta en ítems difíciles). 'alta' razona más; fácil
     y media siguen en OPENAI_REASONING_EFFORT. */
  OPENAI_REASONING_EFFORT_ALTA: z.enum(['low', 'medium', 'high']).default('medium'),
  /* Cuántas verificaciones de ítems corren a la vez. Cada una es una
     llamada LLM lenta; en serie, N ítems tardan N× el tiempo de una. Un
     tope evita disparar N a la vez y chocar con los rate limits del
     proveedor. 3 es conservador; subir si el proveedor lo aguanta. */
  GEN_VERIFY_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),
  /* Presupuesto diario en dólares para la siembra dirigida (ADR 0039):
     el cron horario que llena el banco con los temas débiles del plan.
     0 apaga el cron; sin definir, el código usa 2.0. Se valida como
     texto porque el servicio lo parsea y tolera vacío. */
  GEN_DIRIGIDA_USD: z.string().optional(),
  OPENAI_TIMEOUT_MS: z.string().default('180000'),
  OPENAI_FEEDBACK_MODEL: z.string().default('gpt-4o-mini'),
  FEEDBACK_COOLDOWN_MINUTES: z.string().default('20'),
  JWT_SECRET: z.string().min(1),
  JWT_EXPIRES: z.string().default('7d'),
  REFRESH_TOKEN_EXPIRES_DAYS: z.string().default('30'),
  REFRESH_COOKIE_NAME: z.string().default('refresh_token'),
  ACCESS_COOKIE_NAME: z.string().default('access_token'),
  PORT: z.string().default('3000'),
  MAX_ITEMS: z.string().default('25'),
  MAX_RETRIES: z.string().default('2'),
  BODY_LIMIT: z.string().default('1mb'),
  CORS_ORIGIN: z.string().default('*'),
  /* The day's OpenAI spend, in USD, above which an alert email is sent
     to MODERACION_CORREO. Optional: no value, no alert. */
  GASTO_ALERTA_USD: z.string().optional(),
  /* Where the verification link points — the client's origin. The email
     links to `${APP_URL}/verificar?token=…`. */
  APP_URL: z.string().optional(),
  VERIFICACION_EXPIRA_DIAS: z.string().optional(),
  /* Optional, and the moderation routes are closed when it is absent
     rather than open. Set on the server over SSH like the other
     secrets. */
  MODERACION_TOKEN: z.string().optional(),
  /* Email, for telling a moderator that a report arrived. Both
     optional: without them nothing is sent and the queue is still
     readable in the app. */
  RESEND_API_KEY: z.string().optional(),
  MODERACION_CORREO: z.string().optional(),
  CORREO_REMITENTE: z.string().optional(),
  /* Web push. Optional, and the whole feature is off without them
     rather than half-working: `PushService.configurado` is false,
     sends are skipped, and `/api/push/config` says so — the settings
     screen then hides the switches instead of offering one that
     cannot work. Generated once with `npx web-push
     generate-vapid-keys` and set on the server over SSH, like the
     other secrets here. The public one also ships to the browser,
     which is what it is for. */
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /* Where a push service writes when something is wrong with this
     server's sends. `mailto:` or a URL; never shown to a learner. */
  VAPID_SUBJECT: z.string().optional(),
});

export function validateEnv(config: Record<string, any>) {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    console.error('Invalid environment:', result.error.format());
    throw new Error('Invalid environment variables');
  }
  return result.data;
}
