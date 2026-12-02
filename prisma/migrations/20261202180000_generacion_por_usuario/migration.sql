-- AlterTable
ALTER TABLE "GenerationRequest" ADD COLUMN     "userId" TEXT;

-- CreateIndex
CREATE INDEX "GenerationRequest_userId_idx" ON "GenerationRequest"("userId");

-- AddForeignKey
ALTER TABLE "GenerationRequest" ADD CONSTRAINT "GenerationRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

