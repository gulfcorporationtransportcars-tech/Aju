-- AlterTable
ALTER TABLE "AdClient" ADD COLUMN     "emirate" TEXT;

-- AlterTable
ALTER TABLE "AdSlotBooking" ADD COLUMN     "invoiceId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "servicePeriod" TEXT;

-- CreateIndex
CREATE INDEX "Invoice_adContractId_servicePeriod_idx" ON "Invoice"("adContractId", "servicePeriod");

