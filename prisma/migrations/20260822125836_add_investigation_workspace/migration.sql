-- CreateEnum
CREATE TYPE "InvestigationStatus" AS ENUM ('NEW', 'INVESTIGATING', 'PENDING_DECISION', 'RESOLVED');

-- CreateEnum
CREATE TYPE "InvestigationResolution" AS ENUM ('CONFIRMED_FRAUD', 'FALSE_POSITIVE', 'NO_ACTION');

-- CreateTable
CREATE TABLE "Investigation" (
    "id" TEXT NOT NULL,
    "subjectType" "EntityType" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'NEW',
    "resolution" "InvestigationResolution",
    "openedById" TEXT NOT NULL,
    "alertId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Investigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestigationNote" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestigationNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Investigation_status_updatedAt_idx" ON "Investigation"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "Investigation_openedById_idx" ON "Investigation"("openedById");

-- CreateIndex
CREATE UNIQUE INDEX "Investigation_subjectType_subjectId_key" ON "Investigation"("subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "InvestigationNote_investigationId_createdAt_idx" ON "InvestigationNote"("investigationId", "createdAt");

-- AddForeignKey
ALTER TABLE "Investigation" ADD CONSTRAINT "Investigation_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Investigation" ADD CONSTRAINT "Investigation_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "Alert"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationNote" ADD CONSTRAINT "InvestigationNote_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "Investigation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationNote" ADD CONSTRAINT "InvestigationNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
