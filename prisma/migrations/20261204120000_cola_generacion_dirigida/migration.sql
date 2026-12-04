-- The targeted-generation queue (ADR 0039). One row is a request to
-- stock the bank for a topic the weekly plan found a learner weak at.
-- The plan enqueues lazily; an hourly cron drains within a daily budget
-- and for active learners only; the training screen then draws the
-- stocked questions instead of waiting on a synchronous model call.

-- CreateEnum
CREATE TYPE "EstadoColaDirigida" AS ENUM ('pendiente', 'generando', 'hecho', 'fallido');

-- CreateTable
CREATE TABLE "ColaGeneracionDirigida" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "area" "Area" NOT NULL,
    "tema" TEXT NOT NULL,
    "dificultad" "Dificultad" NOT NULL,
    "prioridad" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estado" "EstadoColaDirigida" NOT NULL DEFAULT 'pendiente',
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "encoladoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procesadoEn" TIMESTAMP(3),
    CONSTRAINT "ColaGeneracionDirigida_pkey" PRIMARY KEY ("id")
);

-- Enqueueing is idempotent: one row per learner, area, topic and
-- difficulty. Dificultad is part of the key because the same topic is
-- worth stocking at more than one level.
CREATE UNIQUE INDEX "ColaGeneracionDirigida_userId_area_tema_dificultad_key"
    ON "ColaGeneracionDirigida"("userId", "area", "tema", "dificultad");

-- The cron reads pending rows worst-first.
CREATE INDEX "ColaGeneracionDirigida_estado_prioridad_idx"
    ON "ColaGeneracionDirigida"("estado", "prioridad");

CREATE INDEX "ColaGeneracionDirigida_userId_idx"
    ON "ColaGeneracionDirigida"("userId");

ALTER TABLE "ColaGeneracionDirigida" ADD CONSTRAINT "ColaGeneracionDirigida_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
