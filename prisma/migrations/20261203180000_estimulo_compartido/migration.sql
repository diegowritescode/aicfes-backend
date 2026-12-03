-- AlterTable
ALTER TABLE "GeneratedItem" ADD COLUMN     "estimuloId" TEXT;

-- CreateTable
CREATE TABLE "Estimulo" (
    "id" TEXT NOT NULL,
    "area" "Area" NOT NULL,
    "texto" TEXT,
    "figura" JSONB,
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Estimulo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Estimulo_hash_key" ON "Estimulo"("hash");

-- CreateIndex
CREATE INDEX "Estimulo_area_idx" ON "Estimulo"("area");

-- CreateIndex
CREATE INDEX "GeneratedItem_estimuloId_idx" ON "GeneratedItem"("estimuloId");

-- AddForeignKey
ALTER TABLE "GeneratedItem" ADD CONSTRAINT "GeneratedItem_estimuloId_fkey" FOREIGN KEY ("estimuloId") REFERENCES "Estimulo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
