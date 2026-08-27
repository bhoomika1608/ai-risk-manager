-- AlterEnum
ALTER TYPE "EntityType" ADD VALUE 'COHORT';

-- AlterTable
ALTER TABLE "Signal" ADD COLUMN     "groupKey" TEXT;

-- CreateIndex
CREATE INDEX "Signal_ruleId_groupKey_idx" ON "Signal"("ruleId", "groupKey");
