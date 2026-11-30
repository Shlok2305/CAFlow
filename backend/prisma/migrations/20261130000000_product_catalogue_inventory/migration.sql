-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('OPENING', 'STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT', 'PURCHASE', 'SALE', 'PURCHASE_RETURN', 'SALE_RETURN');

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "categoryId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "unit" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductVariant" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "skuKey" TEXT NOT NULL,
    "size" TEXT,
    "color" TEXT,
    "combinationKey" TEXT NOT NULL,
    "barcode" TEXT,
    "purchaseCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sellingPrice" DECIMAL(14,2) NOT NULL,
    "currentStock" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "lowStockThreshold" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "createdById" TEXT,
    "type" "StockMovementType" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "balanceAfter" DECIMAL(14,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
    "position" BIGSERIAL NOT NULL,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Category_businessId_active_name_idx" ON "Category"("businessId", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Category_businessId_id_key" ON "Category"("businessId", "id");

-- CreateIndex
CREATE INDEX "Product_businessId_active_name_idx" ON "Product"("businessId", "active", "name");

-- CreateIndex
CREATE INDEX "Product_businessId_categoryId_idx" ON "Product"("businessId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_businessId_id_key" ON "Product"("businessId", "id");

-- CreateIndex
CREATE INDEX "ProductVariant_businessId_barcode_idx" ON "ProductVariant"("businessId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_businessId_id_key" ON "ProductVariant"("businessId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_businessId_skuKey_key" ON "ProductVariant"("businessId", "skuKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_businessId_productId_combinationKey_key" ON "ProductVariant"("businessId", "productId", "combinationKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_position_key" ON "StockMovement"("position");

-- CreateIndex
CREATE INDEX "StockMovement_businessId_position_idx" ON "StockMovement"("businessId", "position");

-- CreateIndex
CREATE INDEX "StockMovement_businessId_variantId_position_idx" ON "StockMovement"("businessId", "variantId", "position");

-- CreateIndex
CREATE INDEX "StockMovement_createdById_idx" ON "StockMovement"("createdById");

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_businessId_categoryId_fkey" FOREIGN KEY ("businessId", "categoryId") REFERENCES "Category"("businessId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_businessId_productId_fkey" FOREIGN KEY ("businessId", "productId") REFERENCES "Product"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessId_variantId_fkey" FOREIGN KEY ("businessId", "variantId") REFERENCES "ProductVariant"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Stock invariants also apply to writes outside the HTTP API.
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_nonnegative_values"
  CHECK ("currentStock" >= 0 AND "lowStockThreshold" >= 0 AND "purchaseCost" >= 0 AND "sellingPrice" >= 0);

ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_valid_quantity"
  CHECK ("balanceAfter" >= 0 AND "quantity" <> 0 AND (
    "type" = 'ADJUSTMENT'
    OR ("type" IN ('OPENING', 'STOCK_IN', 'PURCHASE', 'SALE_RETURN') AND "quantity" > 0)
    OR ("type" IN ('STOCK_OUT', 'SALE', 'PURCHASE_RETURN') AND "quantity" < 0)
  ));

CREATE UNIQUE INDEX "StockMovement_opening_once"
  ON "StockMovement" ("businessId", "variantId") WHERE "type" = 'OPENING';
