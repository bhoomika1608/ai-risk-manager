-- AlterTable
ALTER TABLE "Anomaly" ADD COLUMN     "scope" TEXT;

-- CreateIndex
CREATE INDEX "Anomaly_type_windowStart_idx" ON "Anomaly"("type", "windowStart");
