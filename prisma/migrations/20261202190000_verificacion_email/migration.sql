-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailVerificadoEn" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "VerificacionEmail" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usadoEn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificacionEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VerificacionEmail_tokenHash_key" ON "VerificacionEmail"("tokenHash");

-- CreateIndex
CREATE INDEX "VerificacionEmail_userId_idx" ON "VerificacionEmail"("userId");

-- AddForeignKey
ALTER TABLE "VerificacionEmail" ADD CONSTRAINT "VerificacionEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Existing accounts predate email verification and already had access;
-- grandfather them in so this rule applies only to new registrations.
UPDATE "User" SET "emailVerificadoEn" = CURRENT_TIMESTAMP WHERE "emailVerificadoEn" IS NULL;
