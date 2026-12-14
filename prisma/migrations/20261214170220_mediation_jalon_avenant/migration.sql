-- CreateEnum
CREATE TYPE "AvenantStatus" AS ENUM ('propose', 'accepte', 'refuse');


-- AlterTable
ALTER TABLE "Mediation" ADD COLUMN     "jalonId" TEXT;

-- CreateTable
CREATE TABLE "Avenant" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "sourceJalonId" TEXT,
    "requestedById" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "titre" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "montant" DOUBLE PRECISION NOT NULL,
    "delaiJours" INTEGER,
    "status" "AvenantStatus" NOT NULL DEFAULT 'propose',
    "responseNote" TEXT,
    "respondedAt" TIMESTAMP(3),
    "createdJalonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Avenant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Avenant_createdJalonId_key" ON "Avenant"("createdJalonId");

-- CreateIndex
CREATE INDEX "Avenant_contractId_status_idx" ON "Avenant"("contractId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Avenant_contractId_numero_key" ON "Avenant"("contractId", "numero");

-- AddForeignKey
ALTER TABLE "Mediation" ADD CONSTRAINT "Mediation_jalonId_fkey" FOREIGN KEY ("jalonId") REFERENCES "Jalon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Avenant" ADD CONSTRAINT "Avenant_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "PrestationContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Avenant" ADD CONSTRAINT "Avenant_sourceJalonId_fkey" FOREIGN KEY ("sourceJalonId") REFERENCES "Jalon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Avenant" ADD CONSTRAINT "Avenant_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Avenant" ADD CONSTRAINT "Avenant_createdJalonId_fkey" FOREIGN KEY ("createdJalonId") REFERENCES "Jalon"("id") ON DELETE SET NULL ON UPDATE CASCADE;
