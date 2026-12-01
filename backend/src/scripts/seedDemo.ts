import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { once } from "node:events";
import { Client } from "pg";
import { Prisma } from "../generated/prisma/client.js";

const email = "developer@caflow.example";
const credentialFile = resolve(".env.demo");
const url = new URL(process.env.DATABASE_URL ?? "");
if (process.env.NODE_ENV === "production" || !["caflow", "caflow_test"].includes(url.pathname.slice(1)) ||
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.hash ||
  [...url.searchParams].some(([key, value]) => key !== "schema" || value !== "public")) {
  throw new Error("Demo seeding requires verified local caflow or caflow_test.");
}
for (const key of Object.keys(process.env)) if (/^PG/i.test(key)) delete process.env[key];
const connection = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
await connection.connect();
try {
  const { rows: [target] } = await connection.query(
    "SELECT current_database() = $1 AND current_schema() = 'public' AND " +
    "(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') AS verified", [url.pathname.slice(1)]);
  if (!target?.verified) throw new Error("Live database identity check failed.");
} finally { await connection.end(); }

const { default: prisma } = await import("../lib/prisma.js");
const { registerUser } = await import("../modules/auth/auth.service.js");
const { createApp } = await import("../app.js");
const previous = existsSync(credentialFile) ? /^DEMO_PASSWORD=(.+)$/m.exec(readFileSync(credentialFile, "utf8"))?.[1] : undefined;
const password = process.env.DEMO_PASSWORD ?? previous ?? `D${randomBytes(30).toString("base64url")}7a`;
const account = await prisma.user.findUnique({ where: { email } });
if (account && account.name !== "CAFlow Developer") throw new Error("Demo email belongs to another account.");
if (account && !process.env.DEMO_PASSWORD && !previous) throw new Error("Demo account exists but local credentials are missing. Set DEMO_PASSWORD privately.");
if (!account && !process.env.DEMO_PASSWORD && !previous) writeFileSync(credentialFile, `DEMO_PASSWORD=${password}\n`, { flag: "wx", mode: 0o600 });
if (!account) await registerUser({ name: "CAFlow Developer", email, password });
if (!account?.emailVerifiedAt) await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
const server = createApp().listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
if (!address || typeof address === "string") throw new Error("Local API did not start.");
const port = address.port;
const origin = process.env.FRONTEND_URL ?? "http://localhost:3000";
let cookie = "";
async function request(path: string, method = "GET", body?: object) {
  const response = await fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
    method, headers: { origin, cookie, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`Demo API ${method} ${path} failed with HTTP ${response.status}.`);
  if (response.status === 204) return null;
  return (await response.json() as { data: any }).data;
}
const date = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
const cash = (value: Prisma.Decimal | string) => new Prisma.Decimal(value).toFixed(2);
try {
  const response = await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error("Demo login failed. Check the locally configured password.");
  cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  if (!cookie.startsWith("token=")) throw new Error("Demo login did not issue a session.");
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  for (const [name, businessType] of [["Demo Retail Store", "RETAIL"], ["Demo Clothing Store", "CLOTHING"]] as const) {
    const membership = await prisma.businessMember.findFirst({ where: { userId: user.id, role: "OWNER", business: { name, businessType } }, include: { business: true } });
    const business = membership?.business ?? await request("/businesses", "POST", { name, businessType, gstRegistrationStatus: "UNREGISTERED" });
    const prefix = `/businesses/${business.id}`;
    const ensureCategory = async (title: string) => (await prisma.category.findFirst({ where: { businessId: business.id, name: title } }))
      ?? await request(prefix + "/categories", "POST", { name: title });
    const category = await ensureCategory(businessType === "RETAIL" ? "Daily essentials" : "Everyday clothing");
    const products = businessType === "RETAIL" ? [
      { name: "Demo Notebook", sku: "DEMO-RTL-NOTE", price: "89.00", cost: "42.00", opening: "18", low: "5" },
      { name: "Demo Water Bottle", sku: "DEMO-RTL-BOTTLE", price: "349.00", cost: "180.00", opening: "7", low: "5" },
      { name: "Demo Tote Bag", sku: "DEMO-RTL-TOTE", price: "249.00", cost: "110.00", opening: "3", low: "5" },
    ] : [
      { name: "Demo Cotton T-Shirt", sku: "DEMO-CLT-TSHIRT", price: "599.00", cost: "270.00", opening: "6", low: "4" },
    ];
    const variants = [] as { id: string; sku: string }[];
    for (const product of products) {
      const options = businessType === "CLOTHING" ? [
        ["S", "Navy"], ["M", "Navy"], ["M", "White"], ["L", "White"],
      ] : [[null, null]];
      const definitions = options.map(([size, color], index) => ({ sku: index ? `${product.sku}-${size}-${color}`.toUpperCase() : product.sku,
        size, color, purchaseCost: product.cost, sellingPrice: product.price,
        openingStock: product.opening, lowStockThreshold: product.low }));
      const existing = await prisma.productVariant.findFirst({ where: { businessId: business.id, sku: product.sku } });
      if (!existing) {
        const created = await request(prefix + "/products", "POST", {
          name: product.name, categoryId: category.id, unit: "piece", variants: definitions,
        });
        variants.push(...created.variants.map((item: { id: string; sku: string }) => ({ id: item.id, sku: item.sku })));
      } else {
        variants.push({ id: existing.id, sku: existing.sku });
        for (const definition of definitions.slice(1)) {
          const found = await prisma.productVariant.findFirst({ where: { businessId: business.id, sku: definition.sku } });
          const item = found ?? await request(prefix + `/products/${existing.productId}/variants`, "POST", definition);
          variants.push({ id: item.id, sku: item.sku });
        }
      }
    }
    if (businessType === "CLOTHING") {
      const lowVariant = variants.at(-1)!;
      const reason = "Synthetic demo low-stock setup";
      if (!await prisma.stockMovement.findFirst({ where: { businessId: business.id, variantId: lowVariant.id, reason } }))
        await request(prefix + "/inventory/movements", "POST", {
          variantId: lowVariant.id, type: "STOCK_OUT", quantity: "3", reason,
        });
    }
    const ensureContact = async (kind: "customers" | "suppliers", title: string) => {
      const found = kind === "customers"
        ? await prisma.customer.findFirst({ where: { businessId: business.id, name: title } })
        : await prisma.supplier.findFirst({ where: { businessId: business.id, name: title } });
      return found ?? await request(prefix + `/${kind}`, "POST", { name: title, notes: "Synthetic demo contact" });
    };
    const customer = await ensureContact("customers", `Demo ${businessType.toLowerCase()} customer`);
    const supplier = await ensureContact("suppliers", `Demo ${businessType.toLowerCase()} supplier`);
    const first = variants[0];
    const second = variants[Math.min(1, variants.length - 1)];
    const purchaseNumber = `DEMO-${businessType}-P-001`;
    let purchase = await prisma.purchase.findUnique({ where: { businessId_number: { businessId: business.id, number: purchaseNumber } } });
    if (!purchase) purchase = await request(prefix + "/purchases", "POST", { number: purchaseNumber, date: date(12), supplierId: supplier.id,
      notes: "Synthetic demo purchase", items: [{ variantId: first.id, quantity: "8", unitPrice: products[0].cost }] });
    if (!purchase) throw new Error("Demo purchase was not created.");
    if (purchase.status === "DRAFT") purchase = await request(prefix + `/purchases/${purchase.id}/post`, "POST", {});
    if (!purchase) throw new Error("Demo purchase was not posted.");
    const saleNumber = `DEMO-${businessType}-S-001`;
    let sale = await prisma.salesInvoice.findUnique({ where: { businessId_number: { businessId: business.id, number: saleNumber } } });
    if (!sale) sale = await request(prefix + "/sales", "POST", { number: saleNumber, date: date(7), customerId: customer.id,
      notes: "Synthetic demo sale", items: [{ variantId: first.id, quantity: "2", unitPrice: products[0].price },
        { variantId: second.id, quantity: "1", unitPrice: products[Math.min(1, products.length - 1)].price }] });
    if (!sale) throw new Error("Demo sale was not created.");
    if (sale.status === "DRAFT") sale = await request(prefix + `/sales/${sale.id}/post`, "POST", {});
    if (!sale) throw new Error("Demo sale was not posted.");
    const purchasePayment = await prisma.supplierPayment.findFirst({ where: { businessId: business.id, purchaseId: purchase.id, reference: `DEMO-${businessType}-P-PAY` } });
    if (!purchasePayment) await request(prefix + `/purchases/${purchase.id}/payments`, "POST", {
      requestId: randomUUID(), amount: cash(purchase.total), date: date(6), paymentMethod: "UPI", reference: `DEMO-${businessType}-P-PAY` });
    const half = new Prisma.Decimal(sale.total).div(2).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    for (const [reference, amount] of [[`DEMO-${businessType}-S-PART`, half], [`DEMO-${businessType}-S-FINAL`, new Prisma.Decimal(sale.total).minus(half)]] as const) {
      if (!await prisma.customerPayment.findFirst({ where: { businessId: business.id, invoiceId: sale.id, reference } }))
        await request(prefix + `/sales/${sale.id}/payments`, "POST", { requestId: randomUUID(), amount: cash(amount),
          date: date(reference.endsWith("PART") ? 5 : 2), paymentMethod: "CASH", reference });
    }
    if (businessType === "RETAIL") {
      const extraPurchaseNumber = "DEMO-RETAIL-P-002";
      let extraPurchase = await prisma.purchase.findUnique({ where: { businessId_number: { businessId: business.id, number: extraPurchaseNumber } } });
      if (!extraPurchase) extraPurchase = await request(prefix + "/purchases", "POST", {
        number: extraPurchaseNumber, date: date(9), supplierId: supplier.id, notes: "Synthetic partial payable",
        items: [{ variantId: first.id, quantity: "4", unitPrice: products[0].cost }],
      });
      if (!extraPurchase) throw new Error("Second demo purchase was not created.");
      if (extraPurchase.status === "DRAFT") extraPurchase = await request(prefix + `/purchases/${extraPurchase.id}/post`, "POST", {});
      if (!extraPurchase) throw new Error("Second demo purchase was not posted.");
      if (!await prisma.supplierPayment.findFirst({ where: { businessId: business.id, purchaseId: extraPurchase.id, reference: "DEMO-RETAIL-P-PART" } }))
        await request(prefix + `/purchases/${extraPurchase.id}/payments`, "POST", { requestId: randomUUID(),
          amount: cash(new Prisma.Decimal(extraPurchase.total).div(2)), date: date(3), paymentMethod: "UPI", reference: "DEMO-RETAIL-P-PART" });

      const extraSaleNumber = "DEMO-RETAIL-S-002";
      let extraSale = await prisma.salesInvoice.findUnique({ where: { businessId_number: { businessId: business.id, number: extraSaleNumber } } });
      if (!extraSale) extraSale = await request(prefix + "/sales", "POST", {
        number: extraSaleNumber, date: date(3), customerId: customer.id, notes: "Synthetic partial receivable",
        items: [{ variantId: second.id, quantity: "1", unitPrice: products[1].price }],
      });
      if (!extraSale) throw new Error("Second demo sale was not created.");
      if (extraSale.status === "DRAFT") extraSale = await request(prefix + `/sales/${extraSale.id}/post`, "POST", {});
      if (!extraSale) throw new Error("Second demo sale was not posted.");
      if (!await prisma.customerPayment.findFirst({ where: { businessId: business.id, invoiceId: extraSale.id, reference: "DEMO-RETAIL-S-PART" } }))
        await request(prefix + `/sales/${extraSale.id}/payments`, "POST", { requestId: randomUUID(),
          amount: cash(new Prisma.Decimal(extraSale.total).div(2).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)),
          date: date(2), paymentMethod: "CASH", reference: "DEMO-RETAIL-S-PART" });
    }
    if (!await prisma.expense.findFirst({ where: { businessId: business.id, title: `Demo ${businessType} transport`, date: new Date(date(4) + "T00:00:00Z") } }))
      await request(prefix + "/expenses", "POST", { title: `Demo ${businessType} transport`, category: "TRANSPORT", amount: "175.00",
        date: date(4), paymentMethod: "UPI", notes: "Synthetic demo expense" });
    if (!await prisma.complianceTask.findFirst({ where: { businessId: business.id, title: `Demo ${businessType} records review` } }))
      await request(prefix + "/compliance/tasks", "POST", { title: `Demo ${businessType} records review`,
        description: "Manually review synthetic monthly records", taxPeriod: date(0).slice(0, 7), dueDate: date(-10),
        notes: "Synthetic manual task. No statutory deadline." });
    const [purchaseCount, saleCount] = await Promise.all([
      prisma.purchase.count({ where: { businessId: business.id, number: { startsWith: `DEMO-${businessType}-P-` }, status: "POSTED" } }),
      prisma.salesInvoice.count({ where: { businessId: business.id, number: { startsWith: `DEMO-${businessType}-S-` }, status: "POSTED" } }),
    ]);
    console.log(`${name}: ${products.length} products, ${variants.length} variants, ${purchaseCount} posted purchases, ${saleCount} posted sales.`);
  }
  console.log(`Demo account ready: ${email}. Password is in backend/.env.demo or the DEMO_PASSWORD environment variable.`);
} finally {
  server.close();
  await prisma.$disconnect();
}
