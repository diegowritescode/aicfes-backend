-- Web Push: the browsers that agreed to be told, and what about.
--
-- Additive in full: two new tables, no column touched on any
-- existing one. Every account that exists keeps working with no row
-- in either, and no row means nothing is sent — which is the
-- intended default. A notification nobody asked for is what makes
-- people block the site, and a block cannot be undone from the page.

-- One row per BROWSER, not per learner. Somebody with a laptop and a
-- desktop has two, and silencing one must not silence the other.
CREATE TABLE "PushSuscripcion" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    -- The push service's address for this browser. No length limit:
    -- the spec sets none and real endpoints run past 300 characters.
    "endpoint" TEXT NOT NULL,
    -- The browser's own keys. The payload is encrypted with them
    -- before it leaves this server, which is why a push service can
    -- route a notification it cannot read.
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "agente" TEXT,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usadaEn" TIMESTAMP(3),

    CONSTRAINT "PushSuscripcion_pkey" PRIMARY KEY ("id")
);

-- The endpoint is the identity. A browser that re-subscribes gets the
-- same one back, so an upsert on this index is what keeps duplicates
-- out — without it a learner who reloads the settings page twice ends
-- up with three rows and three copies of every notification.
CREATE UNIQUE INDEX "PushSuscripcion_endpoint_key" ON "PushSuscripcion"("endpoint");

-- Every send starts by listing one learner's browsers.
CREATE INDEX "PushSuscripcion_usuarioId_idx" ON "PushSuscripcion"("usuarioId");

-- What a learner agreed to, as four separate promises.
--
-- Four switches and not one: somebody who wants to know a rival
-- answered does not necessarily want a study reminder every evening,
-- and when the only control is one switch, the way to stop the
-- reminder is to turn everything off.
CREATE TABLE "PushPreferencia" (
    "usuarioId" TEXT NOT NULL,
    "duelos" BOOLEAN NOT NULL DEFAULT false,
    "amigos" BOOLEAN NOT NULL DEFAULT false,
    "informe" BOOLEAN NOT NULL DEFAULT false,
    "recordatorio" BOOLEAN NOT NULL DEFAULT false,
    -- Local hour, 0-23, read against `User.timezone`. 19 matches the
    -- app's own default so somebody who uses both is not told twice
    -- at odd hours.
    "horaLocal" INTEGER NOT NULL DEFAULT 19,
    -- So an hourly sweep does not send twice in one day, and so a
    -- sweep that runs late still knows what it already did.
    "recordadoEn" TIMESTAMP(3),
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushPreferencia_pkey" PRIMARY KEY ("usuarioId")
);

-- The hourly sweep reads everybody with the reminder on at this hour.
CREATE INDEX "PushPreferencia_recordatorio_horaLocal_idx" ON "PushPreferencia"("recordatorio", "horaLocal");

-- `ON DELETE CASCADE` on both: a deleted account must not leave a
-- live endpoint behind. A subscription that outlives its owner is a
-- notification sent to somebody who asked to be forgotten.
ALTER TABLE "PushSuscripcion" ADD CONSTRAINT "PushSuscripcion_usuarioId_fkey"
    FOREIGN KEY ("usuarioId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushPreferencia" ADD CONSTRAINT "PushPreferencia_usuarioId_fkey"
    FOREIGN KEY ("usuarioId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
