-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "inventoryValue" DECIMAL(32,8);

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "costAmount" DECIMAL(32,8),
ADD COLUMN     "documentId" TEXT,
ADD COLUMN     "inventoryValueAfter" DECIMAL(32,8),
ADD COLUMN     "unitCost" DECIMAL(24,8);

-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN     "costOfGoodsSold" DECIMAL(34,8);

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_businessId_documentId_variantId_type_key" ON "StockMovement"("businessId", "documentId", "variantId", "type");
