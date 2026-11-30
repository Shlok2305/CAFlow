-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "gstFilingFrequency" TEXT,
ADD COLUMN     "gstLegalName" TEXT,
ADD COLUMN     "gstRegistrationStatus" TEXT,
ADD COLUMN     "gstScheme" TEXT,
ADD COLUMN     "gstStateCode" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "gstRate" DECIMAL(7,4),
ADD COLUMN     "hsnCode" TEXT;

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "gstSnapshot" JSONB;

-- AlterTable
ALTER TABLE "PurchaseItem" ADD COLUMN     "cgstAmount" DECIMAL(18,2),
ADD COLUMN     "gstRate" DECIMAL(7,4),
ADD COLUMN     "gstTaxableValue" DECIMAL(18,2),
ADD COLUMN     "hsnCode" TEXT,
ADD COLUMN     "igstAmount" DECIMAL(18,2),
ADD COLUMN     "sgstAmount" DECIMAL(18,2),
ADD COLUMN     "utgstAmount" DECIMAL(18,2);

-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN     "gstSnapshot" JSONB;

-- AlterTable
ALTER TABLE "SalesInvoiceItem" ADD COLUMN     "cgstAmount" DECIMAL(18,2),
ADD COLUMN     "gstRate" DECIMAL(7,4),
ADD COLUMN     "gstTaxableValue" DECIMAL(18,2),
ADD COLUMN     "hsnCode" TEXT,
ADD COLUMN     "igstAmount" DECIMAL(18,2),
ADD COLUMN     "sgstAmount" DECIMAL(18,2),
ADD COLUMN     "utgstAmount" DECIMAL(18,2);

-- CreateTable
CREATE TABLE "ComplianceTask" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'REVIEW',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "taxPeriod" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "sourceUrl" TEXT,
    "ruleEffectiveDate" DATE,
    "verifiedOn" DATE,
    "notes" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplianceTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ComplianceTask_businessId_dueDate_id_idx" ON "ComplianceTask"("businessId", "dueDate", "id");

-- AddForeignKey
ALTER TABLE "ComplianceTask" ADD CONSTRAINT "ComplianceTask_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
