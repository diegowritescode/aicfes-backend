import { z } from 'zod';

/**
 * What a browser is allowed to send us.
 *
 * The endpoint and the two keys come from the browser's own
 * subscription object and are opaque to us — we store them and hand
 * them back to the push service. That is exactly why they are
 * validated for shape and length here: an unbounded string straight
 * from a client into a database column is how a table fills up.
 *
 * The endpoint must be https. A push service endpoint always is, and
 * accepting anything else would let a caller point this server at an
 * arbitrary address and have it POST there on every notification.
 */
export const suscripcion = z.object({
  endpoint: z.string().url().startsWith('https://').max(2000),
  keys: z.object({
    /* Base64url, 65 bytes uncompressed — 87 or 88 characters. The
       bound is generous rather than exact: a browser that pads
       differently should not be refused. */
    p256dh: z.string().min(40).max(200),
    auth: z.string().min(10).max(100),
  }),
});

export const preferencia = z
  .object({
    duelos: z.boolean().optional(),
    amigos: z.boolean().optional(),
    informe: z.boolean().optional(),
    recordatorio: z.boolean().optional(),
    /* An hour of the local day. Integer and bounded: `25` would
       create a row the hourly sweep can never match, so the reminder
       would be on and silent forever. */
    horaLocal: z.number().int().min(0).max(23).optional(),
  })
  /* At least one field, so an empty body is a mistake rather than a
     no-op that answers 200. */
  .refine((o) => Object.keys(o).length > 0, {
    message: 'No hay nada que cambiar.',
  });

export const bajaDeSuscripcion = z.object({
  endpoint: z.string().url().max(2000),
});

export type Suscripcion = z.infer<typeof suscripcion>;
